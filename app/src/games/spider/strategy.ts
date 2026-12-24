/**
 * The Spider hint for 2 and 4 suits (docs/analyse/spider.md §21): look many moves ahead on the
 * VISIBLE board, rate the boards found and follow the way to the best one. DOM-free, synchronous.
 *
 * - **Rating**: a sum over the columns (face-down cards, open columns, same-suit links and how
 *   long they get, breaks in a column, Aces and Kings in the way) plus finished runs and empty
 *   columns. The weights (`WEIGHTS`) were tuned by playing whole deals with 2 and 4 suits.
 * - **Search**: a beam, level by level, that keeps the `width` best boards of each level. The moves
 *   are those of search.ts (the natural run at the top of a column as a whole, or the part of it
 *   that fits), each board once (order-free 64-bit key).
 * - **Fairness**: only the faces of face-up cards and the NUMBER of face-down ones are read. A card
 *   turned over during the search is unknown (`UNKNOWN`: nothing goes onto it, it goes nowhere).
 *   The search may look past it, but the plan ends there: the next hint knows the card.
 * - **No going round in circles**: every plan ends with something nothing takes back, a card turned
 *   over, a finished run or a deal. The search goes on from its best board (which has to rate
 *   higher than the one before, by `step` per move) until it gets there.
 * - **Dealing**: only when nothing else is in reach. An empty column has to be filled first, so a
 *   second beam looks for the best board without empty columns; its moves and the deal are one plan.
 */

import type { Move } from '../../engine/moves';
import type { GameState } from '../../engine/state';
import type { SpiderOptions } from './options';
import { RUN, STOCK, TABLEAU, canDeal, finishedRuns, piles } from './rules';
import { makeCol, nat, natStart, visibleColumns } from './search';

/** Weights of the rating. `…Row`: extra per row left in the stock. */
export interface Weights {
  /** Cost of the first … fifth face-down card of a column. */
  down: readonly [number, number, number, number, number];
  downRow: number;
  /** A column without face-down cards; with a King at its bottom, or another card (per rank). */
  open: number;
  openRow: number;
  king: number;
  kingRow: number;
  bottom: number;
  /** A same-suit link, and how much the links of one run support each other. */
  link: number;
  longer: number;
  linkRow: number;
  /** Breaks in a column with / without face-down cards: one rank lower but another suit, higher, lower. */
  mixed: readonly [number, number];
  up: readonly [number, number];
  gap: readonly [number, number];
  /** A King that is not at the bottom of its column; an Ace on top (nothing goes onto it). */
  kingOff: number;
  aceTop: number;
  /** A card just turned over. */
  fresh: number;
  /** The first empty column, each further one. */
  empty: number;
  emptyMore: number;
  emptyRow: number;
  /** A finished run (more than its 12 links). */
  run: number;
  /** What each move of a plan has to be worth. */
  step: number;
}

/** Found by playing (§21): CMA-ES over whole games of the hint follower, not by hand. */
export const WEIGHTS: Weights = {
  down: [7.38, 14.57, 11.14, 5.78, 7.66], downRow: -0.46,
  open: 6.62, openRow: 0.88, king: -4.97, kingRow: 0.39, bottom: -0.24,
  link: 2.57, linkRow: 0.23, longer: 0.44, mixed: [3.25, 4.04], up: [2.72, 2.17], gap: [-0.17, -0.48],
  kingOff: -0.03, aceTop: 2.91, fresh: 6.76,
  empty: 17.99, emptyMore: 17.11, emptyRow: -1.78, run: 130, step: 0.09,
};

/** Gains below this are rounding. */
const EPS = 1e-6;

/** Face of a card turned over during the search (faces are 0…51). */
const UNKNOWN = 60;
const N = TABLEAU.length;

