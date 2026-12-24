/**
 * Yukon move analysis (docs/analyse/yukon-erfolge.md §6–§9): legal moves, tap priorities, refusal
 * reasons, hint scores and plans, autoplay, auto-complete and "no productive moves". All pure;
 * nothing here reads the id of a face-down card.
 */

import { isRed, rankOf, suitOf, type CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { AutoMoveMode, MoveRefusal } from '../types';
import type { YukonOptions } from './options';
import {
  FOUNDATIONS,
  TABLEAU,
  builds,
  canDrop,
  columnKingWaiting,
  firstEmptyColumn,
  firstFaceUp,
  foundationFor,
  foundationHeight,
  heldCard,
  hiddenCount,
  isFoundation,
  isTableau,
  piles,
  top,
  up,
} from './rules';
import { PLAN_NODES, guided, openPlan, openPlanColumnMoves, openWin, progress, rememberPlan } from './search';

/* ------------------------------------------------------------------ legal moves */

/**
 * All legal moves in canonical order (§6): (1) column tops to their foundation; (2) for each
 * target t0…t6 with a face-up top, every face-up card of the other columns that builds on it;
 * (3) to the FIRST empty column only, every face-up King at index > 0; (4) foundation tops back
 * to a column (non-empty targets first; an empty column only for a King, the first one only).
 */
export function legalMoves(s: GameState, o: YukonOptions): Move[] {
  const out: Move[] = [];
  if (s.won) return out;
  for (const t of TABLEAU) {
    const p = piles(s, t);
    const c = p[p.length - 1];
    if (c === undefined || !up(s, c)) continue;
    const f = foundationFor(s, c);
    if (f) out.push({ t: 'move', from: t, index: p.length - 1, to: f });
  }
  for (const to of TABLEAU) {
    const tc = top(s, to);
    if (tc === undefined || !up(s, tc)) continue;
    for (const from of TABLEAU) {
      if (from === to) continue;
      const p = piles(s, from);
      for (let i = firstFaceUp(s, from); i < p.length; i++) if (builds(tc, p[i] as CardId, o)) out.push({ t: 'move', from, index: i, to });
    }
  }
  const empty = firstEmptyColumn(s);
  if (empty) {
    for (const from of TABLEAU) {
      if (from === empty) continue;
      const p = piles(s, from);
      for (let i = Math.max(1, firstFaceUp(s, from)); i < p.length; i++) if (rankOf(p[i] as CardId) === 13) out.push({ t: 'move', from, index: i, to: empty });
    }
  }
  for (const f of FOUNDATIONS) {
    const p = piles(s, f);
    const c = p[p.length - 1];
    if (c === undefined) continue;
    for (const to of TABLEAU) {
      const tc = top(s, to);
      if (tc !== undefined && up(s, tc) && builds(tc, c, o)) out.push({ t: 'move', from: f, index: p.length - 1, to });
    }
    if (empty && rankOf(c) === 13) out.push({ t: 'move', from: f, index: p.length - 1, to: empty });
  }
  return out;
}

/* ------------------------------------------------------------------ tap */

/**
 * Length of the built run that ends at the top of column `t`: counted back from the top while
 * each card builds on the one below it (both face up).
 */
export function builtRunAtTop(s: GameState, t: PileId, o: YukonOptions): number {
  const p = piles(s, t);
  if (!p.length || !up(s, p[p.length - 1] as CardId)) return 0;
  let k = p.length - 1;
  while (k > 0 && up(s, p[k - 1] as CardId) && builds(p[k - 1] as CardId, p[k] as CardId, o)) k--;
  return p.length - k;
}

/**
 * Single tap (§7.2): null when the game is won, the card is face down or lies on a foundation;
 * else (1) the column's top card to its foundation; (2) among the non-empty columns that accept
 * the card (with everything on it), the one whose top ends the longest built run, ties leftmost;
 * (3) a King at index > 0 to the first empty column (a King at the bottom of a column never moves
 * to another empty one); else null (shake + `whyNot`).
 */
export function tapAction(s: GameState, pile: PileId, index: number, o: YukonOptions): Move | null {
  if (s.won || !isTableau(pile)) return null;
  const p = piles(s, pile);
  const c = p[index];
  if (c === undefined || !up(s, c)) return null;
  if (index === p.length - 1) {
    const f = foundationFor(s, c);
    if (f) return { t: 'move', from: pile, index, to: f };
  }
  let best: PileId | null = null;
  let bestLen = -1;
  for (const t of TABLEAU) {
    if (t === pile || !piles(s, t).length || !canDrop(s, pile, index, t, o)) continue;
    const len = builtRunAtTop(s, t, o);
    if (len > bestLen) {
      best = t;
      bestLen = len;
    }
  }
  if (best) return { t: 'move', from: pile, index, to: best };
  if (rankOf(c) === 13 && index > 0) {
    const e = firstEmptyColumn(s);
    if (e) return { t: 'move', from: pile, index, to: e };
  }
  return null;
}

/* ------------------------------------------------------------------ refusal reason */

/**
 * Why a drop on `to` (or a tap, `to` = null) of pile[index…] is refused (§7.3):
 * - drop on a foundation, or a tap, of the next card of its suit while others lie on it → notFree;
 * - drop on an empty column of a card that is not a King → kingOnly;
 * - Russisch, drop on a face-up top one rank higher of another suit → sameSuit;
 * - tap: Russisch and some column top is one rank higher in another suit → sameSuit; else an
 *   empty column exists and the card is not a King → kingOnly.
 * Null otherwise (shake only). Only face-up cards are ever read.
 */
export function whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: YukonOptions): MoveRefusal | null {
  if (s.won || (!isTableau(from) && !isFoundation(from))) return null;
  const p = piles(s, from);
  const c = p[index];
  if (c === undefined || !up(s, c)) return null;
  const russian = o.variant === 'russian';
  const otherSuitAbove = (tc: CardId | undefined): boolean => tc !== undefined && up(s, tc) && rankOf(tc) === rankOf(c) + 1 && suitOf(tc) !== suitOf(c);
  const notFree = isTableau(from) && index < p.length - 1 && foundationFor(s, c) !== null;
  if (to !== null) {
    if (isFoundation(to)) return notFree ? { code: 'notFree' } : null;
    if (!isTableau(to) || to === from) return null;
    const tp = piles(s, to);
    if (!tp.length) return rankOf(c) === 13 ? null : { code: 'kingOnly' };
    if (russian && otherSuitAbove(tp[tp.length - 1])) return { code: 'sameSuit' };
    return null;
  }
  if (notFree) return { code: 'notFree' };
  if (russian && TABLEAU.some((t) => t !== from && otherSuitAbove(top(s, t)))) return { code: 'sameSuit' };
  if (rankOf(c) !== 13 && firstEmptyColumn(s) !== undefined) return { code: 'kingOnly' };
  return null;
}

