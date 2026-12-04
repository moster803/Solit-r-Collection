/**
 * Klondike move analysis: legal-move generation, hint ranking, safe autoplay,
 * auto-complete steps and "no productive moves" detection. All pure.
 */

import { isRed, rankOf, type CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { AutoMoveMode } from '../types';
import {
  FOUNDATIONS,
  RECYCLES,
  STOCK,
  TABLEAU,
  WASTE,
  buildsOn,
  canRecycle,
  firstFaceUp,
  fitsTableau,
  foundationFor,
  foundationHeight,
  heldCard,
  isFoundation,
  isRun,
  isTableau,
  kingWaiting,
  maxRecycles,
  piles,
  top,
  up,
  type KlondikeOptions,
} from './rules';

/* ------------------------------------------------------------------ legal moves */

/**
 * All legal moves in a canonical order: to foundation, tableau→tableau, waste→tableau,
 * foundation→tableau, draw/recycle. Runs that go to an empty column are listed only for
 * the first empty column (all empty columns are equivalent).
 */
export function legalMoves(s: GameState, o: KlondikeOptions): Move[] {
  const out: Move[] = [];
  const wasteTop = top(s, WASTE);
  // 1. to foundation
  if (wasteTop !== undefined) {
    const f = foundationFor(s, wasteTop);
    if (f) out.push({ t: 'move', from: WASTE, index: piles(s, WASTE).length - 1, to: f });
  }
  for (const t of TABLEAU) {
    const c = top(s, t);
    if (c === undefined || !up(s, c)) continue;
    const f = foundationFor(s, c);
    if (f) out.push({ t: 'move', from: t, index: piles(s, t).length - 1, to: f });
  }
  // 2. tableau → tableau
  const firstEmpty = TABLEAU.find((t) => piles(s, t).length === 0);
  for (const from of TABLEAU) {
    const p = piles(s, from);
    for (let i = firstFaceUp(s, from); i < p.length; i++) {
      if (!isRun(s, p, i)) continue;
      const c = p[i] as CardId;
      for (const to of TABLEAU) {
        if (to === from) continue;
        if (piles(s, to).length === 0 && to !== firstEmpty) continue;
        if (fitsTableau(s, c, to)) out.push({ t: 'move', from, index: i, to });
      }
    }
  }
  // 3. waste → tableau
  if (wasteTop !== undefined) {
    for (const to of TABLEAU) {
      if (piles(s, to).length === 0 && to !== firstEmpty) continue;
      if (fitsTableau(s, wasteTop, to)) out.push({ t: 'move', from: WASTE, index: piles(s, WASTE).length - 1, to });
    }
  }
  // 4. foundation → tableau
  for (const f of FOUNDATIONS) {
    const c = top(s, f);
    if (c === undefined) continue;
    for (const to of TABLEAU) {
      if (piles(s, to).length === 0 && to !== firstEmpty) continue;
      if (fitsTableau(s, c, to)) out.push({ t: 'move', from: f, index: piles(s, f).length - 1, to });
    }
  }
  // 5. stock
  if (piles(s, STOCK).length) out.push({ t: 'draw' });
  else if (canRecycle(s, o)) out.push({ t: 'recycle' });
  return out;
}

/* ------------------------------------------------------------------ stock simulation */

/**
 * Waste-top cards that become reachable by only drawing/recycling from now on (one full
 * cycle, respecting the pass limit), including the current waste top.
 */
export function stockExposures(s: GameState, o: KlondikeOptions): CardId[] {
  let stock = piles(s, STOCK).slice();
  let waste = piles(s, WASTE).slice();
  let recycles = s.counters[RECYCLES] ?? 0;
  const out: CardId[] = [];
  if (waste.length) out.push(waste[waste.length - 1] as CardId);
  let emptied = 0;
  // Draw until the stock is empty, recycle once, draw through once more: after that
  // every further pass repeats the same exposures.
  for (let guard = 0; guard < 200; guard++) {
    if (stock.length) {
      const n = Math.min(o.draw, stock.length);
      for (let k = 0; k < n; k++) waste.push(stock.pop() as CardId);
      out.push(waste[waste.length - 1] as CardId);
    } else {
      emptied++;
      if (emptied > 1 || !waste.length || recycles >= maxRecycles(o)) break;
      stock = waste.reverse();
      waste = [];
      recycles++;
    }
  }
  return out;
}

/** Can card `c` (taken from the waste) be played anywhere right now? */
function playable(s: GameState, c: CardId): boolean {
  if (foundationFor(s, c)) return true;
  return TABLEAU.some((t) => fitsTableau(s, c, t));
}

/* ------------------------------------------------------------------ productivity */

/**
 * Is a 'move' productive, i.e. does it make progress rather than shuffle cards around?
 * Heuristic used for hints and for "no productive moves".
 */
export function isProductive(s: GameState, m: Move, o: KlondikeOptions): boolean {
  return moveValue(s, m, o) > 0;
}

/**
 * Heuristic value of a move (> 0 = productive / worth a hint). Higher is better.
 *
 * - waste/tableau → foundation: 80–110 (more if it reveals a hidden card)
 * - tableau → tableau that reveals a face-down card: 90 + hidden cards in that column
 * - waste → tableau: 50
 * - emptying a column while a king waits for it: 60
 * - moving part of a run so the card below can go to the foundation or take the
 *   waste card: 40
 * - draw / recycle when the stock still holds a playable card: 10 / 9
 * Everything else (king from one empty column to another, pointless run swaps, taking a
 * card back from a foundation): 0. Taking cards back is only ever suggested as part of a
 * searched plan (`hintPlan`), because on its own the next hint would send it straight
 * back up.
 */
export function moveValue(s: GameState, m: Move, o: KlondikeOptions): number {
  switch (m.t) {
    case 'draw':
    case 'recycle': {
      const exposed = stockExposures(s, o).slice(piles(s, WASTE).length ? 1 : 0);
      if (!exposed.some((c) => playable(s, c))) return 0;
      return m.t === 'draw' ? 10 : 9;
    }
    case 'move':
      break;
    default:
      return 0;
  }
  const { from, index, to } = m;
  const src = piles(s, from);
  const c = src[index];
  if (c === undefined) return 0;
  const below = index > 0 ? src[index - 1] : undefined;
  const reveals = isTableau(from) && below !== undefined && !up(s, below);

  if (isFoundation(to)) {
    if (from === WASTE) return 85;
    return reveals ? 110 : index === 0 ? 75 : 80;
  }
  if (from === WASTE) return 50;
  if (isFoundation(from)) return 0;
  // tableau → tableau
  if (reveals) return 90 + firstFaceUp(s, from);
  if (index === 0) {
    if (rankOf(c) === 13) return 0; // king from one empty column to another
    return kingWaiting(s) ? 60 : 0;
  }
  // Partial run: useful if the uncovered card can go up, or the waste card fits on it.
  if (below !== undefined) {
    if (foundationFor(s, below)) return 40;
    const w = top(s, WASTE);
    if (w !== undefined && buildsOn(below, w)) return 40;
  }
  return 0;
}

/* ------------------------------------------------------------------ progress search */

/**
 * Cards that still have to be brought into play: face-down tableau cards plus stock and
 * waste. It never goes up without undo, and a game can only be won once it is 0 (then
 * every card is visible and auto-complete always finishes). So a position from which no
 * move sequence lowers it is lost.
 */
export function cardsToBringIntoPlay(s: GameState): number {
  let n = piles(s, STOCK).length + piles(s, WASTE).length;
  for (const t of TABLEAU) n += firstFaceUp(s, t);
  return n;
}

/** Does `m` bring a hidden tableau card or the waste card into play? */
function bringsCardIntoPlay(s: GameState, m: Move): boolean {
  if (m.t !== 'move') return false;
  if (m.from === WASTE) return true;
  if (!isTableau(m.from) || m.index === 0) return false;
  const below = piles(s, m.from)[m.index - 1];
  return below !== undefined && !up(s, below);
}

/** Draws/recycles on a copy until `x` is the waste top, then plays it. Null if impossible. */
function stockPlan(s: GameState, o: KlondikeOptions, x: CardId): Move[] | null {
  let stock = piles(s, STOCK).slice();
  let waste = piles(s, WASTE).slice();
  let recycles = s.counters[RECYCLES] ?? 0;
  const out: Move[] = [];
  for (let guard = 0; guard < 400 && waste[waste.length - 1] !== x; guard++) {
    if (stock.length) {
      const n = Math.min(o.draw, stock.length);
      for (let k = 0; k < n; k++) waste.push(stock.pop() as CardId);
      out.push({ t: 'draw' });
    } else if (waste.length && recycles < maxRecycles(o)) {
      stock = waste.reverse();
      waste = [];
      recycles++;
      out.push({ t: 'recycle' });
    } else return null;
  }
  if (waste[waste.length - 1] !== x) return null;
  const index = waste.length - 1;
  const f = foundationFor(s, x);
  if (f) out.push({ t: 'move', from: WASTE, index, to: f });
  else {
    const t = TABLEAU.find((id) => fitsTableau(s, x, id));
    if (!t) return null;
    out.push({ t: 'move', from: WASTE, index, to: t });
  }
  return out;
}

function foundationTotal(s: GameState): number {
  let n = 0;
  for (const id of FOUNDATIONS) n += piles(s, id).length;
  return n;
}

interface SearchNode {
  s: GameState;
  parent: number;
  move: Move | null;
  /** Column contents as strings (for the board key). */
  cols: string[];
}

/**
 * Board key for the progress search. Stock and waste never change during it, and which
 * column holds what does not matter for progress, so columns are sorted. Foundations are
 * implied (every card not in a column, the stock or the waste is on its foundation).
 */
function searchKey(cols: readonly string[]): string {
  return cols.slice().sort().join('|');
}

/** Child node for a plain pile move (the moves the search makes never turn a card). */
function child(n: SearchNode, index: number, m: Extract<Move, { t: 'move' }>): SearchNode {
  const s = n.s;
  const next: GameState = { ...s, piles: { ...s.piles } };
  const src = piles(s, m.from);
  next.piles[m.from] = src.slice(0, m.index);
  next.piles[m.to] = piles(s, m.to).concat(src.slice(m.index));
  const cols = n.cols.slice();
  for (const id of [m.from, m.to]) {
    const k = TABLEAU.indexOf(id as (typeof TABLEAU)[number]);
    if (k >= 0) cols[k] = piles(next, id).join('.');
  }
  return { s: next, parent: index, move: m, cols };
}

export type ProgressSearch =
  /** `path` leads to a move that brings a hidden/stock/waste card into play (it is the last move). */
  | { kind: 'found'; path: Move[] }
  /** No move sequence brings any further card into play: the game cannot be won. */
  | { kind: 'none' }
  /** The search budget ran out before an answer. */
  | { kind: 'unknown' };

/** Node budget shared by `isStuck` and `hintPlan` so both always agree. */
export const PROGRESS_BUDGET = 2000;
/** At most this many cards are taken back from the foundations (net) along a searched path. */
export const MAX_TAKE_BACK = 4;

/**
 * Breadth-first search for the shortest way to bring one more card into play. It only
 * expands moves that change nothing else: tableau ↔ tableau, tableau → foundation and
 * foundation → tableau (taking cards back, also several in a row). The stock is checked
 * by simulation at every node, since drawing never changes the tableau.
 */
export function searchProgress(s: GameState, o: KlondikeOptions, budget = PROGRESS_BUDGET, maxTakeBack = MAX_TAKE_BACK): ProgressSearch {
  const exposures = [...new Set(stockExposures(s, o))];
  const minFoundation = foundationTotal(s) - maxTakeBack;
  const nodes: SearchNode[] = [{ s, parent: -1, move: null, cols: TABLEAU.map((id) => piles(s, id).join('.')) }];
  const pathTo = (i: number): Move[] => {
    const out: Move[] = [];
    for (let k = i; k > 0; k = (nodes[k] as SearchNode).parent) out.unshift((nodes[k] as SearchNode).move as Move);
    return out;
  };
  const seen = new Set<string>([searchKey((nodes[0] as SearchNode).cols)]);
  for (let head = 0; head < nodes.length; head++) {
    const n = nodes[head] as SearchNode;
    const node = n.s;
    const moves = legalMoves(node, o);
    const now = moves.find((m) => bringsCardIntoPlay(node, m));
    if (now) return { kind: 'found', path: [...pathTo(head), now] };
    for (const x of exposures) {
      if (!playable(node, x)) continue;
      const tail = stockPlan(node, o, x);
      if (tail) return { kind: 'found', path: [...pathTo(head), ...tail] };
    }
    const atMinimum = foundationTotal(node) <= minFoundation;
    for (const m of moves) {
      if (m.t !== 'move' || (atMinimum && isFoundation(m.from))) continue;
      const next = child(n, head, m);
      const k = searchKey(next.cols);
      if (seen.has(k)) continue;
      if (seen.size >= budget) return { kind: 'unknown' };
      seen.add(k);
      nodes.push(next);
    }
  }
  return { kind: 'none' };
}

/**
 * Multi-move hint for positions where no single move scores (`moveValue`): the shortest
 * sequence that brings another card into play, e.g. taking two cards back from a
 * foundation so a run can move and reveal a hidden card. Null if there is none (or the
 * search gave up).
 */
export function hintPlan(s: GameState, o: KlondikeOptions): Move[] | null {
  if (s.won) return null;
  const r = searchProgress(s, o);
  return r.kind === 'found' ? r.path : null;
}

/**
 * "Keine sinnvollen Züge": no sequence of moves (search-checked, taking cards back from
 * the foundations included) brings another hidden, stock or waste card into play, so the
 * game cannot be won from here without undo. If the search budget runs out the answer is
 * "not stuck" — the dialog must never appear while progress is possible.
 */
export function isStuck(s: GameState, o: KlondikeOptions): boolean {
  if (s.won || cardsToBringIntoPlay(s) === 0) return false;
  return searchProgress(s, o).kind === 'none';
}

/* ------------------------------------------------------------------ autoplay */

/**
 * A foundation move is "safe" when no tableau card could still need `c` as a base:
 * aces and twos always; otherwise both foundations of the opposite colour must already
 * hold rank-1 or higher.
 */
export function isSafeToFoundation(s: GameState, c: CardId): boolean {
  const r = rankOf(c);
  if (r <= 2) return true;
  const opposite = isRed(c) ? ([0, 3] as const) : ([1, 2] as const);
  return opposite.every((suit) => foundationHeight(s, suit) >= r - 1);
}

/**
 * Next card to send to a foundation under `mode`, lowest rank first. `skip` is a card
 * to leave alone (the one the player just took back from a foundation, see HOLD).
 */
export function autoMove(s: GameState, mode: AutoMoveMode, skip: CardId | null = null): Move | null {
  let best: { m: Move; r: number } | null = null;
  for (const from of [WASTE, ...TABLEAU] as PileId[]) {
    const c = top(s, from);
    if (c === undefined || !up(s, c) || c === skip) continue;
    const f = foundationFor(s, c);
    if (!f) continue;
    if (mode === 'safe' && !isSafeToFoundation(s, c)) continue;
    const r = rankOf(c);
    if (!best || r < best.r) best = { m: { t: 'move', from, index: piles(s, from).length - 1, to: f }, r };
  }
  return best ? best.m : null;
}

/** All tableau cards face up (the precondition for offering auto-complete). */
export function allTableauFaceUp(s: GameState): boolean {
  return TABLEAU.every((t) => piles(s, t).every((c) => up(s, c)));
}

/** Autoplay policy step: like `autoMove`, but never undoes the player's last take-back. */
export function autoMoveForPolicy(s: GameState, mode: AutoMoveMode): Move | null {
  return autoMove(s, mode, heldCard(s));
}

/** Auto-complete runner step: lowest card to a foundation, else draw/recycle. */
export function autoCompleteStep(s: GameState, o: KlondikeOptions): Move | null {
  const m = autoMove(s, 'always');
  if (m) return m;
  if (piles(s, STOCK).length) return { t: 'draw' };
  if (canRecycle(s, o)) return { t: 'recycle' };
  return null;
}