/** A column of the search, with its rating and the columns its moves lead to (each built once). */
interface Column {
  id: number;
  down: number;
  /** Faces of the face-up cards (0…51 or UNKNOWN). */
  up: readonly number[];
  ha: number;
  hb: number;
  value: number;
  /** Start of the natural run at the top. */
  start: number;
  empty: 0 | 1;
  /** Without the cards from index k on. */
  cuts: (Cut | undefined)[];
  /** With a run added (key: other column and index). */
  joins: Map<number, Join> | null;
}
interface Cut {
  col: Column;
  turned: 0 | 1;
}
interface Join extends Cut {
  run: 0 | 1;
}

/** A board of the search. */
interface Board {
  cols: readonly Column[];
  ha: number;
  hb: number;
  runs: number;
  empties: number;
  /** Sum of the column ratings, and the rating with runs and empty columns. */
  sum: number;
  value: number;
  /** Cards turned over since the start. */
  turned: number;
  depth: number;
  parent: Board | null;
  /** from | to << 4 | index in `up` << 8 */
  move: number;
}

export interface BeamSize {
  /** Boards kept per level, levels, and boards expanded in all. */
  width: number;
  depth: number;
  nodes: number;
}

/** Columns made so far (ids only need to differ within one search). */
let ids = 0;

/** Rating of one column; `rows` = rows left in the stock. */
function rate(down: number, up: readonly number[], w: Weights, rows: number): number {
  if (down === 0 && up.length === 0) return 0;
  const h = down > 0 ? 0 : 1;
  let v = 0;
  if (down > 0) {
    v -= w.downRow * rows;
    for (let i = 0; i < down && i < w.down.length; i++) v -= w.down[i] as number;
  } else {
    v += w.open + w.openRow * rows;
    const r = ((up[0] as number) % 13) + 1;
    if (up[0] !== UNKNOWN) v += r === 13 ? w.king + w.kingRow * rows : w.bottom * r;
  }
  let len = 0;
  for (let i = 0; i < up.length; i++) {
    const c = up[i] as number;
    if (i > 0) {
      const a = up[i - 1] as number;
      if (nat(a, c)) {
        len++;
        v += w.link + w.linkRow * rows + w.longer * (2 * len - 1);
        continue;
      }
      len = 0;
      // (an unknown card counts as a 7)
      const ra = a === UNKNOWN ? 6 : a % 13;
      if (c !== UNKNOWN) v -= a !== UNKNOWN && c % 13 === ra - 1 ? w.mixed[h] : c % 13 > ra ? w.up[h] : w.gap[h];
    }
    if (c % 13 === 12 && c !== UNKNOWN && (i > 0 || down > 0)) v -= w.kingOff;
  }
  const top = up[up.length - 1] as number;
  if (top === UNKNOWN) v += w.fresh;
  else if (top % 13 === 0) v -= w.aceTop;
  return v;
}

/** One planning run: the weights, the stock and the boards expanded so far. */
class Search {
  nodes = 0;
  private readonly rows: number;
  private readonly t0 = Date.now();

  constructor(
    private readonly w: Weights,
    stock: number,
    private readonly maxNodes: number,
    private readonly maxMs: number | undefined,
  ) {
    this.rows = stock / N;
  }

  column(down: number, up: readonly number[]): Column {
    const c = makeCol(down, up);
    return { id: ids++, down, up, ha: c.ha, hb: c.hb, value: rate(down, up, this.w, this.rows), start: Math.max(0, natStart(up)), empty: down === 0 && up.length === 0 ? 1 : 0, cuts: [], joins: null };
  }

  private cut(c: Column, k: number): Cut {
    const known = c.cuts[k];
    if (known) return known;
    const turn = k === 0 && c.down > 0;
    const r: Cut = { col: turn ? this.column(c.down - 1, [UNKNOWN]) : this.column(c.down, c.up.slice(0, k)), turned: turn ? 1 : 0 };
    c.cuts[k] = r;
    return r;
  }