/* ------------------------------------------------------------------ autoplay */

/**
 * A foundation move is "safe" when no column card could still need `c` as a base. Classic:
 * Klondike's rule (Aces and twos always; otherwise both foundations of the other colour hold
 * rank − 1 or more). Russisch: always (the only card that could lie on `c` is its suit's next
 * lower card, which is already up).
 */
export function isSafeToFoundation(s: GameState, c: CardId, o: YukonOptions): boolean {
  if (o.variant === 'russian') return true;
  const r = rankOf(c);
  if (r <= 2) return true;
  const opposite = isRed(c) ? ([0, 3] as const) : ([1, 2] as const);
  return opposite.every((suit) => foundationHeight(s, suit) >= r - 1);
}

/**
 * Next column top to send to a foundation under `mode`, lowest rank first (ties: leftmost);
 * the card the player just took back from a foundation (HOLD) is left alone. As long as there is
 * one, 'always' sends up only what is safe too: a way on often needs several cards taken back, and
 * each would go up again with the next one, round and round (deal 288).
 */
export function autoMove(s: GameState, o: YukonOptions, mode: AutoMoveMode): Move | null {
  if (s.won) return null;
  const skip = heldCard(s);
  let best: { m: Move; r: number } | null = null;
  for (const from of TABLEAU) {
    const p = piles(s, from);
    const c = p[p.length - 1];
    if (c === undefined || !up(s, c) || c === skip) continue;
    const f = foundationFor(s, c);
    if (!f) continue;
    if ((mode === 'safe' || skip !== null) && !isSafeToFoundation(s, c, o)) continue;
    const r = rankOf(c);
    if (!best || r < best.r) best = { m: { t: 'move', from, index: p.length - 1, to: f }, r };
  }
  return best ? best.m : null;
}

/** Auto-complete is offered once at most this many moves of the plan go to a column. */
export const AUTO_COLUMN_MOVES = 3;

