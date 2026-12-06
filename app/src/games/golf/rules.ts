/**
 * Golf rules as pure functions over the generic GameState (docs/analyse/schnelle-spiele.md §2,
 * §4).
 *
 * Piles: 't0'…'t6' (seven columns of five face-up cards), 'stock', 'waste'. The top card of a
 * column goes onto the waste when its rank is one apart from the waste top (any suit); what may go
 * on a King depends on `kings`. A draw turns the stock top onto the waste and ends the chain. No
 * recycle. Won when all columns are empty. Result = cards left in the columns, or −(stock cards
 * left) when cleared; lower is better.
 *
 * Counter: 'chain' (cards played since the last draw).
 */

import { newDeck, rankOf, type CardId } from '../../engine/card';
import { flipCard, moveCards, push, setCounter, type Effect, type Move } from '../../engine/moves';
import { shuffledDeckV1 } from '../../engine/rng';
import { createState, type GameState, type PileId } from '../../engine/state';
import type { GolfOptions, KingRule } from './options';

export const N_CARDS = 52;
export const STOCK = 'stock';
export const WASTE = 'waste';
/** Counter: cards played to the waste since the last draw. */
export const CHAIN = 'chain';
export const TABLEAU = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'] as const;
/** Cards per column at the deal. */
export const COLUMN_CARDS = 5;
export const TABLEAU_CARDS = 35;

export const DEAL_MIN = 1;
export const DEAL_MAX = 1_000_000;

const PILE_IDS: readonly PileId[] = [...TABLEAU, STOCK, WASTE];

/** All pile ids of a Golf state (independent of the options). Order = z order. */
export function pileIds(_o?: GolfOptions): PileId[] {
  return PILE_IDS.slice();
}

/** 't3' → 3; anything else → -1. */
export function columnOf(id: PileId): number {
  return (TABLEAU as readonly string[]).indexOf(id);
}

export function piles(s: GameState, id: PileId): CardId[] {
  return s.piles[id] ?? [];
}

export function top(s: GameState, id: PileId): CardId | undefined {
  const p = s.piles[id];
  return p && p.length ? p[p.length - 1] : undefined;
}

export const chainOf = (s: GameState): number => s.counters[CHAIN] ?? 0;

/** May a card of rank `card` go onto a waste top of rank `waste` under `kings`? */
export function fits(card: number, waste: number, kings: KingRule): boolean {
  if (kings === 'stop' && waste === 13) return false;
  const d = Math.abs(card - waste);
  return d === 1 || (kings === 'wrap' && d === 12);
}

/** Cards left in the columns. */
export function tableauCount(s: GameState): number {
  let n = 0;
  for (const t of TABLEAU) n += piles(s, t).length;
  return n;
}

/* ------------------------------------------------------------------ deal */

/**
 * d = shuffledDeckV1(seed, newDeck(1)); d[i] → t(i mod 7) for i < 35 (row by row), all face up;
 * waste = [d[35]] face up; stock = d[36…51] face down (the last element is the top).
 */
export function deal(seed: number, _o?: GolfOptions): GameState {
  const s = createState(N_CARDS, PILE_IDS);
  const d = shuffledDeckV1(seed, newDeck(1));
  for (let i = 0; i < TABLEAU_CARDS; i++) {
    const c = d[i] as CardId;
    (s.piles[TABLEAU[i % 7] as string] as CardId[]).push(c);
    s.faceUp[c] = 1;
  }
  const w = d[TABLEAU_CARDS] as CardId;
  s.piles[WASTE] = [w];
  s.faceUp[w] = 1;
  s.piles[STOCK] = d.slice(TABLEAU_CARDS + 1);
  return s;
}

/** Deal number for "Neues Spiel": uniform in 1…1 000 000. */
export function randomDeal(_o: GolfOptions, random: () => number): number {
  const n = DEAL_MIN + Math.floor(random() * (DEAL_MAX - DEAL_MIN + 1));
  return Number.isFinite(n) ? Math.max(DEAL_MIN, Math.min(DEAL_MAX, n)) : DEAL_MIN;
}

/* ------------------------------------------------------------------ legality */

/** The top card of column c may go onto the waste. */
export function canPlay(s: GameState, c: number, o: GolfOptions): boolean {
  const card = top(s, TABLEAU[c] as string);
  const w = top(s, WASTE);
  if (card === undefined || w === undefined) return false;
  return fits(rankOf(card), rankOf(w), o.kings);
}

