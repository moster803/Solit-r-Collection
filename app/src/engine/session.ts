/**
 * GameSession: one running game = module + options + seed + state + undo/redo history.
 *
 * This is the object the UI talks to. It is DOM-free; the UI animates the `steps`
 * returned by play/undo/redo/autoComplete and reacts to `startedNow` / `wonNow`
 * (stats). Time is ticked by the UI (`state.timeMs`), it is not part of undo.
 */

import type { GameModule, TapResult } from '../games/types';
import { drainFollowUps, nextAutoMove, planAutoComplete, type AutoPlayPolicy } from './autoplay';
import { History, type HistoryEntry, type Step } from './history';
import { bestHint, movesFrom } from './hints';
import { applyMove, type Move } from './moves';
import { cloneState, type GameState, type PileId } from './state';


export interface PlayResult {
  entry: HistoryEntry;
  /** First move of this game: count it as "played" in the stats. */
  startedNow: boolean;
  /** This move won the game. */
  wonNow: boolean;
}

export interface SessionFlags {
  /** Deal was restarted ("Partie neu starten"): don't count best time / fewest moves. */
  restarted: boolean;
  /** Stats already counted this game as played (survives undo back to move 0). */
  counted: boolean;
  /**
   * The player took help in this deal: undo (`undo`/`undoMany`) or a hint that was SHOWN (set by
   * the game screen; the silent pre-solve does not count). Achievements ("Ohne Netz") read it.
   */
  assisted: boolean;
}

/** Safety cap for autoplay chains after a single move. */
const MAX_AUTO_CHAIN = 104;

/** Board key for following a multi-move hint plan (time/score/move count ignored); also the solver caches' key. */
export function planKey(s: GameState): string {
  return JSON.stringify(s.piles) + String(s.faceUp.join(''));
}

export class GameSession<O extends object> {
  readonly flags: SessionFlags;
  /** Active multi-move hint: `keys[i]` is the board on which `moves[i]` is the hint. */
  private plan: { keys: string[]; moves: Move[] } | null = null;

  constructor(
    readonly game: GameModule<O>,
    readonly opts: O,
    readonly seed: number,
    readonly state: GameState,
    readonly history: History = new History(),
    flags: Partial<SessionFlags> = {},
  ) {
    this.flags = { restarted: flags.restarted ?? false, counted: flags.counted ?? state.started, assisted: flags.assisted ?? false };
  }

  /** New game from a seed. */
  static deal<O extends object>(game: GameModule<O>, seed: number, opts: O, flags: Partial<SessionFlags> = {}): GameSession<O> {
    return new GameSession(game, opts, seed, game.deal(seed, opts), new History(), flags);
  }

  get canUndo(): boolean {
    return !this.state.won && this.history.canUndo;
  }
  get canRedo(): boolean {
    return !this.state.won && this.history.canRedo;
  }

  isLegal(m: Move): boolean {
    return !this.state.won && this.game.isLegal(this.state, m, this.opts);
  }

  /**
   * Plays a move (plus its forced follow-ups and the automatic foundation moves it triggers
   * under `autoPlay`) as one undo step. Returns null (and changes nothing) if the move is illegal or the game is over.
   */
  play(m: Move, autoPlay: AutoPlayPolicy = 'off'): PlayResult | null {
    if (!this.isLegal(m)) return null;
    const steps: Step[] = [applyMove(this.game, this.state, m, this.opts)];
    steps.push(...drainFollowUps(this.game, this.state, this.opts));
    this.chainAuto(steps, autoPlay);
    return this.commit({ kind: 'player', steps });
  }

  /** Runs automatic foundation moves without a preceding player move (e.g. after load). */
  autoPlayNow(autoPlay: AutoPlayPolicy): PlayResult | null {
    if (this.state.won) return null;
    const steps: Step[] = [];
    this.chainAuto(steps, autoPlay);
    return steps.length ? this.commit({ kind: 'player', steps }) : null;
  }

  /** True when the auto-complete button should be offered. */
  canAutoComplete(): boolean {
    if (this.state.won || !this.game.canAutoComplete) return false;
    return this.game.canAutoComplete(this.state, this.opts);
  }

  /** Plays the whole auto-complete run as ONE undo step, or returns null if it would not win. */
  autoComplete(): PlayResult | null {
    if (this.state.won) return null;
    const plan = planAutoComplete(this.game, this.state, this.opts);
    if (!plan) return null;
    const steps: Step[] = [];
    for (const m of plan) {
      steps.push(applyMove(this.game, this.state, m, this.opts));
      steps.push(...drainFollowUps(this.game, this.state, this.opts));
    }
    return this.commit({ kind: 'auto', steps });
  }

  undo(): HistoryEntry | null {
    if (this.state.won) return null;
    const e = this.history.undo(this.state);
    if (e) this.flags.assisted = true;
    return e;
  }

  /**
   * Takes back the newest `n` entries as `n` ordinary undo steps (each one stays on the redo
   * stack, so "Vor" replays them one by one). Returns the entries taken back, newest first.
   */
  undoMany(n: number): HistoryEntry[] {
    const out: HistoryEntry[] = [];
    for (let i = 0; i < n; i++) {
      const e = this.undo();
      if (!e) break;
      out.push(e);
    }
    return out;
  }

