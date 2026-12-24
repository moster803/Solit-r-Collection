/**
 * Game screen controller: HUD, board, thumb bar, timer, autosave and all player actions
 * for one running game. Talks to the DOM-free GameSession; the BoardView animates what
 * the session reports.
 */

import { cloneState, serializeState, deserializeState, type GameState, type PileId, type SerializedState } from '../../engine/state';
import { applyEffects, type Move } from '../../engine/moves';
import { undoEntry, type HistoryEntry, type Step } from '../../engine/history';
import type { WayBack } from '../../engine/way-back';
import { GameSession, planKey } from '../../engine/session';
import { formatDealNumber, parseDealNumber } from '../../engine/rng';
import { rankLabels, suitOf, type CardId, type Suit } from '../../engine/card';
import { wantedLevel } from '../../games/level';
import type { AnyGameModule, SolveBudget, SolveResult } from '../../games/types';
import { createSolverClient, type SolverClient } from '../../solver/client';
import { refusalText } from './refusal';
import { dealAbout, dealInRange, dealNote, hudTag, isDefaultVariant, missingList, newSeedFor, nextDeal, optionsKey, redealSeed, resumeChoice, tagParts } from './deal-numbers';
import { ChainPill } from './chain-pill';
import { ownTapDecision } from './tap-flow';
import { loadRecentDeals, rememberDeal } from '../../persist/recent-deals';
import { clearSavedGame, loadSavedGame, peekSavedGame, saveGame } from '../../persist/savegame';
import { monthOf } from '../../daily/days';
import { monthCount, newestOpenDay } from '../../daily/model';
import { dailySaveKey } from '../../daily/store';
import { leaf } from '../daily/card';
import { today } from '../daily/today';
import type { DailyPlay } from './load';
import { beatsBest, bucket, recordAbandoned, recordFinished, recordRound, recordStarted, recordWin, totals } from '../../stats/stats';
import { addHole, currentHole, loadRound, removeLastHole, roundComplete, roundTotal, saveRound, type RoundData } from '../../stats/round';
import { findGame } from '../../games/registry';
import { BoardView, type FxContext, type RenderOptions } from '../../render/board-view';
import type { HintView } from '../../render/hint-frames';
import { LARGE_PRINT_TUNING } from '../../render/layout-engine';
import { EASE, MOTION, T, dealSchedule, dealStaggerFor, tapTravelMs, type DealCard } from '../../render/motion';
import { celebrate, clearCelebration, type Celebration } from '../../render/effects/win';
import { BoardInput, type InputHost } from '../../input/board-input';
import { ICONS, h, svg, wait } from '../dom';
import { feedback } from '../feedback';
import { motionLevel, onMotionChange } from '../motion';
import { t } from '../i18n';
import type { DialogAction, DialogHandle, DialogOptions } from '../shell/dialogs';
import { dailyLevelControl, levelControl, levelQuestion, type LevelControlOptions } from '../shell/level-control';
import { closeToast, hintToast, toast } from '../shell/toast';
import { hudFitRungs } from './hud-fit';
import type { App } from '../app';
import { SHOW_ACHIEVEMENTS, TEST_MODE, urlFlag } from '../context';
import { lineMaxChain, localDay, type GameEndEvent } from '../../achievements';
import { achievementStrip } from '../achievements/strip';
import { loadIntro, markIntroSeen, seenSilently, shouldShowIntro } from '../intro/intro-model';
import { openIntro } from '../intro/intro-sheet';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Session = GameSession<any>;

/** How a move was started (sets its travel: tap = by distance, drop = --t-m). */
type Via = 'tap' | 'drop' | 'key' | 'redo';

const SAVE_DELAY = 250;
const LONG_PRESS = 450;
const REPEAT = 140;

/** Solver hints (games with `solve`, docs/analyse/freecell.md §9.2). */
export const HINT_BUDGET: SolveBudget = { maxNodes: 200_000, maxMs: 3_000 };
/** Background solve after the board settled (cached, never shown unasked). */
export const PRESOLVE_BUDGET: SolveBudget = { maxNodes: 50_000, maxMs: 1_000 };
/**
 * "Zurück bis lösbar" (freecell.md §20): each earlier board gets the pre-solve budget, the whole
 * search at most this long (then it says it found nothing and takes nothing back).
 */
export const BACK_BUDGET: SolveBudget = PRESOLVE_BUDGET;
export const BACK_MAX_MS = 4_000;
/** The hint button shows "busy" when the solver has not answered after this long. */
const HINT_BUSY_DELAY = 150;
/** "Zurück, bis es weitergeht" works in slices of about this length on the main thread. */
const BACK_SLICE_MS = 12;
/** After that search, taps rest this long: the second tap of a double tap must hit neither the next sheet nor the board. */
const BACK_REST_MS = 400;
/**
 * Games with a quick way back (`WayBackRules.quick`): the "stuck" sheet waits at most this long for
 * that search, so that it only offers a way there is. Then it opens anyway and says "vielleicht".
 */
const BACK_LOOK_MS = 150;

/** A search for the way back from the dead end of board `ver`; `found`: its answer (null = no way). */
interface BackLook {
  ver: number;
  search: Generator<void, WayBack | null>;
  found?: WayBack | null;
}
/** The message after going back stays this long (or until the next move or hint). */
const BACK_TOAST_MS = 5_000;
const PRESOLVE_DELAY = 500;
/** Solver results kept per board (LRU). */
const SOLVE_CACHE = 32;

/** Small LRU map (solver results by board). */
class Lru<K, V> {
  private m = new Map<K, V>();
  constructor(private readonly max: number) {}
  get(k: K): V | undefined {
    const v = this.m.get(k);
    if (v !== undefined) {
      this.m.delete(k);
      this.m.set(k, v);
    }
    return v;
  }
  /** Look up without refreshing the entry. */
  peek(k: K): V | undefined {
    return this.m.get(k);
  }
  set(k: K, v: V): void {
    this.m.delete(k);
    this.m.set(k, v);
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value as K);
  }
}

interface SolveJob {
  key: string;
  budget: SolveBudget;
  promise: Promise<SolveResult>;
}

export interface StartOptions {
  /** Start a new game even if one is saved (launcher "Neues Spiel"). */
  fresh?: boolean;
  /** Deal number from the URL. */
  deal?: number | null;
  /** "Tagesaufgabe": the save slots of the running challenges the player agreed to end. */
  leave?: readonly string[];
}

export class GameScreen implements InputHost {
  readonly root: HTMLElement;
  readonly board: BoardView;
  private readonly input: BoardInput;
  session!: Session;
  private ver = 0;
  private hud: { time: HTMLElement; moves: HTMLElement; score: HTMLElement; scoreWrap: HTMLElement; tag: HTMLElement };
  private btn: { newGame: HTMLButtonElement; undo: HTMLButtonElement; redo: HTMLButtonElement; hint: HTMLButtonElement; menu: HTMLButtonElement };
  private autoBtn: HTMLButtonElement;
  private saveTimer = 0;
  private tickTimer = 0;
  private hintTimer = 0;
  private lastTick = 0;
  private wasRunning = false;
  private animToken = 0;
  private sequence: Promise<void> | null = null;
  /** The deal animation is running (any press skips it). */
  private dealing = false;
  private selection: { pile: PileId; index: number } | null = null;
  private celebration: Celebration | null = null;
  private stuckShownAt = -1;
  /** performance.now() until which board taps do nothing (`BACK_REST_MS`). */
  private restUntil = 0;
  /**
   * Foundations whose collect (a finished Spider run) is still waiting for its turn in the
   * running step chain. A press that ends the chain early lets it fly (with its sound) instead
   * of dropping it silently.
   */
  private pendingCollect: PileId[] = [];
  /** The last hint move shown, with the board version it was shown on (a tap on its run plays it). */
  private shownHint: { m: Move; ver: number } | null = null;
  /**
   * The game ended without a win (`GameModule.isOver`, "Keine Züge mehr"): the result is recorded,
   * the save cleared; no moves, undo, redo or hints until a new deal. Reset by `deal` and
   * `debugLoadState`.
   */
  private finished = false;
  /** Golf round: the hole the running deal is ("Loch 3/9"), fixed when it is dealt; null outside rounds. */
  private hole: { n: number; of: number } | null = null;
  /** Chain pill and score pops (quick games). */
  private readonly chainPill: ChainPill;
  private resizeObs: ResizeObserver;
  private disposed = false;
  private cleanups: (() => void)[] = [];
  /** Solver (games with `solve` only, created on first use). */
  private solver: SolverClient | null = null;
  private solveJob: SolveJob | null = null;
  private solveCache = new Lru<string, { result: SolveResult; budget: number }>(SOLVE_CACHE);
  /** A hint is waiting for the solver (a second tap does not start another search). */
  private hintWaiting = false;
  private hintBusyTimer = 0;
  private presolveTimer = 0;
  /** The running "Zurück bis lösbar" search (stopSolver ends it: board change, new deal, leaving). */
  private backSearch: object | null = null;
  /** Cap of the whole "Zurück bis lösbar" search (E2E tests lower it to see the "nothing found" answer). */
  backMaxMs = BACK_MAX_MS;
  /** How long the "stuck" sheet waits for a quick way back (E2E tests set it to 0). */
  backLookMs = BACK_LOOK_MS;
  /** The search begun before the "stuck" sheet opened: its button goes on with it. */
  private backLook: BackLook | null = null;
  /** The "draw now" nudge (armNudge): its pending check. */
  private nudgeTimer = 0;
  /** Where this game is saved: undefined = the game's own slot. */
  private readonly slot: { key: string; day: string } | undefined;