/** The top card of a column. */
export function canPickUp(s: GameState, pile: PileId, index: number, _o?: GolfOptions): boolean {
  if (s.won || columnOf(pile) < 0) return false;
  const p = piles(s, pile);
  return p.length > 0 && index === p.length - 1;
}

/** Only the waste takes a card, when the play is legal. */
export function canDrop(s: GameState, from: PileId, index: number, to: PileId, o: GolfOptions): boolean {
  if (to !== WASTE || !canPickUp(s, from, index, o)) return false;
  return canPlay(s, columnOf(from), o);
}

export function isLegal(s: GameState, m: Move, o: GolfOptions): boolean {
  if (s.won) return false;
  if (m.t === 'draw') return piles(s, STOCK).length > 0;
  if (m.t !== 'move') return false;
  return canDrop(s, m.from, m.index, m.to, o);
}

/* ------------------------------------------------------------------ apply */

/**
 * Play: the column top onto the waste, chain + 1; on the winning move the whole stock turns face
 * up (top first). Draw: the stock top face up onto the waste, chain = 0.
 */
export function apply(s: GameState, m: Move, _o?: GolfOptions): Effect[] {
  const out: Effect[] = [];
  if (m.t === 'draw') {
    const stock = piles(s, STOCK);
    const c = stock[stock.length - 1] as CardId;
    out.push(moveCards(s, STOCK, stock.length - 1, WASTE));
    push(out, flipCard(s, c, true), setCounter(s, CHAIN, 0));
    return out;
  }
  if (m.t !== 'move') throw new Error(`Golf cannot apply ${m.t}`);
  out.push(moveCards(s, m.from, m.index, WASTE));
  push(out, setCounter(s, CHAIN, chainOf(s) + 1));
  if (!tableauCount(s)) {
    const stock = piles(s, STOCK);
    for (let k = stock.length - 1; k >= 0; k--) push(out, flipCard(s, stock[k] as CardId, true));
  }
  return out;
}

/** Plays (t0…t6), then the draw. */
export function legalMoves(s: GameState, o: GolfOptions): Move[] {
  if (s.won) return [];
  const out: Move[] = [];
  TABLEAU.forEach((t, c) => {
    if (canPlay(s, c, o)) out.push({ t: 'move', from: t, index: piles(s, t).length - 1, to: WASTE });
  });
  if (piles(s, STOCK).length) out.push({ t: 'draw' });
  return out;
}

export function isWon(s: GameState): boolean {
  return TABLEAU.every((t) => !piles(s, t).length);
}

/** Exact end: not won, the stock is empty and no column top plays. */
export function isOver(s: GameState, o: GolfOptions): boolean {
  if (isWon(s) || piles(s, STOCK).length) return false;
  for (let c = 0; c < TABLEAU.length; c++) if (canPlay(s, c, o)) return false;
  return true;
}

/** Result (§4.1): cards left in the columns; when cleared −(stock cards left). Lower is better. */
export function score(s: GameState): number {
  const left = tableauCount(s);
  if (left) return left;
  const stock = piles(s, STOCK).length;
  return stock ? -stock : 0; // never −0
}

/**
 * Invariants for loaded states: exactly the Golf piles; columns of at most 5 face-up cards; the
 * waste non-empty and face up; the stock face down (face up only when the columns are cleared);
 * the chain counter a non-negative integer.
 */
export function validateState(s: GameState, _o?: GolfOptions): boolean {
  const keys = Object.keys(s.piles);
  if (keys.length !== PILE_IDS.length || !PILE_IDS.every((id) => Array.isArray(s.piles[id]))) return false;
  if (s.faceUp.length !== N_CARDS) return false;
  for (const t of TABLEAU) {
    const p = piles(s, t);
    if (p.length > COLUMN_CARDS || p.some((c) => s.faceUp[c] !== 1)) return false;
  }
  const waste = piles(s, WASTE);
  if (!waste.length || waste.some((c) => s.faceUp[c] !== 1)) return false;
  const cleared = isWon(s);
  if (piles(s, STOCK).some((c) => (s.faceUp[c] === 1) !== cleared)) return false;
  const chain = s.counters[CHAIN] ?? 0;
  return Number.isInteger(chain) && chain >= 0;
}
