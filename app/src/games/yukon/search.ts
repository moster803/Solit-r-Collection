/**
 * Yukon search (docs/analyse/yukon-erfolge.md §9): DOM-free and synchronous. It is the module's
 * `solve` in the solver worker and the core of `hintPlan`, `isStuck`, the way back and auto-complete.
 *
 * While cards are face down, everything works on the VISIBLE board: a compact copy that holds, per
 * column, only the number of face-down cards and the ids of the face-up cards, plus the foundation
 * heights, so permuting the hidden ids never changes an answer. The goal is the next move that turns
 * a face-down card:
 *
 * - `lookahead`: breadth-first to the nearest one, moves in `legalMoves` order, pruned: a card never
 *   leaves a face-up parent it already builds on, unless that parent then fits a foundation. Cards
 *   may come back from the foundations while the foundation total stays ≥ the root's − 4. The first
 *   depth with terminals returns the best one by
 *   100 + 20·emptyColumnsAfter + 10·faceDownLeftInSource + 10·(goes to a foundation)
 *   (ties: the earlier move);
 * - `cheapest`: what is reachable if nothing gets in the way. It proves most dead ends at once;
 * - `guided`: best-first by `cheapest`, with every move, for ways too long for `lookahead`; its
 *   'none' is a proof (on an open board it goes for the win instead);
 * - `progress` = `cheapest`, `lookahead`, `guided` in turn (hints).
 *
 * With no card face down everything is visible, so solving the board is fair:
 *
 * - `openSolve`: depth-first to a win. Foundation moves first (a card nothing can need any more goes
 *   up as the only move), then moves of the stack directly above the lowest card still needed, then
 *   the rest; no take-backs. Almost always this wins at once;
 * - `openWin` = `cheapest`, `openSolve` and, when there is no win without taking cards back, `guided`.
 *
 * Board keys are order-free over the columns (two 32-bit column hashes summed, 53 bits kept) plus the
 * foundation heights; a false "seen" needs a 53-bit collision. `solve` never answers 'unsolvable'
 * (hidden cards).
 */