  constructor(
    private readonly app: App,
    readonly game: AnyGameModule,
    /** The "Tagesaufgabe" this screen plays (fixed deal, own save slot); null = a normal game. */
    readonly daily: DailyPlay | null = null,
  ) {
    this.slot = daily ? { key: dailySaveKey(daily.level), day: daily.day } : undefined;
    const L = t;
    const time = h('b', { 'data-hud': 'time' }, '0:00');
    const moves = h('b', { 'data-hud': 'moves' }, '0');
    const score = h('b', { 'data-hud': 'score' }, '0');
    // the words stay for screen readers when a narrow HUD hides them (`.hud.bare`, fitHud)
    const lbl = (text: string): HTMLElement => h('span', { class: 'lbl' }, `${text} `);
    // Golf's result is the cards left ("Rest"), not points
    const scoreWrap = h('span', { hidden: true }, lbl(game.result === 'left' ? L.hud.left : L.hud.score), score);
    const tag = h('span', { class: 'tag', 'data-hud': 'variant' });
    // back to the start page (design.md §4 "back chevron"); the menu and the Back gesture do the same
    const home = h('button', { type: 'button', class: 'home', 'data-action': 'home', 'aria-label': L.hud.home, title: L.hud.home }, svg(ICONS.back));
    home.addEventListener('click', () => {
      this.input.cancel();
      void this.app.goLauncher();
    });
    const hud = h('header', { class: 'hud' }, home, h('span', { class: 'tm' }, lbl(L.hud.time), time), h('span', { class: 'mv' }, lbl(L.hud.moves), moves), scoreWrap, h('span', { class: 'sp' }), tag);
    this.hud = { time, moves, score, scoreWrap, tag };

    const mk = (icon: string, label: string, aria: string, name: string): HTMLButtonElement =>
      h('button', { type: 'button', 'aria-label': aria, 'data-action': name }, svg(icon), h('span', { 'aria-hidden': 'true' }, label));
    this.btn = {
      newGame: mk(ICONS.newGame, L.bar.newGame, L.bar.newGameLabel, 'new'),
      undo: mk(ICONS.undo, L.bar.undo, L.bar.undoLabel, 'undo'),
      redo: mk(ICONS.redo, L.bar.redo, L.bar.redoLabel, 'redo'),
      hint: mk(ICONS.hint, L.bar.hint, L.bar.hintLabel, 'hint'),
      menu: mk(ICONS.menu, L.bar.menu, L.bar.menuLabel, 'menu'),
    };
    const bar = h('nav', { class: 'bar', 'aria-label': 'Spielsteuerung' }, this.btn.newGame, this.btn.undo, this.btn.redo, this.btn.hint, this.btn.menu);

    const boardEl = h('div', { role: 'application', 'aria-label': L.board.label, 'data-game': game.id });
    this.autoBtn = h('button', { type: 'button', class: 'auto', hidden: true, 'data-action': 'autocomplete' }, L.board.autoComplete);
    this.root = h('section', { class: 'screen game', 'data-screen': 'game' }, hud, boardEl, bar);

    // faces (1-/2-suit Spider): those of the next game's options; every session change re-syncs them
    this.board = new BoardView(boardEl, (o) => this.game.layout(this.session.opts, o), game.nCards, game.faces?.(this.nextOptions()));
    // sound/haptics (feedback-player.ts): the board reports pick-up, landings, flips, invalid moves
    // (the pitch follows the face a card shows)
    this.board.captionText = (n, of) => t.board.passCaption(n, of);
    this.board.onFx = (e, c, context, count) => feedback(e, { ...(c !== null ? { card: this.board.faceOf(c) } : {}), context, ...(count !== undefined ? { count } : {}) });
    this.chainPill = new ChainPill(boardEl);
    boardEl.append(this.autoBtn);
    this.input = new BoardInput(this.board, this);
    this.applySettings();

    // buttons
    this.btn.newGame.addEventListener('click', () => this.requestNewGame());
    this.bindRepeat(this.btn.undo, () => this.undo());
    this.btn.redo.addEventListener('click', () => this.redo());
    this.btn.hint.addEventListener('click', () => this.hint());
    this.btn.menu.addEventListener('click', () => this.openMenu());
    this.autoBtn.addEventListener('click', () => this.autoComplete());

    this.resizeObs = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1]?.contentRect;
      this.onResize(r ? { width: r.width, height: r.height } : null);
    });
    this.resizeObs.observe(boardEl);
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        this.input.cancel();
        // nothing animates in the background: put every card on its place now
        if (this.session && !this.session.state.won) this.finishAnimations();
        this.flushSave();
      }
      this.tick();
    });
    this.listen(window, 'pagehide', () => this.flushSave());
    // Reduced motion / Animationen switched while the app is open (system or settings).
    this.cleanups.push(onMotionChange(() => this.applyMotion()));
    this.listen(document, 'keydown', (e) => this.onKey(e as KeyboardEvent));
    this.cleanups.push(this.app.dialogs.onChange((open) => {
      if (open) this.input.cancel();
      this.tick();
    }));
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void): void {
    target.addEventListener(type, fn);
    this.cleanups.push(() => target.removeEventListener(type, fn));
  }

  /* ================================================================ lifecycle */

  start(o: StartOptions = {}): void {
    const ctx = this.app.ctx;
    const loaded = loadSavedGame(ctx.kv, this.game, this.slot?.key);
    const unfinished = loaded && !loaded.session.state.won ? loaded : null;
    // the slot of the "Tagesaufgabe" may hold another day (App.playDaily asked, or it was not started)
    const resumable = !this.daily || unfinished?.day === this.daily.day ? unfinished : null;
    // what the player agreed to end goes, also when this challenge was dealt before and only waits for its first move
    for (const key of o.leave ?? []) clearSavedGame(ctx.kv, this.game.id, key);
    // "Kurze Einführung": decided before dealing (the deal writes a save at once)
    const hadSave = !!loaded || ctx.kv.has(`game/${this.game.id}`);
    // a deal number the game does not have (`dealRange`): say so and deal a random game instead
    let deal = o.deal ?? null;
    if (deal !== null && !dealInRange(this.game, deal)) {
      const r = this.game.dealRange as { min: number; max: number };
      toast(t.toast.noSuchDeal(formatDealNumber(r.min), formatDealNumber(r.max)));
      deal = null;
    }
    let resumed = false;
    const choice = resumable ? resumeChoice(this.game, { seed: resumable.session.seed, opts: resumable.session.opts, counted: resumable.session.flags.counted }, this.nextOptions()) : 'new';
    if (resumable && !o.fresh && o.deal == null && choice === 'redeal') {
      // not started yet, but the rules changed meanwhile (Settings on the start page): same number, new rules
      this.redeal(resumable.session);
    } else if (resumable && !o.fresh && o.deal == null && choice === 'resume') {
      this.session = resumable.session;
      resumed = true;
      this.syncFaces();
      this.hole = this.holeFor();
      if (resumable.outcome === 'snapshot') toast(t.toast.restoredWithoutUndo);
      this.ver++;
      this.stopSolver();
      void this.board.render(this.session.state, { animate: false });
      this.updateUi();
      this.syncChain(false);
      // a save of a board where nothing can move any more (never written normally): finish it now
      if (this.overNow()) this.onOver();
    } else {
      // another day of the "Tagesaufgabe" is begun: the old one stays played and not won, but leaving it
      // (often just overnight) never ends the win streak
      if (unfinished?.session.flags.counted && !this.daily) {
        recordAbandoned(ctx.stats, this.game.id, unfinished.session.variantKey());
        ctx.saveStats();
      }
      const opts = this.nextOptions();
      this.deal(deal ?? this.newSeed(opts), opts, false);
    }
    this.introOnStart(hadSave, resumed);
    this.lastTick = performance.now();
    this.tickTimer = window.setInterval(() => this.tick(), 1000);
  }

  /**
   * "Kurze Einführung" (docs/analyse/yukon-erfolge.md §16.3): only for a fresh deal of a game the
   * player never touched (no stats, no save), with the setting on; never on resume; in TEST_MODE
   * only with `&intro=1`. It opens once the deal has settled, while no move was made and no dialog
   * is open, and the game counts as seen from then on. A game with stats or a save is marked seen
   * silently (existing players never get one).
   */
  private introOnStart(hadSave: boolean, resumed: boolean): void {
    const ctx = this.app.ctx;
    const id = this.game.id;
    if (!t.intro.games[id]) return;
    const seen = loadIntro(ctx.kv).store.seen;
    const played = totals(ctx.stats, id).played;
    if (seenSilently({ game: id, seen, played, hasSave: hadSave })) {
      markIntroSeen(ctx.kv, id);
      return;
    }
    const show = shouldShowIntro({ game: id, enabled: ctx.settings.global.intros, seen, played, hasSave: hadSave, resumed, testMode: TEST_MODE, forced: urlFlag('intro') });
    if (!show) return;
    const v = this.ver;
    void (this.sequence ?? Promise.resolve())
      .then(() => this.noDialogOpen())
      .then(() => {
        if (v !== this.ver || this.disposed || this.session.state.moves !== 0 || this.app.dialogs.anyOpen) return;
        this.input.cancel();
        if (openIntro(this.app, this.game, this.session.variantKey(), { first: true })) markIntroSeen(ctx.kv, id);
      });
  }

  /** The finished game as an achievements event (stats are recorded first). */
  private endEvent(outcome: GameEndEvent['outcome']): GameEndEvent {
    const ss = this.session;
    const s = ss.state;
    const at = Date.now();
    let maxChain = 0;
    try {
      maxChain = lineMaxChain(this.game, ss.seed, ss.opts, ss.history.undoEntries(), s);
    } catch {
      /* a fact for an achievement only: never break the end of a game */
    }
    return {
      game: this.game.id,
      variant: ss.variantKey(),
      outcome,
      timeMs: s.timeMs,
      moves: s.moves,
      restarted: ss.flags.restarted,
      assisted: ss.flags.assisted,
      result: this.game.result ? ss.score() : null,
      maxChain,
      counters: { ...s.counters },
      day: localDay(new Date(at)),
      at,
    };
  }

  /** Evaluates the achievements of a finished game; the ids to show in its sheet ([] = none or not shown). */
  private recordAchievements(outcome: GameEndEvent['outcome']): string[] {
    let ids: string[] = [];
    try {
      ids = this.app.ctx.recordEnd(this.endEvent(outcome));
    } catch (err) {
      if (typeof console !== 'undefined') console.warn('achievements', err);
    }
    return SHOW_ACHIEVEMENTS ? ids : [];
  }

  /** The calm unlock row for a win / over sheet (null for none). */
  private strip(ids: readonly string[], where: 'win' | 'over'): HTMLElement | null {
    if (!ids.length) return null;
    return achievementStrip(ids, where, (fresh) => void this.app.openAchievements(undefined, fresh), this.board.motion === 'normal');
  }

  destroy(): void {
    if (this.disposed) return;
    this.flushSave();
    this.disposed = true;
    clearInterval(this.tickTimer);
    clearTimeout(this.hintTimer);
    clearTimeout(this.nudgeTimer);
    closeToast('hint');
    this.stopSolver();
    this.solver?.dispose();
    this.solver = null;
    this.celebration?.stop();
    this.input.dispose();
    this.resizeObs.disconnect();
    for (const c of this.cleanups) c();
    this.root.remove();
  }

  /** The board shows the faces of the running session's options (GameModule.faces). */
  private syncFaces(): void {
    this.board.setFaces(this.game.faces?.(this.session.opts) ?? null);
  }

  /** Suits in play (from the faces), for the win particles; undefined = all four. */
  private suitsInPlay(): Suit[] | undefined {
    const faces = this.game.faces?.(this.session.opts);
    if (!faces) return undefined;
    return [...new Set(faces.map((f) => suitOf(f)))].sort((a, b) => a - b);
  }

  /** Applies global settings that affect the view (left-hand mode, motion, card options). */
  applySettings(): void {
    const g = this.app.ctx.settings.global;
    this.board.tuning = { leftHanded: g.leftHanded, ...(g.largePrint ? LARGE_PRINT_TUNING : {}) };
    this.board.setLabels(rankLabels(g.cardLabels));
    this.applyMotion();
    this.root.classList.toggle('left', g.leftHanded);
    if (!g.tapToMove) return;
    this.clearSelection();
  }

  /** Motion level from the system's reduced-motion wish and Settings → Animationen. */
  private applyMotion(): void {
    const level = motionLevel();
    const changed = this.board.motion !== level;
    this.board.motion = level;
    if (changed && level !== 'normal') this.finishAnimations();
  }

  /** Re-layout after settings changed (no animation). */
  refresh(): void {
    this.applySettings();
    if (this.session) {
      void this.board.render(this.session.state, { animate: false });
      this.updateUi();
      this.syncChain(false);
    }
  }

  /** Options the next game will use (from settings). */
  private nextOptions(): object {
    const raw = this.app.ctx.gameOptions(this.game.id);
    return this.daily ? this.daily.options(raw) : this.game.normalizeOptions(raw);
  }

  /** The rules of "Partie neu starten": the same ones; a "Tagesaufgabe" takes the settings (it has no "Neues Spiel" that would). */
  private restartOptions(): object {
    return this.daily ? this.nextOptions() : this.session.opts;
  }

  /** Seed for a new random game with these options (see newSeedFor). */
  newSeed(opts: object): number {
    if (this.daily) return this.daily.seed;
    // the lists are a chunk of their own (load.ts): never pass a random game off as a hard or solvable one
    const missing = missingList(this.game, opts);
    if (missing) toast(missing === 'level' ? t.toast.noLevel : t.toast.noSolvable, 5000);
    return newSeedFor(this.game, opts, Math.random, this.recentDeals(opts));
  }

  /** The deals dealt last, when games come from a list (level, "Nur lösbare Spiele"). */
  private recentDeals(opts: object): number[] {
    return this.game.dealPool?.(opts) ? loadRecentDeals(this.app.ctx.kv, this.game.id) : [];
  }

  /* ================================================================ InputHost */

  canInteract(): boolean {
    return !this.disposed && !!this.session && !this.session.state.won && !this.finished && !this.app.dialogs.anyOpen && performance.now() >= this.restUntil;
  }
  settle(): boolean {
    const skipped = this.dealing;
    this.finishAnimations();
    this.clearHint();
    return skipped;
  }
  state(): GameState {
    return this.session.state;
  }
  version(): number {
    return this.ver;
  }
  canPickUp(pile: PileId, index: number): boolean {
    return this.game.canPickUp(this.session.state, pile, index, this.session.opts);
  }
  targets(pile: PileId, index: number): PileId[] {
    return this.session.movesFrom(pile, index).flatMap((m) => (m.t === 'move' ? [m.to] : []));
  }
  dragStarted(): void {
    this.clearSelection();
    this.clearHint();
  }
  /** Invalid drop / released tap: spring back home (--t-l, --ease-spring), no toast. */
  returnCards(): void {
    void this.board.render(this.session.state, { duration: (d) => (d < 4 ? T.s : MOTION.returnMs), easing: EASE.spring, land: false });
  }
  drop(from: PileId, index: number, to: PileId): boolean {
    return this.play({ t: 'move', from, index, to }, 'drop');
  }
  tapNothing(): void {
    this.clearSelection();
  }

  tap(pile: PileId, index: number): void {
    const s = this.session.state;
    const kind = this.board.layout?.piles.get(pile)?.spec.kind;
    if (kind === 'stock') {
      this.clearSelection();
      const m = this.session.tapAction(pile, index);
      if (m) this.play(m, 'tap');
      else {
        // the game may know why (Spider: no deal while a column is empty)
        const stock = s.piles[pile] ?? [];
        const why = this.game.whyNot && !s.won ? this.game.whyNot(s, pile, stock.length - 1, null, this.session.opts) : null;
        if (why?.code === 'dealBlocked') {
          toast(refusalText(why));
          const top = stock[stock.length - 1];
          if (top !== undefined) this.board.shake(top, { faceDown: true });
          return;
        }
        // any other reason (TriPeaks/Golf: "Der Stapel ist leer."): its toast, no shake
        if (why) {
          toast(refusalText(why));
          return;
        }
        // every talon pile counts (Pyramide has two: the open card and the waste; review R2)
        if (stock.length === 0 && this.pilesOfKind('waste').some((w) => (s.piles[w] ?? []).length > 0)) toast(t.hint.noPasses);
      }
      return;
    }
    // quick games decide every tap themselves, in both "Antippen" settings
    if (this.game.ownTap) {
      this.ownTap(pile, index);
      return;
    }
    if (!this.app.ctx.settings.global.tapToMove) {
      this.tapSelect(pile, index);
      return;
    }
    if (index < 0) return;
    // a tap never takes a card back from a foundation, except the hint just shown (Klondike: a card
    // back onto a column): the glow and the tap agree
    if (kind === 'foundation') {
      const hm = this.hintedMove(pile, index);
      if (hm) this.play(hm, 'tap');
      return;
    }
    if (!this.canPickUp(pile, index)) {
      // a face-up column card that is not part of a movable run: say "no" instead of nothing
      const c = (s.piles[pile] ?? [])[index];
      if (kind === 'tableau' && c !== undefined && s.faceUp[c] === 1) this.refuse(pile, index, null, true);
      return;
    }
    // A tap on the run of the hint just shown plays that hint: the glow and the tap agree.
    // Otherwise a game with its own tap rules (`tapAction`) decides alone: null means "no
    // sensible move" (e.g. a whole column never moves into another empty column).
    const m = this.hintedMove(pile, index) ?? (this.game.tapAction ? this.session.tapAction(pile, index) : this.bestMoveFrom(pile, index));
    // Only a strip of a covered card shows (3 mm on a phone, Yukon): a tap that just missed the hinted
    // card, on a neighbour with no move of its own, means the hint.
    const near = m ?? this.hintedMove(pile, index + 1) ?? this.hintedMove(pile, index - 1);
    if (!near || !this.play(near, 'tap')) this.refuse(pile, index, null, true);
  }

  /** The shown hint, if it moves exactly pile[index…] and is still legal. */
  private hintedMove(pile: PileId, index: number): Move | null {
    const m = this.shownHint?.ver === this.ver ? this.shownHint.m : null;
    if (!m || m.t !== 'move' || m.from !== pile || m.index !== index) return null;
    return this.session.isLegal(m) ? m : null;
  }

  /**
   * Tap of a game with `ownTap` (TriPeaks, Golf, Pyramide), the same in both "Antippen" settings:
   * see `ownTapDecision` (tap-flow.ts) for the order. The stock was handled before.
   */
  private ownTap(pile: PileId, index: number): void {
    const d = ownTapDecision({
      game: this.game,
      s: this.session.state,
      o: this.session.opts,
      selection: this.selection,
      pile,
      index,
      kind: this.board.layout?.piles.get(pile)?.spec.kind,
      hint: this.shownHint?.ver === this.ver ? this.shownHint.m : null,
    });
    if (d.clear) this.clearSelection();
    if (d.do === 'play') {
      if (!this.play(d.move, 'tap') && !d.hinted) this.refuse(pile, index, null, true);
    } else if (d.do === 'select') this.select(pile, index, d.targets);
    else if (d.do === 'refuse') this.refuse(pile, index, null, true);
  }

  /** Cards of a lifted run beyond the game's limit (`whyNot` capacity), marked while dragging. */
  excess(pile: PileId, index: number): number {
    if (!this.game.whyNot || !this.session || this.session.state.won) return 0;
    const why = this.game.whyNot(this.session.state, pile, index, null, this.session.opts);
    if (why?.code !== 'capacity') return 0;
    return Math.max(0, (this.session.state.piles[pile] ?? []).length - index - why.max);
  }

  /**
   * A press on a face-up column card that cannot move became a drag (board-input, at the drag
   * threshold): when the game knows why (Spider: a run of mixed suits; FreeCell: not one run), shake and say so now
   * instead of after the release. Quick games (`ownTap`) keep their tap flow.
   */
  dragRefused(pile: PileId, index: number): boolean {
    // with a selection ("Antippen: auswählen"), a press elsewhere is the tap on its target
    if (this.selection) return false;
    if (this.game.ownTap || !this.game.whyNot || !this.session || this.session.state.won) return false;
    const s = this.session.state;
    const c = (s.piles[pile] ?? [])[index];
    if (this.board.layout?.piles.get(pile)?.spec.kind !== 'tableau' || c === undefined || s.faceUp[c] !== 1) return false;
    const why = this.game.whyNot(s, pile, index, null, this.session.opts);
    if (!why) return false;
    this.clearSelection();
    this.clearHint();
    this.shakeRun(pile, index);
    toast(refusalText(why));
    return true;
  }

  /** A drop away from its pile played nothing (board-input, after the "nope"): tell why, if the game knows. */
  refused(from: PileId, index: number, to: PileId | null): void {
    this.refuse(from, index, to, false);
  }

  /**
   * A refused tap (`shakeAlways`) or drop: shake the run's bottom card, and show the game's
   * reason (`whyNot`: too many cards for the free cells, a run of mixed suits, not one run …) as a toast.
   */
  private refuse(pile: PileId, index: number, to: PileId | null, shakeAlways: boolean): void {
    const why = this.game.whyNot && this.session && !this.session.state.won ? this.game.whyNot(this.session.state, pile, index, to, this.session.opts) : null;
    if (why || shakeAlways) this.shakeRun(pile, index);
    if (why) toast(refusalText(why));
  }

  private bestMoveFrom(pile: PileId, index: number): Move | null {
    const moves = this.session.movesFrom(pile, index);
    if (!moves.length) return null;
    const score = this.game.hintScore;
    if (!score) return moves[0] ?? null;
    return moves.map((m, i) => ({ m, v: score(this.session.state, m, this.session.opts), i })).sort((a, b) => b.v - a.v || a.i - b.i)[0]?.m ?? null;
  }

  /** Tap-select-tap mode. */
  private tapSelect(pile: PileId, index: number): void {
    const sel = this.selection;
    if (sel) {
      if (sel.pile === pile && (index === sel.index || index < 0)) {
        this.clearSelection();
        return;
      }
      if (pile !== sel.pile && this.game.canDrop(this.session.state, sel.pile, sel.index, pile, this.session.opts)) {
        this.clearSelection();
        this.play({ t: 'move', from: sel.pile, index: sel.index, to: pile }, 'tap');
        return;
      }
      this.clearSelection();
    }
    if (index < 0) return;
    if (!this.canPickUp(pile, index)) {
      // as in tap-to-move: a face-up column card that is not part of a movable run says "no"
      const s = this.session.state;
      const c = (s.piles[pile] ?? [])[index];
      if (this.board.layout?.piles.get(pile)?.spec.kind === 'tableau' && c !== undefined && s.faceUp[c] === 1) this.refuse(pile, index, null, true);
      return;
    }
    const targets = this.targets(pile, index);
    if (!targets.length) {
      this.refuse(pile, index, null, true);
      return;
    }
    this.select(pile, index, targets);
  }

  /** Marks pile[index…] as selected and the `targets` (their top cards, or their empty slots) as targets. */
  private select(pile: PileId, index: number, targets: readonly PileId[]): void {
    this.selection = { pile, index };
    const cards = (this.session.state.piles[pile] ?? []).slice(index);
    this.board.mark('selected', cards);
    for (const id of targets) {
      const p = this.session.state.piles[id] ?? [];
      const top = p[p.length - 1];
      if (top === undefined) this.board.mark('target', [], [id]);
      else this.board.mark('target', [top]);
    }
  }

  private clearSelection(): void {
    if (!this.selection) return;
    this.selection = null;
    this.board.clearMarks('selected', 'target');
  }

  private shakeRun(pile: PileId, index: number): void {
    const c = (this.session.state.piles[pile] ?? [])[index];
    if (c !== undefined) this.board.shake(c);
  }

  /* ================================================================ actions */

  /** Plays a move (+ autoplay). Returns false if it was not legal. */
  play(m: Move, via: Via = 'tap'): boolean {
    if (!this.session || this.session.state.won || this.finished) return false;
    this.interruptForMove();
    const scoreBefore = this.game.result === 'points' ? this.session.score() : null;
    const card = m.t === 'move' ? (this.session.state.piles[m.from] ?? [])[m.index] : undefined;
    // a removal (Pyramide → "Abgeräumt") scores where the cards were, a chain link on the waste
    const L0 = this.board.layout;
    const from = m.t === 'move' && card !== undefined && L0?.piles.get(m.to)?.spec.kind === 'foundation' ? L0.cards[card] : undefined;
    const popAt = from ? { x: from.x, y: from.y } : undefined;
    const res = this.session.play(m, this.app.ctx.settings.global.autoPlay);
    if (!res) return false;
    const ctx = this.app.ctx;
    if (res.startedNow) {
      recordStarted(ctx.stats, this.game.id, this.session.variantKey());
      ctx.saveStats();
      if (this.daily) ctx.daily.markBegun(this.daily.day, this.daily.level);
      ctx.requestPersistence();
    }
    this.changed(res.entry, 'play', via);
    if (scoreBefore !== null && card !== undefined) this.popScore(card, (this.session.score() ?? 0) - scoreBefore, popAt);
    if (res.wonNow) this.onWin();
    else if (this.overNow()) this.onOver();
    return true;
  }

  /**
   * Points games: "+n" rises from where `card` landed (the waste), or from `at` (where a removed
   * card lay: Pyramide, review P5), once its flight is over.
   */
  private popScore(card: CardId, delta: number, at?: { x: number; y: number }): void {
    if (delta <= 0 || this.board.motion !== 'normal') return;
    const v = this.ver;
    const L0 = this.board.layout;
    void (this.sequence ?? Promise.resolve()).then(() => {
      if (v !== this.ver || this.disposed) return;
      const L = this.board.layout;
      // a resize in between: the old position means nothing on the new layout
      const same = !!L && !!L0 && L.width === L0.width && L.height === L0.height && L.cw === L0.cw;
      const p = at && same ? at : L?.cards[card];
      if (p) this.chainPill.scorePop(L, p.x, p.y, delta, this.board.motion);
    });
  }

  /** The game is over now (`GameModule.isOver`: not won, no move can ever be made again). */
  private overNow(): boolean {
    const s = this.session?.state;
    return !!s && !s.won && !this.finished && !!this.game.isOver?.(s, this.session.opts);
  }

  /** Chain pill (layout `chainAt`): the game's chain length; `pop` when a move just played. */
  private syncChain(pop: boolean): void {
    if (!this.session) return;
    const n = this.game.chain?.(this.session.state, this.session.opts) ?? 0;
    this.chainPill.sync(this.board.layout, n, this.board.motion, pop);
  }

  undo(): void {
    if (!this.session.canUndo || this.finished) return;
    this.input.cancel();
    this.interruptForMove(false); // a run taken back never sounds "complete"
    const e = this.session.undo();
    if (e) this.changed(e, 'undo');
  }

  redo(): void {
    if (!this.session.canRedo || this.finished) return;
    this.input.cancel();
    this.interruptForMove();
    const e = this.session.redo();
    if (e) {
      this.changed(e, 'redo', 'redo');
      if (this.session.state.won) this.onWin();
      else if (this.overNow()) this.onOver();
    }
  }

  hint(): void {
    if (!this.session || this.session.state.won || this.finished) return;
    this.input.cancel();
    this.finishAnimations();
    this.clearSelection();
    this.clearHint();
    // the answer to the last hint goes with it (a new one may come without a message)
    closeToast('hint');
    if (this.backSearch) this.stopSolver();
    if (this.game.solve) {
      void this.solverHint();
      return;
    }
    this.heuristicHint();
  }

  /** Hint without a solver (or when it found nothing in time): the game's heuristics. */
  private heuristicHint(): void {
    const m = this.session.hint();
    if (!m) {
      // the player asked: a longer, still bounded check may prove that nothing helps any more
      if (this.session.isStuck(true)) {
        this.stuckShownAt = this.ver;
        void this.openStuck();
      } else {
        const takeBack = this.session.canUndo ? { label: t.hint.undoMove, primary: true, onClick: () => this.undo() } : undefined;
        // no proof either way, but nothing new comes from the stock: offer the way back
        if (this.nothingLeftToDraw()) hintToast(t.hint.noWayForward, takeBack);
        // a way-back game without any stock (Yukon): the search only gave up, so the plain message
        else hintToast(t.hint.none, this.game.wayBack && !this.pileOfKind('stock') ? takeBack : undefined);
      }
      return;
    }
    this.showHint(m);
  }

  /** The board has a stock, and it and every waste pile are empty: only the visible cards are left. */
  private nothingLeftToDraw(): boolean {
    const s = this.session.state;
    const stock = this.pileOfKind('stock');
    return !!stock && !(s.piles[stock] ?? []).length && this.pilesOfKind('waste').every((w) => !(s.piles[w] ?? []).length);
  }

  /**
   * Solver hint (docs/analyse/freecell.md §9.2): the adopted plan if the board is still on
   * it, else the way the player was sent back for (`goalHint`), else a cached result for this
   * board, else a search in the worker (busy state after 150 ms). A proof of "unsolvable" is only
   * told here, when the player asks.
   */
  private async solverHint(): Promise<void> {
    const planned = this.session.planHint() ?? this.session.goalHint();
    if (planned) {
      this.showHint(planned);
      return;
    }
    if (this.hintWaiting) return; // a second tap waits for the same search
    const v = this.ver;
    const key = this.solveKey();
    let result = this.cachedSolve(key, HINT_BUDGET);
    if (!result) {
      this.hintWaiting = true;
      clearTimeout(this.hintBusyTimer);
      this.hintBusyTimer = window.setTimeout(() => this.setHintBusy(true), HINT_BUSY_DELAY);
      try {
        result = await this.runSolve(key, HINT_BUDGET);
      } finally {
        this.hintWaiting = false;
        clearTimeout(this.hintBusyTimer);
        this.setHintBusy(false);
      }
    }
    if (v !== this.ver || this.disposed || !this.session || this.session.state.won) return;
    if (result.status === 'solved') {
      const m = this.session.adoptPlan(result.moves);
      if (m) {
        this.showHint(m);
        return;
      }
    } else if (result.status === 'unsolvable') {
      if (this.dealUnsolvable()) hintToast(t.hint.unsolvableDeal);
      else if (!this.session.canUndo) hintToast(t.hint.unsolvable);
      else hintToast(t.hint.unsolvable, { label: t.hint.backToSolvable, primary: true, keep: true, id: 'hint-back', onClick: (b) => void this.backToSolvable(b) });
      return;
    }
    this.heuristicHint();
  }

  /**
   * Is the deal itself lost (not just the moves made since)? At move 0, a deal the game knows
   * (`knownUnsolvable`), or one whose start board a solve already proved unsolvable: then
   * "nimm Züge zurück" would be wrong advice.
   */
  private dealUnsolvable(): boolean {
    const ss = this.session;
    if (ss.state.moves === 0 || this.game.knownUnsolvable?.(ss.seed, ss.opts)) return true;
    const start = ss.variantKey() + '|' + GameSession.deal(this.game, ss.seed, ss.opts).boardKey();
    return this.solveCache.peek(start)?.result.status === 'unsolvable';
  }

  /** Cache key of the current board (options are part of it: pile ids, variant). */
  private solveKey(): string {
    return this.boardSolveKey(this.session.state);
  }

  /** Cache key of any board of this session (an earlier one: "Zurück bis lösbar"). */
  private boardSolveKey(s: GameState): string {
    return this.session.variantKey() + '|' + planKey(s);
  }

  /**
   * "Zurück bis lösbar" (freecell.md §20): the hint proved this board lost, the deal is not. Walks
   * the undo history back, newest board first, and solves each earlier board in the worker
   * (`BACK_BUDGET` each, cached; `backMaxMs` in all) until one can still be won; then takes
   * the moves back as ordinary undo steps (so "Vor" replays them) and shows that board's hint.
   * The button stays busy meanwhile. A board change, a new hint, a sheet or leaving the game
   * ends the search, and nothing is taken back late.
   */
  private async backToSolvable(btn: HTMLButtonElement): Promise<void> {
    if (!this.session || this.finished || this.session.state.won || !this.game.solve) return;
    if (this.backSearch) this.stopSolver();
    const job = {};
    this.backSearch = job;
    const v = this.ver;
    btn.disabled = true;
    btn.classList.add('busy');
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = t.hint.backSearching;
    const alive = (): boolean => this.backSearch === job && this.ver === v && !this.disposed && btn.isConnected;
    const entries = this.session.history.undoEntries();
    const sim = cloneState(this.session.state);
    const end = performance.now() + this.backMaxMs;
    let back = 0;
    let startLost = false;
    try {
      for (let k = 1; k <= entries.length; k++) {
        undoEntry(sim, entries[entries.length - k] as HistoryEntry);
        const left = end - performance.now();
        if (left <= 0) break;
        const key = this.boardSolveKey(sim);
        const r = this.cachedSolve(key, BACK_BUDGET) ?? (await this.solveBoard(key, sim, { maxNodes: BACK_BUDGET.maxNodes, maxMs: Math.min(BACK_BUDGET.maxMs ?? left, left) }));
        if (!alive()) {
          // ended by something that left the busy toast up (it has no time-out any more)
          if (btn.isConnected) closeToast('hint');
          return;
        }
        if (r.status === 'solved') {
          back = k;
          break;
        }
        if (k === entries.length && r.status === 'unsolvable') startLost = true;
      }
    } finally {
      if (this.backSearch === job) this.backSearch = null;
    }
    // still ours here: every cancel returned above, right after its await
    if (!back) {
      hintToast(startLost ? t.hint.unsolvableDeal : t.hint.backNotFound);
      return;
    }
    this.input.cancel();
    this.interruptForMove(false);
    const before = this.session.state.moves;
    const taken = this.session.undoMany(back);
    const last = taken[taken.length - 1];
    if (!last) return;
    this.changed(last, 'undo');
    hintToast(t.hint.backDone(this.movesBack(before, taken)));
    // then that board's hint (its plan is cached), once the cards are back
    const now = this.ver;
    void (this.sequence ?? Promise.resolve()).then(() => {
      if (now !== this.ver || this.disposed || !this.session || this.session.state.won) return;
      this.clearHint();
      void this.solverHint();
    });
  }

  /**
   * How many moves were taken back, as the "Züge" counter shows it: one undo step may hold several
   * (automatic moves to the foundations count too).
   */
  private movesBack(before: number, taken: readonly HistoryEntry[]): number {
    return Math.max(before - this.session.state.moves, taken.length);
  }

  /** Solves an arbitrary board of this session in the worker and caches the answer (not the running search). */
  private async solveBoard(key: string, s: GameState, budget: SolveBudget): Promise<SolveResult> {
    this.solver ??= createSolverClient();
    const r = await this.solver.solve(this.game, this.session.opts, s, budget);
    // a cancelled request (unknown, 0 nodes) is not worth remembering; an unknown only for the nodes it really had
    if (r.status !== 'unknown') this.solveCache.set(key, { result: r, budget: budget.maxNodes });
    else if (r.nodes > 0) this.solveCache.set(key, { result: r, budget: r.nodes });
    return r;
  }

  /** A cached result that answers a request with `budget` (an `unknown` only if it had at least that budget). */
  private cachedSolve(key: string, budget: SolveBudget): SolveResult | null {
    const c = this.solveCache.get(key);
    if (!c) return null;
    return c.result.status !== 'unknown' || c.budget >= budget.maxNodes ? c.result : null;
  }

  /**
   * Solves the current board with `budget` (or joins a running search for the same board;
   * a smaller running search is awaited first and only escalated if it found nothing).
   * The result is cached. Resolves `unknown` when cancelled.
   */
  private async runSolve(key: string, budget: SolveBudget): Promise<SolveResult> {
    const job = this.solveJob;
    if (job && job.key === key) {
      const r = await job.promise;
      if (r.status !== 'unknown' || job.budget.maxNodes >= budget.maxNodes) return r;
      if (key !== this.solveKey()) return r; // the board changed meanwhile (cancelled)
    } else if (job) this.stopSolver();
    this.solver ??= createSolverClient();
    const promise = this.solver.solve(this.game, this.session.opts, this.session.state, budget);
    const mine: SolveJob = { key, budget, promise };
    this.solveJob = mine;
    const r = await promise;
    if (this.solveJob === mine) {
      this.solveJob = null;
      // a cancelled search (unknown with 0 nodes) is not worth remembering
      if (r.status !== 'unknown' || r.nodes > 0) this.solveCache.set(key, { result: r, budget: budget.maxNodes });
    }
    return r;
  }

  /** Board changed / screen left: stop the search; its result is dropped (version check). */
  private stopSolver(): void {
    clearTimeout(this.presolveTimer);
    this.presolveTimer = 0;
    const back = this.backSearch;
    this.backSearch = null;
    if (!this.solveJob && !back) return;
    this.solveJob = null;
    this.solver?.cancel();
  }

  private setHintBusy(busy: boolean): void {
    const b = this.btn.hint;
    if (b.classList.contains('busy') === busy) return;
    b.classList.toggle('busy', busy);
    if (busy) b.setAttribute('aria-busy', 'true');
    else b.removeAttribute('aria-busy');
    b.setAttribute('aria-label', busy ? t.bar.hintBusy : t.bar.hintLabel);
  }

  /**
   * Background solve 500 ms after the board settled (no drag, no animation, page visible),
   * so most hints are instant. Cached only, never shown unasked.
   */
  private schedulePresolve(): void {
    if (!this.game.solve || this.disposed) return;
    clearTimeout(this.presolveTimer);
    const v = this.ver;
    this.presolveTimer = window.setTimeout(() => {
      this.presolveTimer = 0;
      if (v !== this.ver || this.disposed || !this.session || this.session.state.won) return;
      if (!this.isIdle() || document.hidden || this.app.dialogs.anyOpen) {
        this.schedulePresolve();
        return;
      }
      const key = this.solveKey();
      if (this.solveJob || this.cachedSolve(key, PRESOLVE_BUDGET) || this.session.planHint()) return;
      void this.runSolve(key, PRESOLVE_BUDGET);
    }, PRESOLVE_DELAY);
  }

  /**
   * Shows a hint move: outlines around what moves and where it goes (BoardView.showHint), or the
   * outlined stock with the draw/recycle toast (`keepToast`: the message that is up stays, e.g.
   * "3 Züge zurückgenommen. …").
   */
  private showHint(m: Move, keepToast = false): void {
    // a hint the player sees is help ("Ohne Netz"); the silent pre-solve never comes here
    this.session.flags.assisted = true;
    const s = this.session.state;
    const stockId = this.pileOfKind('stock');
    const cards: CardId[] = [];
    const piles: PileId[] = [];
    let view: HintView | null = null;
    if (m.t === 'draw' || m.t === 'recycle') {
      const stock = stockId ? (s.piles[stockId] ?? []) : [];
      const top = stock[stock.length - 1];
      if (top !== undefined) cards.push(top);
      else if (stockId) piles.push(stockId);
      if (!keepToast) hintToast(m.t === 'draw' ? t.hint.draw : t.hint.recycle);
    } else if (m.t === 'dealRow') {
      const stock = stockId ? (s.piles[stockId] ?? []) : [];
      const top = stock[stock.length - 1];
      if (top !== undefined) cards.push(top);
      else if (stockId) piles.push(stockId);
      hintToast(t.hint.dealRow);
    } else if (m.t === 'move') {
      this.shownHint = { m, ver: this.ver };
      const run = (s.piles[m.from] ?? []).slice(m.index);
      cards.push(...run);
      const dst = s.piles[m.to] ?? [];
      const top = dst[dst.length - 1];
      // a discard pile (Pyramide "Abgeräumt": a King goes alone) is no partner: its top card is never lit
      const discard = this.board.layout?.piles.get(m.to)?.spec.spent === true;
      if (!discard && top !== undefined) cards.push(top);
      else if (!discard) piles.push(m.to);
      // a card taken off together with its partner (Pyramide): the two are lit alike
      const pair = this.game.ownTap === true && top !== undefined && this.board.layout?.piles.get(m.to)?.spec.land !== 'chain';
      view = { cards: run, to: m.to, end: discard ? 'leave' : pair ? 'pair' : 'stay' };
      // Spider: a fill of an empty column while the deal is blocked looks odd without a reason;
      // not when the plan only passes through the empty column (a swap before the deal, a reveal)
      if (top === undefined && stockId && this.game.whyNot) {
        const stock = s.piles[stockId] ?? [];
        const ahead = this.session.planAhead();
        const passes = ahead.slice(1).some((x) => x.t === 'move' && x.from === m.to && x.index === 0);
        const fills = ahead.length <= 1 || (!passes && ahead.some((x) => x.t === 'dealRow'));
        if (fills && this.game.whyNot(s, stockId, stock.length - 1, null, this.session.opts)?.code === 'dealBlocked') hintToast(t.hint.fillFirst);
      }
    }
    this.board.mark('hint', cards, piles);
    this.board.showHint(view ?? { cards, ...(piles[0] === undefined ? {} : { slot: piles[0] }) }, s);
    this.hintTimer = window.setTimeout(() => this.clearHint(), MOTION.hintOutline);
  }

  private clearHint(): void {
    clearTimeout(this.hintTimer);
    this.board.clearMarks('hint');
    this.board.clearHint();
  }

  autoComplete(): void {
    if (!this.session || !this.session.canAutoComplete()) return;
    this.input.cancel();
    this.finishAnimations();
    const res = this.session.autoComplete();
    if (!res) return;
    this.changed(res.entry, 'auto');
    if (res.wonNow) this.onWin();
  }

  private pileOfKind(kind: string): PileId | null {
    const L = this.board.layout;
    if (!L) return null;
    for (const [id, g] of L.piles) if (g.spec.kind === kind) return id;
    return null;
  }

  private pilesOfKind(kind: string): PileId[] {
    const L = this.board.layout;
    return L ? [...L.piles].filter(([, g]) => g.spec.kind === kind).map(([id]) => id) : [];
  }

  /* ================================================================ state change → view */

  private changed(entry: HistoryEntry, kind: 'play' | 'undo' | 'redo' | 'auto', via: Via = 'tap'): void {
    this.ver++;
    this.shownHint = null;
    this.stopSolver();
    this.clearSelection();
    this.clearHint();
    // "Zieh eine Karte" is wrong once the board changed (the draw it asked for, an undo …)
    closeToast('hint');
    this.updateUi();
    this.scheduleSave();
    // undo: reverse travel at --t-s, no spring, no landing effects; a flip back starts at once
    const anim =
      kind === 'undo'
        ? this.board.render(this.session.state, { duration: MOTION.undoMs, easing: EASE.out, flipAt: 0, land: false, context: 'undo' })
        : this.animateEntry(entry, kind === 'auto', via);
    const v = this.ver;
    this.sequence = anim.then(() => {
      if (v === this.ver) this.sequence = null;
    });
    // the chain pill follows the card: it pops when the link has landed
    if (this.game.chain) {
      if (kind === 'undo') this.syncChain(false);
      else void anim.then(() => v === this.ver && !this.disposed && this.syncChain(true));
    }
    // games with an exact end (`isOver`) never show the heuristic "stuck" sheet
    if (kind === 'play' && !this.game.isOver) {
      void anim.then(() => {
        if (v === this.ver && !this.disposed && !this.session.state.won && this.stuckShownAt !== v && this.session.isStuck()) {
          this.stuckShownAt = v;
          void this.openStuck();
        }
      });
    }
  }

  /**
   * Animates the steps of an entry one after another: the player move (tap: travel by
   * distance, drop: --t-m), then the autoplay moves it triggered (110 ms apart, from the
   * fifth on 70 ms). Auto-complete: one card every 70 ms (lowest rank first, as the engine
   * plans it), 220 ms each. A dealt row (`dealRow`, Spider) flies column by column with one
   * riffle; a forced follow-up (`Step.follow`, a finished run) waits until the cards before it
   * have landed, pauses, then collects (RenderOptions.collect).
   */
  private animateEntry(entry: HistoryEntry, auto: boolean, via: Via): Promise<void> {
    const token = ++this.animToken;
    const context: FxContext = auto ? 'auto' : 'player';
    // the chain length after the move: the pitch of a chain landing (PileSpec.land 'chain')
    const chain = this.game.chain?.(this.session.state, this.session.opts);
    const first: RenderOptions = auto
      ? { duration: MOTION.autoTravel, context }
      : { duration: via === 'drop' ? MOTION.dropMs : tapTravelMs, context, ...(chain !== undefined ? { chain } : {}), ...this.pairDelay(entry.steps[0]) };
    const steps = entry.steps;
    const deals = steps.filter((st) => st.move.t === 'dealRow');
    const collect = steps.flatMap((st) => (st.follow ? collectTarget(st) : []));
    if (this.board.motion !== 'normal') {
      // reduced / off: one plain render; the riffle and the suit-complete sound still play
      if (!deals.length) return this.board.render(this.session.state, collect.length ? { ...first, collect } : first);
      feedback('deal', { context: 'deal', count: deals.reduce((n, st) => n + movedCards(st).length, 0) });
      const top = collect.length ? this.session.state.piles[collect[collect.length - 1] as PileId]?.at(-1) : undefined;
      if (top !== undefined) feedback('suitComplete', { card: this.board.faceOf(top), context: 'player' });
      return this.board.render(this.session.state, { ...first, context: 'deal' });
    }
    if (steps.length <= 1 && !deals.length) return this.board.render(this.session.state, first);
    const sim = cloneState(this.session.state);
    undoEntry(sim, entry);
    this.pendingCollect = collect.slice();
    const run = async (): Promise<void> => {
      const flights: Promise<void>[] = [];
      for (let i = 0; i < steps.length; i++) {
        if (token !== this.animToken || this.disposed) return;
        const step = steps[i] as Step;
        if (step.follow) {
          // a finished run leaves once everything before it has landed, after a short pause
          await Promise.all(flights);
          if (token !== this.animToken || this.disposed) return;
          await wait(MOTION.collectPause);
          if (token !== this.animToken || this.disposed) return;
        }
        applyEffects(sim, step.effects);
        const last = i === steps.length - 1;
        let o: RenderOptions;
        if (step.move.t === 'dealRow') {
          const order = new Map(movedCards(step).map((c, k) => [c, k]));
          o = { duration: MOTION.dealTravel, delay: (c) => (order.get(c) ?? 0) * MOTION.dealRowStagger, flipOnArrival: true, land: false, context: 'deal' };
          feedback('deal', { context: 'deal', count: order.size });
        } else if (step.follow) {
          o = { collect: collectTarget(step), context: 'player' };
          this.pendingCollect = this.pendingCollect.filter((f) => !o.collect?.includes(f));
        }
        // the autoplay moves after a player move sound, but do not vibrate ('auto')
        else o = i === 0 ? first : { duration: auto ? MOTION.autoTravel : 170, context: 'auto' };
        flights.push(this.board.render(last ? this.session.state : sim, o));
        // a long autoplay cascade (FreeCell endgames) speeds up to the auto-complete pace after 4 cards
        if (!last && !(steps[i + 1] as Step).follow) await wait(auto || i > 4 ? MOTION.autoStagger : i === 0 ? 150 : 110);
      }
      await Promise.all(flights);
    };
    return run();
  }

  /**
   * A pair (quick games: two cards from two piles to one, Pyramide): the second card starts
   * `MOTION.pairStagger` ms after the first. Other games and moves: nothing.
   */
  private pairDelay(step: Step | undefined): Pick<RenderOptions, 'delay'> {
    if (!this.game.ownTap || !step) return {};
    const mv = step.effects.filter((e) => e.t === 'move');
    const head = mv[0];
    if (!head || mv.length < 2 || mv.slice(1).some((e) => e.to !== head.to || e.from === head.from)) return {};
    const later = new Map<CardId, number>();
    mv.forEach((e, k) => {
      for (const c of e.cards) later.set(c, k * MOTION.pairStagger);
    });
    return { delay: (c) => later.get(c) ?? 0 };
  }

  /**
   * Before a move, undo or redo: cards that are still flying are NOT snapped to their end
   * (that made them jump); the render of the new state retargets them from where they are
   * drawn right now. Only a running step chain is stopped (its later steps are part of the
   * new render anyway). The deal and the win celebration still end at once.
   */
  private interruptForMove(keepCollect = true): void {
    if (!keepCollect) this.pendingCollect = [];
    if (this.dealing || this.celebration) {
      this.finishAnimations();
      return;
    }
    if (!this.sequence) return;
    this.animToken++;
    this.sequence = null;
    // a finished run still waiting for its collect flies now (the new render retargets the rest)
    const collect = this.takePendingCollect();
    if (collect.length) void this.board.render(this.session.state, { collect, context: 'player', keepHeld: true });
  }

  private takePendingCollect(): PileId[] {
    const out = this.pendingCollect;
    this.pendingCollect = [];
    return out;
  }

  /** Ends any running animation sequence immediately (the state is already final). */
  private finishAnimations(): void {
    if (!this.sequence && !this.board.animating && !this.dealing && !this.celebration) return;
    this.animToken++;
    this.sequence = null;
    this.dealing = false;
    if (this.celebration) {
      this.celebration.stop();
      this.celebration = null;
      clearCelebration(this.board);
    }
    // lifted cards stay where the finger left them: the move about to be played flies them.
    // A finished run whose collect had not started yet still flies off, with its sound.
    const collect = this.takePendingCollect();
    if (!this.session) return;
    void this.board.render(this.session.state, collect.length && !this.session.state.won ? { collect, context: 'player', keepHeld: true } : { animate: false, keepHeld: true });
  }

  /**
   * A deal number or variant tag must stay readable: when it does not fit (narrow phone, large text, a long
   * game with points), the HUD climbs its fit ladder (`hudFitRungs`): closer gaps (`.hud.tight`),
   * then, where it shows points, no move counter (`.hud.lean`), then no word "Zeit" (`.hud.clock`),
   * then no words at all (`.hud.bare`); hidden parts stay for screen readers. Only then the tag is shortened
   * with "…"; of three parts it is the middle one, the rules ("3 Karten · 1 D… · Schwer", `.hud.short`;
   * no room for that either: "3 Karten · Schwer", `.hud.shorter`): number and level stay readable. Measured when the tag, the size or the length of a counter changes.
   */
  private fitHud(): void {
    this.fitTag();
    // the rail decides on the HUD as the ladder left it
    this.fitRail();
  }

  private fitTag(): void {
    const hud = this.hud.tag.parentElement;
    if (!hud || !hud.isConnected) return;
    const tag = this.hud.tag;
    // to the fraction of a pixel: that much is enough for the browser to draw "…"
    const cut = (): boolean => {
      const { width, right } = tag.getBoundingClientRect();
      const { paddingRight, borderRightWidth } = getComputedStyle(tag);
      // no width: a low landscape rail with large text shows no tag at all (app.css)
      return width > 0 && (tag.lastElementChild?.getBoundingClientRect().right ?? 0) > right - parseFloat(paddingRight) - parseFloat(borderRightWidth) + 0.05;
    };
    hud.classList.remove('tight', 'lean', 'clock', 'bare', 'short', 'shorter');
    // games played for points (quick games, Spider with "Punkte"): the moves go before the
    // words "Zeit" and "Punkte" do (review D5)
    for (const step of hudFitRungs(!!this.game.result || !this.hud.scoreWrap.hidden)) {
      if (!cut()) break;
      hud.classList.add(step);
    }
    if (tag.childElementCount > 3 && getComputedStyle(hud).flexDirection === 'row') for (const step of ['short', 'shorter']) if (cut()) hud.classList.add(step);
  }

  /**
   * Landscape side rail: the home chevron is its first row, but the five buttons come first. A rail
   * too short for both (a window between 320 and ~360 px tall, a tag of three lines) drops the
   * home row (`.hud.nohome`); the menu ("Alle Spiele") and the Back gesture still lead home.
   */
  private fitRail(): void {
    const hud = this.hud.tag.parentElement;
    const bar = this.btn.menu.parentElement;
    if (!hud || !bar || !hud.isConnected) return;
    hud.classList.remove('nohome');
    if (getComputedStyle(hud).flexDirection !== 'column') return;
    if (bar.scrollHeight > bar.clientHeight + 0.5) hud.classList.add('nohome');
  }

  /** Text lengths of the HUD counters: a new digit may need a new fit. */
  private hudLengths = '';
  private fitHudIfGrown(): void {
    const h = this.hud;
    const key = `${h.time.textContent?.length}|${h.moves.textContent?.length}|${h.scoreWrap.hidden ? '-' : h.score.textContent?.length}`;
    if (key === this.hudLengths) return;
    this.hudLengths = key;
    this.fitHud();
  }

  /** Board size changed (rotation, split screen): settle everything on the new layout. */
  private onResize(size: { width: number; height: number } | null): void {
    if (!this.session || this.disposed) return;
    this.fitHud();
    const L = this.board.layout;
    // the observer also reports the first size: not a change, so the deal keeps running
    if (size && L && Math.abs(size.width - L.width) < 0.5 && Math.abs(size.height - L.height) < 0.5) return;
    this.input.cancel();
    this.animToken++;
    this.sequence = null;
    this.dealing = false;
    this.pendingCollect = []; // the jump below puts the run on its foundation
    if (this.celebration) {
      // the rosette was laid out for the old size
      this.celebration.stop();
      this.celebration = null;
      clearCelebration(this.board);
    }
    void this.board.render(this.session.state, { animate: false });
    this.syncChain(false);
  }

  private updateUi(): void {
    const s = this.session.state;
    this.hud.moves.textContent = String(s.moves);
    this.hud.time.textContent = t.fmtTime(s.timeMs);
    const score = this.session.score();
    this.hud.scoreWrap.hidden = score === null;
    // a score can be negative (Golf's cleared board, Klondike's "Kasse"): "−52" with a real minus, like the sheets
    if (score !== null) this.hud.score.textContent = t.fmtSigned(score);
    const [g, o, d] = [this.game, this.session.opts, this.daily];
    const level = d ? t.level.names[d.level] : '';
    const label = d ? [t.daily.tag(d.day), ...(isDefaultVariant(g, o) ? [] : [g.variantLabel(o)]), level].join(' · ') : hudTag(g, o, this.session.seed, this.hole ?? undefined);
    const title = d ? `${t.daily.of(d.day, d.day)}, ${level}, ${g.variantLabel(o)}` : label;
    if (title !== this.hud.tag.title) {
      this.hud.tag.replaceChildren(...tagParts(label).flatMap((x, i) => (i ? [h('span', { class: 'sep' }, ' · '), h('span', {}, x)] : [h('span', {}, x)])));
      this.hud.tag.title = title; // the tag may be shortened with "…" on narrow screens
      this.hudLengths = '';
    }
    this.fitHudIfGrown();
    this.btn.undo.disabled = !this.session.canUndo || this.finished;
    this.btn.redo.disabled = !this.session.canRedo || this.finished;
    this.btn.hint.disabled = s.won || this.finished;
    this.autoBtn.hidden = !(this.app.ctx.settings.global.autoComplete && this.session.canAutoComplete());
    const stock = this.pileOfKind('stock');
    if (stock) {
      const done = (s.piles[stock] ?? []).length === 0 && !this.session.isLegal({ t: 'recycle' });
      this.board.slotElement(stock)?.classList.toggle('done', done);
    }
    this.schedulePresolve();
    this.armNudge();
  }

  /**
   * "Draw now" (quick games, `isOver`; review P3): when no card on the board can be played, only
   * the stock (a draw or a turn-over), the stock glows softly once the board has rested NUDGE_MS. It
   * reads only what the player sees (the legal moves of the visible board). Any change of the
   * board ends it; reduced motion / off: a steady glow instead of the pulse (CSS).
   */
  private armNudge(): void {
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = 0;
    this.board.clearMarks('nudge');
    if (!this.game.isOver || !this.session || this.session.state.won || this.finished) return;
    const v = this.ver;
    // the pause counts from when the board is at rest (after the deal or the move's flight)
    let busy = true;
    const check = (): void => {
      this.nudgeTimer = 0;
      if (v !== this.ver || this.disposed || this.finished || this.session.state.won) return;
      // busy (the deal, a flight, a drag, a sheet, a selection): look again shortly
      if (!this.isIdle() || this.app.dialogs.anyOpen || this.selection) {
        busy = true;
        this.nudgeTimer = window.setTimeout(check, 200);
        return;
      }
      if (busy) {
        busy = false;
        this.nudgeTimer = window.setTimeout(check, NUDGE_MS);
        return;
      }
      const moves = this.session.legalMoves();
      if (!moves.length || moves.some((m) => m.t !== 'draw' && m.t !== 'recycle')) return;
      const stock = this.pileOfKind('stock');
      if (!stock) return;
      const top = (this.session.state.piles[stock] ?? []).at(-1);
      if (top !== undefined) this.board.mark('nudge', [top]);
      else this.board.mark('nudge', [], [stock]);
    };
    this.nudgeTimer = window.setTimeout(check, 100);
  }

  /* ================================================================ new game / restart */

  get inProgress(): boolean {
    return !!this.session && this.session.flags.counted && !this.session.state.won && !this.finished;
  }

  /** "Neues Spiel" (a random deal, or deal `seed`): asks first while a game is in progress. */
  requestNewGame(seed?: number, restarted = false): void {
    this.input.cancel();
    this.finishAnimations();
    if (this.daily) {
      this.leaveDaily();
      return;
    }
    if (!this.inProgress) {
      this.newGame(seed, undefined, restarted);
      return;
    }
    const level = seed === undefined ? levelQuestion(this.app.ctx, this.game.id) : null;
    this.app.dialogs.open({
      name: 'confirm-new',
      title: t.confirm.newTitle,
      // a deal chosen by its number has no level to choose
      body: [h('p', {}, t.confirm.newText), ...(level ? [level.el] : [])],
      role: 'alertdialog',
      kind: 'center',
      actions: [[{ label: t.confirm.keepPlaying }, { label: t.confirm.newYes, primary: true, id: 'confirm-yes', onClick: () => (level?.store(), this.newGame(seed, undefined, restarted)) }]],
    });
  }

  /** "Schwierigkeit" of the next game, in a sheet that leads to it; a game that has not begun yet is dealt anew at once. */
  private levelChoice(o: LevelControlOptions = {}): HTMLElement {
    return levelControl(this.app.ctx, this.game.id, {
      ...o,
      onPick: () => {
        if (!this.session.flags.counted) this.settingsChanged();
        o.onPick?.();
      },
    });
  }

  /** The same on the sheet of a finished game: below its buttons, so that nobody has to pass it. */
  private addLevelChoice(sheet: DialogHandle, onPick?: () => void): void {
    sheet.el.querySelector('.panel')?.append(this.levelChoice(onPick ? { onPick } : {}));
  }

  /**
   * "Neues Spiel" in a "Tagesaufgabe": it has only this one deal, so ask what to play. Nothing is
   * lost either way: the challenge stays in its slot, and a running normal game is offered, not replaced.
   */
  private leaveDaily(): void {
    const D = t.daily;
    const own = peekSavedGame(this.app.ctx.kv, this.game.id);
    const running = !!own && own.started && !own.won;
    this.app.dialogs.open({
      name: 'leave-daily',
      title: D.newTitle,
      body: this.inProgress ? [h('p', {}, D.newText)] : [],
      kind: 'center',
      actions: [
        [{ label: running ? D.newResume : D.newGame, primary: true, id: 'daily-normal', onClick: () => this.app.playGame(this.game.id, { fresh: !running }) }],
        [{ label: D.newDay, id: 'daily-other', onClick: () => void this.app.openCalendar(newestOpenDay(today(), this.app.ctx.daily, this.daily?.day) ?? today()) }],
        [{ label: this.session.state.won ? D.close : D.newStay, id: 'daily-stay' }],
      ],
    });
  }

  requestRestart(): void {
    this.input.cancel();
    this.finishAnimations();
    // A finished hole of a round (over or won, e.g. after "Ansehen") is retried like on the over
    // sheet: its result comes off the scorecard first, so the same deal is not also the next hole.
    const ended = this.finished || this.session.state.won;
    const go = (): void =>
      ended && (this.game.holes?.(this.session.opts) ?? 0) > 0
        ? this.retryDeal(loadRound(this.app.ctx.kv, this.game.id))
        : this.newGame(this.session.seed, this.restartOptions(), this.session.flags.counted || this.session.flags.restarted);
    if (!this.inProgress) {
      go();
      return;
    }
    this.app.dialogs.open({
      name: 'confirm-restart',
      title: t.confirm.restartTitle,
      body: [h('p', {}, t.confirm.restartText)],
      role: 'alertdialog',
      kind: 'center',
      actions: [[{ label: t.confirm.keepPlaying }, { label: t.confirm.restartYes, primary: true, id: 'confirm-yes', onClick: go }]],
    });
  }

  /** The level chosen for the next games is not that of the deal on the table (a running game, "Partie neu starten"). Without its list there is nothing to wait for. */
  private levelWaits(): boolean {
    const next = this.nextOptions();
    const wanted = wantedLevel(next);
    if (missingList(this.game, next) === 'level') return false;
    return this.inProgress || (wanted !== null && this.game.dealLevel?.(this.session.seed, this.session.opts) !== wanted);
  }

  /** Starts a new deal (counts the running game as abandoned). */
  newGame(seed?: number, opts: object = this.nextOptions(), restarted = false): void {
    if (this.inProgress) {
      recordAbandoned(this.app.ctx.stats, this.game.id, this.session.variantKey());
      this.app.ctx.saveStats();
    }
    this.deal(seed ?? this.newSeed(opts), opts, restarted);
  }

  /** An unstarted game whose options changed: the same number again, or a new one if another level (or a solvable deal) is wanted now. */
  private redeal(old: Session): void {
    const opts = this.nextOptions();
    const seed = redealSeed(this.game, old.seed, opts, () => this.newSeed(opts), old.flags.restarted, old.opts);
    this.deal(seed, opts, seed === old.seed && old.flags.restarted);
  }

  private deal(seed: number, opts: object, restarted: boolean): void {
    this.input.cancel();
    this.celebration?.stop();
    this.celebration = null;
    clearCelebration(this.board);
    this.clearSelection();
    this.clearHint();
    closeToast('hint');
    this.animToken++;
    this.pendingCollect = [];
    this.finished = false;
    this.chainPill.clearPops();
    // a day's deal that was begun before, in whatever way, is a repetition (never a record)
    if (this.daily && this.app.ctx.daily.begun(this.daily.day, this.daily.level)) restarted = true;
    this.session = GameSession.deal(this.game, seed, opts, { restarted });
    if (this.game.dealPool?.(opts)) rememberDeal(this.app.ctx.kv, this.game.id, seed);
    this.syncFaces();
    this.hole = this.holeFor();
    this.ver++;
    this.stopSolver();
    this.stuckShownAt = -1;
    this.updateUi();
    this.saveNow();
    // Deal animation in the real dealing order (row by row, left to right), 24 ms apart
    // (less for big deals, dealStaggerFor); the last card of each column turns over on
    // arrival. Cards come from the stock, or without one from the bottom centre of the
    // board. Any press skips to the end.
    const s = this.session.state;
    const L = this.board.computeLayout(s, true);
    const stock = [...L.piles.values()].find((g) => g.spec.kind === 'stock')?.spec.id;
    const tableau = [...L.piles.values()].filter((g) => g.spec.kind === 'tableau').map((g) => g.spec.id);
    const dealt: DealCard[] = [];
    tableau.forEach((pile, column) => (s.piles[pile] ?? []).forEach((card, index) => dealt.push({ card, pile, index, column, faceUp: s.faceUp[card] === 1 })));
    const stagger = dealStaggerFor(dealt.length);
    const plan = dealSchedule(dealt, stagger);
    const delays = new Map(plan.steps.map((d) => [d.card, d.delay]));
    // cards that start on a waste (TriPeaks/Golf's first waste card, Pyramide's open card) come last
    const late = [...L.piles.values()].filter((g) => g.spec.kind === 'waste').flatMap((g) => s.piles[g.spec.id] ?? []);
    late.forEach((card, k) => delays.set(card, (plan.steps.length + k) * stagger));
    feedback('deal', { context: 'deal', count: dealt.length + late.length });
    this.dealing = this.board.motion !== 'off';
    const p = this.board.render(s, {
      duration: MOTION.dealTravel,
      ...(stock ? { dealFrom: stock } : { dealOrigin: { x: L.width / 2 - L.cw / 2, y: L.height - L.ch } }),
      delay: (c) => delays.get(c) ?? 0,
      flipOnArrival: true,
      land: false,
      context: 'deal',
    });
    const v = this.ver;
    this.sequence = p.then(() => {
      if (v !== this.ver) return;
      this.sequence = null;
      this.dealing = false;
    });
    this.syncChain(false);
  }

  /** The hole the running deal is in a round (`GameModule.holes`), from the stored round; null outside rounds. */
  private holeFor(): { n: number; of: number } | null {
    const of = this.game.holes?.(this.session.opts) ?? 0;
    if (!(of > 0)) return null;
    return { n: currentHole(loadRound(this.app.ctx.kv, this.game.id), this.session.variantKey(), of), of };
  }

  /* ================================================================ win / stuck */

  private onWin(): void {
    const ctx = this.app.ctx;
    const s = this.session.state;
    const firstWin = totals(ctx.stats, this.game.id).won === 0;
    const kind = this.game.result;
    const lowerIsBetter = kind === 'left';
    // "Neuer Rekord!" compares with the best result of every variant (the tile's "Rekord"), never the first
    const prevBest = kind ? totals(ctx.stats, this.game.id, lowerIsBetter).bestResult : null;
    const winScore = this.session.score();
    const restarted = this.session.flags.restarted;
    const rec = recordWin(ctx.stats, this.game.id, this.session.variantKey(), {
      timeMs: s.timeMs,
      moves: s.moves,
      // Golf's score is "cards left" (lower is better): only its result is a record, not a points best
      score: kind === 'left' ? null : winScore,
      countsForRecords: !restarted,
      ...(kind ? { result: { score: winScore ?? 0, lowerIsBetter } } : {}),
    });
    const newRecord = !!kind && !restarted && beatsBest(prevBest, winScore ?? 0, lowerIsBetter);
    const round = kind ? this.finishHole(winScore ?? 0) : null;
    ctx.saveStats();
    const achieved = this.recordAchievements('won');
    clearSavedGame(ctx.kv, this.game.id, this.slot?.key);
    const day = this.daily?.day;
    // after the slot is free: a full storage has room for the tick now
    if (this.daily) ctx.daily.recordWin(this.daily.day, this.daily.level, s.timeMs, s.moves);
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    this.updateUi();
    const v = this.ver;
    const after = this.sequence ?? Promise.resolve();
    void after.then(async () => {
      if (v !== this.ver || this.disposed) return;
      feedback('win');
      const suits = this.suitsInPlay();
      this.celebration = celebrate(this.board, suits ? { suits } : {});
      await this.celebration.done;
      if (v !== this.ver || this.disposed) return;
      // the menu (or another sheet) was opened during the celebration: the win sheet waits
      // until it is closed instead of stacking on top of it
      await this.noDialogOpen();
      if (v !== this.ver || this.disposed || !this.session.state.won) return;
      const lines: (Node | string)[] = [];
      if (this.daily && day) {
        const n = monthCount(monthOf(day), ctx.daily);
        const level = h('small', { 'data-win': 'level' }, `${t.level.title}: ${t.level.names[this.daily.level]}`);
        const text = h('span', {}, h('span', { 'data-win': 'day' }, t.daily.of(day, today())), level, h('small', { 'data-win': 'month' }, t.daily.monthCount(monthOf(day), n.done, n.all)));
        lines.push(h('p', { class: 'win-day' }, leaf(day, true), text));
      }
      // numbered deals: which one was solved, and the next number one tap away
      const numbered = !!this.game.dealRange;
      if (numbered) {
        // like the HUD tag: the variant only when it is not the default one ("· 2 Farben"), and the level
        lines.push(h('p', { class: 'deal', 'data-win': 'deal' }, t.win.dealSolved(formatDealNumber(this.session.seed), dealAbout(this.game, this.session.opts, this.session.seed))));
      } else if (wantedLevel(this.session.opts)) {
        const level = dealNote(this.game, this.session.opts, this.session.seed);
        if (level) lines.push(h('p', { class: 'deal', 'data-win': 'level' }, `${t.level.title}: ${level}`));
      }
      const score = this.session.score();
      // quick games (`result`): the result is the hero, right under the deal, as big as on the over
      // sheet ("1.380 Punkte"; Golf "Alles abgeräumt – Ergebnis −3", the stock cards left count as minus)
      if (kind && score !== null) lines.push(h('p', { class: 'result', 'data-win': 'result' }, kind === 'left' ? t.win.cleared(-score) : t.win.score(score)));
      lines.push(h('p', { class: 'big', 'data-win': 'summary' }, t.win.summary(s.timeMs, s.moves)));
      if (!kind && score !== null) lines.push(h('p', {}, t.win.score(score)));
      if (restarted) lines.push(h('p', { class: 'note' }, day ? t.daily.replay : t.win.restarted));
      else if (firstWin) lines.push(h('p', { 'data-win': 'first' }, t.win.firstWin(this.game.meta.title)));
      else if (!kind) {
        // score games are played for their result: a faster time or fewer moves is no record there
        if (rec.newBestTime) lines.push(h('p', {}, t.win.newBestTime));
        if (rec.newFewestMoves) lines.push(h('p', {}, t.win.newFewestMoves));
      }
      // a better result than the best of every variant (never the first result, never a restarted deal)
      if (newRecord) lines.push(h('p', { 'data-win': 'record' }, t.win.newBest));
      if (round) lines.push(...this.roundLines(round));
      // new Erfolge: one calm row above the buttons
      const strip = this.strip(achieved, 'win');
      if (strip) lines.push(strip);
      // in a round the primary button deals the next hole; a second "next deal" would only confuse
      const nextNumber = (opts = this.nextOptions()): number | null => (numbered && !round ? nextDeal(this.game, this.session.seed, opts, this.recentDeals(opts)) : null);
      let next = nextNumber();
      const sheet = this.app.dialogs.open({
        name: 'win',
        title: t.win.title,
        className: 'win-panel',
        body: lines,
        // Closed with Back / outside tap: put the cards on their foundations instead of
        // leaving the rosette frozen over the empty slots.
        onClose: () => this.settleWonBoard(v),
        actions: [
          ...(day ? this.winDaily(day) : [[{ label: round ? this.roundNextLabel(round) : t.win.newGame, primary: true, id: 'win-new', onClick: () => this.newGame() }]]),
          ...(next !== null ? [[{ label: t.win.nextDeal(formatDealNumber(next)), id: 'win-next', onClick: () => this.newGame(next ?? undefined) }]] : []),
          [{ label: t.win.home, onClick: () => this.app.goLauncher() }],
        ],
      });
      if (!day) {
        const onPick = (): void => {
          // "Nächstes Spiel (Nr. …)" is the next one of the level
          next = nextNumber();
          const b = sheet.el.querySelector<HTMLElement>('#win-next');
          if (!b) return;
          b.hidden = next === null;
          if (next !== null) b.textContent = t.win.nextDeal(formatDealNumber(next));
        };
        this.addLevelChoice(sheet, onPick);
      }
      if (strip) feedback('achievement');
    });
  }

  /** The win sheet of a "Tagesaufgabe": the calendar (on top, closing it leads back), and the latest day still open. */
  private winDaily(day: string): DialogAction[][] {
    const open = newestOpenDay(today(), this.app.ctx.daily);
    return [
      [{ label: t.daily.calendar, primary: true, id: 'win-calendar', keepOpen: true, onClick: () => void this.app.openCalendar(day) }],
      ...(open ? [[{ label: t.daily.playDay(t.daily.fmtDay(open, today())), id: 'win-open-day', onClick: () => this.app.playDaily(open) }]] : []),
    ];
  }

  /** Resolves at once if no dialog is open, else when the last one closes. */
  private noDialogOpen(): Promise<void> {
    const d = this.app.dialogs;
    if (!d.anyOpen) return Promise.resolve();
    return new Promise((resolve) => {
      const off = d.onChange((open) => {
        if (open) return;
        off();
        resolve();
      });
    });
  }

  private settleWonBoard(v: number): void {
    if (v !== this.ver || this.disposed || !this.session.state.won) return;
    this.celebration?.stop();
    this.celebration = null;
    clearCelebration(this.board);
    void this.board.render(this.session.state, { animate: false });
  }

  /* ================================================================ over / rounds (quick games) */

  /**
   * The game is over ("Keine Züge mehr", `GameModule.isOver`, docs/analyse/schnelle-spiele.md
   * §8.2): finished at once (no moves, undo, redo, hints; never saved again, the save is cleared),
   * the result recorded (`recordFinished`, streak 0), a Golf round gets its hole; once the flights
   * have landed and MOTION.overDelay passed, the sheet shows the result. No sound, no celebration.
   */
  private onOver(): void {
    if (this.finished) return;
    this.finished = true;
    const ctx = this.app.ctx;
    const g = this.game;
    const s = this.session.state;
    const restarted = this.session.flags.restarted;
    const kind = g.result;
    const lowerIsBetter = kind === 'left';
    const score = this.session.score() ?? 0;
    // "Neuer Rekord!" compares with the best result of every variant (the tile's "Rekord"), never the first
    const prevBest = kind ? totals(ctx.stats, g.id, lowerIsBetter).bestResult : null;
    if (kind) recordFinished(ctx.stats, g.id, this.session.variantKey(), { score, lowerIsBetter, countsForRecords: !restarted, timeMs: s.timeMs, moves: s.moves });
    else recordAbandoned(ctx.stats, g.id, this.session.variantKey());
    const newBest = !!kind && !restarted && beatsBest(prevBest, score, lowerIsBetter);
    const round = kind ? this.finishHole(score) : null;
    ctx.saveStats();
    const achieved = this.recordAchievements('over');
    clearSavedGame(ctx.kv, g.id, this.slot?.key);
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    this.clearSelection();
    this.clearHint();
    this.stopSolver();
    this.updateUi();
    const v = this.ver;
    const after = this.sequence ?? Promise.resolve();
    void after.then(async () => {
      if (v !== this.ver || this.disposed) return;
      await wait(MOTION.overDelay);
      if (v !== this.ver || this.disposed || !this.finished) return;
      await this.noDialogOpen();
      if (v !== this.ver || this.disposed || !this.finished) return;
      this.showOver(score, newBest, round, achieved);
    });
  }

  /** The sheet "Keine Züge mehr": deal, result, progress, record line, scorecard, actions. */
  private showOver(score: number, newBest: boolean, round: RoundData | null, achieved: readonly string[] = []): void {
    const g = this.game;
    const lines: (Node | string)[] = [];
    if (g.dealRange) lines.push(h('p', { class: 'deal', 'data-over': 'deal' }, t.over.deal(formatDealNumber(this.session.seed), dealAbout(g, this.session.opts, this.session.seed))));
    lines.push(h('p', { class: 'result', 'data-over': 'result' }, g.result === 'left' ? t.over.left(score) : t.over.points(score)));
    // points games: how much of the tableau was cleared ("22 von 28 Karten abgeräumt")
    const total = findGame(g.id)?.shelf.tableauCards;
    if (g.result === 'points' && total) {
      const left = this.tableauCardsLeft();
      lines.push(h('p', { 'data-over': 'cleared' }, t.over.cleared(Math.max(0, total - left), total)));
    }
    if (this.session.flags.restarted) lines.push(h('p', { class: 'note' }, t.win.restarted));
    else if (newBest) lines.push(h('p', { 'data-over': 'record' }, t.over.newBest));
    if (round) lines.push(...this.roundLines(round));
    const strip = this.strip(achieved, 'over');
    if (strip) lines.push(strip);
    // In a round "Partie neu starten" retries the hole: its result comes off the scorecard again. A
    // complete round is already counted, so its sheet offers no retry ("Neue Runde" starts the next).
    const retry = !round || !roundComplete(round);
    const sheet = this.app.dialogs.open({
      name: 'over',
      title: t.over.title,
      className: 'over-panel',
      body: lines,
      actions: [
        [{ label: round ? this.roundNextLabel(round) : t.over.newGame, primary: true, id: 'over-new', onClick: () => this.newGame() }],
        ...(retry ? [[{ label: t.over.restart, id: 'over-restart', onClick: () => this.retryDeal(round) }]] : []),
        [
          { label: t.over.home, id: 'over-home', onClick: () => this.app.goLauncher() },
          { label: t.over.look, id: 'over-look' },
        ],
      ],
    });
    this.addLevelChoice(sheet);
    if (strip) feedback('achievement');
  }

  /**
   * "Partie neu starten" on the over sheet: the same deal again. In a round it retries the hole
   * (docs/analyse/schnelle-spiele.md §8.4): the finished hole's result comes off the stored round
   * first, so the deal is the same hole again, not the next one.
   */
  private retryDeal(round: RoundData | null): void {
    // only the hole this deal just finished (never another round's last hole)
    if (round && !roundComplete(round) && round.results.at(-1)?.seed === this.session.seed) saveRound(this.app.ctx.kv, this.game.id, removeLastHole(round));
    this.newGame(this.session.seed, this.restartOptions(), true);
  }

  /** Cards still on tableau piles (quick games: what was not cleared). */
  private tableauCardsLeft(): number {
    const L = this.board.layout;
    let n = 0;
    if (L) for (const [id, gm] of L.piles) if (gm.spec.kind === 'tableau') n += (this.session.state.piles[id] ?? []).length;
    return n;
  }

  /**
   * A finished hole of a round (`GameModule.holes`): added to the stored round; a complete round
   * is counted (`recordRound`). Null outside rounds. `newBestRound` is never said for the first round.
   */
  private finishHole(score: number): (RoundData & { newBestRound?: boolean }) | null {
    const holes = this.game.holes?.(this.session.opts) ?? 0;
    if (!(holes > 0)) return null;
    const ctx = this.app.ctx;
    const variant = this.session.variantKey();
    // a restarted deal (menu or sheet "Partie neu starten") marks the round: it never sets "Beste Runde"
    const r = addHole(loadRound(ctx.kv, this.game.id), variant, holes, this.session.seed, score, this.session.flags.restarted);
    saveRound(ctx.kv, this.game.id, r);
    if (!roundComplete(r)) return r;
    const first = bucket(ctx.stats, this.game.id, variant).rounds === 0;
    const { newBestRound } = recordRound(ctx.stats, this.game.id, variant, roundTotal(r), r.retried !== true);
    return { ...r, newBestRound: newBestRound && !first };
  }

  /** Scorecard of a round (sheet): "Loch 1 … 9 | Gesamt", "Ergebnis" per played hole; plus the round's end line. */
  private roundLines(r: RoundData & { newBestRound?: boolean }): HTMLElement[] {
    const R = t.round;
    const holes = Array.from({ length: r.holes }, (_, i) => i);
    const table = h(
      'table',
      { class: 'scorecard', 'data-over': 'scorecard' },
      h('caption', {}, R.caption),
      h('thead', {}, h('tr', {}, h('th', { scope: 'row' }, R.hole), ...holes.map((i) => h('th', { scope: 'col' }, String(i + 1))), h('th', { scope: 'col' }, R.total))),
      h(
        'tbody',
        {},
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, R.result),
          ...holes.map((i) => {
            const x = r.results[i];
            return h('td', x ? { 'data-hole': String(i + 1) } : {}, x ? t.fmtSigned(x.score) : '');
          }),
          h('td', { class: 'sum' }, t.fmtSigned(roundTotal(r))),
        ),
      ),
    );
    const out: HTMLElement[] = [h('div', { class: 'scorecard-wrap' }, table)];
    if (roundComplete(r)) {
      out.push(h('p', { class: 'round-done', 'data-over': 'round-done' }, R.done(roundTotal(r))));
      if (r.newBestRound) out.push(h('p', { 'data-over': 'round-record' }, R.newBest));
    }
    return out;
  }

  /** Primary button in a round: "Nächstes Loch (4 von 9)", or "Neue Runde" after the last hole. */
  private roundNextLabel(r: RoundData): string {
    return roundComplete(r) ? t.round.newRound : t.round.next(r.results.length + 1, r.holes);
  }

  /**
   * Opens the "stuck" sheet; with a quick way back (Yukon) the search for it comes first, so the sheet
   * only offers a way there is (in "Russisch" there mostly is none). Any move meanwhile ends it.
   */
  private async openStuck(): Promise<void> {
    const v = this.ver;
    if (this.game.wayBack?.quick && this.session.canGoBack) {
      const look = this.backLook?.ver === v ? this.backLook : { ver: v, search: this.session.searchBack() };
      this.backLook = look;
      await this.searchOn(look, this.backLookMs, () => this.disposed || this.ver !== v);
      if (this.disposed || this.ver !== v) return;
      this.scheduleSave(); // the dead end is remembered with the game
    }
    this.showStuck();
  }

  /** Goes on with `look` in slices until it has its answer, `ms` are over (`found` stays undefined) or `stop()`. */
  private async searchOn(look: BackLook, ms: number, stop: () => boolean): Promise<void> {
    let slice = performance.now();
    const end = slice + ms;
    while (look.found === undefined) {
      const r = look.search.next();
      const now = performance.now();
      if (r.done) look.found = r.value;
      else if (now > end) return;
      else if (now - slice > BACK_SLICE_MS) {
        await new Promise((next) => setTimeout(next));
        if (stop()) return;
        slice = performance.now();
      }
    }
  }

  /**
   * "Keine sinnvollen Züge mehr". Games with a way back (`GameModule.wayBack`) lead with
   * "Zurück, bis es weitergeht", unless `openStuck` already knows that there is none; `noWay` is the
   * sheet after that search found nothing. Both keep what loses the game's progress in the last row: a
   * second, slower tap where the first button was must do no harm.
   */
  private showStuck(noWay?: DialogHandle): void {
    if (this.app.dialogs.anyOpen && !noWay) return;
    const look = this.backLook?.ver === this.ver ? this.backLook : null;
    const none = !noWay && look?.found === null;
    const back = !noWay && !none && this.session.canGoBack;
    const L = t.stuck;
    const text = noWay ? L.noWayBack : none ? L.textNone : !back ? L.text : look && !look.found ? L.textMaybe : L.textBack;
    const again: DialogAction[] = [
      { label: L.restart, onClick: () => this.newGame(this.session.seed, this.restartOptions(), true) },
      { label: L.newGame, onClick: () => (this.daily ? this.requestNewGame() : this.newGame()) },
    ];
    const undo: DialogAction = { label: L.undo, primary: !back, disabled: !this.session.canUndo, onClick: () => this.undo() };
    const leave: DialogAction = { label: L.look };
    const opts: DialogOptions = {
      name: 'stuck',
      title: L.title,
      body: [h('p', {}, text)],
      role: 'alertdialog',
      kind: 'center',
      // three rows at most: the sheet fits in landscape
      actions: back
        ? [[{ label: L.back, primary: true, keepOpen: true, id: 'stuck-back', onClick: () => void this.backToWayOn(handle) }], [undo, leave], again]
        : noWay || none
          ? [[undo], [leave], again]
          : [[undo], again, [leave]],
      ...(noWay ? { restMs: BACK_REST_MS } : {}),
    };
    const handle = noWay ? this.app.dialogs.replace(noWay, opts) : this.app.dialogs.open(opts);
  }

  /**
   * "Zurück, bis es weitergeht" (engine/way-back.ts): searches the latest earlier board with another
   * way on, in slices while the sheet stays open (at most `backMaxMs`), takes the moves back as
   * ordinary undo steps ("Vor" replays them) and shows that way's first move as the hint (the rest
   * follows as the hint plan). Nothing found: the sheet says so. Closing the sheet ends the search.
   */
  private async backToWayOn(sheet: DialogHandle): Promise<void> {
    const btn = sheet.el.querySelector<HTMLButtonElement>('#stuck-back');
    if (!btn || btn.disabled || !this.session?.canGoBack) return;
    btn.disabled = true;
    btn.classList.add('busy');
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = t.hint.backSearching;
    const v = this.ver;
    const gone = (): boolean => sheet.closed || this.disposed || this.ver !== v;
    const look: BackLook = this.backLook?.ver === v ? this.backLook : { ver: v, search: this.session.searchBack() };
    await new Promise((r) => setTimeout(r)); // first the busy button
    if (gone()) return;
    await this.searchOn(look, this.backMaxMs, gone);
    if (gone()) return;
    this.scheduleSave(); // the dead end is remembered with the game
    const found = look.found;
    if (!found) {
      this.showStuck(sheet);
      return;
    }
    this.restUntil = performance.now() + BACK_REST_MS;
    await this.app.dialogs.close(sheet);
    if (this.disposed || this.ver !== v) return;
    this.input.cancel();
    this.interruptForMove(false);
    const before = this.session.state.moves;
    const taken = this.session.goBack(found);
    const last = taken[taken.length - 1];
    if (!last) return;
    this.changed(last, 'undo');
    toast(t.stuck.backDone(this.movesBack(before, taken)), BACK_TOAST_MS, 'hint');
    const now = this.ver;
    void (this.sequence ?? Promise.resolve()).then(() => {
      const first = now === this.ver && !this.disposed ? this.session.planHint() : null;
      if (first) this.showHint(first, true);
    });
  }

  /* ================================================================ menu */

  openMenu(): void {
    this.input.cancel();
    this.finishAnimations();
    this.clearSelection();
    const d = this.app.dialogs;
    const line = h('p', { class: 'note' });
    const showDeal = (): void => {
      const { seed, opts } = this.session;
      const note = dealNote(this.game, opts, seed);
      line.dataset.deal = String(seed);
      line.textContent = this.daily ? t.daily.of(this.daily.day, today()) : t.menu.dealNumber(formatDealNumber(seed)) + (note ? ` · ${note}` : '');
    };
    showDeal();
    const { daily } = this;
    const level = daily
      ? dailyLevelControl(daily.level, (to) => void (to !== daily.level && d.close(handle).then(() => this.app.playDaily(daily.day, to))))
      : this.levelChoice({ note: true, onPick: showDeal, waits: () => this.levelWaits() });
    const handle: DialogHandle = d.open({
      name: 'menu',
      title: this.game.meta.title,
      body: [line, level],
      actions: [
        [
          { label: t.menu.newGame, primary: true, id: 'menu-new', onClick: () => this.requestNewGame() },
          { label: t.menu.restart, id: 'menu-restart', onClick: () => this.requestRestart() },
        ],
        // numbered deals (game.dealRange): choose one by its number
        ...(this.game.dealRange ? [[{ label: t.menu.chooseDeal, id: 'menu-choose-deal', onClick: () => this.openChooseDeal() }]] : []),
        // the game's short introduction, any time
        ...(t.intro.games[this.game.id]
          ? [[{ label: t.menu.howTo, id: 'menu-howto', keepOpen: true, onClick: () => void openIntro(this.app, this.game, this.session.variantKey(), { first: false, replace: handle }) }]]
          : []),
        [
          { label: t.menu.settings, id: 'menu-settings', keepOpen: true, onClick: () => this.app.openSettings(this.game.id, handle) },
          { label: t.menu.stats, id: 'menu-stats', keepOpen: true, onClick: () => this.app.openStats(this.game.id, handle) },
        ],
        [
          { label: t.menu.home, id: 'menu-home', onClick: () => this.app.goLauncher() },
          { label: t.menu.fullscreen, onClick: () => this.toggleFullscreen() },
        ],
        [{ label: t.menu.close, id: 'menu-close' }],
      ],
    });
    handle.el.querySelector('.panel')?.append(h('p', { class: 'note' }, t.menu.offline));
  }

  /**
   * Menu → "Spiel wählen …" (games with `dealRange`): a number field, an inline error, "Zufällige
   * Nummer" and "Spielen" (asks first while a game is in progress, like "Neues Spiel").
   */
  openChooseDeal(): void {
    const range = this.game.dealRange;
    if (!range || this.disposed) return;
    this.input.cancel();
    this.finishAnimations();
    const min = formatDealNumber(range.min);
    const max = formatDealNumber(range.max);
    const field = h('input', {
      id: 'choose-deal-input',
      type: 'text',
      inputmode: 'numeric',
      enterkeyhint: 'go',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: t.chooseDeal.placeholder,
      'aria-describedby': 'choose-deal-error',
    }) as HTMLInputElement;
    const error = h('p', { id: 'choose-deal-error', class: 'field-error', 'aria-live': 'polite' });
    const setError = (msg: string): void => {
      error.textContent = msg;
      if (msg) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    };
    const d = this.app.dialogs;
    const play = (): void => {
      const n = parseDealNumber(field.value);
      if (n === null || !dealInRange(this.game, n)) {
        setError(t.chooseDeal.invalid(min, max));
        field.focus();
        return;
      }
      // the number of the deal just played (counted) is a restart: its cards are known, no record
      const again = n === this.session.seed && (this.session.flags.counted || this.session.flags.restarted);
      void d.close(handle).then(() => {
        if (!this.disposed) this.requestNewGame(n, again);
      });
    };
    field.addEventListener('input', () => setError(''));
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      play();
    });
    const handle = d.open({
      name: 'choose-deal',
      title: t.chooseDeal.title,
      kind: 'center',
      body: [h('p', {}, t.chooseDeal.text(min, max)), h('label', { class: 'lbl', for: 'choose-deal-input' }, t.chooseDeal.label), field, error],
      actions: [
        [
          {
            label: t.chooseDeal.random,
            id: 'choose-deal-random',
            keepOpen: true,
            onClick: () => {
              field.value = String(this.newSeed(this.nextOptions()));
              setError('');
            },
          },
        ],
        [
          { label: t.chooseDeal.cancel, id: 'choose-deal-cancel' },
          { label: t.chooseDeal.play, primary: true, id: 'choose-deal-play', keepOpen: true, onClick: play },
        ],
      ],
    });
    field.focus({ preventScroll: true });
  }

  private toggleFullscreen(): void {
    try {
      const doc = document;
      if (doc.fullscreenElement) void doc.exitFullscreen();
      else void doc.documentElement.requestFullscreen().catch(() => toast(t.menu.fullscreenUnsupported));
    } catch {
      toast(t.menu.fullscreenUnsupported);
    }
  }

  /** Settings changed while this game is open. */
  settingsChanged(): void {
    // Not started yet: re-deal the same number with the new rules right away.
    const next = this.nextOptions();
    if (!this.session.flags.counted && optionsKey(this.game, next) !== optionsKey(this.game, this.session.opts)) {
      const seed = redealSeed(this.game, this.session.seed, next, () => this.newSeed(next), this.session.flags.restarted, this.session.opts);
      this.session = GameSession.deal(this.game, seed, next, { restarted: seed === this.session.seed && this.session.flags.restarted });
      if (this.game.dealPool?.(next)) rememberDeal(this.app.ctx.kv, this.game.id, seed);
      this.syncFaces();
      this.hole = this.holeFor();
      this.ver++;
      this.stopSolver();
      this.saveNow();
    }
    this.refresh();
  }

  /* ================================================================ keyboard */

  private onKey(e: KeyboardEvent): void {
    if (this.app.dialogs.anyOpen || e.altKey || this.disposed) return;
    const target = e.target as Element | null;
    if (target?.closest?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (mod && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      this.redo();
    } else if (mod) return;
    else if (e.key === 'n' && !e.repeat) this.requestNewGame();
    else if (e.key === 'h') this.hint();
    else if (e.key === ' ') {
      e.preventDefault();
      const stock = this.pileOfKind('stock');
      // holding Space must not deal every remaining Spider row in one burst
      if (e.repeat && stock && this.session.tapAction(stock, (this.session.state.piles[stock] ?? []).length - 1)?.t === 'dealRow') return;
      if (stock && this.canInteract()) {
        this.input.cancel();
        this.tap(stock, (this.session.state.piles[stock] ?? []).length - 1);
      }
    }
  }

  /** Undo: tap = one step; hold = repeat. */
  private bindRepeat(b: HTMLButtonElement, action: () => void): void {
    let timer = 0;
    let repeated = false;
    let suppressClick = false;
    const stop = (): void => {
      clearTimeout(timer);
      clearInterval(timer);
      timer = 0;
    };
    b.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || b.disabled) return;
      repeated = false;
      stop();
      timer = window.setTimeout(() => {
        repeated = true;
        action();
        timer = window.setInterval(() => {
          if (b.disabled) stop();
          else action();
        }, REPEAT);
      }, LONG_PRESS);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) {
      b.addEventListener(ev, () => {
        if (timer) {
          stop();
          if (repeated) suppressClick = true;
        }
      });
    }
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (suppressClick || repeated) {
        suppressClick = false;
        repeated = false;
        return;
      }
      action();
    });
  }

  /* ================================================================ timer & saving */

  private running(): boolean {
    const s = this.session?.state;
    return !!s && s.started && !s.won && !this.finished && !document.hidden && !this.app.dialogs.anyOpen && !this.disposed;
  }

  private tick(): void {
    const now = performance.now();
    const run = this.running();
    if (run && this.wasRunning) {
      const s = this.session.state;
      const before = Math.floor(s.timeMs / 10000);
      s.timeMs += Math.min(now - this.lastTick, 2000);
      s.timeMs = Math.round(s.timeMs);
      this.hud.time.textContent = t.fmtTime(s.timeMs);
      this.fitHudIfGrown();
      if (Math.floor(s.timeMs / 10000) !== before) this.scheduleSave();
    }
    this.lastTick = now;
    this.wasRunning = run;
  }

  scheduleSave(): void {
    if (this.saveTimer || this.disposed) return;
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      this.saveNow();
    }, SAVE_DELAY);
  }

  flushSave(): void {
    if (this.disposed || !this.session) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    this.saveNow();
  }

  private saveNow(): void {
    if (this.disposed || !this.session) return;
    this.tick();
    // a won or finished ("Keine Züge mehr") game is never saved: the launcher must not offer it
    if (this.session.state.won || this.finished) return;
    saveGame(this.app.ctx.kv, this.session, Date.now(), this.slot);
  }

  /** True when no drag, animation or celebration is in progress (safe to reload). */
  isIdle(): boolean {
    return !this.input.busy && !this.sequence && !this.dealing && !this.board.animating;
  }

  /* ================================================================ test hooks */

  debugState(): SerializedState {
    return serializeState(this.session.state);
  }

  /** Problems between the DOM and the model (empty = every card exactly where it belongs). */
  debugAudit(): string[] {
    return this.board.audit(this.session.state);
  }

  /** Replaces the board with a given state (E2E: near-won positions). */
  debugLoadState(x: SerializedState, opts?: object): boolean {
    const o = opts ? this.game.normalizeOptions(opts) : this.session.opts;
    const s = deserializeState(x, { nCards: this.game.nCards, pileIds: this.game.pileIds(o) });
    if (!s || (this.game.validateState && !this.game.validateState(s, o))) return false;
    this.input.cancel();
    this.animToken++;
    this.sequence = null;
    this.dealing = false;
    this.pendingCollect = [];
    this.celebration?.stop();
    this.celebration = null;
    clearCelebration(this.board);
    this.clearHint();
    this.clearSelection();
    this.finished = false;
    this.chainPill.clearPops();
    // the deal keeps its restart mark (a restarted deal is never a record, whatever is loaded into it)
    this.session = new GameSession(this.game, o, this.session.seed, s, undefined, { counted: s.started, restarted: this.session.flags.restarted });
    this.syncFaces();
    this.hole = this.holeFor();
    this.ver++;
    this.stopSolver();
    void this.board.render(s, { animate: false });
    this.updateUi();
    this.syncChain(false);
    this.saveNow();
    return true;
  }
}

/** Quick games: the stock glows this long after the last change when only a draw is left (armNudge). */
const NUDGE_MS = 1200;

/** Cards a step moved, in the order of its move effects (a dealt row: column by column). */
function movedCards(step: Step): CardId[] {
  return step.effects.flatMap((e) => (e.t === 'move' ? e.cards : []));
}

/** The pile a follow-up step moved its cards to (the foundation receiving a finished run). */
function collectTarget(step: Step): PileId[] {
  return step.move.t === 'move' ? [step.move.to] : [];
}

