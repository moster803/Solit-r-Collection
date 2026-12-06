/**
 * Moves and effects.
 *
 * A `Move` is what the player (or autoplay/hint/solver) wants to do. Games implement
 * only the forward direction: `GameModule.apply(state, move)` mutates the state and
 * returns the list of atomic `Effect`s it performed. Because every effect is invertible,
 * undo and redo are generic (`revertEffects` / `applyEffects`) and the renderer can
 * animate each effect (card moves, flips) in order — also backwards for undo.
 *
 * Games must mutate state ONLY through the helpers below (`moveCards`, `flipCard`,
 * `setCounter`) so that the returned effects always match what happened.
 */

import type { GameModule } from '../games/types';
import type { CardId } from './card';
import { assignState, cloneState, type GameState, type PileId } from './state';

export type Move =
  /**
   * Take cards `index…top` from pile `from` and put them on `to`. Quick games: TriPeaks/Golf play
   * a card onto the waste this way; a Pyramide pair is a `move` of A onto its partner B ("pair A
   * with the top of B", both cards go to the "Abgeräumt" pile), a King alone is a `move` to it.
   */
  | { t: 'move'; from: PileId; index: number; to: PileId }
  /** Turn stock card(s) over onto the waste. */
  | { t: 'draw' }
  /** Turn the waste back over into the stock (a new pass). */
  | { t: 'recycle' }
  /** Deal one card onto each tableau column (Spider family). */
  | { t: 'dealRow' }
  /** Remove cards from play (Pyramid pairs, Golf/TriPeaks to waste are 'move'). */
  | { t: 'remove'; cards: CardId[] }
  /** Escape hatch for game-specific actions. `data` must be JSON-serialisable. */
  | { t: 'custom'; name: string; data?: unknown };

export type Effect =
  /**
   * `cards` were taken from `from` at `fromIndex` (in their order there) and appended to
   * `to`. With `reversed`, they were appended in reverse order (turning a pile over:
   * stock → waste on draw, waste → stock on recycle).
   */
  | { t: 'move'; cards: CardId[]; from: PileId; fromIndex: number; to: PileId; reversed?: boolean }
  /** Card `card` was turned to `up` (it was `!up` before). */
  | { t: 'flip'; card: CardId; up: boolean }
  /** `counters[key]` changed from `from` to `to`. */
  | { t: 'counter'; key: string; from: number; to: number }
  /** The move counter changed. Added by the engine (`applyMove`), not by games. */
  | { t: 'moves'; from: number; to: number }
  /** Whole-board replacement. Only used for undo entries migrated from the legacy app. */
  | { t: 'restore'; before: GameState; after: GameState };

export class EffectMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EffectMismatchError';
  }
}

export class IllegalMoveError extends Error {
  constructor(public readonly move: Move) {
    super(`Illegal move: ${describeMove(move)}`);
    this.name = 'IllegalMoveError';
  }
}

function getPile(s: GameState, id: PileId): CardId[] {
  const p = s.piles[id];
  if (!p) throw new EffectMismatchError(`Unknown pile '${id}'`);
  return p;
}

/* ------------------------------------------------------------------ helpers for games */

/**
 * Moves `count` cards (default: all from `fromIndex` to the top) from `from` onto `to`.
 * Mutates `s` and returns the matching effect.
 */
export function moveCards(
  s: GameState,
  from: PileId,
  fromIndex: number,
  to: PileId,
  opts: { reversed?: boolean; count?: number } = {},
): Effect {
  const src = getPile(s, from);
  const count = opts.count ?? src.length - fromIndex;
  if (fromIndex < 0 || count <= 0 || fromIndex + count > src.length) {
    throw new EffectMismatchError(`moveCards: bad range ${from}[${fromIndex}+${count}] (len ${src.length})`);
  }
  const e: Effect = { t: 'move', cards: src.slice(fromIndex, fromIndex + count), from, fromIndex, to };
  if (opts.reversed) e.reversed = true;
  applyEffect(s, e);
  return e;
}

/** Turns a card; returns null (no effect) if it already shows that side. */
export function flipCard(s: GameState, card: CardId, up: boolean): Effect | null {
  if ((s.faceUp[card] === 1) === up) return null;
  const e: Effect = { t: 'flip', card, up };
  applyEffect(s, e);
  return e;
}

/** Sets a counter; returns null if unchanged. */
export function setCounter(s: GameState, key: string, value: number): Effect | null {
  const from = s.counters[key] ?? 0;
  if (from === value) return null;
  const e: Effect = { t: 'counter', key, from, to: value };
  applyEffect(s, e);
  return e;
}

/** Pushes non-null effects into `out` (convenience for games). */
export function push(out: Effect[], ...es: (Effect | null)[]): Effect[] {
  for (const e of es) if (e) out.push(e);
  return out;
}

/* ------------------------------------------------------------------ generic apply / revert */

