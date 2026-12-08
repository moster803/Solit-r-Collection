/**
 * Yukon search (docs/analyse/yukon-erfolge.md §9): DOM-free and synchronous. It is the module's
 * `solve` in the solver worker and the core of `hintPlan`, `isStuck` and auto-complete.
 *
 * - `lookahead` (while cards are face down): breadth-first on the VISIBLE board to the nearest
 *   move that turns a face-down card. It runs on a compact copy that holds, per column, only the
 *   number of face-down cards and the ids of the face-up cards, plus the foundation heights, so
 *   permuting the hidden ids never changes a hint. Moves in `legalMoves` order, pruned: a card
 *   never leaves a face-up parent it already builds on, unless that parent then fits a foundation.
 *   Cards may come back from the foundations while the foundation total stays ≥ the root's − 4.
 *   The first depth with terminals returns the best one by
 *   100 + 20·emptyColumnsAfter + 10·faceDownLeftInSource + 10·(goes to a foundation)
 *   (ties: the earlier move). The key is order-free over the columns (two 32-bit column hashes
 *   summed, 53 bits kept) plus the foundation heights; a false "seen" needs a 53-bit collision.
 * - `openSolve` (no card face down): depth-first over the full board (everything is visible, so
 *   this is fair) to a win. Foundation moves first (a card nothing can need any more goes up as
 *   the only move), then moves of the stack directly above the lowest card still needed, then the
 *   rest; no take-backs.
 * - `solve` never answers 'unsolvable' (hidden cards; and the open solver leaves out take-backs).
 */

import { suitOf, type CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import { cloneState, type GameState } from '../../engine/state';
import type { SolveBudget, SolveResult } from '../types';
import type { YukonOptions } from './options';
import { FOUNDATIONS, TABLEAU, apply, hiddenCount, isWon, piles } from './rules';

/** Upper bound of `solve` with face-down cards (the worker's budget may be larger). */
export const LOOKAHEAD_MAX_NODES = 20_000;
/** Upper bound of `solve` on an open board. */
export const OPEN_MAX_NODES = 200_000;
/** At most this many cards are taken back from the foundations (net) along a searched path. */
export const MAX_TAKE_BACK = 4;
/** Longest path the open solver follows (keeps the recursion shallow; a win needs ≈ 60–150 moves). */
const MAX_DEPTH = 500;

export type LookaheadResult = { status: 'found'; moves: Move[]; nodes: number } | { status: 'none' | 'budget'; nodes: number };
export type OpenSolveResult = { status: 'solved'; moves: Move[]; nodes: number } | { status: 'none' | 'budget'; nodes: number };

const N = TABLEAU.length;

/* ------------------------------------------------------------------ hashing */

let HA = 0;
let HB = 0;

/**
 * Hashes the column (down, a[0…aEnd) + b[bStart…bEnd)) into HA / HB (no allocation, so a child's
 * key is known before its arrays are built). Same mixing as Spider's search.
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

const NONE: readonly number[] = [];

/** Foundation heights (per suit) mixed into two 32-bit words. */
function fHashA(h: readonly number[]): number {
  const code = (h[0] as number) | ((h[1] as number) << 4) | ((h[2] as number) << 8) | ((h[3] as number) << 12);
  let x = Math.imul(code + 1, 0x9e3779b1);
  x ^= x >>> 15;
  return Math.imul(x, 0x2c1b3c6d);
}
function fHashB(h: readonly number[]): number {
  const code = (h[0] as number) | ((h[1] as number) << 4) | ((h[2] as number) << 8) | ((h[3] as number) << 12);
  let y = Math.imul(code + 7, 0x85ebca77);
  y ^= y >>> 13;
  return Math.imul(y, 0x297a2d39);
}

/** 53-bit key from the hash sums. */
const keyOf = (ha: number, hb: number): number => (ha >>> 0) * 2097152 + (hb >>> 11);

/* ------------------------------------------------------------------ card helpers (ids only) */

const rk = (c: number): number => (c % 13) + 1;
const st = (c: number): number => Math.floor(c / 13) % 4;
const red = (c: number): boolean => {
  const x = st(c);
  return x === 1 || x === 2;
};

/** `b` may lie on `a` (rules.builds on plain ids). */
function bld(a: number, b: number, russian: boolean): boolean {
  if (rk(b) !== rk(a) - 1) return false;
  return russian ? st(a) === st(b) : red(a) !== red(b);
}

/* ------------------------------------------------------------------ the visible board */

interface Col {
  down: number;
  up: readonly number[];
  ha: number;
  hb: number;
}

interface Node {
  cols: readonly Col[];
  /** Foundation height per suit. */
  h: readonly number[];
  /** Suit of each foundation slot f0…f3 (−1 = empty). */
  slot: readonly number[];
  ha: number;
  hb: number;
  parent: Node | null;
  move: Move | null;
}

function makeCol(down: number, up: readonly number[]): Col {
  hashCol(down, up, up.length, NONE, 0, 0);
  return { down, up, ha: HA, hb: HB };
}

/** Foundation heights per suit and the suit of every slot, from the real piles. */
function foundations(s: GameState): { h: number[]; slot: number[] } {
  const h = [0, 0, 0, 0];
  const slot = [-1, -1, -1, -1];
  FOUNDATIONS.forEach((f, k) => {
    const p = piles(s, f);
    if (!p.length) return;
    const suit = suitOf(p[0] as CardId);
    slot[k] = suit;
    h[suit] = p.length;
  });
  return { h, slot };
}

/** The visible board of `s`: face-down counts and face-up ids (face-down ids are never read). */
function visibleColumns(s: GameState): Col[] {
  return TABLEAU.map((t) => {
    const p = piles(s, t);
    let d = 0;
    while (d < p.length && s.faceUp[p[d] as CardId] !== 1) d++;
    return makeCol(d, p.slice(d));
  });
}

/** The foundation slot card `c` goes to (its suit's slot, else for an Ace the first empty one), or −1. */
function slotFor(h: readonly number[], slot: readonly number[], c: number): number {
  const suit = st(c);
  if ((h[suit] as number) !== rk(c) - 1) return -1;
  if (rk(c) === 1) return slot.indexOf(-1);
  return slot.indexOf(suit);
}

function plan(node: Node, last: Move): Move[] {
  const out: Move[] = [last];
  for (let n: Node | null = node; n && n.move; n = n.parent) out.push(n.move);
  return out.reverse();
}

const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });

/* ------------------------------------------------------------------ lookahead */

/**
 * Breadth-first lookahead on the visible board (§9.1). `maxNodes` = states expanded; `maxMs` is
 * checked every 64 nodes. 'found' gives the moves to the best reveal of the shallowest depth,
 * 'none' = no reveal is reachable by the (pruned) moves, 'budget' = gave up. `prune` false
 * expands every move (used to confirm a 'none' before it is reported as "stuck").
 */
export function lookahead(s: GameState, o: YukonOptions, maxNodes: number, maxMs?: number, prune = true): LookaheadResult {
  const t0 = maxMs !== undefined ? Date.now() : 0;
  const russian = o.variant === 'russian';
  const rootCols = visibleColumns(s);
  const f0 = foundations(s);
  let ha0 = fHashA(f0.h);
  let hb0 = fHashB(f0.h);
  for (const c of rootCols) {
    ha0 = (ha0 + c.ha) | 0;
    hb0 = (hb0 + c.hb) | 0;
  }
  const rootTotal = f0.h.reduce((a, b) => a + b, 0);
  const minTotal = rootTotal - MAX_TAKE_BACK;
  const root: Node = { cols: rootCols, h: f0.h, slot: f0.slot, ha: ha0, hb: hb0, parent: null, move: null };
  const seen = new Set<number>([keyOf(ha0, hb0)]);
  let frontier: Node[] = [root];
  let nodes = 0;
  while (frontier.length) {
    const next: Node[] = [];
    const best: { v: { node: Node; move: Move; value: number } | null } = { v: null };
    for (const node of frontier) {
      const out = nodes >= maxNodes || (maxMs !== undefined && (nodes & 63) === 0 && nodes > 0 && Date.now() - t0 > maxMs);
      if (out) return best.v ? { status: 'found', moves: plan(best.v.node, best.v.move), nodes } : { status: 'budget', nodes };
      nodes++;
      const { cols, h, slot } = node;
      let empties = 0;
      let firstEmpty = -1;
      for (let i = 0; i < N; i++) {
        const c = cols[i] as Col;
        if (c.down === 0 && c.up.length === 0) {
          empties++;
          if (firstEmpty < 0) firstEmpty = i;
        }
      }
      const fA = fHashA(h);
      const fB = fHashB(h);
      const terminal = (move: Move, value: number): void => {
        if (!best.v || value > best.v.value) best.v = { node, move, value };
      };
      /** Expands a column → column (or King → empty) move of src.up[i…] onto `to`. */
      const colMove = (from: number, i: number, to: number): void => {
        const src = cols[from] as Col;
        const dst = cols[to] as Col;
        const move = mv(TABLEAU[from] as string, src.down + i, TABLEAU[to] as string);
        if (i === 0 && src.down > 0) {
          const after = empties - (dst.down === 0 && dst.up.length === 0 ? 1 : 0);
          terminal(move, 100 + 20 * after + 10 * (src.down - 1));
          return;
        }
        hashCol(src.down, src.up, i, NONE, 0, 0);
        const sa = HA;
        const sb = HB;
        hashCol(dst.down, dst.up, dst.up.length, src.up, i, src.up.length);
        const ha = (node.ha - src.ha - dst.ha + sa + HA) | 0;
        const hb = (node.hb - src.hb - dst.hb + sb + HB) | 0;
        const key = keyOf(ha, hb);
        if (seen.has(key)) return;
        seen.add(key);
        const child = cols.slice();
        child[from] = { down: src.down, up: src.up.slice(0, i), ha: sa, hb: sb };
        child[to] = { down: dst.down, up: dst.up.concat(src.up.slice(i)), ha: HA, hb: HB };
        next.push({ cols: child, h, slot, ha, hb, parent: node, move });
      };
      // 1. column tops to the foundations
      for (let from = 0; from < N; from++) {
        const src = cols[from] as Col;
        const c = src.up[src.up.length - 1];
        if (c === undefined) continue;
        const k = slotFor(h, slot, c);
        if (k < 0) continue;
        const move = mv(TABLEAU[from] as string, src.down + src.up.length - 1, FOUNDATIONS[k] as string);
        if (src.up.length === 1 && src.down > 0) {
          terminal(move, 100 + 20 * empties + 10 * (src.down - 1) + 10);
          continue;
        }
        const h2 = h.slice();
        h2[st(c)] = (h2[st(c)] as number) + 1;
        const slot2 = slot.slice();
        slot2[k] = st(c);
        hashCol(src.down, src.up, src.up.length - 1, NONE, 0, 0);
        const ha = (node.ha - src.ha + HA - fA + fHashA(h2)) | 0;
        const hb = (node.hb - src.hb + HB - fB + fHashB(h2)) | 0;
        const key = keyOf(ha, hb);
        if (seen.has(key)) continue;
        seen.add(key);
        const child = cols.slice();
        child[from] = { down: src.down, up: src.up.slice(0, -1), ha: HA, hb: HB };
        next.push({ cols: child, h: h2, slot: slot2, ha, hb, parent: node, move });
      }
      // 2. column → non-empty column
      for (let to = 0; to < N; to++) {
        const dst = cols[to] as Col;
        const tc = dst.up[dst.up.length - 1];
        if (tc === undefined) continue;
        for (let from = 0; from < N; from++) {
          if (from === to) continue;
          const sup = (cols[from] as Col).up;
          for (let i = 0; i < sup.length; i++) {
            const c = sup[i] as number;
            if (!bld(tc, c, russian)) continue;
            if (prune && i > 0) {
              const parent = sup[i - 1] as number;
              // it already builds where it is: move it only if that frees its parent for a foundation
              if (bld(parent, c, russian) && (h[st(parent)] as number) !== rk(parent) - 1) continue;
            }
            colMove(from, i, to);
          }
        }
      }
      // 3. a face-up King at index > 0 to the first empty column
      if (firstEmpty >= 0) {
        for (let from = 0; from < N; from++) {
          if (from === firstEmpty) continue;
          const src = cols[from] as Col;
          for (let i = 0; i < src.up.length; i++) if (rk(src.up[i] as number) === 13 && src.down + i > 0) colMove(from, i, firstEmpty);
        }
      }
      // 4. take a card back from a foundation (net at most MAX_TAKE_BACK below the root)
      let total = 0;
      for (let k = 0; k < 4; k++) total += h[k] as number;
      if (total - 1 >= minTotal) {
        for (let k = 0; k < 4; k++) {
          const suit = slot[k] as number;
          if (suit < 0) continue;
          const height = h[suit] as number;
          const c = suit * 13 + height - 1;
          const targets: number[] = [];
          for (let to = 0; to < N; to++) {
            const tc = (cols[to] as Col).up[(cols[to] as Col).up.length - 1];
            if (tc !== undefined && bld(tc, c, russian)) targets.push(to);
          }
          if (height === 13 && firstEmpty >= 0) targets.push(firstEmpty);
          for (const to of targets) {
            const dst = cols[to] as Col;
            const h2 = h.slice();
            h2[suit] = height - 1;
            const slot2 = slot.slice();
            if (height === 1) slot2[k] = -1;
            hashCol(dst.down, dst.up, dst.up.length, [c], 0, 1);
            const ha = (node.ha - dst.ha + HA - fA + fHashA(h2)) | 0;
            const hb = (node.hb - dst.hb + HB - fB + fHashB(h2)) | 0;
            const key = keyOf(ha, hb);
            if (seen.has(key)) continue;
            seen.add(key);
            const child = cols.slice();
            child[to] = { down: dst.down, up: dst.up.concat([c]), ha: HA, hb: HB };
            next.push({ cols: child, h: h2, slot: slot2, ha, hb, parent: node, move: mv(FOUNDATIONS[k] as string, height - 1, TABLEAU[to] as string) });
          }
        }
      }
    }
    if (best.v) return { status: 'found', moves: plan(best.v.node, best.v.move), nodes };
    frontier = next;
  }
  return { status: 'none', nodes };
}

