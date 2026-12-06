/**
 * Pyramide rules as pure functions over the generic GameState (docs/analyse/schnelle-spiele.md
 * §2, §5).
 *
 * Piles: 'p0'…'p27' (a pyramid of 7 rows, one card each, all face up; row r has r + 1 places,
 * position r(r+1)/2 + i), 'stock' (face down), 'open' (the one face-up "aufgedeckte Karte"),
 * 'waste' (face up) and 'out' ("Abgeräumt"). Free cards: a pyramid card whose two covering places
 * are empty, the open card and the waste top. Two free cards whose ranks sum to 13 leave together
 * (`{ t: 'move', from: A, index: top, to: B }`, either direction), a free King alone (`to: 'out'`).
 * A draw moves the open card onto the waste and opens the next stock card; a recycle (stock empty,
 * passes left) turns the waste back into the stock in the same order. Won when the pyramid is
 * cleared.
 *
 * Counters: 'chain' (removals since the last draw/recycle), 'score' (pyramid card in row r
 * (1 = apex) (8 − r)·5, talon card 5; clear +500 and +100 per unused pass), 'pass' (passes
 * started, 1 at the deal).
 */

import { newDeck, rankOf, type CardId } from '../../engine/card';
import { flipCard, moveCards, push, setCounter, type Effect, type Move } from '../../engine/moves';
import { shuffledDeckV1 } from '../../engine/rng';
import { SCORE, addScore } from '../../engine/scoring';
import { createState, type GameState, type PileId } from '../../engine/state';
import type { PyramidOptions } from './options';

export const N_CARDS = 52;
export const STOCK = 'stock';
export const OPEN = 'open';
export const WASTE = 'waste';
export const OUT = 'out';
/** Counters: removals since the last draw/recycle; passes started. */
export const CHAIN = 'chain';
export const PASS = 'pass';
export const N_POS = 28;
export const ROWS = 7;
export const POSITIONS: readonly PileId[] = Array.from({ length: N_POS }, (_, i) => `p${i}`);

export const DEAL_MIN = 1;
export const DEAL_MAX = 1_000_000;

/** Points: a talon card; the clear bonus; per unused pass (finite passes only). */
export const TALON_POINTS = 5;
export const CLEAR_BONUS = 500;
export const PASS_BONUS = 100;

const PILE_IDS: readonly PileId[] = [...POSITIONS, STOCK, OPEN, WASTE, OUT];
/** Piles whose top card may be free, in pile order (pairs list `from` = the earlier one). */
export const SOURCES: readonly PileId[] = [...POSITIONS, OPEN, WASTE];

/** All pile ids of a Pyramide state (independent of the options). Order = z order. */
export function pileIds(_o?: PyramidOptions): PileId[] {
  return PILE_IDS.slice();
}

/** Position of row r (0 = apex), place i. */
export const posAt = (r: number, i: number): number => (r * (r + 1)) / 2 + i;

/** Row (0 = apex … 6 = base) and place of position p. */
export function rowOf(p: number): { row: number; index: number } {
  let r = 0;
  while (posAt(r + 1, 0) <= p) r++;
  return { row: r, index: p - posAt(r, 0) };
}

/** Positions covering position p (§2.1); none for the base row. */
export const COVERED_BY: readonly (readonly number[])[] = Array.from({ length: N_POS }, (_, p) => {
  const { row, index } = rowOf(p);
  return row < ROWS - 1 ? [posAt(row + 1, index), posAt(row + 1, index + 1)] : [];
});

/** Points of a pyramid card at position p: (8 − r)·5 with r = 1 (apex) … 7 (base). */
export const positionPoints = (p: number): number => (7 - rowOf(p).row) * 5;

/** 'p12' → 12; anything else → -1. */
export function posOf(id: PileId): number {
  if (id.length < 2 || id[0] !== 'p') return -1;
  const n = Number(id.slice(1));
  return Number.isInteger(n) && n >= 0 && n < N_POS && `p${n}` === id ? n : -1;
}

