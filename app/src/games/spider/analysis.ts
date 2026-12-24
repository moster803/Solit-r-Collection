/**
 * Spider move analysis (docs/analyse/spider.md §7, §9): tap priorities, refusal reasons, hint
 * scores, the hint plans (`solve`, `hintPlan`) and the "no productive moves" check. All pure.
 */

import { rankOf, type CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import { cloneState, type GameState, type PileId } from '../../engine/state';
import type { MoveRefusal, SolveBudget, SolveResult } from '../types';
import { faces, type SpiderOptions } from './options';
import {
  RUN,
  STOCK,
  TABLEAU,
  apply,
  canDeal,
  canDrop,
  canPickUp,
  descStart,
  faceSuit,
  firstEmptyColumn,
  isLegal,
  isTableau,
  legalMoves,
  natural,
  piles,
  runStart,
  tableauCount,
} from './rules';
import { lookahead, tidy } from './search';
import { strategy, type BeamSize } from './strategy';

/* ------------------------------------------------------------------ tap */

/**
 * Single tap = smart move (§7.2). The stock deals a row (if legal). A natural run goes to
 * (1) a non-empty column whose top has the run's face suit, the longest natural run ending at
 * that top first; (2) another non-empty column, the longest descending face-up sequence ending
 * at its top first; (3) the first empty column, unless the run is the whole column. Ties go to
 * the leftmost column.
 */
export function tapAction(s: GameState, pile: PileId, index: number, o: SpiderOptions): Move | null {
  if (s.won) return null;
  if (pile === STOCK) return canDeal(s) ? { t: 'dealRow' } : null;
  if (!canPickUp(s, pile, index, o)) return null;
  const f = faces(o);
  const c = piles(s, pile)[index] as CardId;
  const suit = faceSuit(f, c);
  let same: PileId | null = null;
  let sameLen = -1;
  let other: PileId | null = null;
  let otherLen = -1;
  for (const t of TABLEAU) {
    if (t === pile) continue;
    const tp = piles(s, t);
    const tc = tp[tp.length - 1];
    if (tc === undefined || !canDrop(s, pile, index, t, o)) continue;
    if (faceSuit(f, tc) === suit) {
      const len = tp.length - runStart(s, tp, f);
      if (len > sameLen) {
        same = t;
        sameLen = len;
      }
    } else {
      const len = tp.length - descStart(s, tp);
      if (len > otherLen) {
        other = t;
        otherLen = len;
      }
    }
  }
  const to = same ?? other ?? (index > 0 ? firstEmptyColumn(s) : undefined);
  return to ? { t: 'move', from: pile, index, to } : null;
}

/* ------------------------------------------------------------------ refusal reason */

/**
 * Why a tap (`to` = null) or drop is refused, when the reason is worth telling (§7.3):
 * - the stock while a column is empty and the tableau holds ≥ 10 cards → dealBlocked;
 * - a face-up, rank-descending run of more than one face suit → mixedRun.
 * Null for everything else (shake only).
 */
export function whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: SpiderOptions): MoveRefusal | null {
  if (s.won) return null;
  if (from === STOCK) {
    if (to !== null || !piles(s, STOCK).length) return null;
    return firstEmptyColumn(s) !== undefined && tableauCount(s) >= 10 ? { code: 'dealBlocked' } : null;
  }
  if (!isTableau(from) || !s.piles[from]) return null;
  const p = piles(s, from);
  if (index < 0 || index >= p.length || index < descStart(s, p)) return null;
  const f = faces(o);
  const suit = faceSuit(f, p[index] as CardId);
  for (let i = index + 1; i < p.length; i++) if (faceSuit(f, p[i] as CardId) !== suit) return { code: 'mixedRun' };
  return null;
}

/* ------------------------------------------------------------------ hints */

/**
 * Heuristic value of a single move (§9.3; > 0 = worth suggesting). With 2 and 4 suits only a move
 * that completes a run scores: whether any other one is good depends on the whole board, and the
 * plan of strategy.ts decides it (two judges would send the player back and forth). 1 suit: +200 completes a run, +100
 * reveals a face-down card, +60 empties its source column (only once the stock is empty: before
 * that the column is filled again for the next deal), +40 + run length when the target top has
 * the run's face suit, −60 when the move breaks a natural run at the source. dealRow, moves to an
 * empty column that reveal nothing and any other move: 0. Also 0 (§20): a join that empties its
 * column while the stock has cards, when only a split of a natural run could fill it again
 * (`fillSplits`), because that split would take the join back.
 *
 * A move scores > 0 only when it strictly increases (finished runs, revealed cards, natural
 * links, empty columns) in that lexicographic order, so following positive hints cannot loop.
 */
