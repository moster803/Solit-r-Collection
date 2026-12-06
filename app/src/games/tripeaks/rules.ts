/**
 * TriPeaks rules as pure functions over the generic GameState (docs/analyse/schnelle-spiele.md
 * §2, §3).
 *
 * Piles: 'p0'…'p27' (one card each: three peaks of rows 3 / 6 / 9 / 10, p0–p2 the peak tops,
 * p18–p27 the base row), 'stock', 'waste'. A position is free when the two positions covering it
 * are empty; a covered card turns face up in the same move that frees it, so face up ⇔ free. A
 * free card goes onto the waste when its rank is one apart (any suit; K↔A with "Rundlauf"). A draw
 * turns the stock top onto the waste and ends the chain. No recycle. Won when p0…p27 are empty.
 *
 * Counters: 'chain' (cards played since the last draw), 'score' (k-th chain card +10·k, peak tops
 * +150 / last +300, + 50 per stock card left on the winning move).
 */

import { newDeck, rankOf, type CardId } from '../../engine/card';
import { flipCard, moveCards, push, setCounter, type Effect, type Move } from '../../engine/moves';
import { shuffledDeckV1 } from '../../engine/rng';
import { SCORE, addScore } from '../../engine/scoring';
import { createState, type GameState, type PileId } from '../../engine/state';
import type { TriPeaksOptions } from './options';

export const N_CARDS = 52;
export const STOCK = 'stock';
export const WASTE = 'waste';
/** Counter: cards played to the waste since the last draw. */
export const CHAIN = 'chain';
/** Number of tableau positions. */
export const N_POS = 28;
/** Positions p0…p27 (row 0: 0–2, row 1: 3–8, row 2: 9–17, row 3: 18–27). */
export const POSITIONS: readonly PileId[] = Array.from({ length: N_POS }, (_, i) => `p${i}`);
/** First position of each row and the row lengths. */
export const ROW_START = [0, 3, 9, 18] as const;
export const ROW_LEN = [3, 6, 9, 10] as const;
export const PEAK_TOPS = [0, 1, 2] as const;

export const DEAL_MIN = 1;
export const DEAL_MAX = 1_000_000;

/** Points: the k-th card of a chain scores CHAIN_POINTS·k. */
export const CHAIN_POINTS = 10;
export const PEAK_BONUS = 150;
export const LAST_PEAK_BONUS = 300;
export const STOCK_BONUS = 50;

const PILE_IDS: readonly PileId[] = [...POSITIONS, STOCK, WASTE];

/** All pile ids of a TriPeaks state (independent of the options). Order = z order. */
export function pileIds(_o?: TriPeaksOptions): PileId[] {
  return PILE_IDS.slice();
}

function buildCoveredBy(): number[][] {
  const t: number[][] = Array.from({ length: N_POS }, () => []);
  for (let k = 0; k < 3; k++) t[k] = [3 + 2 * k, 4 + 2 * k];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 2; i++) t[3 + 2 * k + i] = [9 + 3 * k + i, 10 + 3 * k + i];
  for (let j = 0; j < 9; j++) t[9 + j] = [18 + j, 19 + j];
  return t;
}

/** Positions covering position i (§2.1). */
export const COVERED_BY: readonly (readonly number[])[] = buildCoveredBy();
/** Positions that position i covers (the inverse of COVERED_BY), ascending. */
export const COVERS: readonly (readonly number[])[] = Array.from({ length: N_POS }, (_, i) =>
  COVERED_BY.flatMap((cov, j) => (cov.includes(i) ? [j] : [])),
);

/** Row (0…3) and index in the row of position i. */
export function rowOf(i: number): { row: number; index: number } {
  for (let r = 3; r >= 0; r--) {
    const start = ROW_START[r] as number;
    if (i >= start) return { row: r, index: i - start };
  }
  return { row: 0, index: i };
}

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