export function piles(s: GameState, id: PileId): CardId[] {
  return s.piles[id] ?? [];
}

export function top(s: GameState, id: PileId): CardId | undefined {
  const p = s.piles[id];
  return p && p.length ? p[p.length - 1] : undefined;
}

export const chainOf = (s: GameState): number => s.counters[CHAIN] ?? 0;
export const passOf = (s: GameState): number => s.counters[PASS] ?? 1;

/** Position p is free: both covering positions are empty. */
export function isFreePos(s: GameState, p: number): boolean {
  for (const j of COVERED_BY[p] as readonly number[]) if (piles(s, POSITIONS[j] as PileId).length) return false;
  return true;
}

/** The free top card of a source pile (pyramid place, open, waste top), or undefined. */
export function freeCard(s: GameState, id: PileId): CardId | undefined {
  if (id === OPEN || id === WASTE) return top(s, id);
  const p = posOf(id);
  return p >= 0 && isFreePos(s, p) ? top(s, id) : undefined;
}

/** Index of a pile's top card (−1 when empty). */
export const topIndex = (s: GameState, id: PileId): number => piles(s, id).length - 1;

/** Cards left in the pyramid. */
export function pyramidCount(s: GameState): number {
  let n = 0;
  for (const p of POSITIONS) n += piles(s, p).length;
  return n;
}

/** May the talon be turned over now (stock empty, cards in open/waste, a pass left)? */
export function canRecycle(s: GameState, o: PyramidOptions): boolean {
  if (piles(s, STOCK).length || (!piles(s, WASTE).length && !piles(s, OPEN).length)) return false;
  return o.passes === 0 || passOf(s) < o.passes;
}

/* ------------------------------------------------------------------ deal */

/**
 * d = shuffledDeckV1(seed, newDeck(1)); p0…p27 = d[0…27] (row by row), all face up; stock =
 * d[28…51] face down (the last element is the top), then its top goes face up into `open`.
 * pass = 1.
 */
export function deal(seed: number, _o?: PyramidOptions): GameState {
  const s = createState(N_CARDS, PILE_IDS);
  const d = shuffledDeckV1(seed, newDeck(1));
  for (let i = 0; i < N_POS; i++) {
    const c = d[i] as CardId;
    (s.piles[POSITIONS[i] as PileId] as CardId[]).push(c);
    s.faceUp[c] = 1;
  }
  const stock = d.slice(N_POS);
  const open = stock.pop() as CardId;
  s.piles[STOCK] = stock;
  s.piles[OPEN] = [open];
  s.faceUp[open] = 1;
  s.counters[PASS] = 1;
  return s;
}

/** Deal number for "Neues Spiel": uniform in 1…1 000 000. */
export function randomDeal(_o: PyramidOptions, random: () => number): number {
  const n = DEAL_MIN + Math.floor(random() * (DEAL_MAX - DEAL_MIN + 1));
  return Number.isFinite(n) ? Math.max(DEAL_MIN, Math.min(DEAL_MAX, n)) : DEAL_MIN;
}

/* ------------------------------------------------------------------ legality */

/** The top card of a free source pile (index = its top). */
export function canPickUp(s: GameState, pile: PileId, index: number, _o?: PyramidOptions): boolean {
  if (s.won || index < 0 || index !== topIndex(s, pile)) return false;
  return freeCard(s, pile) !== undefined;
}

/** B is another free source whose top sums to 13 with A's card; `out` for a free King. */
export function canDrop(s: GameState, from: PileId, index: number, to: PileId, o?: PyramidOptions): boolean {
  if (from === to || !canPickUp(s, from, index, o)) return false;
  const a = rankOf(top(s, from) as CardId);
  if (to === OUT) return a === 13;
  const b = freeCard(s, to);
  return b !== undefined && a + rankOf(b) === 13;
}