/** Re-applies an effect (redo / replay). Throws EffectMismatchError if the state disagrees. */
export function applyEffect(s: GameState, e: Effect): void {
  switch (e.t) {
    case 'move': {
      const src = getPile(s, e.from);
      const dst = getPile(s, e.to);
      const n = e.cards.length;
      for (let i = 0; i < n; i++) {
        if (src[e.fromIndex + i] !== e.cards[i]) throw new EffectMismatchError(`move: ${e.from}[${e.fromIndex + i}] is not ${e.cards[i]}`);
      }
      src.splice(e.fromIndex, n);
      if (e.reversed) for (let i = n - 1; i >= 0; i--) dst.push(e.cards[i] as CardId);
      else dst.push(...e.cards);
      return;
    }
    case 'flip':
      if (e.card < 0 || e.card >= s.faceUp.length) throw new EffectMismatchError(`flip: no card ${e.card}`);
      s.faceUp[e.card] = e.up ? 1 : 0;
      return;
    case 'counter':
      s.counters[e.key] = e.to;
      return;
    case 'moves':
      s.moves = e.to;
      return;
    case 'restore':
      assignBoard(s, e.after);
      return;
  }
}

/** Inverts an effect (undo). Throws EffectMismatchError if the state disagrees. */
export function revertEffect(s: GameState, e: Effect): void {
  switch (e.t) {
    case 'move': {
      const src = getPile(s, e.from);
      const dst = getPile(s, e.to);
      const n = e.cards.length;
      if (dst.length < n) throw new EffectMismatchError(`revert move: ${e.to} too short`);
      const removed = dst.splice(dst.length - n, n);
      if (e.reversed) removed.reverse();
      for (let i = 0; i < n; i++) {
        if (removed[i] !== e.cards[i]) throw new EffectMismatchError(`revert move: top of ${e.to} does not match`);
      }
      if (e.fromIndex > src.length) throw new EffectMismatchError(`revert move: ${e.from} too short`);
      src.splice(e.fromIndex, 0, ...e.cards);
      return;
    }
    case 'flip':
      s.faceUp[e.card] = e.up ? 0 : 1;
      return;
    case 'counter':
      s.counters[e.key] = e.from;
      return;
    case 'moves':
      s.moves = e.from;
      return;
    case 'restore':
      assignBoard(s, e.before);
      return;
  }
}

export function applyEffects(s: GameState, effects: readonly Effect[]): void {
  for (const e of effects) applyEffect(s, e);
}

export function revertEffects(s: GameState, effects: readonly Effect[]): void {
  for (let i = effects.length - 1; i >= 0; i--) revertEffect(s, effects[i] as Effect);
}

/** Copies the board part (piles, faceUp, counters, moves) but keeps time/started/won. */
function assignBoard(s: GameState, src: GameState): void {
  const keep = { timeMs: s.timeMs, started: s.started, won: s.won };
  assignState(s, src);
  Object.assign(s, keep);
}

/** Builds a 'restore' effect from two board snapshots (legacy undo entries). */
export function restoreEffect(before: GameState, after: GameState): Effect {
  return { t: 'restore', before: cloneState(before), after: cloneState(after) };
}

/* ------------------------------------------------------------------ engine entry point */

/**
 * Applies one move through the game and adds the engine's 'moves' effect. Throws if illegal.
 * `count: false` (forced follow-ups, see `GameModule.followUp`) leaves the move counter alone
 * and adds no 'moves' effect.
 */
export function applyMove<O extends object>(
  game: GameModule<O>,
  s: GameState,
  m: Move,
  o: O,
  opts?: { count?: boolean },
): { move: Move; effects: Effect[] } {
  if (!game.isLegal(s, m, o)) throw new IllegalMoveError(m);
  const effects = game.apply(s, m, o);
  if (opts?.count === false) return { move: m, effects };
  const from = s.moves;
  s.moves = from + 1;
  effects.push({ t: 'moves', from, to: from + 1 });
  return { move: m, effects };
}

/* ------------------------------------------------------------------ misc */

export function movesEqual(a: Move, b: Move): boolean {
  if (a.t !== b.t) return false;
  switch (a.t) {
    case 'move': {
      const m = b as typeof a;
      return a.from === m.from && a.index === m.index && a.to === m.to;
    }
    case 'remove': {
      const m = b as typeof a;
      return a.cards.length === m.cards.length && a.cards.every((c, i) => c === m.cards[i]);
    }
    case 'custom':
      return JSON.stringify(a) === JSON.stringify(b);
    default:
      return true;
  }
}

export function describeMove(m: Move): string {
  switch (m.t) {
    case 'move':
      return `${m.from}[${m.index}]→${m.to}`;
    case 'remove':
      return `remove(${m.cards.join(',')})`;
    case 'custom':
      return `custom:${m.name}`;
    default:
      return m.t;
  }
}

/** Light structural check for moves read from storage. */
export function isMove(x: unknown): x is Move {
  if (typeof x !== 'object' || x === null) return false;
  const m = x as Record<string, unknown>;
  switch (m.t) {
    case 'move':
      return typeof m.from === 'string' && typeof m.to === 'string' && Number.isInteger(m.index) && (m.index as number) >= 0;
    case 'draw':
    case 'recycle':
    case 'dealRow':
      return true;
    case 'remove':
      return Array.isArray(m.cards) && m.cards.every((c) => Number.isInteger(c));
    case 'custom':
      return typeof m.name === 'string';
    default:
      return false;
  }
}

/** Collects the cards an effect list touches (for the renderer to know what to animate). */
export function touchedCards(effects: readonly Effect[]): Set<CardId> {
  const out = new Set<CardId>();
  for (const e of effects) {
    if (e.t === 'move') e.cards.forEach((c) => out.add(c));
    else if (e.t === 'flip') out.add(e.card);
  }
  return out;
}