  private join(d: Column, s: Column, k: number): Join {
    const key = s.id * 128 + k;
    const joins = (d.joins ??= new Map<number, Join>());
    const known = joins.get(key);
    if (known) return known;
    let up: readonly number[] = d.up.concat(s.up.slice(k));
    let down = d.down;
    let run: 0 | 1 = 0;
    let turned: 0 | 1 = 0;
    if (up.length >= RUN && (up[up.length - 1] as number) % 13 === 0 && up.length - natStart(up) >= RUN) {
      run = 1;
      up = up.slice(0, -RUN);
      if (!up.length && down > 0) {
        down--;
        up = [UNKNOWN];
        turned = 1;
      }
    }
    const r: Join = { col: this.column(down, up), run, turned };
    joins.set(key, r);
    return r;
  }

  private extras(runs: number, empties: number, fill: boolean): number {
    const w = this.w;
    return w.run * runs + (empties && !fill ? w.empty + (empties - 1) * w.emptyMore + w.emptyRow * this.rows : 0);
  }

  root(cols: readonly Column[], runs: number): Board {
    let ha = 0;
    let hb = 0;
    let sum = 0;
    let empties = 0;
    for (const c of cols) {
      ha = (ha + c.ha) | 0;
      hb = (hb + c.hb) | 0;
      sum += c.value;
      empties += c.empty;
    }
    return { cols, ha, hb, runs, empties, sum, value: sum + this.extras(runs, empties, false), turned: 0, depth: 0, parent: null, move: -1 };
  }

  /** Rating without the worth of empty columns (they are filled for the deal). */
  full(b: Board): number {
    return b.sum + this.extras(b.runs, 0, true);
  }

  /** The best board without empty columns within reach of `b` (`b` itself when it has none), or null. */
  fill(b: Board, size: BeamSize): Board | null {
    return b.empties ? this.beam(b, size, true) : b;
  }

  private child(n: Board, move: number, fill: boolean): Board {
    const from = move & 15;
    const to = (move >> 4) & 15;
    const s = n.cols[from] as Column;
    const d = n.cols[to] as Column;
    const a = this.cut(s, move >> 8);
    const b = this.join(d, s, move >> 8);
    const cols = n.cols.slice();
    cols[from] = a.col;
    cols[to] = b.col;
    const runs = n.runs + b.run;
    const empties = n.empties - s.empty - d.empty + a.col.empty + b.col.empty;
    const sum = n.sum - s.value - d.value + a.col.value + b.col.value;
    return {
      cols,
      ha: (n.ha - s.ha - d.ha + a.col.ha + b.col.ha) | 0,
      hb: (n.hb - s.hb - d.hb + a.col.hb + b.col.hb) | 0,
      runs,
      empties,
      sum,
      value: sum + this.extras(runs, empties, fill),
      turned: n.turned + a.turned + b.turned,
      depth: n.depth + 1,
      parent: n,
      move,
    };
  }

  private over(limit: number): boolean {
    return this.nodes >= limit || (this.maxMs !== undefined && (this.nodes & 63) === 63 && Date.now() - this.t0 > this.maxMs);
  }