export function isLegal(s: GameState, m: Move, o: PyramidOptions): boolean {
  if (s.won) return false;
  if (m.t === 'draw') return piles(s, STOCK).length > 0;
  if (m.t === 'recycle') return canRecycle(s, o);
  if (m.t !== 'move') return false;
  return canDrop(s, m.from, m.index, m.to, o);
}

/** Points for removing the top card of pile `id`. */
const pointsOf = (id: PileId): number => {
  const p = posOf(id);
  return p >= 0 ? positionPoints(p) : TALON_POINTS;
};

/* ------------------------------------------------------------------ apply */

/**
 * Pair: A's top to `out`, then B's top (B lands on top); King: A's top to `out`. Score per card,
 * chain + 1; on the winning move + 500, + 100 per unused pass (finite passes) and the whole stock
 * turns face up (top first). Draw: open → waste, the stock top face up into open, chain = 0.
 * Recycle: open → waste, the waste reversed onto the stock face down, its top face up into open,
 * pass + 1, chain = 0.
 */
export function apply(s: GameState, m: Move, o: PyramidOptions): Effect[] {
  const out: Effect[] = [];
  if (m.t === 'draw' || m.t === 'recycle') {
    if (piles(s, OPEN).length) out.push(moveCards(s, OPEN, 0, WASTE));
    if (m.t === 'recycle') {
      const waste = piles(s, WASTE).slice();
      out.push(moveCards(s, WASTE, 0, STOCK, { reversed: true }));
      for (const c of waste.slice(1)) push(out, flipCard(s, c, false));
      push(out, setCounter(s, PASS, passOf(s) + 1));
    }
    const stock = piles(s, STOCK);
    const c = stock[stock.length - 1] as CardId;
    out.push(moveCards(s, STOCK, stock.length - 1, OPEN));
    push(out, flipCard(s, c, true), setCounter(s, CHAIN, 0));
    return out;
  }
  if (m.t !== 'move') throw new Error(`Pyramide cannot apply ${m.t}`);
  let points = pointsOf(m.from);
  out.push(moveCards(s, m.from, m.index, OUT));
  if (m.to !== OUT) {
    points += pointsOf(m.to);
    out.push(moveCards(s, m.to, topIndex(s, m.to), OUT));
  }
  push(out, setCounter(s, CHAIN, chainOf(s) + 1));
  const won = !pyramidCount(s);
  if (won) points += CLEAR_BONUS + (o.passes > 0 ? PASS_BONUS * Math.max(0, o.passes - passOf(s)) : 0);
  push(out, addScore(s, points));
  if (won) {
    const stock = piles(s, STOCK);
    for (let k = stock.length - 1; k >= 0; k--) push(out, flipCard(s, stock[k] as CardId, true));
  }
  return out;
}

/** Removals among the free cards (Kings to `out`, each pair once with `from` the earlier pile), then draw or recycle. */
export function legalMoves(s: GameState, o: PyramidOptions): Move[] {
  if (s.won) return [];
  const out: Move[] = [];
  const free = SOURCES.map((id) => freeCard(s, id));
  SOURCES.forEach((a, i) => {
    const ca = free[i];
    if (ca === undefined) return;
    const ra = rankOf(ca);
    const index = topIndex(s, a);
    if (ra === 13) out.push({ t: 'move', from: a, index, to: OUT });
    for (let j = i + 1; j < SOURCES.length; j++) {
      const cb = free[j];
      if (cb !== undefined && ra + rankOf(cb) === 13) out.push({ t: 'move', from: a, index, to: SOURCES[j] as PileId });
    }
  });
  if (piles(s, STOCK).length) out.push({ t: 'draw' });
  else if (canRecycle(s, o)) out.push({ t: 'recycle' });
  return out;
}

export function isWon(s: GameState): boolean {
  return POSITIONS.every((p) => !piles(s, p).length);
}

