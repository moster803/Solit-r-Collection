/**
 * FreeCell move analysis (docs/analyse/freecell.md §6–§9): legality, canonical moves,
 * tap priorities, refusal reasons, safe autoplay, auto-complete filter, hint scores, the
 * "no productive moves" check and state validation. All pure.
 */

import { isRed, rankOf, suitOf, type CardId } from '../../engine/card';
import { moveCards, type Effect, type Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { AutoMoveMode, MoveRefusal } from '../types';
import {
  FOUNDATIONS,
  FOUNDATION_SUIT,
  TABLEAU,
  buildsOn,
  capacity,
  cellIds,
  fitsColumn,
  fitsFoundation,
  foundationHeight,
  foundationOf,
  isCell,
  isFoundation,
  isRun,
  isTableau,
  pileIds,
  piles,
  runLength,
  top,
  type FreeCellOptions,
} from './rules';
import { canonicalMoves, foundationReachable } from './solver';

/** Does pile `id` exist in a state for these options? */
function hasPile(s: GameState, id: PileId, o: FreeCellOptions): boolean {
  if (!s.piles[id]) return false;
  return !isCell(id) || cellIds(o).includes(id);
}

/* ------------------------------------------------------------------ legality */

/** A valid run of any length in a column (even longer than the capacity), a cell's card; never a foundation. */
export function canPickUp(s: GameState, pile: PileId, index: number, o: FreeCellOptions): boolean {
  if (!hasPile(s, pile, o)) return false;
  const p = piles(s, pile);
  if (index < 0 || index >= p.length) return false;
  if (isTableau(pile)) return isRun(p, index);
  if (isCell(pile)) return index === 0 && p.length === 1;
  return false;
}

/** Can the run pile[index…] be dropped on `to`? Includes the supermove capacity. */
export function canDrop(s: GameState, from: PileId, index: number, to: PileId, o: FreeCellOptions): boolean {
  if (from === to || !hasPile(s, to, o) || !canPickUp(s, from, index, o)) return false;
  const p = piles(s, from);
  const k = p.length - index;
  const c = p[index] as CardId;
  if (isFoundation(to)) return k === 1 && fitsFoundation(s, c, to);
  if (isCell(to)) return k === 1 && !isCell(from) && piles(s, to).length === 0;
  if (isTableau(to)) {
    const empty = piles(s, to).length === 0;
    return fitsColumn(s, c, to) && k <= capacity(s, o, empty);
  }
  return false;
}

/** Only pile moves exist in FreeCell (no draw, recycle, deal or custom actions). */
export function isLegal(s: GameState, m: Move, o: FreeCellOptions): boolean {
  return !s.won && m.t === 'move' && canDrop(s, m.from, m.index, m.to, o);
}

/** One moveCards, nothing else (no flips, no counters). A supermove is one effect. */
export function apply(s: GameState, m: Move): Effect[] {
  if (m.t !== 'move') throw new Error(`FreeCell cannot apply ${m.t}`);
  return [moveCards(s, m.from, m.index, m.to)];
}

/** All legal moves in the canonical order of §6 (first empty column / first free cell only). */
export function legalMoves(s: GameState, o: FreeCellOptions): Move[] {
  return s.won ? [] : canonicalMoves(s, o);
}

/* ------------------------------------------------------------------ tap */

const firstEmptyColumn = (s: GameState): PileId | undefined => TABLEAU.find((t) => piles(s, t).length === 0);
const firstFreeCell = (s: GameState, o: FreeCellOptions): PileId | undefined => cellIds(o).find((id) => piles(s, id).length === 0);

/**
 * Single tap = smart move (§7.2). Single card: its foundation; else the best non-empty
 * column (longer target run, then fewer cards, then leftmost); else a King prefers an
 * empty column over a free cell and any other card a free cell over an empty column
 * (a whole column never moves into an empty one, a lone King at the bottom of a column
 * stays; a cell card never moves into another cell).
 * A run: the best non-empty column, else the first empty column.
 */
export function tapAction(s: GameState, pile: PileId, index: number, o: FreeCellOptions): Move | null {
  if (s.won || !canPickUp(s, pile, index, o)) return null;
  const p = piles(s, pile);
  const k = p.length - index;
  const c = p[index] as CardId;
  const wholeColumn = isTableau(pile) && index === 0;
  const mv = (to: PileId): Move => ({ t: 'move', from: pile, index, to });
  // 1. foundation
  if (k === 1) {
    const f = foundationOf(c);
    if (fitsFoundation(s, c, f)) return mv(f);
  }
  // 2. best non-empty column
  const capN = capacity(s, o, false);
  let best: PileId | null = null;
  let bestRun = -1;
  let bestLen = 0;
  for (const t of TABLEAU) {
    if (t === pile) continue;
    const tp = piles(s, t);
    const tc = tp[tp.length - 1];
    if (tc === undefined || !buildsOn(tc, c) || k > capN) continue;
    const run = runLength(tp);
    if (run > bestRun || (run === bestRun && tp.length < bestLen)) {
      best = t;
      bestRun = run;
      bestLen = tp.length;
    }
  }
  if (best) return mv(best);
  const empty = firstEmptyColumn(s);
  const cell = isCell(pile) ? undefined : firstFreeCell(s, o);
  // 3. single card: cell vs empty column
  if (k === 1) {
    if (rankOf(c) === 13) {
      // a King alone at the bottom of its column is already where it belongs
      if (wholeColumn) return null;
      if (empty) return mv(empty);
      return cell ? mv(cell) : null;
    }
    if (cell) return mv(cell);
    return empty && !wholeColumn ? mv(empty) : null;
  }
  // 4. run → first empty column
  if (empty && !wholeColumn && k <= capacity(s, o, true)) return mv(empty);
  return null;
}

/* ------------------------------------------------------------------ refusal reason */

/**
 * Why a drop on `to` (or a tap, `to = null`) is refused, when the reason is worth telling:
 * the run is valid and fits by rank/colour (or the target is an empty column), but it is
 * longer than the supermove capacity (`capacity`); or a tap/drag (`to = null`) of two or more
 * column cards that are not one run (`notRun`). Null for anything else.
 */
export function whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: FreeCellOptions): MoveRefusal | null {
  if (s.won || !isTableau(from) || !hasPile(s, from, o)) return null;
  if (!canPickUp(s, from, index, o)) {
    // a tap on (or a drag of) cards that are not one run: say so, like Spider's mixed suits
    const n = piles(s, from).length;
    return to === null && index >= 0 && index < n - 1 ? { code: 'notRun' } : null;
  }
  const p = piles(s, from);
  const k = p.length - index;
  const c = p[index] as CardId;
  const capN = capacity(s, o, false);
  const capE = capacity(s, o, true);
  if (to !== null) {
    if (to === from || !isTableau(to) || !hasPile(s, to, o)) return null;
    const tc = top(s, to);
    if (tc === undefined) return k > capE ? { code: 'capacity', max: capE, toEmpty: true } : null;
    return buildsOn(tc, c) && k > capN ? { code: 'capacity', max: capN, toEmpty: false } : null;
  }
  let fitsNonEmpty = false;
  for (const t of TABLEAU) {
    if (t === from) continue;
    const tc = top(s, t);
    if (tc === undefined || !buildsOn(tc, c)) continue;
    if (k <= capN) return null; // reachable: nothing to explain
    fitsNonEmpty = true;
  }
  const emptyTarget = index > 0 && firstEmptyColumn(s) !== undefined;
  if (emptyTarget && k <= capE) return null;
  if (fitsNonEmpty) return { code: 'capacity', max: capN, toEmpty: false };
  if (emptyTarget) return { code: 'capacity', max: capE, toEmpty: true };
  return null;
}