export function hintScore(s: GameState, m: Move, o: SpiderOptions): number {
  if (m.t !== 'move' || !isTableau(m.to) || !isLegal(s, m, o)) return 0;
  const f = faces(o);
  const p = piles(s, m.from);
  const tp = piles(s, m.to);
  const c = p[m.index] as CardId;
  const len = p.length - m.index;
  const below = m.index > 0 ? (p[m.index - 1] as CardId) : undefined;
  const tc = tp[tp.length - 1];
  let score = 0;
  let completes = false;
  if (tc !== undefined) {
    const join = faceSuit(f, tc) === faceSuit(f, c);
    const natLen = len + (join ? tp.length - runStart(s, tp, f) : 0);
    completes = natLen >= RUN && rankOf(p[p.length - 1] as CardId) === 1;
    if (completes) score += 200;
    if (join) score += 40 + len;
    // an emptied column counts only once the stock is out: before that it would be filled again
    // for the next deal (the lookahead finds every plan that needs the empty column)
    if (below === undefined && !piles(s, STOCK).length) score += 60;
  }
  if (o.suits !== 1 && !completes) return 0;
  if (below !== undefined) {
    if (s.faceUp[below] !== 1) score += 100;
    else if (natural(f, below, c)) score -= 60;
  } else if (score > 0 && score < 200 && piles(s, STOCK).length) {
    // a column emptied before a deal is filled again; when only a split of a natural run can
    // fill it, that split takes back what this move gains (and may undo it: ping-pong)
    const sim = cloneState(s);
    apply(sim, m, o);
    if (fillSplits(sim, o)) return 0;
  }
  return score;
}

/**
 * True when an empty column blocks the next deal and only a split of a natural run can fill
 * it (`fillMove`'s last resort): every column with ≥ 2 cards is one natural run.
 */
export function fillSplits(s: GameState, o: SpiderOptions): boolean {
  if (firstEmptyColumn(s) === undefined) return false;
  const f = faces(o);
  for (const t of TABLEAU) {
    const p = piles(s, t);
    if (p.length >= 2 && runStart(s, p, f) > 0) return false;
  }
  return true;
}

/** Lookahead budget of `hintPlan`. */
export const HINT_NODES = 3000;
/** Budget of the tidy search in `hintPlan` (after the lookahead found no progress). */
export const TIDY_NODES = 3000;

/**
 * The fill move that unblocks a deal: the maximal natural run at the top of a column with ≥ 2
 * cards into the first empty column (a King-headed run +10, then longer runs, then the leftmost
 * source; −20 when the run rests on a face-up card one rank higher, where it already builds).
 * When the run is the whole column, all but its bottom card go (last resort).
 */
export function fillMove(s: GameState, o: SpiderOptions): Move | null {
  const empty = firstEmptyColumn(s);
  if (!empty) return null;
  const f = faces(o);
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const t of TABLEAU) {
    const p = piles(s, t);
    if (p.length < 2) continue;
    let i = runStart(s, p, f);
    if (i >= p.length) continue;
    let penalty = 0;
    if (i === 0) {
      i = 1;
      penalty = 100;
    } else {
      // the run already builds on a face-up card one rank higher: it is better where it is
      const parent = p[i - 1] as CardId;
      if (s.faceUp[parent] === 1 && rankOf(parent) === rankOf(p[i] as CardId) + 1) penalty = 20;
    }
    const score = (rankOf(p[i] as CardId) === 13 ? 10 : 0) + (p.length - i) - penalty;
    if (score > bestScore) {
      best = { t: 'move', from: t, index: i, to: empty };
      bestScore = score;
    }
  }
  return best;
}

/** Upper bounds of `solve` in boards expanded: 1 suit (lookahead), 2 and 4 suits (the worker's budget may be larger). */
export const LOOKAHEAD_MAX_NODES = 20_000;
export const SOLVE_MAX_NODES = 40_000;
/** Beams of the hint with 2 and 4 suits: in the worker, and on the main thread (`hintPlan`). */
export const SOLVE_BEAM: BeamSize = { width: 300, depth: 25, nodes: 8000 };
export const HINT_BEAM: BeamSize = { width: 80, depth: 20, nodes: 1500 };

/** The plan [fill, …, fill, dealRow]: one fill per empty column, simulated in order; null = not possible. */
function fillAndDeal(s: GameState, o: SpiderOptions): Move[] | null {
  const sim = cloneState(s);
  const out: Move[] = [];
  while (!canDeal(sim)) {
    const fill = fillMove(sim, o);
    if (!fill || !isLegal(sim, fill, o) || out.length >= TABLEAU.length) return null;
    apply(sim, fill, o);
    out.push(fill);
  }
  out.push({ t: 'dealRow' });
  return out;
}

