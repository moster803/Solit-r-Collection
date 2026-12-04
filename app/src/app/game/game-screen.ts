/**
 * Game screen controller: HUD, board, thumb bar, timer, autosave and all player actions
 * for one running game. Talks to the DOM-free GameSession; the BoardView animates what
 * the session reports.
 */

import { cloneState, serializeState, deserializeState, type GameState, type PileId, type SerializedState } from '../../engine/state';
import { applyEffects, type Move } from '../../engine/moves';
import { undoEntry, type HistoryEntry } from '../../engine/history';
import { GameSession } from '../../engine/session';
import { formatDealNumber, randomSeed } from '../../engine/rng';
import type { CardId } from '../../engine/card';
import type { AnyGameModule } from '../../games/types';
import { clearSavedGame, loadSavedGame, saveGame } from '../../persist/savegame';
import { recordAbandoned, recordStarted, recordWin } from '../../stats/stats';
import { BoardView } from '../../render/board-view';
import { celebrate, clearCelebration, type Celebration } from '../../render/effects/win';
import { BoardInput, type InputHost } from '../../input/board-input';
import { ICONS, h, prefersReducedMotion, svg, wait } from '../dom';
import { t } from '../i18n';
import { toast } from '../shell/toast';
import type { App } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Session = GameSession<any>;

const SAVE_DELAY = 250;
const LONG_PRESS = 450;
const REPEAT = 140;

export interface StartOptions {
  /** Start a new game even if one is saved (launcher "Neues Spiel"). */
  fresh?: boolean;
  /** Deal number from the URL. */
  deal?: number | null;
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
  private selection: { pile: PileId; index: number } | null = null;
  private celebration: Celebration | null = null;
  private stuckShownAt = -1;
  private resizeObs: ResizeObserver;
  private disposed = false;
  private cleanups: (() => void)[] = [];

