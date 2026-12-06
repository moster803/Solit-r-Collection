/**
 * Spider rules as pure functions over the generic GameState (docs/analyse/spider.md §2, §6).
 *
 * Piles: 'stock', foundations 'f0'…'f7', columns 't0'…'t9'. 104 cards (two decks, ids 0…103).
 * Every rule looks at the displayed FACE of a card (`faces(o)`, 1 suit = all ♠, 2 suits = ♠ ♥,
 * 4 suits = id % 52); the rank never changes. Build down in any suit; only a natural run (one
 * face suit, descending) moves as a unit; any card or run may go on an empty column. A finished
 * K→A run leaves for the first empty foundation as a forced follow-up (`followUp`). Dealing a
 * row is refused while a column is empty, unless the tableau holds fewer than 10 cards.
 */

import { rankOf, suitOf, type CardId, type FaceTable } from '../../engine/card';
import { flipCard, moveCards, push, type Effect, type Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import { faces, type SpiderOptions } from './options';

export const STOCK = 'stock';
export const FOUNDATIONS = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'] as const;
export const TABLEAU = ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'] as const;
export const N_CARDS = 104;
/** Cards per finished run (K…A). */
export const RUN = 13;
/** Cards per dealt row (one per column). */
export const ROW = 10;

const PILE_IDS: readonly PileId[] = [STOCK, ...FOUNDATIONS, ...TABLEAU];

/** All pile ids of a Spider state (independent of the options). */
export function pileIds(_o?: SpiderOptions): PileId[] {
  return PILE_IDS.slice();
}

export const isFoundation = (p: PileId): boolean => p.length === 2 && p[0] === 'f';
export const isTableau = (p: PileId): boolean => p.length === 2 && p[0] === 't';

export function piles(s: GameState, id: PileId): CardId[] {
  return s.piles[id] ?? [];
}

export function top(s: GameState, id: PileId): CardId | undefined {
  const p = s.piles[id];
  return p && p.length ? p[p.length - 1] : undefined;
}

/** Face suit of card `c`. */
export const faceSuit = (f: FaceTable, c: CardId): number => suitOf(f[c] ?? c);
/** Rank of card `c` (the same for every face table). */
export const rank = (c: CardId): number => rankOf(c);

/** Card `b` lies naturally on `a`: same face suit, one rank lower. */
export function natural(f: FaceTable, a: CardId, b: CardId): boolean {
  return rankOf(b) === rankOf(a) - 1 && faceSuit(f, a) === faceSuit(f, b);
}

/** Are p[index…] all face up and a natural run (one face suit, each card one rank lower)? */
export function isNaturalRun(s: GameState, p: readonly CardId[], index: number, f: FaceTable): boolean {
  if (index < 0 || index >= p.length) return false;
  if (s.faceUp[p[index] as CardId] !== 1) return false;
  for (let i = index + 1; i < p.length; i++) {
    if (s.faceUp[p[i] as CardId] !== 1 || !natural(f, p[i - 1] as CardId, p[i] as CardId)) return false;
  }
  return true;
}

/** Index of the bottom card of the maximal natural run at the top of `p` (p.length when empty or the top is face down). */
export function runStart(s: GameState, p: readonly CardId[], f: FaceTable): number {
  let i = p.length - 1;
  if (i < 0 || s.faceUp[p[i] as CardId] !== 1) return p.length;
  while (i > 0 && s.faceUp[p[i - 1] as CardId] === 1 && natural(f, p[i - 1] as CardId, p[i] as CardId)) i--;
  return i;
}

/** Index of the bottom card of the descending (rank only) face-up sequence at the top of `p`. */
export function descStart(s: GameState, p: readonly CardId[]): number {
  let i = p.length - 1;
  if (i < 0 || s.faceUp[p[i] as CardId] !== 1) return p.length;
  while (i > 0 && s.faceUp[p[i - 1] as CardId] === 1 && rankOf(p[i] as CardId) === rankOf(p[i - 1] as CardId) - 1) i--;
  return i;
}

/** Index where a complete K→A run lies at the top of `p` (index = len − 13), or −1. */
export function completeRunAt(s: GameState, p: readonly CardId[], f: FaceTable): number {
  const i = p.length - RUN;
  if (i < 0 || rankOf(p[i] as CardId) !== 13) return -1;
  return isNaturalRun(s, p, i, f) ? i : -1;
}

/** The first empty foundation (f0 first), or undefined when all eight are full. */
export function firstEmptyFoundation(s: GameState): PileId | undefined {
  return FOUNDATIONS.find((id) => piles(s, id).length === 0);
}

/** The first empty column (t0 first), or undefined. */
export function firstEmptyColumn(s: GameState): PileId | undefined {
  return TABLEAU.find((id) => piles(s, id).length === 0);
}

/** Number of cards in the ten columns. */
export function tableauCount(s: GameState): number {
  let n = 0;
  for (const t of TABLEAU) n += piles(s, t).length;
  return n;
}

/** Finished runs = non-empty foundations. */
export function finishedRuns(s: GameState): number {
  let n = 0;
  for (const id of FOUNDATIONS) if (piles(s, id).length) n++;
  return n;
}

/* ------------------------------------------------------------------ legality */

/** A face-up natural run (by face suit) from `index` to the top of a column. */
export function canPickUp(s: GameState, pile: PileId, index: number, o: SpiderOptions): boolean {
  if (!isTableau(pile) || !s.piles[pile]) return false;
  return isNaturalRun(s, piles(s, pile), index, faces(o));
}

/** Another column that is empty or whose top card is one rank higher (any suit). Never a foundation or the stock. */
export function canDrop(s: GameState, from: PileId, index: number, to: PileId, o: SpiderOptions): boolean {
  if (from === to || !isTableau(to) || !s.piles[to] || !canPickUp(s, from, index, o)) return false;
  const tc = top(s, to);
  return tc === undefined || rankOf(tc) === rankOf(piles(s, from)[index] as CardId) + 1;
}

/** Dealing a row: the stock is not empty and no column is empty, or the tableau holds fewer than 10 cards (D2). */
export function canDeal(s: GameState): boolean {
  if (!piles(s, STOCK).length) return false;
  return firstEmptyColumn(s) === undefined || tableauCount(s) < ROW;
}

/** The follow-up move of a finished run in column `from` (to the first empty foundation), or null. */
function collectMove(s: GameState, from: PileId, f: FaceTable): Move | null {
  const i = completeRunAt(s, piles(s, from), f);
  if (i < 0) return null;
  const to = firstEmptyFoundation(s);
  return to ? { t: 'move', from, index: i, to } : null;
}

export function isLegal(s: GameState, m: Move, o: SpiderOptions): boolean {
  if (s.won) return false;
  if (m.t === 'dealRow') return canDeal(s);
  if (m.t !== 'move') return false;
  if (isTableau(m.to)) return canDrop(s, m.from, m.index, m.to, o);
  if (isFoundation(m.to) && isTableau(m.from) && s.piles[m.from]) {
    const c = collectMove(s, m.from, faces(o));
    return !!c && c.t === 'move' && c.index === m.index && c.to === m.to;
  }
  return false;
}

/** Turns the new top card of `id` face up (no effect when it already is). */
function flipTop(s: GameState, id: PileId, out: Effect[]): void {
  const c = top(s, id);
  if (c !== undefined) push(out, flipCard(s, c, true));
}

/**
 * Tableau move: moveCards, then the source's new top turns face up. Foundation move (the
 * follow-up): moveCards reversed (the King ends on top), then the same flip. dealRow: the last
 * stock card to t0, flip, the next to t1, flip, … (move, flip alternating).
 */
export function apply(s: GameState, m: Move, _o?: SpiderOptions): Effect[] {
  const out: Effect[] = [];
  if (m.t === 'dealRow') {
    for (const t of TABLEAU) {
      const stock = piles(s, STOCK);
      if (!stock.length) break;
      const c = stock[stock.length - 1] as CardId;
      out.push(moveCards(s, STOCK, stock.length - 1, t));
      push(out, flipCard(s, c, true));
    }
    return out;
  }
  if (m.t !== 'move') throw new Error(`Spider cannot apply ${m.t}`);
  out.push(moveCards(s, m.from, m.index, m.to, isFoundation(m.to) ? { reversed: true } : {}));
  flipTop(s, m.from, out);
  return out;
}

/**
 * All legal player moves, canonical (§6): sources t0…t9, index from the top down, targets
 * t0…t9; only the first empty column as an empty target; never a whole column to an empty
 * column; no foundation moves; dealRow last.
 */
export function legalMoves(s: GameState, o: SpiderOptions): Move[] {
  if (s.won) return [];
  const f = faces(o);
  const out: Move[] = [];
  const empty = firstEmptyColumn(s);
  for (const from of TABLEAU) {
    const p = piles(s, from);
    const start = runStart(s, p, f);
    for (let index = p.length - 1; index >= start; index--) {
      const r = rankOf(p[index] as CardId);
      for (const to of TABLEAU) {
        if (to === from) continue;
        const tc = top(s, to);
        if (tc === undefined) {
          if (to !== empty || index === 0) continue;
        } else if (rankOf(tc) !== r + 1) continue;
        out.push({ t: 'move', from, index, to });
      }
    }
  }
  if (canDeal(s)) out.push({ t: 'dealRow' });
  return out;
}

/** The first column (t0…t9) whose top 13 cards are a finished run → its move to the first empty foundation. */
export function followUp(s: GameState, o: SpiderOptions): Move | null {
  if (s.won) return null;
  const f = faces(o);
  for (const t of TABLEAU) {
    const m = collectMove(s, t, f);
    if (m) return m;
  }
  return null;
}

export function isWon(s: GameState): boolean {
  return FOUNDATIONS.every((id) => piles(s, id).length === RUN);
}

/** null with scoring off; else max(0, 500 − moves + 100 · finished runs) (§10). */
export function score(s: GameState, o: SpiderOptions): number | null {
  if (o.scoring === 'none') return null;
  return Math.max(0, 500 - s.moves + 100 * finishedRuns(s));
}

/**
 * Invariants for loaded states (§6): exactly the Spider piles; a face-down stock of 0/10/…/50
 * cards; each foundation empty or one face suit A…K bottom to top, face up, filled from f0 on;
 * columns face down first, then face up, a face-up top, no finished run left in a column.
 */
export function validateState(s: GameState, o: SpiderOptions): boolean {
  const keys = Object.keys(s.piles);
  if (keys.length !== PILE_IDS.length || !PILE_IDS.every((id) => Array.isArray(s.piles[id]))) return false;
  if (s.faceUp.length !== N_CARDS) return false;
  const f = faces(o);
  const stock = piles(s, STOCK);
  if (stock.length % ROW !== 0 || stock.length > 5 * ROW) return false;
  if (stock.some((c) => s.faceUp[c] === 1)) return false;
  let prevFull = true;
  for (const id of FOUNDATIONS) {
    const p = piles(s, id);
    if (!p.length) {
      prevFull = false;
      continue;
    }
    if (!prevFull || p.length !== RUN) return false;
    const suit = faceSuit(f, p[0] as CardId);
    for (let r = 0; r < RUN; r++) {
      const c = p[r] as CardId;
      if (s.faceUp[c] !== 1 || rankOf(c) !== r + 1 || faceSuit(f, c) !== suit) return false;
    }
  }
  for (const t of TABLEAU) {
    const p = piles(s, t);
    if (!p.length) continue;
    let up = false;
    for (const c of p) {
      if (s.faceUp[c] === 1) up = true;
      else if (up) return false;
    }
    if (!up) return false;
    if (completeRunAt(s, p, f) >= 0) return false;
  }
  return true;
}
