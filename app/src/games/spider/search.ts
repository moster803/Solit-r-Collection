/**
 * Spider lookahead (docs/analyse/spider.md §9.1): the shortest plan from the VISIBLE board to the
 * next real progress, a revealed card or a finished run. DOM-free and synchronous; it is the
 * module's `solve` in the solver worker and the core of `hintPlan` and `isStuck`.
 *
 * Fairness: the search never reads the id of a face-down card. It runs on a compact copy that
 * holds, per column, only the number of face-down cards and the FACES of the face-up cards; the
 * stock and dealing are left out. So permuting the hidden ids never changes a hint.
 *
 * - Moves: the canonical player moves (`legalMoves` order: sources t0…t9, targets t0…t9, only the
 *   first empty column, never a whole column onto an empty one) without dealRow, pruned: a card
 *   never leaves a face-up parent of the same face suit and rank + 1. So only the maximal natural
 *   run at the top of a column moves.
 * - Breadth-first by depth with a seen-set. The key is, per column, the face-down count plus the
 *   face-up faces; the columns are combined order-free (a sum of two 32-bit column hashes, 53 bits
 *   kept), so boards that differ only in the order of their columns collapse. A false "seen" needs
 *   a 53-bit collision and would only skip a state.
 * - A child is terminal when its move reveals a face-down card or completes a run. The first depth
 *   that has terminals returns its best one by
 *   150·run + 100·reveal + 20·emptyColumns − 5·faceDownLeftInSource + w·naturals,
 *   w = 2 with 1 suit, 40 with 2 or 4 suits (§20; a finished run keeps its 12 links in the count;
 *   computed before the revealed card is known; ties go to the earlier candidate).
 * - Never proves anything: Spider's `solve` returns `solved` (a plan to progress) or `unknown`.
 *
 * The hint (`solve`, `hintPlan`) uses two variants of the same search (§20): `hintLookahead`
 * (2 and 4 suits: first a plan that keeps the empty columns) and `tidy` (before a deal: a gain in
 * natural links is a terminal too). `isStuck` uses the plain `lookahead`.
 */