/**
 * The hint with 2 and 4 suits (§21): the plan to a better board, or tidying up, filling the empty
 * columns and the deal in one plan (`strategy`); with an empty stock and nothing better in reach,
 * the shortest way to a face-down card or a finished run (`lookahead`).
 */
function planAhead(s: GameState, o: SpiderOptions, size: BeamSize, maxNodes: number, maxMs?: number): { moves: Move[] | null; nodes: number } {
  const t0 = Date.now();
  const r = strategy(s, o, size, maxNodes, maxMs);
  if (r.moves) return { moves: r.deal ? [...r.moves, { t: 'dealRow' }] : r.moves, nodes: r.nodes };
  if (piles(s, STOCK).length) return { moves: fillAndDeal(s, o), nodes: r.nodes };
  const left = maxMs === undefined ? undefined : Math.max(1, maxMs - (Date.now() - t0));
  const l = lookahead(s, o, maxNodes - r.nodes, left);
  return { moves: l.status === 'found' ? l.moves : null, nodes: r.nodes + l.nodes };
}

/**
 * Multi-move hint (§9.4) for when no single move scores > 0. 2 and 4 suits: `planAhead`. 1 suit:
 * the lookahead plan to the next reveal or finished run; else, while the stock has cards, tidy
 * before dealing (`tidy`, §20: a plan that adds a natural link, e.g. a run joined onto its
 * same-suit parent, maybe after a swap); else deal a row; else, while the deal is blocked by empty
 * columns, fill every empty column and deal; else null.
 *
 * Deviation from §9.4 "[fill] when several columns are empty": a lone fill could be undone by the
 * next hint (moving the run back empties a column), so hints would loop. The whole plan
 * [fill, …, fill, dealRow] is followed by the session instead.
 */
export function hintPlan(s: GameState, o: SpiderOptions): Move[] | null {
  if (s.won) return null;
  if (o.suits !== 1) return planAhead(s, o, HINT_BEAM, 2 * HINT_BEAM.nodes + HINT_NODES).moves;
  const r = lookahead(s, o, HINT_NODES);
  if (r.status === 'found') return r.moves;
  if (!piles(s, STOCK).length) return null;
  // tidy before dealing: consolidate suits while that is still possible (no deal hint before)
  const tr = tidy(s, o, TIDY_NODES);
  if (tr.status === 'found') return tr.moves;
  return fillAndDeal(s, o);
}

/**
 * The module's `solve` (§9.2). 'solved' = a plan: 1 suit, the
 * lookahead's shortest way to the next progress; 2 and 4 suits, `planAhead` (it may end with a
 * deal). Anything else is 'unknown'. NEVER 'unsolvable' (hidden cards).
 */
export function solve(s: GameState, o: SpiderOptions, budget: SolveBudget): SolveResult {
  if (s.won) return { status: 'unknown', nodes: 0 };
  if (o.suits !== 1) {
    const p = planAhead(s, o, SOLVE_BEAM, Math.min(budget.maxNodes, SOLVE_MAX_NODES), budget.maxMs);
    return p.moves ? { status: 'solved', moves: p.moves, nodes: p.nodes } : { status: 'unknown', nodes: p.nodes };
  }
  const r = lookahead(s, o, Math.min(budget.maxNodes, LOOKAHEAD_MAX_NODES), budget.maxMs);
  return r.status === 'found' ? { status: 'solved', moves: r.moves, nodes: r.nodes } : { status: 'unknown', nodes: r.nodes };
}

/* ------------------------------------------------------------------ status */

/** Lookahead budget of `isStuck` (it runs after every move): states, and a wall-clock guard in ms. */
export const STUCK_NODES = 500;
export const STUCK_MS = 15;
/**
 * Budget of the thorough check (`isStuck(…, true)`): only when the player asked for a hint and
 * none was found, so a longer wait is fine. Exhausting the visible board proves "no progress".
 */
export const STUCK_THOROUGH_NODES = 20_000;
export const STUCK_THOROUGH_MS = 300;

/**
 * "Keine sinnvollen Züge" (§9.5): never while the stock has cards (a deal is possible, or a
 * fill makes it possible). With an empty stock: no legal move → true; else a lookahead of
 * `budget` states: progress found or budget exhausted (states, or `maxMs` on a slow device) →
 * false, nothing reachable → true.
 */
export function isStuck(s: GameState, o: SpiderOptions, budget = STUCK_NODES, maxMs = STUCK_MS): boolean {
  if (s.won) return false;
  if (piles(s, STOCK).length) return false;
  if (!legalMoves(s, o).length) return true;
  return lookahead(s, o, budget, maxMs).status === 'none';
}