/** Position i is free: every position covering it is empty. */
export function isFree(s: GameState, i: number): boolean {
  for (const j of COVERED_BY[i] as readonly number[]) if (piles(s, POSITIONS[j] as PileId).length) return false;
  return true;
}

/** Ranks a and b are one apart (K↔A with wrap). */
export function adjacent(a: number, b: number, wrap: boolean): boolean {
  const d = Math.abs(a - b);
  return d === 1 || (wrap && d === 12);
}

/** Cards left on p0…p27. */
export function tableauCount(s: GameState): number {
  let n = 0;
  for (const p of POSITIONS) n += piles(s, p).length;
  return n;
}

/* ------------------------------------------------------------------ deal */

/**
 * d = shuffledDeckV1(seed, newDeck(1)); p0…p27 = d[0…27] (row by row), the base row p18…p27 face
 * up; waste = [d[28]] face up; stock = d[29…51] face down (the last element is the top).
 */
export function deal(seed: number, _o?: TriPeaksOptions): GameState {
  const s = createState(N_CARDS, PILE_IDS);
  const d = shuffledDeckV1(seed, newDeck(1));
  for (let i = 0; i < N_POS; i++) {
    const c = d[i] as CardId;
    (s.piles[POSITIONS[i] as PileId] as CardId[]).push(c);
    if (i >= ROW_START[3]) s.faceUp[c] = 1;
  }
  const w = d[N_POS] as CardId;
  s.piles[WASTE] = [w];
  s.faceUp[w] = 1;
  s.piles[STOCK] = d.slice(N_POS + 1);
  return s;
}

/** Deal number for "Neues Spiel": uniform in 1…1 000 000. */
export function randomDeal(_o: TriPeaksOptions, random: () => number): number {
  const n = DEAL_MIN + Math.floor(random() * (DEAL_MAX - DEAL_MIN + 1));
  return Number.isFinite(n) ? Math.max(DEAL_MIN, Math.min(DEAL_MAX, n)) : DEAL_MIN;
}

/* ------------------------------------------------------------------ legality */

/** Position i holds a free, face-up card that may go onto the waste. */
export function canPlay(s: GameState, i: number, o: TriPeaksOptions): boolean {
  const c = top(s, POSITIONS[i] as PileId);
  const w = top(s, WASTE);
  if (c === undefined || w === undefined || s.faceUp[c] !== 1 || !isFree(s, i)) return false;
  return adjacent(rankOf(c), rankOf(w), o.wrap);
}

/** A free face-up position card (index 0). */
export function canPickUp(s: GameState, pile: PileId, index: number, _o?: TriPeaksOptions): boolean {
  if (s.won) return false;
  const i = posOf(pile);
  if (i < 0 || index !== 0) return false;
  const c = top(s, pile);
  return c !== undefined && s.faceUp[c] === 1 && isFree(s, i);
}

/** Only the waste takes a card, when the play is legal. */
export function canDrop(s: GameState, from: PileId, index: number, to: PileId, o: TriPeaksOptions): boolean {
  if (to !== WASTE || index !== 0 || s.won) return false;
  const i = posOf(from);
  return i >= 0 && canPlay(s, i, o);
}

export function isLegal(s: GameState, m: Move, o: TriPeaksOptions): boolean {
  if (s.won) return false;
  if (m.t === 'draw') return piles(s, STOCK).length > 0;
  if (m.t !== 'move') return false;
  return canDrop(s, m.from, m.index, m.to, o);
}

/* ------------------------------------------------------------------ apply */

/**
 * Play: the card onto the waste; every face-down card this freed turns face up (lowest position
 * first); chain + 1; score + 10·chain, + 150 for a peak top (+ 300 for the last one); on the
 * winning move + 50 per stock card and the whole stock turns face up (top first).
 * Draw: the stock top face up onto the waste; chain = 0.
 */