import type { CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import type { GameState } from '../../engine/state';
import type { SolveBudget, SolveResult } from '../types';
import { faces, type SpiderOptions } from './options';
import { RUN, TABLEAU, piles } from './rules';

/** Upper bound of `solve` (the worker's budget may be larger). */
export const SOLVE_MAX_NODES = 20_000;

export type LookaheadResult = { status: 'found'; moves: Move[]; nodes: number } | { status: 'none' | 'budget'; nodes: number };

/** One column of the visible board: face-down count and the faces (0…51) of the face-up cards. */
interface Col {
  down: number;
  up: readonly number[];
  /** Two independent 32-bit hashes of (down, up). */
  ha: number;
  hb: number;
}

interface Node {
  cols: readonly Col[];
  /** Sums of the columns' hashes (order-free board key). */
  ha: number;
  hb: number;
  /** Natural links gained since the root (counted for `tidy`). */
  gain: number;
  parent: Node | null;
  move: Move | null;
}

const N = TABLEAU.length;

/** Face `b` lies naturally on face `a`: same suit, one rank lower. */
const nat = (a: number, b: number): boolean => b === a - 1 && a % 13 !== 0;
const rankOfFace = (x: number): number => (x % 13) + 1;

/** Start (in `up`) of the maximal natural run at the top. */
function natStart(up: readonly number[]): number {
  let i = up.length - 1;
  while (i > 0 && nat(up[i - 1] as number, up[i] as number)) i--;
  return i;
}

let HA = 0;
let HB = 0;

/**
 * Hashes the column (down, a[0…aEnd) + b[bStart…bEnd)) into HA / HB (no allocation, so a child's
 * key is known before its arrays are built).
 */
function hashCol(down: number, a: readonly number[], aEnd: number, b: readonly number[], bStart: number, bEnd: number): void {
  let x = Math.imul(0x811c9dc5 ^ (down + 1), 0x01000193);
  let y = Math.imul(0x9e3779b9 ^ (down + 57), 0x5bd1e995);
  for (let i = 0; i < aEnd; i++) {
    const v = (a[i] as number) + 1;
    x = Math.imul(x ^ v, 0x01000193);
    y = Math.imul(y ^ (v + 101), 0x5bd1e995);
    y ^= y >>> 15;
  }
  for (let i = bStart; i < bEnd; i++) {
    const v = (b[i] as number) + 1;
    x = Math.imul(x ^ v, 0x01000193);
    y = Math.imul(y ^ (v + 101), 0x5bd1e995);
    y ^= y >>> 15;
  }
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  y ^= y >>> 16;
  y = Math.imul(y, 0xc2b2ae35);
  y ^= y >>> 16;
  HA = x;
  HB = y;
}

function makeCol(down: number, up: readonly number[]): Col {
  hashCol(down, up, up.length, up, 0, 0);
  return { down, up, ha: HA, hb: HB };
}

/** 53-bit board key from the hash sums. */
const keyOf = (ha: number, hb: number): number => (ha >>> 0) * 2097152 + (hb >>> 11);

/** Natural links among face-up cards of all columns. */
function naturals(cols: readonly Col[]): number {
  let n = 0;
  for (const c of cols) for (let i = 1; i < c.up.length; i++) if (nat(c.up[i - 1] as number, c.up[i] as number)) n++;
  return n;
}

/**
 * The board after moving `from`'s run from `st` onto `to` has an empty column, and every other
 * column with ≥ 2 cards is one natural run: only a split of a natural run could fill the empty
 * column for the next deal (`fillMove`'s last resort, `fillSplits` in analysis.ts), and that
 * split would take back a natural link.
 */
function fillSplitsAfter(cols: readonly Col[], from: number, to: number, st: number): boolean {
  let empty = false;
  for (let i = 0; i < N; i++) {
    const c = cols[i] as Col;
    const up = i === from ? c.up.slice(0, st) : i === to ? c.up.concat((cols[from] as Col).up.slice(st)) : c.up;
    if (c.down + up.length === 0) empty = true;
    else if (c.down + up.length >= 2 && (c.down > 0 || natStart(up) > 0)) return false;
  }
  return empty;
}

/** The visible board of `s`: face-down counts and face-up faces (face-down ids are never read). */
function visibleColumns(s: GameState, o: SpiderOptions): Col[] {
  const f = faces(o);
  return TABLEAU.map((t) => {
    const p = piles(s, t);
    let d = 0;
    while (d < p.length && s.faceUp[p[d] as CardId] !== 1) d++;
    const up: number[] = [];
    for (let i = d; i < p.length; i++) up.push(f[p[i] as CardId] as number);
    return makeCol(d, up);
  });
}

function plan(node: Node, last: Move): Move[] {
  const out: Move[] = [last];
  for (let n: Node | null = node; n && n.move; n = n.parent) out.push(n.move);
  return out.reverse();
}

/**
 * Breadth-first lookahead on the visible board (§9.1). `maxNodes` = states expanded; `maxMs` is
 * checked every 128 nodes. 'found' gives the player moves to the terminal (follow-ups are not
 * listed), 'none' = no progress is reachable by the pruned moves, 'budget' = gave up.
 */
export function lookahead(s: GameState, o: SpiderOptions, maxNodes: number, maxMs?: number): LookaheadResult {
  return search(s, o, maxNodes, maxMs, false, false);
}

/**
 * The hint's lookahead (§9.1, §20 "keep the empty columns"): first a plan that never moves a run
 * into an empty column (an empty column is the strongest tool of the endgame; spending it on the
 * nearest reveal makes most 2-suit games stall), with half the budget; else the plain lookahead
 * with what is left. Never more than `maxNodes` states in all.
 */
export function hintLookahead(s: GameState, o: SpiderOptions, maxNodes: number, maxMs?: number): LookaheadResult {
  if (o.suits === 1) return search(s, o, maxNodes, maxMs, false, false);
  const t0 = Date.now();
  const first = search(s, o, Math.floor(maxNodes / 2), maxMs !== undefined ? maxMs / 2 : undefined, false, true);
  if (first.status === 'found') return first;
  const rest = search(s, o, maxNodes - first.nodes, maxMs !== undefined ? Math.max(1, maxMs - (Date.now() - t0)) : undefined, false, false);
  return { ...rest, nodes: rest.nodes + first.nodes };
}

/**
 * "Tidy before dealing" (§9.4, §20): the same breadth-first search with one more kind of terminal, a
 * board with more natural links (same face suit, rank − 1, both face up) than the root: a run
 * joined onto a same-suit parent, maybe after moves that make room (through an empty column, or
 * a swap that frees a same-suit build). Reveals and finished runs stay terminal and beat any
 * tidy gain. The first depth with terminals returns the best one (ties: the earlier candidate).
 * A tidy gain that leaves an empty column which only a split of a natural run could refill for
 * the next deal does not count (the refill would take the gain back: ping-pong).
 *
 * Each tidy plan strictly raises the natural links, and no other hint lowers them without
 * irreversible progress (a reveal, a finished run, a deal), so following hints never loops.
 * Blind like `lookahead` (face-down ids are never read).
 */
export function tidy(s: GameState, o: SpiderOptions, maxNodes: number, maxMs?: number): LookaheadResult {
  return search(s, o, maxNodes, maxMs, true, false);
}

/** Tidy search: a reveal or finished run outranks any gain in natural links. */
const PROGRESS = 1_000_000;
/**
 * Weight of a natural link in the terminal value with 2 or 4 suits (1 suit: 2). Among plans of
 * the same length, the one that keeps more same-suit links wins, even over a second reveal
 * (measured with a hint follower, §20: more 2-suit wins; with 1 suit it cost wins).
 */
const NATURAL_2_4 = 40;

/**
 * The breadth-first search behind `lookahead`, `hintLookahead` and `tidy`. `tidyMode`: a gain in
 * natural links is terminal too. `keepEmpty`: no move into an empty column.
 */
function search(s: GameState, o: SpiderOptions, maxNodes: number, maxMs: number | undefined, tidyMode: boolean, keepEmpty: boolean): LookaheadResult {
  const t0 = maxMs !== undefined ? Date.now() : 0;
  const natW = o.suits === 1 ? 2 : NATURAL_2_4;
  const rootCols = visibleColumns(s, o);
  let ha0 = 0;
  let hb0 = 0;
  for (const c of rootCols) {
    ha0 = (ha0 + c.ha) | 0;
    hb0 = (hb0 + c.hb) | 0;
  }
  const root: Node = { cols: rootCols, ha: ha0, hb: hb0, gain: 0, parent: null, move: null };
  const seen = new Set<number>([keyOf(root.ha, root.hb)]);
  let frontier: Node[] = [root];
  let nodes = 0;
  while (frontier.length) {
    const next: Node[] = [];
    let best: { node: Node; move: Move; value: number } | null = null;
    for (const node of frontier) {
      const out = nodes >= maxNodes || (maxMs !== undefined && (nodes & 127) === 0 && nodes > 0 && Date.now() - t0 > maxMs);
      if (out) {
        return best ? { status: 'found', moves: plan(best.node, best.move), nodes } : { status: 'budget', nodes };
      }
      nodes++;
      const cols = node.cols;
      let firstEmpty = -1;
      for (let i = 0; i < N; i++) {
        const c = cols[i] as Col;
        if (c.down === 0 && c.up.length === 0) {
          firstEmpty = i;
          break;
        }
      }
      for (let from = 0; from < N; from++) {
        const src = cols[from] as Col;
        const sup = src.up;
        if (!sup.length) continue;
        const k = natStart(sup);
        const complete0 = rankOfFace(sup[sup.length - 1] as number) === 1;
        for (let to = 0; to < N; to++) {
          if (to === from) continue;
          const dst = cols[to] as Col;
          const dup = dst.up;
          const dstTop = dup[dup.length - 1];
          // st = k: the maximal natural run (onto an empty column or a top one rank higher);
          // st > k: a split onto the run's own natural parent (lateral; it may complete a run)
          let st: number;
          if (dstTop === undefined) {
            if (keepEmpty || dst.down > 0 || to !== firstEmpty || (src.down === 0 && k === 0)) continue;
            st = k;
          } else if (rankOfFace(dstTop) === rankOfFace(sup[k] as number) + 1) st = k;
          else {
            st = k + (sup[k] as number) - dstTop + 1;
            if (st <= k || st >= sup.length || !nat(dstTop, sup[st] as number)) continue;
          }
          const bottom = sup[st] as number;
          const runLen = sup.length - st;
          const reveal = st === 0 && src.down > 0;
          const move: Move = { t: 'move', from: TABLEAU[from] as string, index: src.down + st, to: TABLEAU[to] as string };
          // natural run at the target's top after the move
          const joins = dstTop !== undefined && nat(dstTop, bottom);
          let natLen = runLen;
          if (joins) natLen += dup.length - natStart(dup);
          const complete = complete0 && natLen >= RUN;
          // a split only when it builds a natural run longer than the whole source run was
          if (st > k && !complete && natLen <= sup.length - k) continue;
          if (reveal || complete) {
            const newSrc: Col = makeCol(reveal ? src.down - 1 : src.down, sup.slice(0, st));
            let reveals = reveal ? 1 : 0;
            const dstUp = complete ? dup.concat(sup.slice(st)).slice(0, dup.length + runLen - RUN) : dup.concat(sup.slice(st));
            if (complete && !dstUp.length && dst.down > 0) reveals++;
            const after = cols.slice();
            after[from] = newSrc;
            after[to] = makeCol(dst.down, dstUp);
            let empties = 0;
            for (const c of after) if (c.down === 0 && c.up.length === 0) empties++;
            const value = (tidyMode ? PROGRESS : 0) + 150 * (complete ? 1 : 0) + 100 * reveals + 20 * empties - 5 * newSrc.down + natW * (naturals(after) + (complete ? RUN - 1 : 0));
            if (!best || value > best.value) best = { node, move, value };
            continue;
          }
          // natural links gained: a join adds one, a split takes one off its parent
          const gain = node.gain + (joins ? 1 : 0) - (st > k ? 1 : 0);
          if (tidyMode && gain > 0) {
            // a gain that leaves an empty column only a split could refill is no gain (not expanded either)
            if (fillSplitsAfter(cols, from, to, st)) continue;
            if (!best || gain > best.value) best = { node, move, value: gain };
            continue;
          }
          hashCol(src.down, sup, st, sup, 0, 0);
          const sa = HA;
          const sb = HB;
          hashCol(dst.down, dup, dup.length, sup, st, sup.length);
          const ha = (node.ha - src.ha - dst.ha + sa + HA) | 0;
          const hb = (node.hb - src.hb - dst.hb + sb + HB) | 0;
          const key = keyOf(ha, hb);
          if (seen.has(key)) continue;
          seen.add(key);
          const child = cols.slice();
          child[from] = { down: src.down, up: sup.slice(0, st), ha: sa, hb: sb };
          child[to] = { down: dst.down, up: dup.concat(sup.slice(st)), ha: HA, hb: HB };
          next.push({ cols: child, ha, hb, gain, parent: node, move });
        }
      }
    }
    if (best) return { status: 'found', moves: plan(best.node, best.move), nodes };
    frontier = next;
  }
  return { status: 'none', nodes };
}

/**
 * The module's `solve` (§9.2): the lookahead with at most SOLVE_MAX_NODES states. A plan to the
 * next progress is 'solved'; anything else is 'unknown'. NEVER 'unsolvable' (hidden cards).
 */
export function solve(s: GameState, o: SpiderOptions, budget: SolveBudget): SolveResult {
  if (s.won) return { status: 'unknown', nodes: 0 };
  const r = hintLookahead(s, o, Math.min(budget.maxNodes, SOLVE_MAX_NODES), budget.maxMs);
  return r.status === 'found' ? { status: 'solved', moves: r.moves, nodes: r.nodes } : { status: 'unknown', nodes: r.nodes };
}