/* ------------------------------------------------------------------ autoplay */

/**
 * Extended safe rule (§8.1) for a card that fits its foundation: rank ≤ 2, or both
 * opposite-colour foundations ≥ r − 1, or (both ≥ r − 2 and the other foundation of the
 * card's own colour ≥ r − 3). No card left in play can then still need it as a base.
 */
export function isSafeToFoundation(s: GameState, c: CardId): boolean {
  const r = rankOf(c);
  if (r <= 2) return true;
  const opp = isRed(c) ? Math.min(foundationHeight(s, 0), foundationHeight(s, 3)) : Math.min(foundationHeight(s, 1), foundationHeight(s, 2));
  if (opp >= r - 1) return true;
  const same = foundationHeight(s, (3 - suitOf(c)) as 0 | 1 | 2 | 3);
  return opp >= r - 2 && same >= r - 3;
}

/**
 * Next automatic foundation move: lowest rank first, cells before columns, then left to right.
 * "Immer" (`'always'`) plays only safe cards too: cards never come back from a FreeCell
 * foundation, so an unsafe card sent home can lose a winnable game (and break the solver's
 * hint plan, which autoplays only safe cards). Auto-complete uses `nextHome(…, false)`.
 */
export function autoMove(s: GameState, o: FreeCellOptions, _mode: AutoMoveMode): Move | null {
  return nextHome(s, o, true);
}