  /**
   * The best board within reach of `root` (rating − `step` per move from there), or null when there
   * is none.
   * `fill`: only boards without empty columns count, and an empty column is worth nothing.
   */
  beam(root: Board, size: BeamSize, fill: boolean): Board | null {
    const limit = Math.min(this.maxNodes, this.nodes + size.nodes);
    const seen = seenBoards();
    seen.add(root.ha, root.hb);
    const step = this.w.step;
    const cand = candidates(size.width);
    let level: Board[] = [root];
    let best: Board | null = null;
    let bestValue = -Infinity;
    for (let depth = 1; depth <= size.depth && level.length && !this.over(limit); depth++) {
      let n = 0;
      let top = -1;
      for (let at = 0; at < level.length && !this.over(limit); at++) {
        this.nodes++;
        const b = level[at] as Board;
        const cols = b.cols;
        const empty = b.empties ? cols.findIndex((c) => c.empty) : -1;
        for (let from = 0; from < N; from++) {
          const s = cols[from] as Column;
          const up = s.up;
          const last = up[up.length - 1];
          if (last === undefined || last === UNKNOWN) continue;
          const lowest = last % 13;
          const highest = (up[s.start] as number) % 13;
          for (let to = 0; to < N; to++) {
            if (to === from) continue;
            const d = cols[to] as Column;
            let k = s.start;
            if (d.empty) {
              // only the first empty column, and never a whole column (it changes nothing)
              if (to !== empty || (k === 0 && s.down === 0)) continue;
            } else {
              const t = d.up[d.up.length - 1] as number;
              const need = (t % 13) - 1;
              if (t === UNKNOWN || need < lowest || need > highest) continue;
              k += highest - need;
            }
            const a = this.cut(s, k);
            const j = this.join(d, s, k);
            const ac = a.col;
            const jc = j.col;
            if (!seen.add((b.ha - s.ha - d.ha + ac.ha + jc.ha) | 0, (b.hb - s.hb - d.hb + ac.hb + jc.hb) | 0)) continue;
            const empties = b.empties - s.empty - d.empty + ac.empty + jc.empty;
            const value = b.sum - s.value - d.value + ac.value + jc.value + this.extras(b.runs + j.run, empties, fill);
            cand.parent[n] = at;
            cand.move[n] = from | (to << 4) | (k << 8);
            cand.value[n] = value;
            if (value - step * depth > bestValue && (!fill || empties === 0)) {
              bestValue = value - step * depth;
              top = n;
            }
            n++;
          }
        }
      }
      if (top >= 0) best = this.child(level[cand.parent[top] as number] as Board, cand.move[top] as number, fill);
      const next: Board[] = [];
      for (const i of cand.best(n, size.width)) next.push(this.child(level[cand.parent[i] as number] as Board, cand.move[i] as number, fill));
      level = next;
    }
    return best;
  }
}

/* ------------------------------------------------------------------ buffers (made at the first hint) */

/** The moves of one level, before the best of them become boards. */
class Candidates {
  readonly parent: Int32Array;
  readonly move: Int32Array;
  readonly value: Float64Array;
  private readonly sorted: Float64Array;

  constructor(readonly width: number) {
    // at most N · (N − 1) moves per board
    const cap = width * N * (N - 1);
    this.parent = new Int32Array(cap);
    this.move = new Int32Array(cap);
    this.value = new Float64Array(cap);
    this.sorted = new Float64Array(cap);
  }

  /** Indices of the `width` best of the first `n`, in their order (ties: the earlier ones). */
  best(n: number, width: number): number[] {
    let least = -Infinity;
    let ties = 0;
    if (n > width) {
      const v = this.sorted.subarray(0, n);
      v.set(this.value.subarray(0, n));
      v.sort();
      least = v[n - width] as number;
      ties = width;
      for (let i = 0; i < n; i++) if ((this.value[i] as number) > least) ties--;
    }
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = this.value[i] as number;
      if (v > least || (v === least && ties-- > 0)) out.push(i);
    }
    return out;
  }
}
let cands: Candidates | null = null;
function candidates(width: number): Candidates {
  if (!cands || cands.width < width) cands = new Candidates(width);
  return cands;
}

/** The boards seen by one beam: an open hash table that is emptied by a new stamp. */
class Seen {
  private readonly a = new Int32Array(1 << 17);
  private readonly b = new Int32Array(1 << 17);
  private readonly stamps = new Int32Array(1 << 17);
  private stamp = 0;
  private count = 0;

  clear(): this {
    this.stamp++;
    this.count = 0;
    return this;
  }