/**
 * Auto-complete is offered when nothing is left to decide: no card is face down (cheap check first)
 * and the open solver's plan to the win (within PLAN_NODES) puts cards on the foundations but for at
 * most AUTO_COLUMN_MOVES moves. Any open board that can be won would be far too early: that is half
 * the game (about 58 moves, 12 of them between columns), and the button would give the win away.
 * Without any column move it would hardly ever show: safe autoplay has finished the game by then.
 */
export function canAutoComplete(s: GameState, o: YukonOptions): boolean {
  if (s.won || hiddenCount(s) > 0) return false;
  const n = openPlanColumnMoves(s, o);
  return n !== null && n <= AUTO_COLUMN_MOVES;
}

/** Next move of the auto-complete runner: the memoised open plan's next move. */
export function autoCompleteStep(s: GameState, o: YukonOptions): Move | null {
  if (s.won || hiddenCount(s) > 0) return null;
  return openPlan(s, o);
}

/* ------------------------------------------------------------------ hints */

/**
 * Heuristic value of a single move (§9.3; > 0 = worth suggesting):
 * - to a foundation: safe 85 (+25 when it turns a card); unsafe 100 when it turns a card, 60 when
 *   it empties its column while a King waits, else 0;
 * - a column move that turns a card: 90 + face-down cards left in the source;
 * - a move that empties a column while a face-up King lies at index > 0 of a column: 60;
 * - everything else 0 (take-backs, sideways shuffles, a King from one empty column to another).
 * Each positive move strictly raises (foundation cards, turned cards, empty columns), and none
 * lowers an earlier one, so following positive scores never loops.
 */
export function hintScore(s: GameState, m: Move, o: YukonOptions): number {
  if (m.t !== 'move' || s.won || !isTableau(m.from) || !canDrop(s, m.from, m.index, m.to, o)) return 0;
  const p = piles(s, m.from);
  const below = m.index > 0 ? (p[m.index - 1] as CardId) : undefined;
  const turns = below !== undefined && !up(s, below);
  const downLeft = firstFaceUp(s, m.from) - 1;
  const empties = m.index === 0 && columnKingWaiting(s);
  if (isFoundation(m.to)) {
    const c = p[m.index] as CardId;
    if (isSafeToFoundation(s, c, o)) return turns ? 110 : 85;
    return turns ? 100 : empties ? 60 : 0;
  }
  if (turns) return 90 + downLeft;
  return empties ? 60 : 0;
}

/** `hintPlan` with face-down cards: it runs on the main thread, after `solve` (worker) found nothing. */
export const HINT_NODES = 2000;

/**
 * Multi-move hint (when no single move scores): with face-down cards the way to the next reveal
 * (HINT_NODES states), else the open solver's plan to the win (PLAN_NODES states; stored in the
 * open-plan memo). Null when nothing was found.
 */
export function hintPlan(s: GameState, o: YukonOptions): Move[] | null {
  if (s.won) return null;
  if (hiddenCount(s) > 0) {
    const r = progress(s, o, HINT_NODES);
    return r.status === 'found' ? r.moves : null;
  }
  const r = openWin(s, o, PLAN_NODES);
  if (r.status !== 'solved' || !r.moves.length) return null;
  rememberPlan(s, o, r.moves);
  return r.moves;
}

/* ------------------------------------------------------------------ status */

/** `isStuck` after every move: states and a wall-clock guard (ms). */
export const STUCK_NODES = 400;
export const STUCK_MS = 5;
/** `isStuck(…, true)`: the player asked for a hint and none was found. */
export const STUCK_THOROUGH_NODES = 6000;
export const STUCK_THOROUGH_MS = 150;

/**
 * "Keine sinnvollen Züge" (§9.3): proven on what the player can see, cards taken back from the
 * foundations included: no face-down card can be turned over any more, or, with none left, the
 * board cannot be won. A budget out is "not stuck".
 */
export function isStuck(s: GameState, o: YukonOptions, thorough = false): boolean {
  if (s.won) return false;
  const nodes = thorough ? STUCK_THOROUGH_NODES : STUCK_NODES;
  const ms = thorough ? STUCK_THOROUGH_MS : STUCK_MS;
  return (hiddenCount(s) > 0 ? guided(s, o, nodes, ms) : openWin(s, o, nodes, ms)).status === 'none';
}