/**
 * The pruned lookahead; a 'none' is confirmed by the unpruned one with what is left of the
 * budget (the pruning may hide a reveal in rare positions: swapping a card off its parent so a
 * different card can use that parent). So 'none' means: no reveal is reachable at all (within
 * MAX_TAKE_BACK cards taken back).
 */
export function progress(s: GameState, o: YukonOptions, maxNodes: number, maxMs?: number): LookaheadResult {
  const t0 = Date.now();
  const r = lookahead(s, o, maxNodes, maxMs, true);
  if (r.status !== 'none') return r;
  const left = maxNodes - r.nodes;
  if (left <= 0) return { status: 'budget', nodes: r.nodes };
  const ms = maxMs !== undefined ? Math.max(1, maxMs - (Date.now() - t0)) : undefined;
  const u = lookahead(s, o, left, ms, false);
  return { ...u, nodes: u.nodes + r.nodes };
}

/* ------------------------------------------------------------------ open solver */

/**
 * Depth-first solver for a board without face-down cards (§9.2). 'solved' gives the moves to the
 * win (autoplay off), 'none' = no win without taking cards back from the foundations, 'budget' =
 * gave up (`maxNodes` states expanded, or `maxMs`, checked every 64 nodes). Boards with face-down
 * cards give 'none' at once (use `lookahead`).
 */