/** Free ranks now: a removal exists (a free King, or two free cards summing to 13). */
function removalAmong(ranks: readonly number[]): boolean {
  const seen = new Uint8Array(14);
  for (const r of ranks) {
    if (r === 13 || seen[13 - r]) return true;
    seen[r] = 1;
  }
  return false;
}

/**
 * Exact end (§5.1): not won, no removal now, and none after any sequence of draws and recycles.
 * Without a removal only the talon moves, so this simulates exactly that: up to the passes left
 * (unlimited: the rest of this pass and one full pass, after which the talon repeats).
 */
export function isOver(s: GameState, o: PyramidOptions): boolean {
  if (isWon(s)) return false;
  const pyr: number[] = [];
  for (let p = 0; p < N_POS; p++) {
    const c = top(s, POSITIONS[p] as PileId);
    if (c !== undefined && isFreePos(s, p)) pyr.push(rankOf(c));
  }
  const stock = piles(s, STOCK).slice();
  const waste = piles(s, WASTE).slice();
  let open = top(s, OPEN);
  let pass = passOf(s);
  const has = new Uint8Array(14);
  for (const r of pyr) has[r] = 1;
  const removable = (): boolean => {
    const a = open === undefined ? 0 : rankOf(open);
    const w = waste.length ? rankOf(waste[waste.length - 1] as CardId) : 0;
    if (a === 13 || w === 13) return true;
    if (a && (has[13 - a] || a + w === 13)) return true;
    return w > 0 && has[13 - w] === 1;
  };
  if (removalAmong(pyr) || removable()) return false;
  const talon = stock.length + waste.length + (open === undefined ? 0 : 1);
  let steps = (o.passes === 0 ? 2 : Math.max(1, o.passes - pass + 1)) * (talon + 1);
  while (steps-- > 0) {
    if (stock.length) {
      if (open !== undefined) waste.push(open);
      open = stock.pop();
    } else if ((waste.length || open !== undefined) && (o.passes === 0 || pass < o.passes)) {
      if (open !== undefined) waste.push(open);
      waste.reverse();
      stock.push(...waste);
      waste.length = 0;
      open = stock.pop();
      pass++;
    } else break;
    if (removable()) return false;
  }
  return true;
}

export function score(s: GameState): number {
  return s.counters[SCORE] ?? 0;
}

/**
 * Invariants for loaded states: exactly the Pyramide piles; pyramid places hold 0 or 1 face-up
 * card and are empty only when every place covering them is empty; open holds at most one card;
 * open, waste and out are face up; the stock face down (face up only on a cleared pyramid); pass ≥
 * 1, chain and score non-negative integers.
 */
export function validateState(s: GameState, _o?: PyramidOptions): boolean {
  const keys = Object.keys(s.piles);
  if (keys.length !== PILE_IDS.length || !PILE_IDS.every((id) => Array.isArray(s.piles[id]))) return false;
  if (s.faceUp.length !== N_CARDS) return false;
  for (let p = 0; p < N_POS; p++) {
    const cards = piles(s, POSITIONS[p] as PileId);
    if (cards.length > 1) return false;
    if (!cards.length && !isFreePos(s, p)) return false;
    if (cards.length && s.faceUp[cards[0] as CardId] !== 1) return false;
  }
  if (piles(s, OPEN).length > 1) return false;
  for (const id of [OPEN, WASTE, OUT]) if (piles(s, id).some((c) => s.faceUp[c] !== 1)) return false;
  const cleared = isWon(s);
  if (piles(s, STOCK).some((c) => (s.faceUp[c] === 1) !== cleared)) return false;
  const pass = s.counters[PASS] ?? 1;
  if (!Number.isInteger(pass) || pass < 1) return false;
  for (const k of [CHAIN, SCORE]) {
    const v = s.counters[k] ?? 0;
    if (!Number.isInteger(v) || v < 0) return false;
  }
  return true;
}
