/**
 * FreeCell rules as pure predicates over the generic GameState (docs/analyse/freecell.md §2).
 *
 * Piles: 'c0'…'c{n-1}' (free cells, n = 4 / 3 / 2), 'f0'…'f3' (foundations with FIXED suits
 * ♠ ♥ ♣ ♦), 't0'…'t7' (columns). All cards are face up all the time. Cards never leave a
 * foundation; a cell card never moves to another cell.
 */

import { isRed, rankOf, suitOf, type CardId, type Suit } from '../../engine/card';
import type { GameState, PileId } from '../../engine/state';
import type { LevelOption } from '../level';

export interface FreeCellOptions extends LevelOption {
  /** Number of free cells (4 = classic). */
  cells: 2 | 3 | 4;
}

export const ALL_CELLS = ['c0', 'c1', 'c2', 'c3'] as const;
export const FOUNDATIONS = ['f0', 'f1', 'f2', 'f3'] as const;
export const TABLEAU = ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7'] as const;

/** Engine suit of each foundation (index = foundation number): ♠, ♥, ♣, ♦ (black/red alternating). */
export const FOUNDATION_SUIT: readonly Suit[] = [0, 1, 3, 2];
/** Foundation number of each engine suit (inverse of FOUNDATION_SUIT). */
const FOUNDATION_OF_SUIT = [0, 1, 3, 2] as const;

/** Cell ids for the options: 'c0'…'c{n-1}'. */
export function cellIds(o: FreeCellOptions): PileId[] {
  return ALL_CELLS.slice(0, o.cells);
}

/** All pile ids of a FreeCell state: cells, foundations, columns. */
export function pileIds(o: FreeCellOptions): PileId[] {
  return [...cellIds(o), ...FOUNDATIONS, ...TABLEAU];
}

export const isCell = (p: PileId): boolean => p.length === 2 && p[0] === 'c';
export const isFoundation = (p: PileId): boolean => p.length === 2 && p[0] === 'f';
export const isTableau = (p: PileId): boolean => p.length === 2 && p[0] === 't';

/** The foundation that takes card `c` (its own suit's slot). */
export function foundationOf(c: CardId): PileId {
  return FOUNDATIONS[FOUNDATION_OF_SUIT[suitOf(c)]] as PileId;
}

export function piles(s: GameState, id: PileId): CardId[] {
  return s.piles[id] ?? [];
}

export function top(s: GameState, id: PileId): CardId | undefined {
  const p = s.piles[id];
  return p && p.length ? p[p.length - 1] : undefined;
}

/** Card `b` may lie directly on card `a` in a column (alternating colour, one rank lower). */
export function buildsOn(a: CardId, b: CardId): boolean {
  return isRed(a) !== isRed(b) && rankOf(b) === rankOf(a) - 1;
}

/** Index of the bottom card of the run at the top of `p` (p.length for an empty pile). */
export function runStart(p: readonly CardId[]): number {
  if (!p.length) return 0;
  let i = p.length - 1;
  while (i > 0 && buildsOn(p[i - 1] as CardId, p[i] as CardId)) i--;
  return i;
}

/** Length of the run at the top of `p` (0 for an empty pile). */
export function runLength(p: readonly CardId[]): number {
  return p.length - runStart(p);
}

/** Are p[index…] a valid run (each card one lower and of the other colour)? */
export function isRun(p: readonly CardId[], index: number): boolean {
  if (index < 0 || index >= p.length) return false;
  for (let i = index + 1; i < p.length; i++) if (!buildsOn(p[i - 1] as CardId, p[i] as CardId)) return false;
  return true;
}

/** Number of empty free cells. */
export function freeCells(s: GameState, o: FreeCellOptions): number {
  let n = 0;
  for (const id of cellIds(o)) if (!piles(s, id).length) n++;
  return n;
}

/** Number of empty columns. */
export function emptyColumns(s: GameState): number {
  let n = 0;
  for (const id of TABLEAU) if (!piles(s, id).length) n++;
  return n;
}

/**
 * Supermove capacity: (free cells + 1) · 2^E, where E = empty columns not counting the
 * target. A move onto an empty column (`toEmpty`) therefore gets half. The source column
 * never counts as empty (it still holds the run).
 */
export function capacity(s: GameState, o: FreeCellOptions, toEmpty: boolean): number {
  const e = Math.max(0, emptyColumns(s) - (toEmpty ? 1 : 0));
  return (freeCells(s, o) + 1) * 2 ** e;
}

/** Can a run whose bottom card is `c` go onto column `t` by rank and colour (empty: always)? */
export function fitsColumn(s: GameState, c: CardId, t: PileId): boolean {
  const tc = top(s, t);
  return tc === undefined || buildsOn(tc, c);
}

/** Can card `c` go onto foundation `f` (its own suit's slot, next rank)? */
export function fitsFoundation(s: GameState, c: CardId, f: PileId): boolean {
  return f === foundationOf(c) && piles(s, f).length === rankOf(c) - 1;
}

/** Cards of `suit` already home. */
export function foundationHeight(s: GameState, suit: Suit): number {
  return piles(s, FOUNDATIONS[FOUNDATION_OF_SUIT[suit]] as PileId).length;
}