export function openSolve(s: GameState, o: YukonOptions, maxNodes: number, maxMs?: number): OpenSolveResult {
  if (hiddenCount(s) > 0) return { status: 'none', nodes: 0 };
  const t0 = maxMs !== undefined ? Date.now() : 0;
  const russian = o.variant === 'russian';
  const cols: number[][] = TABLEAU.map((t) => piles(s, t).slice());
  const { h, slot } = foundations(s);
  const colA: number[] = [];
  const colB: number[] = [];
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < N; i++) {
    hashCol(0, cols[i] as number[], (cols[i] as number[]).length, NONE, 0, 0);
    colA.push(HA);
    colB.push(HB);
    sumA = (sumA + HA) | 0;
    sumB = (sumB + HB) | 0;
  }
  const rehash = (i: number): void => {
    const c = cols[i] as number[];
    hashCol(0, c, c.length, NONE, 0, 0);
    sumA = (sumA - (colA[i] as number) + HA) | 0;
    sumB = (sumB - (colB[i] as number) + HB) | 0;
    colA[i] = HA;
    colB[i] = HB;
  };
  const key = (): number => keyOf((sumA + fHashA(h)) | 0, (sumB + fHashB(h)) | 0);
  const seen = new Set<number>([key()]);
  const path: Move[] = [];
  let nodes = 0;
  let out = false;
  /** A path longer than MAX_DEPTH was cut (then 'none' is no proof: 'budget'). */
  let cut = false;
  const won = (): boolean => h[0] === 13 && h[1] === 13 && h[2] === 13 && h[3] === 13;

  // move kinds: to < 0 → foundation slot −to − 1
  interface M {
    from: number;
    i: number;
    to: number;
  }
  /** Nothing can need card `c` any more: it goes up as the only move. */
  const dominant = (c: number): boolean => {
    const r = rk(c);
    if (russian || r === 1) return true;
    const opp = red(c) ? [0, 3] : [1, 2];
    return (h[opp[0] as number] as number) >= r - 1 && (h[opp[1] as number] as number) >= r - 1;
  };
  const gen = (): M[] => {
    const fnd: M[] = [];
    for (let from = 0; from < N; from++) {
      const p = cols[from] as number[];
      const c = p[p.length - 1];
      if (c === undefined) continue;
      const k = slotFor(h, slot, c);
      if (k < 0) continue;
      if (dominant(c)) return [{ from, i: p.length - 1, to: -k - 1 }];
      fnd.push({ from, i: p.length - 1, to: -k - 1 });
    }
    fnd.sort((a, b) => rk((cols[a.from] as number[])[a.i] as number) - rk((cols[b.from] as number[])[b.i] as number));
    // the lowest card still needed: moves of the stack directly above it come first
    let needCol = -1;
    let needAt = -1;
    let needRank = 99;
    for (let suit = 0; suit < 4; suit++) {
      const r = (h[suit] as number) + 1;
      if (r > 13 || r >= needRank) continue;
      const c = suit * 13 + r - 1;
      for (let i = 0; i < N; i++) {
        const j = (cols[i] as number[]).indexOf(c);
        if (j >= 0) {
          needCol = i;
          needAt = j;
          needRank = r;
          break;
        }
      }
    }
    const first: M[] = [];
    const rest: M[] = [];
    const add = (m: M): void => {
      (m.from === needCol && m.i === needAt + 1 ? first : rest).push(m);
    };
    let firstEmpty = -1;
    for (let to = 0; to < N; to++) {
      const tp = cols[to] as number[];
      const tc = tp[tp.length - 1];
      if (tc === undefined) {
        if (firstEmpty < 0) firstEmpty = to;
        continue;
      }
      for (let from = 0; from < N; from++) {
        if (from === to) continue;
        const p = cols[from] as number[];
        for (let i = 0; i < p.length; i++) if (bld(tc, p[i] as number, russian)) add({ from, i, to });
      }
    }
    if (firstEmpty >= 0) {
      for (let from = 0; from < N; from++) {
        if (from === firstEmpty) continue;
        const p = cols[from] as number[];
        for (let i = 1; i < p.length; i++) if (rk(p[i] as number) === 13) add({ from, i, to: firstEmpty });
      }
    }
    return fnd.concat(first, rest);
  };

  const dfs = (): boolean => {
    if (won()) return true;
    if (nodes >= maxNodes || (maxMs !== undefined && (nodes & 63) === 0 && nodes > 0 && Date.now() - t0 > maxMs)) {
      out = true;
      return false;
    }
    if (path.length >= MAX_DEPTH) {
      cut = true;
      return false;
    }
    nodes++;
    for (const m of gen()) {
      const src = cols[m.from] as number[];
      if (m.to < 0) {
        const k = -m.to - 1;
        const c = src.pop() as number;
        const suit = st(c);
        const oldSlot = slot[k] as number;
        h[suit] = (h[suit] as number) + 1;
        slot[k] = suit;
        rehash(m.from);
        const kk = key();
        if (!seen.has(kk)) {
          seen.add(kk);
          path.push(mv(TABLEAU[m.from] as string, m.i, FOUNDATIONS[k] as string));
          if (dfs()) return true;
          path.pop();
        }
        h[suit] = (h[suit] as number) - 1;
        slot[k] = oldSlot;
        src.push(c);
        rehash(m.from);
      } else {
        const dst = cols[m.to] as number[];
        const moved = src.splice(m.i);
        for (const c of moved) dst.push(c);
        rehash(m.from);
        rehash(m.to);
        const kk = key();
        if (!seen.has(kk)) {
          seen.add(kk);
          path.push(mv(TABLEAU[m.from] as string, m.i, TABLEAU[m.to] as string));
          if (dfs()) return true;
          path.pop();
        }
        dst.length -= moved.length;
        for (const c of moved) src.push(c);
        rehash(m.from);
        rehash(m.to);
      }
      if (out) return false;
    }
    return false;
  };
  if (dfs()) return { status: 'solved', moves: path.slice(), nodes };
  return { status: out || cut ? 'budget' : 'none', nodes };
}