  redo(): HistoryEntry | null {
    if (this.state.won) return null;
    const e = this.history.redo(this.state);
    if (e && this.game.isWon(this.state)) this.state.won = true;
    return e;
  }

  /**
   * The move to suggest, or null when nothing helps. Single moves are ranked by the
   * game's `hintScore`; when none scores, the game's `hintPlan` is followed step by step
   * (the plan wins over single moves while the board is still on it, so a card taken
   * back from a foundation is not immediately suggested to go up again).
   */
  hint(): Move | null {
    if (this.state.won) return null;
    const planned = this.planHint();
    if (planned) return planned;
    const single = bestHint(this.game, this.state, this.opts);
    if (single || !this.game.hintPlan) return single;
    const moves = this.game.hintPlan(this.state, this.opts);
    if (!moves?.length) return null;
    return this.storePlan(moves);
  }

  /**
   * The plan part of `hint()`: the active plan's move for this board (any board the plan
   * passes through, so the player's own autoplay does not lose it), else null; a plan the
   * board has left is dropped.
   */
  planHint(): Move | null {
    if (this.state.won || !this.plan) return null;
    const i = this.plan.keys.indexOf(planKey(this.state));
    const m = i >= 0 ? this.plan.moves[i] : undefined;
    if (m && this.isLegal(m)) return m;
    this.plan = null;
    return null;
  }

  /** The active plan from this board on (its next move first), or [] when no plan passes through this board. */
  planAhead(): readonly Move[] {
    if (!this.plan) return [];
    const i = this.plan.keys.indexOf(planKey(this.state));
    return i >= 0 ? this.plan.moves.slice(i) : [];
  }

  /**
   * Adopts a multi-move plan (e.g. a solver's solution) as the hint plan. The moves are
   * simulated on a copy with `applyMove` (plus forced follow-ups, which plans never list); if any step is illegal nothing is kept and the
   * result is null. Otherwise returns the first move (later `hint()` / `planHint()` calls
   * follow the plan while the board stays on it).
   */
  adoptPlan(moves: Move[]): Move | null {
    this.plan = null;
    if (this.state.won || !moves.length) return null;
    return this.storePlan(moves);
  }

  /** Simulates `moves` from the current board (applyMove throws on an illegal step) and stores them as the plan. */
  private storePlan(moves: Move[]): Move | null {
    const sim = cloneState(this.state);
    const keys: string[] = [];
    try {
      for (const m of moves) {
        keys.push(planKey(sim));
        applyMove(this.game, sim, m, this.opts);
        drainFollowUps(this.game, sim, this.opts);
      }
    } catch {
      return null;
    }
    this.plan = { keys, moves };
    return moves[0] ?? null;
  }

  /** Board key of the current state (time, score and move count ignored), e.g. for hint caches. */
  boardKey(): string {
    return planKey(this.state);
  }

  legalMoves(): Move[] {
    return this.state.won ? [] : this.game.legalMoves(this.state, this.opts);
  }

  /** Legal drop targets for the run starting at pile[index]. */
  movesFrom(pile: PileId, index: number): Move[] {
    return this.state.won ? [] : movesFrom(this.game, this.state, this.opts, pile, index);
  }

  /** The game's single-tap move for pile[index], or null (UI: shake). A 'select' answer is null here. */
  tapAction(pile: PileId, index: number): Move | null {
    const r = this.tapResult(pile, index);
    return r === 'select' ? null : r;
  }

  /** The game's full tap answer: a move, null (refuse) or 'select' (wait for a partner, Pyramide). */
  tapResult(pile: PileId, index: number): TapResult {
    if (this.state.won || !this.game.tapAction) return null;
    return this.game.tapAction(this.state, pile, index, this.opts);
  }

  /** "Keine sinnvollen Züge mehr" — heuristic, never call it lost. `thorough`: see GameModule.isStuck. */
  isStuck(thorough = false): boolean {
    if (this.state.won || !this.game.isStuck) return false;
    return thorough ? this.game.isStuck(this.state, this.opts, true) : this.game.isStuck(this.state, this.opts);
  }

  score(): number | null {
    return this.game.score ? this.game.score(this.state, this.opts, this.state.timeMs) : null;
  }

  variantKey(): string {
    return this.game.variantKey(this.opts);
  }

  private chainAuto(steps: Step[], autoPlay: AutoPlayPolicy): void {
    for (let i = 0; i < MAX_AUTO_CHAIN && !this.game.isWon(this.state); i++) {
      const am = nextAutoMove(this.game, this.state, this.opts, autoPlay);
      if (!am || !this.game.isLegal(this.state, am, this.opts)) break;
      steps.push(applyMove(this.game, this.state, am, this.opts));
      steps.push(...drainFollowUps(this.game, this.state, this.opts));
    }
  }

  private commit(entry: HistoryEntry): PlayResult {
    this.history.push(entry);
    const startedNow = !this.flags.counted;
    this.flags.counted = true;
    this.state.started = true;
    const wonNow = !this.state.won && this.game.isWon(this.state);
    if (wonNow) this.state.won = true;
    return { entry, startedNow, wonNow };
  }
}
