/**
 * Generic game state shared by all games.
 *
 * - `piles` maps a pile id ('stock', 'waste', 'f0'…, 't0'…, 'c0'…) to its cards, bottom
 *   first: the last element is the top card (the one you see / can take).
 * - `faceUp[c]` is 1 when card `c` shows its face.
 * - `counters` holds game-specific numbers (passes used, score, deals left …). They are
 *   changed only through `counter` effects so undo works generically.
 * - `moves` counts player actions (undo restores it, like the legacy app).
 * - `timeMs`, `started` and `won` are bookkeeping owned by the session/UI, not by effects.
 *
 * Everything here is DOM-free.
 */

import type { CardId } from './card';

export type PileId = string;

export interface GameState {
  piles: Record<PileId, CardId[]>;
  faceUp: Uint8Array;
  counters: Record<string, number>;
  moves: number;
  timeMs: number;
  /** True after the first move (the game then counts as "played" in the stats). */
  started: boolean;
  won: boolean;
}

/** JSON-safe form of a GameState (faceUp as a "0101…" string). */
export interface SerializedState {
  piles: Record<PileId, CardId[]>;
  faceUp: string;
  counters: Record<string, number>;
  moves: number;
  timeMs: number;
  started: boolean;
  won: boolean;
}

export function createState(nCards: number, pileIds: readonly PileId[]): GameState {
  const piles: Record<PileId, CardId[]> = {};
  for (const id of pileIds) piles[id] = [];
  return { piles, faceUp: new Uint8Array(nCards), counters: {}, moves: 0, timeMs: 0, started: false, won: false };
}

export function cloneState(s: GameState): GameState {
  const piles: Record<PileId, CardId[]> = {};
  for (const id of Object.keys(s.piles)) piles[id] = (s.piles[id] as CardId[]).slice();
  return {
    piles,
    faceUp: s.faceUp.slice(),
    counters: { ...s.counters },
    moves: s.moves,
    timeMs: s.timeMs,
    started: s.started,
    won: s.won,
  };
}

/** Overwrites `target` in place with the contents of `src` (keeps object identity). */
export function assignState(target: GameState, src: GameState): void {
  const c = cloneState(src);
  target.piles = c.piles;
  target.faceUp = c.faceUp;
  target.counters = c.counters;
  target.moves = c.moves;
  target.timeMs = c.timeMs;
  target.started = c.started;
  target.won = c.won;
}

/** Board equality: piles, faceUp, counters, moves. Ignores timeMs/started/won unless `strict`. */
export function statesEqual(a: GameState, b: GameState, strict = false): boolean {
  const ak = Object.keys(a.piles).sort();
  const bk = Object.keys(b.piles).sort();
  if (ak.join() !== bk.join()) return false;
  for (const k of ak) {
    const pa = a.piles[k] as CardId[];
    const pb = b.piles[k] as CardId[];
    if (pa.length !== pb.length) return false;
    for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return false;
  }
  if (a.faceUp.length !== b.faceUp.length) return false;
  for (let i = 0; i < a.faceUp.length; i++) if (a.faceUp[i] !== b.faceUp[i]) return false;
  const ck = new Set([...Object.keys(a.counters), ...Object.keys(b.counters)]);
  for (const k of ck) if ((a.counters[k] ?? 0) !== (b.counters[k] ?? 0)) return false;
  if (a.moves !== b.moves) return false;
  if (strict && (a.timeMs !== b.timeMs || a.started !== b.started || a.won !== b.won)) return false;
  return true;
}

export function pile(s: GameState, id: PileId): CardId[] {
  const p = s.piles[id];
  if (!p) throw new Error(`Unknown pile '${id}'`);
  return p;
}

export function topCard(s: GameState, id: PileId): CardId | undefined {
  const p = s.piles[id];
  return p && p.length ? p[p.length - 1] : undefined;
}

export interface CardLocation {
  pile: PileId;
  index: number;
}

export function findCard(s: GameState, c: CardId): CardLocation | null {
  for (const id of Object.keys(s.piles)) {
    const i = (s.piles[id] as CardId[]).indexOf(c);
    if (i >= 0) return { pile: id, index: i };
  }
  return null;
}

export function isFaceUp(s: GameState, c: CardId): boolean {
  return s.faceUp[c] === 1;
}

/** All cards on the board (in pile order). */
export function allCards(s: GameState): CardId[] {
  const out: CardId[] = [];
  for (const id of Object.keys(s.piles)) out.push(...(s.piles[id] as CardId[]));
  return out;
}

export function serializeState(s: GameState): SerializedState {
  const piles: Record<PileId, CardId[]> = {};
  for (const id of Object.keys(s.piles)) piles[id] = (s.piles[id] as CardId[]).slice();
  let faceUp = '';
  for (let i = 0; i < s.faceUp.length; i++) faceUp += s.faceUp[i] ? '1' : '0';
  return { piles, faceUp, counters: { ...s.counters }, moves: s.moves, timeMs: s.timeMs, started: s.started, won: s.won };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNonNegInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;

/**
 * Validating decoder. Checks shape only: exactly the expected piles, every card id in
 * 0…nCards-1 exactly once, faceUp of the right length. Game-specific invariants are
 * checked by `GameModule.validateState`. Returns null for anything malformed.
 */
export function deserializeState(x: unknown, expect: { nCards: number; pileIds: readonly PileId[] }): GameState | null {
  if (!isObj(x) || !isObj(x.piles)) return null;
  const rawPiles = x.piles;
  const keys = Object.keys(rawPiles);
  if (keys.length !== expect.pileIds.length || !expect.pileIds.every((id) => keys.includes(id))) return null;
  const seen = new Uint8Array(expect.nCards);
  let count = 0;
  const piles: Record<PileId, CardId[]> = {};
  for (const id of expect.pileIds) {
    const p = rawPiles[id];
    if (!Array.isArray(p)) return null;
    for (const c of p) {
      if (!isNonNegInt(c) || c >= expect.nCards || seen[c]) return null;
      seen[c] = 1;
      count++;
    }
    piles[id] = (p as number[]).slice();
  }
  if (count !== expect.nCards) return null;
  if (typeof x.faceUp !== 'string' || x.faceUp.length !== expect.nCards || !/^[01]*$/.test(x.faceUp)) return null;
  const faceUp = new Uint8Array(expect.nCards);
  for (let i = 0; i < expect.nCards; i++) faceUp[i] = x.faceUp.charCodeAt(i) === 49 ? 1 : 0;
  const counters: Record<string, number> = {};
  if (x.counters !== undefined) {
    if (!isObj(x.counters)) return null;
    for (const [k, v] of Object.entries(x.counters)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) return null;
      counters[k] = v;
    }
  }
  if (!isNonNegInt(x.moves)) return null;
  const timeMs = isNonNegInt(x.timeMs) ? x.timeMs : 0;
  return { piles, faceUp, counters, moves: x.moves, timeMs, started: x.started === true, won: x.won === true };
}