/* ------------------------------------------------------------------ open-plan memo */

/** Node budget of the auto-complete check and of `hintPlan`. */
export const PLAN_NODES = 3000;
const MEMO_MAX = 512;
/** Board key (variant + piles) → next move of a found open plan (null: none found within the budget). */
const memo = new Map<string, Move | null>();

const memoKey = (s: GameState, o: YukonOptions): string => o.variant + JSON.stringify(s.piles);

/**
 * Next move of a plan that wins the open board `s` (no card face down), from the memo or one
 * `openSolve(maxNodes)`. Every board along a found plan is stored, so following the plan (the
 * auto-complete runner) costs one solve. Null: no card may be face down, and no win was found.
 */
export function openPlan(s: GameState, o: YukonOptions, maxNodes = PLAN_NODES): Move | null {
  if (isWon(s) || hiddenCount(s) > 0) return null;
  const k = memoKey(s, o);
  const hit = memo.get(k);
  if (hit !== undefined) return hit;
  const r = openSolve(s, o, maxNodes);
  if (memo.size > MEMO_MAX) memo.clear();
  if (r.status !== 'solved') {
    memo.set(k, null);
    return null;
  }
  rememberPlan(s, o, r.moves);
  return r.moves[0] ?? null;
}

/** Stores every board along `moves` (from `s`) with its next move. */
export function rememberPlan(s: GameState, o: YukonOptions, moves: readonly Move[]): void {
  if (memo.size + moves.length > MEMO_MAX) memo.clear();
  const sim = cloneState(s);
  for (const m of moves) {
    memo.set(memoKey(sim, o), m);
    apply(sim, m, o);
  }
}

/** Empties the open-plan memo (tests). */
export function clearOpenPlanMemo(): void {
  memo.clear();
}

/* ------------------------------------------------------------------ solve */

/**
 * The module's `solve` (§9.3): with face-down cards the lookahead (≤ 20 000 states) to the next
 * reveal, else the open solver (≤ 200 000 states) to the win. A plan is 'solved'; anything else
 * 'unknown'. NEVER 'unsolvable'.
 */
export function solve(s: GameState, o: YukonOptions, budget: SolveBudget): SolveResult {
  if (s.won || isWon(s)) return { status: 'unknown', nodes: 0 };
  if (hiddenCount(s) > 0) {
    const r = progress(s, o, Math.min(budget.maxNodes, LOOKAHEAD_MAX_NODES), budget.maxMs);
    return r.status === 'found' ? { status: 'solved', moves: r.moves, nodes: r.nodes } : { status: 'unknown', nodes: r.nodes };
  }
  const r = openSolve(s, o, Math.min(budget.maxNodes, OPEN_MAX_NODES), budget.maxMs);
  return r.status === 'solved' ? { status: 'solved', moves: r.moves, nodes: r.nodes } : { status: 'unknown', nodes: r.nodes };
}