  /** False when the board was there. A table that is three quarters full takes no more (all new). */
  add(ha: number, hb: number): boolean {
    const mask = this.a.length - 1;
    let i = (ha ^ (hb >>> 7)) & mask;
    while (this.stamps[i] === this.stamp) {
      if (this.a[i] === ha && this.b[i] === hb) return false;
      i = (i + 1) & mask;
    }
    if (this.count * 4 <= mask * 3) {
      this.count++;
      this.stamps[i] = this.stamp;
      this.a[i] = ha;
      this.b[i] = hb;
    }
    return true;
  }
}
let seenTable: Seen | null = null;
const seenBoards = (): Seen => (seenTable ??= new Seen()).clear();

/* ------------------------------------------------------------------ the plan */

const sameBoard = (a: Board, b: Board): boolean => a.ha === b.ha && a.hb === b.hb && a.cols.every((c, i) => c.ha === (b.cols[i] as Column).ha && c.hb === (b.cols[i] as Column).hb);

/**
 * The moves from the start to `b`, up to the first card turned over and without detours that lead
 * back to a board on the way.
 */
function movesTo(b: Board): Move[] {
  const way: Board[] = [];
  for (let x: Board | null = b; x; x = x.parent) way.push(x);
  way.reverse();
  const out: Move[] = [];
  for (let i = 0; i < way.length - 1; i++) {
    for (let j = way.length - 1; j > i; j--) {
      if (sameBoard(way[i] as Board, way[j] as Board)) {
        i = j;
        break;
      }
    }
    const x = way[i + 1];
    if (!x) break;
    const from = x.move & 15;
    const src = (way[i] as Board).cols[from] as Column;
    out.push({ t: 'move', from: TABLEAU[from] as string, index: src.down + (x.move >> 8), to: TABLEAU[(x.move >> 4) & 15] as string });
    if (x.turned > 0) break;
  }
  return out;
}

export interface Strategy {
  /** The plan (see above); null: nothing rates higher, and dealing is not possible this way. */
  moves: Move[] | null;
  /** A deal follows. */
  deal: boolean;
  nodes: number;
}

/**
 * The plan for this board (see above). It always ends with something final: a card turned over, a
 * finished run or the deal. Tidying up alone is not proposed; it is done on the way (`cur` = the
 * best tidy board so far), before a deal only when the row then falls on a better board than
 * without it. So the hints never tidy and then take it back, and with an empty stock they do not
 * keep the player busy on a board where nothing can happen any more.
 */
export function strategy(s: GameState, o: SpiderOptions, size: BeamSize, maxNodes: number, maxMs?: number): Strategy {
  const { step } = WEIGHTS;
  const search = new Search(WEIGHTS, piles(s, STOCK).length, maxNodes, maxMs);
  const root = search.root(
    visibleColumns(s, o).map((c) => search.column(c.down, c.up)),
    finishedRuns(s),
  );
  // (a card turned over on the way to a deal ends the plan before the deal)
  const result = (b: Board | null, deal: boolean): Strategy => ({ moves: b && movesTo(b), deal: deal && !b?.turned, nodes: search.nodes });
  let cur = root;
  for (;;) {
    const best = search.beam(cur, size, false);
    if (!best || best.value - step * (best.depth - cur.depth) <= cur.value + EPS) break;
    if (best.turned) return result(best, false);
    if (best.runs > root.runs) {
      // up to the finished run: what comes after it is only tidying
      let b = best;
      while (b.parent && b.parent.runs === b.runs) b = b.parent;
      return result(b, false);
    }
    cur = best;
  }
  if (!piles(s, STOCK).length) return result(null, false);
  const tidy = search.fill(cur, size);
  if (cur === root) return canDeal(s) ? result(root, true) : result(tidy, true);
  const direct = canDeal(s) ? root : search.fill(root, size);
  if (!direct || !tidy) return result(tidy ?? direct, true);
  return result(search.full(tidy) - step * tidy.depth > search.full(direct) - step * direct.depth + EPS ? tidy : direct, true);
}