/** The lowest card (cells before columns, then left to right) that fits home; with `safeOnly` only safe cards. */
function nextHome(s: GameState, o: FreeCellOptions, safeOnly: boolean): Move | null {
  let best: Move | null = null;
  let bestRank = 99;
  for (const from of [...cellIds(o), ...TABLEAU]) {
    const p = piles(s, from);
    const c = p[p.length - 1];
    if (c === undefined || rankOf(c) >= bestRank) continue;
    const f = foundationOf(c);
    if (!fitsFoundation(s, c, f)) continue;
    if (safeOnly && !isSafeToFoundation(s, c)) continue;
    best = { t: 'move', from, index: p.length - 1, to: f };
    bestRank = rankOf(c);
  }
  return best;
}

/**
 * Quick filter for auto-complete: every column is non-increasing in rank from bottom to
 * top. Then the lowest remaining card of each suit is always a column top or in a cell.
 */
export function columnsDescending(s: GameState): boolean {
  for (const t of TABLEAU) {
    const p = piles(s, t);
    for (let i = 1; i < p.length; i++) if (rankOf(p[i] as CardId) > rankOf(p[i - 1] as CardId)) return false;
  }
  return true;
}

/** Auto-complete runner step: the lowest card that fits home. */
export function autoCompleteStep(s: GameState, o: FreeCellOptions): Move | null {
  return nextHome(s, o, false);
}

/* ------------------------------------------------------------------ hints */

/** Can `c` go somewhere useful right now: home, or onto a non-empty column other than `skip`? */
function fitsSomewhere(s: GameState, c: CardId, skip: readonly PileId[]): boolean {
  if (fitsFoundation(s, c, foundationOf(c))) return true;
  return TABLEAU.some((t) => {
    if (skip.includes(t)) return false;
    const tc = top(s, t);
    return tc !== undefined && buildsOn(tc, c);
  });
}

/**
 * Heuristic move value for the fallback hints (§9.5; > 0 = worth suggesting):
 * to foundation 100 + (14 − rank); a column move exposing a card that can go home 80;
 * column → non-empty column emptying the source 70; cell → non-empty column 60;
 * column → non-empty column 30 + k; column → empty column exposing a useful card 20;
 * column → cell exposing a card that can build 15; anything else 0.
 */
export function hintScore(s: GameState, m: Move, o: FreeCellOptions): number {
  if (m.t !== 'move' || !canDrop(s, m.from, m.index, m.to, o)) return 0;
  const p = piles(s, m.from);
  const c = p[m.index] as CardId;
  if (isFoundation(m.to)) return 100 + (14 - rankOf(c));
  if (isCell(m.from)) return isTableau(m.to) && piles(s, m.to).length ? 60 : 0;
  const below = m.index > 0 ? p[m.index - 1] : undefined;
  if (below !== undefined && fitsFoundation(s, below, foundationOf(below))) return 80;
  const k = p.length - m.index;
  if (isTableau(m.to)) {
    if (piles(s, m.to).length) return below === undefined ? 70 : 30 + k;
    return below !== undefined && fitsSomewhere(s, below, [m.from, m.to]) ? 20 : 0;
  }
  // column → cell
  return below !== undefined && fitsSomewhere(s, below, [m.from]) ? 15 : 0;
}

/* ------------------------------------------------------------------ status */

/** Closure budget of `isStuck` (it runs after every move). */
export const STUCK_BUDGET = 2000;

/**
 * "Keine sinnvollen Züge": no legal move, or no reachable position (canonical moves, no
 * autoplay, at most STUCK_BUDGET states) allows a foundation move. Budget exceeded → false.
 */
export function isStuck(s: GameState, o: FreeCellOptions, budget = STUCK_BUDGET): boolean {
  if (s.won || isWon(s)) return false;
  return foundationReachable(s, o, budget) === 'no';
}

export function isWon(s: GameState): boolean {
  return FOUNDATIONS.every((f) => piles(s, f).length === 13);
}

/**
 * Invariants for loaded states (§5): exactly the piles of the options, all 52 cards face
 * up, each cell ≤ 1 card, foundation f_i only FOUNDATION_SUIT[i] in rank order 1, 2, 3 ….
 * Columns may hold any order (dealt columns are arbitrary).
 */
export function validateState(s: GameState, o: FreeCellOptions): boolean {
  const ids = pileIds(o);
  const keys = Object.keys(s.piles);
  if (keys.length !== ids.length || !ids.every((id) => s.piles[id])) return false;
  if (s.faceUp.length !== 52) return false;
  for (let c = 0; c < 52; c++) if (s.faceUp[c] !== 1) return false;
  for (const id of cellIds(o)) if (piles(s, id).length > 1) return false;
  for (let i = 0; i < 4; i++) {
    const p = piles(s, FOUNDATIONS[i] as PileId);
    for (let r = 0; r < p.length; r++) {
      const c = p[r] as CardId;
      if (suitOf(c) !== FOUNDATION_SUIT[i] || rankOf(c) !== r + 1) return false;
    }
  }
  return true;
}