  constructor(
    private readonly app: App,
    readonly game: AnyGameModule,
  ) {
    const L = t;
    const time = h('b', { 'data-hud': 'time' }, '0:00');
    const moves = h('b', { 'data-hud': 'moves' }, '0');
    const score = h('b', { 'data-hud': 'score' }, '0');
    const scoreWrap = h('span', { hidden: true }, `${L.hud.score} `, score);
    const tag = h('span', { class: 'tag', 'data-hud': 'variant' });
    const hud = h('header', { class: 'hud' }, h('span', {}, `${L.hud.time} `, time), h('span', {}, `${L.hud.moves} `, moves), scoreWrap, h('span', { class: 'sp' }), tag);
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

    this.board = new BoardView(boardEl, (o) => this.game.layout(this.session.opts, o), game.nCards);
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

    this.resizeObs = new ResizeObserver(() => this.onResize());
    this.resizeObs.observe(boardEl);
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        this.input.cancel();
        this.flushSave();
      }
      this.tick();
    });
    this.listen(window, 'pagehide', () => this.flushSave());
    // Reduced motion switched on/off in the system settings while the app is open.
    if (typeof matchMedia === 'function') {
      this.listen(matchMedia('(prefers-reduced-motion: reduce)'), 'change', () => this.applyMotion());
    }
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
    const loaded = loadSavedGame(ctx.kv, this.game);
    const resumable = loaded && !loaded.session.state.won ? loaded : null;
    if (resumable && !o.fresh && o.deal == null) {
      this.session = resumable.session;
      if (resumable.outcome === 'snapshot') toast(t.toast.restoredWithoutUndo);
      this.ver++;
      void this.board.render(this.session.state, { animate: false });
      this.updateUi();
    } else {
      if (resumable && resumable.session.flags.counted) {
        recordAbandoned(ctx.stats, this.game.id, resumable.session.variantKey());
        ctx.saveStats();
      }
      this.deal(o.deal ?? randomSeed(), this.nextOptions(), false);
    }
    this.lastTick = performance.now();
    this.tickTimer = window.setInterval(() => this.tick(), 1000);
  }

  destroy(): void {
    if (this.disposed) return;
    this.flushSave();
    this.disposed = true;
    clearInterval(this.tickTimer);
    clearTimeout(this.hintTimer);
    this.celebration?.stop();
    this.input.dispose();
    this.resizeObs.disconnect();
    for (const c of this.cleanups) c();
    this.root.remove();
  }

  /** Applies global settings that affect the view (left-hand mode, motion). */
  applySettings(): void {
    const g = this.app.ctx.settings.global;
    this.board.tuning = { leftHanded: g.leftHanded };
    this.applyMotion();
    this.root.classList.toggle('left', g.leftHanded);
    if (!g.tapToMove) return;
    this.clearSelection();
  }

  /** Animations off with the system's reduced-motion setting or the app setting. */
  private applyMotion(): void {
    const off = prefersReducedMotion() || this.app.ctx.settings.global.animation === 'off';
    this.board.motion = off ? 'off' : 'normal';
    if (off) this.finishAnimations();
  }

  /** Re-layout after settings changed (no animation). */
  refresh(): void {
    this.applySettings();
    if (this.session) {
      void this.board.render(this.session.state, { animate: false });
      this.updateUi();
    }
  }

  /** Options the next game will use (from settings). */
  private nextOptions(): object {
    return this.game.normalizeOptions(this.app.ctx.gameOptions(this.game.id));
  }

  /* ================================================================ InputHost */

  canInteract(): boolean {
    return !this.disposed && !!this.session && !this.session.state.won && !this.app.dialogs.anyOpen;
  }
  settle(): void {
    this.finishAnimations();
    this.clearHint();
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
  returnCards(): void {
    void this.board.render(this.session.state, { duration: 180 });
  }
  drop(from: PileId, index: number, to: PileId): boolean {
    return this.play({ t: 'move', from, index, to });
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
      if (m) this.play(m);
      else if ((s.piles[pile] ?? []).length === 0 && (s.piles.waste ?? []).length > 0) toast(t.hint.noPasses);
      return;
    }
    if (!this.app.ctx.settings.global.tapToMove) {
      this.tapSelect(pile, index);
      return;
    }
    if (index < 0 || kind === 'foundation') return; // a tap never takes a card back from a foundation
    if (!this.canPickUp(pile, index)) return;
    const m = this.session.tapAction(pile, index) ?? this.bestMoveFrom(pile, index);
    if (!m || !this.play(m)) this.shakeRun(pile, index);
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
        this.play({ t: 'move', from: sel.pile, index: sel.index, to: pile });
        return;
      }
      this.clearSelection();
      if (index < 0 || !this.canPickUp(pile, index)) return;
    }
    if (index < 0 || !this.canPickUp(pile, index)) return;
    const targets = this.targets(pile, index);
    if (!targets.length) {
      this.shakeRun(pile, index);
      return;
    }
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
  play(m: Move): boolean {
    if (!this.session || this.session.state.won) return false;
    this.finishAnimations();
    const res = this.session.play(m, this.app.ctx.settings.global.autoPlay);
    if (!res) return false;
    const ctx = this.app.ctx;
    if (res.startedNow) {
      recordStarted(ctx.stats, this.game.id, this.session.variantKey());
      ctx.saveStats();
      ctx.requestPersistence();
    }
    this.changed(res.entry, 'play');
    if (res.wonNow) this.onWin();
    return true;
  }

  undo(): void {
    if (!this.session.canUndo) return;
    this.input.cancel();
    this.finishAnimations();
    const e = this.session.undo();
    if (e) this.changed(e, 'undo');
  }

  redo(): void {
    if (!this.session.canRedo) return;
    this.input.cancel();
    this.finishAnimations();
    const e = this.session.redo();
    if (e) {
      this.changed(e, 'redo');
      if (this.session.state.won) this.onWin();
    }
  }

  hint(): void {
    if (!this.session || this.session.state.won) return;
    this.input.cancel();
    this.finishAnimations();
    this.clearSelection();
    this.clearHint();
    const m = this.session.hint();
    const s = this.session.state;
    if (!m) {
      if (this.session.isStuck()) this.showStuck();
      else toast(t.hint.none);
      return;
    }
    const stockId = this.pileOfKind('stock');
    const cards: CardId[] = [];
    const piles: PileId[] = [];
    if (m.t === 'draw' || m.t === 'recycle') {
      const stock = stockId ? (s.piles[stockId] ?? []) : [];
      const top = stock[stock.length - 1];
      if (top !== undefined) cards.push(top);
      else if (stockId) piles.push(stockId);
      toast(m.t === 'draw' ? t.hint.draw : t.hint.recycle);
    } else if (m.t === 'move') {
      cards.push(...(s.piles[m.from] ?? []).slice(m.index));
      const dst = s.piles[m.to] ?? [];
      const top = dst[dst.length - 1];
      if (top !== undefined) cards.push(top);
      else piles.push(m.to);
    }
    this.board.mark('hint', cards, piles);
    this.hintTimer = window.setTimeout(() => this.clearHint(), 1800);
  }

  private clearHint(): void {
    clearTimeout(this.hintTimer);
    this.board.clearMarks('hint');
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

  /* ================================================================ state change → view */

  private changed(entry: HistoryEntry, kind: 'play' | 'undo' | 'redo' | 'auto'): void {
    this.ver++;
    this.clearSelection();
    this.clearHint();
    this.updateUi();
    this.scheduleSave();
    const anim = kind === 'undo' ? this.board.render(this.session.state, { duration: 200 }) : this.animateEntry(entry, kind === 'auto' ? 90 : 110);
    const v = this.ver;
    this.sequence = anim.then(() => {
      if (v === this.ver) this.sequence = null;
    });
    if (kind === 'play') {
      void anim.then(() => {
        if (v === this.ver && !this.disposed && !this.session.state.won && this.stuckShownAt !== v && this.session.isStuck()) {
          this.stuckShownAt = v;
          this.showStuck();
        }
      });
    }
  }

  /** Animates the steps of an entry one after another (player move, then autoplay). */
  private animateEntry(entry: HistoryEntry, gap: number): Promise<void> {
    const token = ++this.animToken;
    if (entry.steps.length <= 1 || this.board.motion === 'off') return this.board.render(this.session.state);
    const sim = cloneState(this.session.state);
    undoEntry(sim, entry);
    const run = async (): Promise<void> => {
      let last: Promise<void> = Promise.resolve();
      for (let i = 0; i < entry.steps.length; i++) {
        if (token !== this.animToken || this.disposed) return;
        applyEffects(sim, (entry.steps[i] as HistoryEntry['steps'][number]).effects);
        last = this.board.render(i === entry.steps.length - 1 ? this.session.state : sim, { duration: i === 0 ? 200 : 170 });
        if (i < entry.steps.length - 1) await wait(i === 0 ? 150 : gap);
      }
      await last;
    };
    return run();
  }

  /** Ends any running animation sequence immediately (state is already final). */
  private finishAnimations(): void {
    if (this.sequence || this.board.animating) {
      this.animToken++;
      this.sequence = null;
      if (this.session && !this.session.state.won) void this.board.render(this.session.state, { animate: false });
      else this.board.finish();
    }
  }

  private onResize(): void {
    if (!this.session || this.disposed) return;
    this.input.cancel();
    if (this.session.state.won && this.celebration) return;
    this.animToken++;
    this.sequence = null;
    void this.board.render(this.session.state, { animate: false });
  }

  private updateUi(): void {
    const s = this.session.state;
    this.hud.moves.textContent = String(s.moves);
    this.hud.time.textContent = t.fmtTime(s.timeMs);
    const score = this.session.score();
    this.hud.scoreWrap.hidden = score === null;
    if (score !== null) this.hud.score.textContent = t.fmtInt(score);
    const label = this.game.variantLabel(this.session.opts);
    this.hud.tag.textContent = label;
    this.hud.tag.title = label; // the tag may be shortened with "…" on narrow screens
    this.btn.undo.disabled = !this.session.canUndo;
    this.btn.redo.disabled = !this.session.canRedo;
    this.btn.hint.disabled = s.won;
    this.autoBtn.hidden = !(this.app.ctx.settings.global.autoComplete && this.session.canAutoComplete());
    const stock = this.pileOfKind('stock');
    if (stock) {
      const done = (s.piles[stock] ?? []).length === 0 && !this.session.isLegal({ t: 'recycle' });
      this.board.slotElement(stock)?.classList.toggle('done', done);
    }
  }

  /* ================================================================ new game / restart */

  get inProgress(): boolean {
    return !!this.session && this.session.flags.counted && !this.session.state.won;
  }

  requestNewGame(): void {
    this.input.cancel();
    this.finishAnimations();
    if (!this.inProgress) {
      this.newGame();
      return;
    }
    this.app.dialogs.open({
      name: 'confirm-new',
      title: t.confirm.newTitle,
      body: [h('p', {}, t.confirm.newText)],
      role: 'alertdialog',
      kind: 'center',
      actions: [[{ label: t.confirm.keepPlaying }, { label: t.confirm.newYes, primary: true, id: 'confirm-yes', onClick: () => this.newGame() }]],
    });
  }

  requestRestart(): void {
    this.input.cancel();
    this.finishAnimations();
    const go = (): void => this.newGame(this.session.seed, this.session.opts, this.session.flags.counted || this.session.flags.restarted);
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

  /** Starts a new deal (counts the running game as abandoned). */
  newGame(seed: number = randomSeed(), opts: object = this.nextOptions(), restarted = false): void {
    if (this.inProgress) {
      recordAbandoned(this.app.ctx.stats, this.game.id, this.session.variantKey());
      this.app.ctx.saveStats();
    }
    this.deal(seed, opts, restarted);
  }

  private deal(seed: number, opts: object, restarted: boolean): void {
    this.input.cancel();
    this.celebration?.stop();
    this.celebration = null;
    clearCelebration(this.board);
    this.clearSelection();
    this.clearHint();
    this.animToken++;
    this.session = GameSession.deal(this.game, seed, opts, { restarted });
    this.ver++;
    this.stuckShownAt = -1;
    this.updateUi();
    this.saveNow();
    const L = this.board.computeLayout(this.session.state);
    const stock = [...L.piles.values()].find((g) => g.spec.kind === 'stock')?.spec.id;
    const tableau = [...L.piles.values()].filter((g) => g.spec.kind === 'tableau').map((g) => g.spec.id);
    const nT = tableau.length || 1;
    const p = this.board.render(this.session.state, {
      duration: 260,
      ...(stock ? { dealFrom: stock } : {}),
      delay: (_c, pos) => {
        const k = tableau.indexOf(pos.pile);
        return k < 0 ? 0 : (pos.index * nT + k) * 24;
      },
    });
    const v = this.ver;
    this.sequence = p.then(() => {
      if (v === this.ver) this.sequence = null;
    });
  }

  /* ================================================================ win / stuck */

  private onWin(): void {
    const ctx = this.app.ctx;
    const s = this.session.state;
    const rec = recordWin(ctx.stats, this.game.id, this.session.variantKey(), {
      timeMs: s.timeMs,
      moves: s.moves,
      score: this.session.score(),
      countsForRecords: !this.session.flags.restarted,
    });
    ctx.saveStats();
    clearSavedGame(ctx.kv, this.game.id);
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    this.updateUi();
    const v = this.ver;
    const after = this.sequence ?? Promise.resolve();
    void after.then(async () => {
      if (v !== this.ver || this.disposed) return;
      this.celebration = celebrate(this.board);
      await this.celebration.done;
      if (v !== this.ver || this.disposed) return;
      const lines: (Node | string)[] = [h('p', { class: 'big', 'data-win': 'summary' }, t.win.summary(s.timeMs, s.moves))];
      const score = this.session.score();
      if (score !== null) lines.push(h('p', {}, t.win.score(score)));
      if (this.session.flags.restarted) lines.push(h('p', { class: 'note' }, t.win.restarted));
      else {
        if (rec.newBestTime) lines.push(h('p', {}, t.win.newBestTime));
        if (rec.newFewestMoves) lines.push(h('p', {}, t.win.newFewestMoves));
      }
      this.app.dialogs.open({
        name: 'win',
        title: t.win.title,
        className: 'win-panel',
        body: lines,
        // Closed with Back / outside tap: put the cards on their foundations instead of
        // leaving the rosette frozen over the empty slots.
        onClose: () => this.settleWonBoard(v),
        actions: [[{ label: t.win.newGame, primary: true, id: 'win-new', onClick: () => this.newGame() }], [{ label: t.win.home, onClick: () => this.app.goLauncher() }]],
      });
    });
  }

  private settleWonBoard(v: number): void {
    if (v !== this.ver || this.disposed || !this.session.state.won) return;
    this.celebration?.stop();
    this.celebration = null;
    clearCelebration(this.board);
    void this.board.render(this.session.state, { duration: this.board.motion === 'off' ? 0 : 320 });
  }

  private showStuck(): void {
    if (this.app.dialogs.anyOpen) return;
    this.app.dialogs.open({
      name: 'stuck',
      title: t.stuck.title,
      body: [h('p', {}, t.stuck.text)],
      role: 'alertdialog',
      kind: 'center',
      actions: [
        [{ label: t.stuck.undo, primary: true, disabled: !this.session.canUndo, onClick: () => this.undo() }],
        [
          { label: t.stuck.restart, onClick: () => this.newGame(this.session.seed, this.session.opts, true) },
          { label: t.stuck.newGame, onClick: () => this.newGame() },
        ],
        [{ label: t.stuck.look }],
      ],
    });
  }

  /* ================================================================ menu */

  openMenu(): void {
    this.input.cancel();
    this.finishAnimations();
    this.clearSelection();
    const d = this.app.dialogs;
    const handle = d.open({
      name: 'menu',
      title: this.game.meta.title,
      body: [h('p', { class: 'note', 'data-deal': String(this.session.seed) }, t.menu.dealNumber(formatDealNumber(this.session.seed)))],
      actions: [
        [
          { label: t.menu.newGame, primary: true, id: 'menu-new', onClick: () => this.requestNewGame() },
          { label: t.menu.restart, id: 'menu-restart', onClick: () => this.requestRestart() },
        ],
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
    if (!this.session.flags.counted && this.game.variantKey(next) + JSON.stringify(next) !== this.game.variantKey(this.session.opts) + JSON.stringify(this.session.opts)) {
      this.session = GameSession.deal(this.game, this.session.seed, next, { restarted: this.session.flags.restarted });
      this.ver++;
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
    return !!s && s.started && !s.won && !document.hidden && !this.app.dialogs.anyOpen && !this.disposed;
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
    if (this.session.state.won) return;
    saveGame(this.app.ctx.kv, this.session);
  }

  /** True when no drag, animation or celebration is in progress (safe to reload). */
  isIdle(): boolean {
    return !this.input.busy && !this.sequence && !this.board.animating;
  }

  /* ================================================================ test hooks */

  debugState(): SerializedState {
    return serializeState(this.session.state);
  }

  /** Replaces the board with a given state (E2E: near-won positions). */
  debugLoadState(x: SerializedState, opts?: object): boolean {
    const o = opts ? this.game.normalizeOptions(opts) : this.session.opts;
    const s = deserializeState(x, { nCards: this.game.nCards, pileIds: this.game.pileIds(o) });
    if (!s || (this.game.validateState && !this.game.validateState(s, o))) return false;
    this.input.cancel();
    this.animToken++;
    this.session = new GameSession(this.game, o, this.session.seed, s, undefined, { counted: s.started });
    this.ver++;
    void this.board.render(s, { animate: false });
    this.updateUi();
    this.saveNow();
    return true;
  }
}