export function apply(s: GameState, m: Move, _o?: TriPeaksOptions): Effect[] {
  const out: Effect[] = [];
  if (m.t === 'draw') {
    const stock = piles(s, STOCK);
    const c = stock[stock.length - 1] as CardId;
    out.push(moveCards(s, STOCK, stock.length - 1, WASTE));
    push(out, flipCard(s, c, true), setCounter(s, CHAIN, 0));
    return out;
  }
  if (m.t !== 'move') throw new Error(`TriPeaks cannot apply ${m.t}`);
  const i = posOf(m.from);
  out.push(moveCards(s, m.from, 0, WASTE));
  for (const j of COVERS[i] as readonly number[]) {
    const c = top(s, POSITIONS[j] as PileId);
    if (c !== undefined && s.faceUp[c] !== 1 && isFree(s, j)) push(out, flipCard(s, c, true));
  }
  const chain = chainOf(s) + 1;
  push(out, setCounter(s, CHAIN, chain));
  let points = CHAIN_POINTS * chain;
  const won = i < 3 && PEAK_TOPS.every((k) => !piles(s, POSITIONS[k] as PileId).length);
  if (i < 3) points += won ? LAST_PEAK_BONUS : PEAK_BONUS;
  const stock = piles(s, STOCK);
  if (won) points += STOCK_BONUS * stock.length;
  push(out, addScore(s, points));
  if (won) for (let k = stock.length - 1; k >= 0; k--) push(out, flipCard(s, stock[k] as CardId, true));
  return out;
}

/** Plays (positions ascending), then the draw. */
export function legalMoves(s: GameState, o: TriPeaksOptions): Move[] {
  if (s.won) return [];
  const out: Move[] = [];
  for (let i = 0; i < N_POS; i++) if (canPlay(s, i, o)) out.push({ t: 'move', from: POSITIONS[i] as PileId, index: 0, to: WASTE });
  if (piles(s, STOCK).length) out.push({ t: 'draw' });
  return out;
}

export function isWon(s: GameState): boolean {
  return POSITIONS.every((p) => !piles(s, p).length);
}

/** Exact end: not won, the stock is empty and no card plays. */
export function isOver(s: GameState, o: TriPeaksOptions): boolean {
  if (isWon(s) || piles(s, STOCK).length) return false;
  for (let i = 0; i < N_POS; i++) if (canPlay(s, i, o)) return false;
  return true;
}

export function score(s: GameState): number {
  return s.counters[SCORE] ?? 0;
}

/**
 * Invariants for loaded states: exactly the TriPeaks piles; positions hold 0 or 1 card, a
 * position is empty only when every position covering it is empty, a card is face up exactly
 * when it is free; the waste is non-empty and face up; the stock is face down (face up only on a
 * cleared board); counters non-negative integers.
 */
export function validateState(s: GameState, _o?: TriPeaksOptions): boolean {
  const keys = Object.keys(s.piles);
  if (keys.length !== PILE_IDS.length || !PILE_IDS.every((id) => Array.isArray(s.piles[id]))) return false;
  if (s.faceUp.length !== N_CARDS) return false;
  for (let i = 0; i < N_POS; i++) {
    const p = piles(s, POSITIONS[i] as PileId);
    if (p.length > 1) return false;
    const free = isFree(s, i);
    if (!p.length) {
      if (!free) return false;
      continue;
    }
    if ((s.faceUp[p[0] as CardId] === 1) !== free) return false;
  }
  const waste = piles(s, WASTE);
  if (!waste.length || waste.some((c) => s.faceUp[c] !== 1)) return false;
  const cleared = isWon(s);
  if (piles(s, STOCK).some((c) => (s.faceUp[c] === 1) !== cleared)) return false;
  for (const k of [CHAIN, SCORE]) {
    const v = s.counters[k] ?? 0;
    if (!Number.isInteger(v) || v < 0) return false;
  }
  return true;
}