import { suitOf, type CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import { cloneState, type GameState } from '../../engine/state';
import type { SolveBudget, SolveResult } from '../types';
import type { YukonOptions } from './options';
import { FOUNDATIONS, N_CARDS, TABLEAU, apply, hiddenCount, isTableau, isWon, piles } from './rules';

/** Upper bound of `solve` with face-down cards (the worker's budget may be larger). */
export const LOOKAHEAD_MAX_NODES = 6000;
/** … of these, at most so many breadth-first (`progress`). */
export const WIDE_NODES = 1500;
/** Upper bound of `solve` on an open board. */
export const OPEN_MAX_NODES = 60_000;
/** … of these, at most so many depth-first without take-backs (`openWin`). */
export const DEEP_NODES = 20_000;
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

/* ------------------------------------------------------------------ what is reachable at all */

const INF = 1 << 20;
/** The largest finite cost. Costs that depend on each other double with every card of a long run; they must never reach INF, which is a proof. */
const FAR = 4095;
/** The cards a card may be laid on, two places per card (one rank higher; 52 = none: never free). */
const ONTO: readonly Int8Array[] = [false, true].map((russian) => {
  const out = new Int8Array(2 * N_CARDS).fill(N_CARDS);
  for (let c = 0; c < N_CARDS; c++) for (let t = 0, k = 2 * c; t < N_CARDS; t++) if (bld(t, c, russian)) out[k++] = t;
  return out;
});
// scratch of `cheapest`, per card: moves until it leaves its place / lies free / is home; its column and place there
const leaves = new Int32Array(N_CARDS);
const free = new Int32Array(N_CARDS + 1);
const home = new Int32Array(N_CARDS);
const colAt = new Int8Array(N_CARDS + 1);
const idxAt = new Int8Array(N_CARDS + 1);

/**
 * How many moves the goal costs at least roughly, as if every place a card can get to stayed open
 * for all others (a relaxation: nothing gets in the way). The goal is to turn over a card of a
 * `fresh` column, or (`fresh` null) to bring every card home. INF is a proof: a goal out of reach
 * even like this can never be reached, cards taken back from the foundations included.
 */
function cheapest(cols: readonly Col[], h: readonly number[], russian: boolean, fresh: readonly boolean[] | null): number {
  const onto = ONTO[russian ? 1 : 0] as Int8Array;
  leaves.fill(INF);
  free.fill(INF);
  home.fill(INF);
  colAt.fill(-1); // (face down or on a foundation)
  /** Moves until some column is empty. */
  let empty = INF;
  for (let i = 0; i < N; i++) {
    const { down, up } = cols[i] as Col;
    for (let j = 0; j < up.length; j++) {
      colAt[up[j] as number] = i;
      idxAt[up[j] as number] = j;
    }
    if (up.length) free[up[up.length - 1] as number] = 0;
    else if (down === 0) empty = 0;
  }
  for (let q = 0; q < 4; q++) home.fill(0, q * 13, q * 13 + (h[q] as number));
  for (let changed = true; changed; ) {
    changed = false;
    for (let q = 0; q < 4; q++) {
      const end = q * 13 + (h[q] as number);
      // home: after the card below it in its suit, once it lies free
      let v = 0;
      for (let c = end; c < q * 13 + 13; c++) {
        if ((free[c] as number) >= INF) break;
        v = Math.min(FAR, v + (free[c] as number) + 1);
        if (v < (home[c] as number)) {
          home[c] = v;
          changed = true;
        } else v = home[c] as number;
      }
      // taken back: with the cards above it on the foundation, to a free card (a King to an empty column)
      for (let c = q * 13; c < end; c++) {
        const at = Math.min(free[onto[2 * c] as number] as number, free[onto[2 * c + 1] as number] as number, c % 13 === 12 ? empty : INF);
        const w = at >= INF ? INF : Math.min(FAR, at + end - c);
        if (w < (free[c] as number)) {
          free[c] = w;
          changed = true;
        }
      }
    }
    for (let i = 0; i < N; i++) {
      const { down, up } = cols[i] as Col;
      /** Until the card above leaves (that is when this one lies free). */
      let above = 0;
      for (let j = up.length - 1; j >= 0; j--) {
        const c = up[j] as number;
        if (above < (free[c] as number)) {
          free[c] = above;
          changed = true;
        }
        let v = (c % 13 ? (home[c - 1] as number) : 0) + (free[c] as number);
        if (c % 13 === 12 && j + down > 0 && empty < v) v = empty;
        for (let k = 2 * c; k < 2 * c + 2; k++) {
          const t = onto[k] as number;
          let w = free[t] as number;
          if (w >= v) continue;
          if (colAt[t] === i) {
            const at = idxAt[t] as number;
            if (at === j - 1) continue; // it lies there already
            if (at > j) {
              // the target lies on it: one of the cards between has to leave first
              let split = INF;
              for (let x = j + 1; x <= at; x++) split = Math.min(split, leaves[up[x] as number] as number);
              w = Math.max(w, split);
            }
          }
          if (w < v) v = w;
        }
        v = v >= INF ? INF : Math.min(FAR, v + 1);
        if (v < (leaves[c] as number)) {
          leaves[c] = v;
          changed = true;
        }
        above = leaves[c] as number;
      }
      if (down === 0 && up.length && above < empty) {
        empty = above;
        changed = true;
      }
    }
  }
  if (!fresh) return Math.min(INF, (home[12] as number) + (home[25] as number) + (home[38] as number) + (home[51] as number));
  let goal = INF;
  for (let i = 0; i < N; i++) {
    const { down, up } = cols[i] as Col;
    if (down > 0 && up.length && fresh[i] && (leaves[up[0] as number] as number) < goal) goal = leaves[up[0] as number] as number;
  }
  return goal;
}

/* ------------------------------------------------------------------ expanding a board */

function rootNode(s: GameState): Node {
  const cols = visibleColumns(s);
  const { h, slot } = foundations(s);
  let ha = fHashA(h);
  let hb = fHashB(h);
  for (const c of cols) {
    ha = (ha + c.ha) | 0;
    hb = (hb + c.hb) | 0;
  }
  return { cols, h, slot, ha, hb, parent: null, move: null };
}

const total = (h: readonly number[]): number => (h[0] as number) + (h[1] as number) + (h[2] as number) + (h[3] as number);

interface Visit {
  /** Leave out moves that only swap a card between two parents it builds on. */
  prune: boolean;
  /** Cards on the foundations at least (take-backs stop there). */
  minHome: number;
  /** Columns whose next turned card is progress. In the others the turned card stays unknown and the column out of play. */
  fresh: readonly boolean[];
  /** True once: is this board new? (Then `child` gets it.) */
  isNew(key: number): boolean;
  child(n: Node): void;
  /** The move turns a face-down card of a `fresh` column. */
  turn(node: Node, move: Move, value: number): void;
}

/**
 * Nothing can ever need `c` on a column again once it is home: the cards that could lie on it are
 * home, and so is all that could lie on those.
 */
function unneeded(h: readonly number[], c: number, russian: boolean): boolean {
  const r = rk(c);
  if (russian || r === 1) return true;
  const [a, b, twin] = red(c) ? [0, 3, 3 - st(c)] : [1, 2, 3 - st(c)];
  return (h[a] as number) >= r - 1 && (h[b] as number) >= r - 1 && (h[twin] as number) >= r - 2;
}

/** Every move of `node` in the order of `legalMoves`. */
function expand(node: Node, russian: boolean, v: Visit): void {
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
  /** A column → column (or King → empty) move of src.up[i…] onto `to`. */
  const colMove = (from: number, i: number, to: number): void => {
    const src = cols[from] as Col;
    const dst = cols[to] as Col;
    const move = mv(TABLEAU[from] as string, src.down + i, TABLEAU[to] as string);
    if (i === 0 && src.down > 0 && v.fresh[from]) {
      const after = empties - (dst.down === 0 && dst.up.length === 0 ? 1 : 0);
      v.turn(node, move, 100 + 20 * after + 10 * (src.down - 1));
      return;
    }
    hashCol(src.down, src.up, i, NONE, 0, 0);
    const sa = HA;
    const sb = HB;
    hashCol(dst.down, dst.up, dst.up.length, src.up, i, src.up.length);
    const ha = (node.ha - src.ha - dst.ha + sa + HA) | 0;
    const hb = (node.hb - src.hb - dst.hb + sb + HB) | 0;
    if (!v.isNew(keyOf(ha, hb))) return;
    const child = cols.slice();
    child[from] = { down: src.down, up: src.up.slice(0, i), ha: sa, hb: sb };
    child[to] = { down: dst.down, up: dst.up.concat(src.up.slice(i)), ha: HA, hb: HB };
    v.child({ cols: child, h, slot, ha, hb, parent: node, move });
  };
  // 1. column tops to the foundations
  let only = -1;
  if (!v.prune) {
    for (let i = 0; i < N && only < 0; i++) {
      const c = (cols[i] as Col).up[(cols[i] as Col).up.length - 1];
      if (c !== undefined && slotFor(h, slot, c) >= 0 && unneeded(h, c, russian)) only = i;
    }
  }
  for (let from = 0; from < N; from++) {
    const src = cols[from] as Col;
    const c = src.up[src.up.length - 1];
    if (c === undefined || (only >= 0 && from !== only)) continue;
    const k = slotFor(h, slot, c);
    if (k < 0) continue;
    const move = mv(TABLEAU[from] as string, src.down + src.up.length - 1, FOUNDATIONS[k] as string);
    if (src.up.length === 1 && src.down > 0 && v.fresh[from]) {
      v.turn(node, move, 100 + 20 * empties + 10 * (src.down - 1) + 10);
      continue;
    }
    const h2 = h.slice();
    h2[st(c)] = (h2[st(c)] as number) + 1;
    const slot2 = slot.slice();
    slot2[k] = st(c);
    hashCol(src.down, src.up, src.up.length - 1, NONE, 0, 0);
    const ha = (node.ha - src.ha + HA - fA + fHashA(h2)) | 0;
    const hb = (node.hb - src.hb + HB - fB + fHashB(h2)) | 0;
    if (!v.isNew(keyOf(ha, hb))) continue;
    const child = cols.slice();
    child[from] = { down: src.down, up: src.up.slice(0, -1), ha: HA, hb: HB };
    v.child({ cols: child, h: h2, slot: slot2, ha, hb, parent: node, move });
  }
  if (only >= 0) return;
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
        if (v.prune && i > 0) {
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
  // 4. take a card back from a foundation
  if (total(h) <= v.minHome) return;
  for (let k = 0; k < 4; k++) {
    const suit = slot[k] as number;
    if (suit < 0) continue;
    const height = h[suit] as number;
    const c = suit * 13 + height - 1;
    for (let to = 0; to < N; to++) {
      const dst = cols[to] as Col;
      const tc = dst.up[dst.up.length - 1];
      if (tc === undefined ? to !== firstEmpty || height !== 13 : !bld(tc, c, russian)) continue;
      const h2 = h.slice();
      h2[suit] = height - 1;
      const slot2 = slot.slice();
      if (height === 1) slot2[k] = -1;
      hashCol(dst.down, dst.up, dst.up.length, [c], 0, 1);
      const ha = (node.ha - dst.ha + HA - fA + fHashA(h2)) | 0;
      const hb = (node.hb - dst.hb + HB - fB + fHashB(h2)) | 0;
      if (!v.isNew(keyOf(ha, hb))) continue;
      const child = cols.slice();
      child[to] = { down: dst.down, up: dst.up.concat([c]), ha: HA, hb: HB };
      v.child({ cols: child, h: h2, slot: slot2, ha, hb, parent: node, move: mv(FOUNDATIONS[k] as string, height - 1, TABLEAU[to] as string) });
    }
  }
}

const EVERY: readonly boolean[] = TABLEAU.map(() => true);

/* ------------------------------------------------------------------ lookahead */

/**
 * Breadth-first lookahead on the visible board (§9.1). `maxNodes` = states expanded; `maxMs` is
 * checked every 64 nodes. 'found' gives the moves to the best reveal of the shallowest depth,
 * 'none' = no reveal is reachable by the pruned moves (no proof, see `progress`), 'budget' = gave up.
 */
export function lookahead(s: GameState, o: YukonOptions, maxNodes: number, maxMs?: number): LookaheadResult {
  const t0 = maxMs !== undefined ? Date.now() : 0;
  const russian = o.variant === 'russian';
  const root = rootNode(s);
  const seen = new Set<number>([keyOf(root.ha, root.hb)]);
  let frontier: Node[] = [root];
  let next: Node[] = [];
  let best: { node: Node; move: Move; value: number } | null = null as { node: Node; move: Move; value: number } | null;
  const visit: Visit = {
    prune: true,
    minHome: total(root.h) - MAX_TAKE_BACK,
    fresh: EVERY,
    isNew: (key) => !seen.has(key) && !!seen.add(key),
    child: (n) => void next.push(n),
    turn: (node, move, value) => {
      if (!best || value > best.value) best = { node, move, value };
    },
  };
  let nodes = 0;
  while (frontier.length) {
    next = [];
    for (const node of frontier) {
      const out = nodes >= maxNodes || (maxMs !== undefined && (nodes & 63) === 0 && nodes > 0 && Date.now() - t0 > maxMs);
      if (out) return best ? { status: 'found', moves: plan(best.node, best.move), nodes } : { status: 'budget', nodes };
      nodes++;
      expand(node, russian, visit);
    }
    if (best) return { status: 'found', moves: plan(best.node, best.move), nodes };
    frontier = next;
  }
  return { status: 'none', nodes };
}

/* ------------------------------------------------------------------ guided search */

/** The event "the face-down card at `index` of column `t` is turned over" (named by its place). */
export const turned = (t: string, index: number): string => `${t}:${index}`;

/**
 * Best-first search on the visible board with every move and any number of cards taken back. To a
 * move that turns a face-down card (outside `tried`: those are turned on the way, but stay unknown),
 * by moves so far + `cheapest`, boards out of its reach dropped; this often finds in a few boards
 * what breadth-first does not reach in a million. With no card face down to the win, by moves so far
 * + cards not yet home + cards taken back.
 *
 * 'none' is a proof for what the player can see: no order of moves gets there. `vain`: boards known
 * to have no way on (read, and filled when this one has none).
 */
export function guided(
  s: GameState,
  o: YukonOptions,
  maxNodes: number,
  maxMs?: number,
  { tried, vain }: { tried?: ReadonlySet<string>; vain?: Set<number> } = {},
): LookaheadResult {
  const t0 = maxMs !== undefined ? Date.now() : 0;
  const russian = o.variant === 'russian';
  const root = rootNode(s);
  const win = hiddenCount(s) === 0;
  const fresh = tried ? TABLEAU.map((t, i) => !tried.has(turned(t, (root.cols[i] as Col).down - 1))) : EVERY;
  const start = keyOf(root.ha, root.hb);
  let first = vain?.has(start) ? INF : cheapest(root.cols, root.h, russian, win ? null : fresh);
  if (first >= INF) return { status: 'none', nodes: 0 };
  if (win) first = N_CARDS - total(root.h);
  const seen = new Set<number>([start]);
  /** Open boards by their estimate, newest last. */
  const open: { n: Node; depth: number }[][] = [];
  open[first] = [{ n: root, depth: 0 }];
  /** The cheapest open list, and the estimate and depth of the board being expanded. */
  let at = first;
  let here = first;
  let depth = 0;
  let found: Move[] | null = null as Move[] | null;
  const visit: Visit = {
    prune: false,
    minHome: 0,
    fresh,
    isNew: (key) => !seen.has(key) && !vain?.has(key) && !!seen.add(key),
    child: (n) => {
      let f: number;
      if (win) {
        const home = total(n.h);
        if (home === N_CARDS) found ??= plan(n.parent as Node, n.move as Move);
        // a card home: one move, one card less; a card taken back: one move, one more card, and 1 on top
        const step = home - total((n.parent as Node).h);
        f = here + (step > 0 ? 0 : step < 0 ? 3 : 1);
      } else {
        const c = cheapest(n.cols, n.h, russian, fresh);
        if (c >= INF) return;
        f = depth + 1 + c;
      }
      (open[f] ??= []).push({ n, depth: depth + 1 });
      if (f < at) at = f;
    },
    turn: (node, move) => {
      found ??= plan(node, move);
    },
  };
  let nodes = 0;
  while (at < open.length) {
    const x = open[at]?.pop();
    if (!x) {
      at++;
      continue;
    }
    if (nodes >= maxNodes || (maxMs !== undefined && (nodes & 15) === 0 && nodes > 0 && Date.now() - t0 > maxMs)) return { status: 'budget', nodes };
    nodes++;
    here = at;
    depth = x.depth;
    expand(x.n, russian, visit);
    if (found) return { status: 'found', moves: found, nodes };
  }
  if (vain) for (const k of seen) vain.add(k);
  return { status: 'none', nodes };
}

/**
 * The way to the next turned card: breadth-first first (the shortest way, the best of the equally
 * short ones), then `guided` with what is left of the budget. 'none' is `guided`'s proof.
 */
export function progress(s: GameState, o: YukonOptions, maxNodes: number, maxMs?: number): LookaheadResult {
  const t0 = Date.now();
  if (cheapest(visibleColumns(s), foundations(s).h, o.variant === 'russian', EVERY) >= INF) return { status: 'none', nodes: 0 };
  const r = lookahead(s, o, Math.min(maxNodes, WIDE_NODES), maxMs);
  if (r.status === 'found' || r.nodes >= maxNodes) return r.status === 'found' ? r : { status: 'budget', nodes: r.nodes };
  const g = guided(s, o, maxNodes - r.nodes, maxMs !== undefined ? Math.max(1, maxMs - (Date.now() - t0)) : undefined);
  return { ...g, nodes: g.nodes + r.nodes };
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

/**
 * The way to the win of an open board: `openSolve`, and when that finds none (without taking cards
 * back from the foundations), `guided` with what is left of the budget. 'none' is a proof.
 */
export function openWin(s: GameState, o: YukonOptions, maxNodes: number, maxMs?: number): OpenSolveResult {
  const t0 = Date.now();
  if (cheapest(visibleColumns(s), foundations(s).h, o.variant === 'russian', null) >= INF) return { status: 'none', nodes: 0 };
  const r = openSolve(s, o, Math.min(maxNodes, DEEP_NODES), maxMs);
  if (r.status === 'solved' || r.nodes >= maxNodes) return r.status === 'solved' ? r : { status: 'budget', nodes: r.nodes };
  const g = guided(s, o, Math.max(1, maxNodes - r.nodes), maxMs !== undefined ? Math.max(1, maxMs - (Date.now() - t0)) : undefined);
  const nodes = r.nodes + g.nodes;
  return g.status === 'found' ? { status: 'solved', moves: g.moves, nodes } : { status: g.status, nodes };
}

/* ------------------------------------------------------------------ open-plan memo */

/** Node budget of the auto-complete check and of `hintPlan` on an open board. */
export const PLAN_NODES = 3000;
const MEMO_MAX = 512;
/** Where a board stands on an open plan: the next move, and how many moves from here on go to a column. */
interface PlanStep {
  move: Move;
  toColumns: number;
}
/** Board key (variant + piles) → its place on a found open plan (null: none found within the budget). */
const memo = new Map<string, PlanStep | null>();

const memoKey = (s: GameState, o: YukonOptions): string => o.variant + JSON.stringify(s.piles);

/**
 * The place of the open board `s` (no card face down) on a plan that wins it, from the memo or one
 * `openWin(maxNodes)`. Every board along a found plan is stored, so following the plan (the
 * auto-complete runner) costs one solve. Null: a card is face down, or no win was found.
 */
function planStep(s: GameState, o: YukonOptions, maxNodes: number): PlanStep | null {
  if (isWon(s) || hiddenCount(s) > 0) return null;
  const k = memoKey(s, o);
  const hit = memo.get(k);
  if (hit !== undefined) return hit;
  const r = openWin(s, o, maxNodes);
  if (memo.size > MEMO_MAX) memo.clear();
  if (r.status !== 'solved') {
    memo.set(k, null);
    return null;
  }
  rememberPlan(s, o, r.moves);
  return memo.get(k) ?? null;
}

/** Next move of the plan that wins the open board `s`, or null (see `planStep`). */
export const openPlan = (s: GameState, o: YukonOptions, maxNodes = PLAN_NODES): Move | null => planStep(s, o, maxNodes)?.move ?? null;

/** How many moves of that plan go to a column (the others put a card on a foundation), or null without a plan. */
export const openPlanColumnMoves = (s: GameState, o: YukonOptions, maxNodes = PLAN_NODES): number | null => planStep(s, o, maxNodes)?.toColumns ?? null;

/** Stores every board along `moves` (from `s` to the win) with its next move. */
export function rememberPlan(s: GameState, o: YukonOptions, moves: readonly Move[]): void {
  if (memo.size + moves.length > MEMO_MAX) memo.clear();
  const sim = cloneState(s);
  let toColumns = moves.filter(toColumn).length;
  for (const m of moves) {
    memo.set(memoKey(sim, o), { move: m, toColumns });
    if (toColumn(m)) toColumns--;
    apply(sim, m, o);
  }
}
const toColumn = (m: Move): boolean => m.t === 'move' && isTableau(m.to);

/** Empties the open-plan memo (tests). */
export function clearOpenPlanMemo(): void {
  memo.clear();
}

/* ------------------------------------------------------------------ solve */

/**
 * The module's `solve` (§9.3): with face-down cards `progress` (≤ 6000 states) to the next
 * reveal, else `openWin` (≤ 60 000 states). A plan is 'solved'; anything else
 * 'unknown'. NEVER 'unsolvable'.
 */
export function solve(s: GameState, o: YukonOptions, budget: SolveBudget): SolveResult {
  if (s.won || isWon(s)) return { status: 'unknown', nodes: 0 };
  if (hiddenCount(s) > 0) {
    const r = progress(s, o, Math.min(budget.maxNodes, LOOKAHEAD_MAX_NODES), budget.maxMs);
    return r.status === 'found' ? { status: 'solved', moves: r.moves, nodes: r.nodes } : { status: 'unknown', nodes: r.nodes };
  }
  const r = openWin(s, o, Math.min(budget.maxNodes, OPEN_MAX_NODES), budget.maxMs);
  return r.status === 'solved' ? { status: 'solved', moves: r.moves, nodes: r.nodes } : { status: 'unknown', nodes: r.nodes };
}
