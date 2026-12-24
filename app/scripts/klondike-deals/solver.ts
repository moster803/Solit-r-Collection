/**
 * Klondike solver for the generator (node only, never part of the app): it knows ALL cards
 * ("thoughtful Klondike"), so nothing of it may ever reach the hints.
 *
 * Best-first search over compact boards in typed arrays with a transposition table:
 * - A stock card is played in ONE step together with the draws (and the recycle) that bring it up
 *   ("K+" moves), so drawing itself needs no boards of its own.
 * - Boards that differ only in the order of the columns are the same board: the hash is an XOR over
 *   "card c lies on card b" (plus: c is still face down, c is still in the stock), without the
 *   column number.
 * - Left out because they never help: putting a card down that no other card can need any more is
 *   played at once; a part of a run moves only if the card below it can go to its foundation then;
 *   a King does not move from one empty column to another.
 * - The order comes from a weighted sum (cards down, face-down cards, low cards buried under higher
 *   ones of their suit …). No single set of weights is best, so `PORTFOLIO` holds four; the
 *   generator tries one after the other.
 *
 * `solved` comes with the path, and only a path that `replay.ts` plays to the end through the app's
 * real rules counts. `unsolvable` = the search space (with the cuts above) is exhausted; that is
 * only used for the statistics. `unknown` = out of budget.
 */

import type { KlondikeOptions } from '../../src/games/klondike/rules';

export interface Weights {
  /** Card on a foundation (bonus). */
  up: number;
  /** Face-down card, and the square of each column's face-down cards. */
  down: number;
  downSq: number;
  /** Card left in stock and waste. */
  stock: number;
  /** Card lying above a lower card of its suit: itself face down / face up. */
  blockDown: number;
  blockUp: number;
  /** Per step from the start. */
  step: number;
  /** Height of the lowest foundation (bonus). */
  low: number;
  /** Empty column (bonus). */
  empty: number;
  /** Recycles used and quarters of the waste height (limited passes). */
  recycle: number;
  waste: number;
}

export const PORTFOLIO: readonly Weights[] = [
  { up: 12, down: 19, downSq: 4, stock: 6, blockDown: 1, blockUp: 5, step: 4, low: 16, empty: -3, recycle: 1, waste: -1 },
  { up: 13, down: 4, downSq: 11, stock: 6, blockDown: 7, blockUp: 7, step: -2, low: 4, empty: 0, recycle: -2, waste: -9 },
  { up: 19, down: 19, downSq: 3, stock: 5, blockDown: -1, blockUp: 7, step: 2, low: 3, empty: 5, recycle: 0, waste: 1 },
  { up: 10, down: 17, downSq: 3, stock: 3, blockDown: 0, blockUp: 8, step: 3, low: 1, empty: 0, recycle: 0, waste: 1 },
];

export type SolverStatus = 'solved' | 'unsolvable' | 'unknown';

/** One step of a solution; a `stock` step first draws until the waste holds `at` cards. */
export type Step =
  | { t: 'column'; from: number; to: number; cards: number }
  | { t: 'up'; from: number }
  | { t: 'stockUp'; at: number }
  | { t: 'stockDown'; at: number; to: number }
  | { t: 'down'; suit: number; to: number };

export interface SolverResult {
  status: SolverStatus;
  /** Boards reached. */
  nodes: number;
  steps: Step[];
}

/** A dealt board: columns bottom to top (only the top card face up), stock in drawing order. */
export interface Deal {
  columns: readonly (readonly number[])[];
  stock: readonly number[];
}

/* ------------------------------------------------------------------ tables */

const SUIT = Uint8Array.from({ length: 52 }, (_, c) => Math.floor(c / 13));
/** 0 = ace … 12 = King. */
const RANK = Uint8Array.from({ length: 52 }, (_, c) => c % 13);
const RED = Uint8Array.from({ length: 52 }, (_, c) => (SUIT[c] === 1 || SUIT[c] === 2 ? 1 : 0));

const COL = 24; // room per column (at most 6 + 13 cards)
const BASE = 52; // "lies on the table" in the hash
const RECORD = 72; // bytes of a stored board
const KING = 12;

let seedState = 0x12345678;
function random32(): number {
  seedState = (seedState + 0x6d2b79f5) | 0;
  let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
}
const table = (n: number): Int32Array => Int32Array.from({ length: n }, random32);
const ON_A = table(52 * 53);
const ON_B = table(52 * 53);
const DOWN_A = table(52);
const DOWN_B = table(52);
const STOCK_A = table(52);
const STOCK_B = table(52);
const WASTE_A = table(25);
const WASTE_B = table(25);
const PASS_A = table(4);
const PASS_B = table(4);

/* step codes: kind | a << 3 | b << 8 | n << 13 */
const T_COLUMN = 0;
const T_UP = 1;
const T_STOCK_UP = 2;
const T_STOCK_DOWN = 3;
const T_DOWN = 4;
const code = (kind: number, a: number, b = 0, n = 0): number => kind | (a << 3) | (b << 8) | (n << 13);

const BUCKETS = 8192;

export class KlondikeSolver {
  // the boards reached
  private readonly boards: Uint8Array;
  private readonly hashA: Int32Array;
  private readonly hashB: Int32Array;
  private readonly parent: Int32Array;
  private readonly via: Int32Array;
  private readonly next: Int32Array;
  private readonly depth: Uint16Array;
  private readonly heads = new Int32Array(BUCKETS);
  // transposition table (open addressing, 64-bit keys)
  private readonly keyA: Int32Array;
  private readonly keyB: Int32Array;
  private mask = 0;
  // the board being worked on
  private readonly tab = new Uint8Array(7 * COL);
  private readonly len = new Uint8Array(7);
  private readonly down = new Uint8Array(7);
  private readonly up = new Uint8Array(4);
  private readonly stock = new Uint8Array(24);
  private nStock = 0;
  private waste = 0;
  private recycles = 0;
  private a = 0;
  private b = 0;

  /** `capacity` = the largest budget `solve` can be called with. */
  constructor(private readonly capacity: number) {
    const cap = capacity + 256;
    this.boards = new Uint8Array(cap * RECORD);
    this.hashA = new Int32Array(cap);
    this.hashB = new Int32Array(cap);
    this.parent = new Int32Array(cap);
    this.via = new Int32Array(cap);
    this.next = new Int32Array(cap);
    this.depth = new Uint16Array(cap);
    let size = 1024;
    while (size < cap * 2) size *= 2;
    this.keyA = new Int32Array(size);
    this.keyB = new Int32Array(size);
  }

  solve(deal: Deal, o: Pick<KlondikeOptions, 'draw' | 'passes'>, w: Weights, budget: number): SolverResult {
    const { up, heads } = this;
    const draw = o.draw;
    const unlimited = o.passes === 'unlimited';
    const maxRecycles = o.passes === 'unlimited' ? 0 : o.passes - 1;
    const max = Math.min(budget, this.capacity);
    let size = 1024;
    while (size < (max + 256) * 2) size *= 2;
    this.mask = size - 1;
    this.keyB.fill(0, 0, size);
    heads.fill(-1);
    this.setUp(deal);
    this.isNew(this.a, this.b);
    this.store(0);
    this.parent[0] = -1;
    this.depth[0] = 0;
    this.next[0] = -1;
    heads[0] = 0;
    let n = 1;
    let bucket = 0;
    const moves = new Int32Array(256);

    for (;;) {
      while (bucket < BUCKETS && heads[bucket] === -1) bucket++;
      if (bucket >= BUCKETS) return { status: 'unsolvable', nodes: n, steps: [] };
      if (n >= max) return { status: 'unknown', nodes: n, steps: [] };
      const i = heads[bucket] as number;
      heads[bucket] = this.next[i] as number;
      this.load(i);
      const m = this.generate(moves, draw, unlimited, maxRecycles);
      const step = (this.depth[i] as number) + 1;
      for (let k = 0; k < m; k++) {
        if (k) this.load(i);
        const c = moves[k] as number;
        this.play(c, unlimited);
        // which stock cards can come up: with unlimited passes only the offset within a group of three matters
        const at = !unlimited ? this.waste : draw === 1 || this.waste % draw === 0 || this.waste === this.nStock ? 0 : this.waste;
        let a = this.a ^ (WASTE_A[at] as number);
        let b = this.b ^ (WASTE_B[at] as number);
        if (!unlimited) {
          a ^= PASS_A[this.recycles] as number;
          b ^= PASS_B[this.recycles] as number;
        }
        if (!this.isNew(a, b)) continue;
        this.hashA[n] = this.a;
        this.hashB[n] = this.b;
        this.parent[n] = i;
        this.via[n] = c;
        this.depth[n] = step;
        const cardsUp = (up[0] as number) + (up[1] as number) + (up[2] as number) + (up[3] as number);
        if (cardsUp === 52) return { status: 'solved', nodes: n + 1, steps: this.path(n) };
        this.store(n);
        const score = this.rate(w, cardsUp, step);
        this.next[n] = heads[score] as number;
        heads[score] = n;
        if (score < bucket) bucket = score;
        n++;
      }
    }
  }

  /* ---------------------------------------------------------------- boards */

  private setUp(deal: Deal): void {
    this.a = 0;
    this.b = 0;
    this.up.fill(0);
    deal.columns.forEach((cards, t) => {
      this.len[t] = cards.length;
      this.down[t] = cards.length - 1;
      cards.forEach((c, j) => {
        this.tab[t * COL + j] = c;
        this.toggle(c, j ? (cards[j - 1] as number) : BASE);
        if (j < cards.length - 1) {
          this.a ^= DOWN_A[c] as number;
          this.b ^= DOWN_B[c] as number;
        }
      });
    });
    this.nStock = deal.stock.length;
    this.waste = 0;
    this.recycles = 0;
    deal.stock.forEach((c, j) => {
      this.stock[j] = c;
      this.a ^= STOCK_A[c] as number;
      this.b ^= STOCK_B[c] as number;
    });
    this.hashA[0] = this.a;
    this.hashB[0] = this.b;
  }

  /** Card `c` starts or stops lying on `on` (hash only). */
  private toggle(c: number, on: number): void {
    this.a ^= ON_A[c * 53 + on] as number;
    this.b ^= ON_B[c * 53 + on] as number;
  }

  private store(i: number): void {
    const { boards, len, down, up, tab, stock } = this;
    let p = i * RECORD;
    for (let t = 0; t < 7; t++) boards[p++] = (len[t] as number) | ((down[t] as number) << 5);
    boards[p++] = (up[0] as number) | ((up[1] as number) << 4);
    boards[p++] = (up[2] as number) | ((up[3] as number) << 4);
    boards[p++] = this.nStock;
    boards[p++] = this.waste;
    boards[p++] = this.recycles;
    for (let t = 0; t < 7; t++) for (let j = t * COL, e = j + (len[t] as number); j < e; j++) boards[p++] = tab[j] as number;
    for (let j = 0; j < this.nStock; j++) boards[p++] = stock[j] as number;
  }

  private load(i: number): void {
    const { boards, len, down, up, tab, stock } = this;
    let p = i * RECORD;
    for (let t = 0; t < 7; t++) {
      const x = boards[p++] as number;
      len[t] = x & 31;
      down[t] = x >> 5;
    }
    const x = boards[p++] as number;
    const y = boards[p++] as number;
    up[0] = x & 15;
    up[1] = x >> 4;
    up[2] = y & 15;
    up[3] = y >> 4;
    this.nStock = boards[p++] as number;
    this.waste = boards[p++] as number;
    this.recycles = boards[p++] as number;
    for (let t = 0; t < 7; t++) for (let j = t * COL, e = j + (len[t] as number); j < e; j++) tab[j] = boards[p++] as number;
    for (let j = 0; j < this.nStock; j++) stock[j] = boards[p++] as number;
    this.a = this.hashA[i] as number;
    this.b = this.hashB[i] as number;
  }

  /** Adds a board to the transposition table; false if it is there already. */
  private isNew(a: number, b: number): boolean {
    const { keyA, keyB, mask } = this;
    const kb = b | 1; // 0 = free
    let i = a & mask;
    while (keyB[i] !== 0) {
      if (keyB[i] === kb && keyA[i] === a) return false;
      i = (i + 1) & mask;
    }
    keyA[i] = a;
    keyB[i] = kb;
    return true;
  }

  /* ---------------------------------------------------------------- moves */

  /** No other card can need `c` in a column any more: its possible children are up or can follow at once. */
  private isSafe(c: number): boolean {
    const { up } = this;
    const r = RANK[c] as number;
    const other = RED[c] ? Math.min(up[0] as number, up[3] as number) : Math.min(up[1] as number, up[2] as number);
    return other >= r || (other >= r - 1 && (up[3 - (SUIT[c] as number)] as number) >= r - 2);
  }

  private generate(moves: Int32Array, draw: number, unlimited: boolean, maxRecycles: number): number {
    const { tab, len, down, up, stock, nStock } = this;
    let m = 0;
    let empty = -1;
    for (let t = 0; t < 7; t++) {
      const l = len[t] as number;
      if (!l) {
        if (empty < 0) empty = t;
        continue;
      }
      const c = tab[t * COL + l - 1] as number;
      if (up[SUIT[c] as number] !== RANK[c]) continue;
      if (this.isSafe(c)) {
        moves[0] = code(T_UP, t);
        return 1;
      }
      moves[m++] = code(T_UP, t);
    }
    // draw 1, unlimited: the order of the stock does not matter, so a safe stock card goes up at once too
    if (draw === 1 && unlimited) {
      for (let j = 0; j < nStock; j++) {
        const c = stock[j] as number;
        if (up[SUIT[c] as number] === RANK[c] && this.isSafe(c)) {
          moves[0] = code(T_STOCK_UP, j + 1);
          return 1;
        }
      }
    }
    // column to column
    for (let f = 0; f < 7; f++) {
      const l = len[f] as number;
      if (!l) continue;
      const d = down[f] as number;
      const base = tab[f * COL + d] as number;
      const r = RANK[base] as number;
      if (r === KING && d > 0 && empty >= 0) moves[m++] = code(T_COLUMN, f, empty, l - d);
      for (let t = 0; t < 7; t++) {
        if (t === f || !len[t]) continue;
        const top = tab[t * COL + (len[t] as number) - 1] as number;
        const j = d + r - (RANK[top] as number) + 1;
        if (j < d || j >= l || RED[tab[f * COL + j] as number] === RED[top]) continue;
        if (j > d) {
          const freed = tab[f * COL + j - 1] as number;
          if (up[SUIT[freed] as number] !== RANK[freed]) continue;
        }
        moves[m++] = code(T_COLUMN, f, t, l - j);
      }
    }
    // stock cards, in the order they come up: the waste top, this pass, one more pass
    if (nStock) {
      let seen = 0;
      let again = 0;
      let at = this.waste;
      for (;;) {
        if (at > 0 && !((seen >> at) & 1)) {
          seen |= 1 << at;
          const c = stock[at - 1] as number;
          const r = RANK[c] as number;
          if (up[SUIT[c] as number] === r) moves[m++] = code(T_STOCK_UP, at, 0, again);
          if (r === KING) {
            if (empty >= 0) moves[m++] = code(T_STOCK_DOWN, at, empty, again);
          } else {
            for (let t = 0; t < 7; t++) {
              if (!len[t]) continue;
              const top = tab[t * COL + (len[t] as number) - 1] as number;
              if (RANK[top] === r + 1 && RED[top] !== RED[c]) moves[m++] = code(T_STOCK_DOWN, at, t, again);
            }
          }
        }
        if (at < nStock) at = Math.min(at + draw, nStock);
        else {
          if (again || (!unlimited && this.recycles >= maxRecycles)) break;
          again = 1;
          at = Math.min(draw, nStock);
        }
      }
    }
    // foundation to column (an ace never helps there)
    for (let s = 0; s < 4; s++) {
      const height = up[s] as number;
      if (height < 2) continue;
      const c = s * 13 + height - 1;
      for (let t = 0; t < 7; t++) {
        if (!len[t]) continue;
        const top = tab[t * COL + (len[t] as number) - 1] as number;
        if (RANK[top] === height && RED[top] !== RED[c]) moves[m++] = code(T_DOWN, s, t);
      }
    }
    return m;
  }

  private play(c: number, unlimited: boolean): void {
    const { tab, len, up, stock } = this;
    const kind = c & 7;
    const x = (c >> 3) & 31;
    const to = (c >> 8) & 31;
    const n = (c >> 13) & 31;
    if (kind === T_COLUMN || kind === T_UP) {
      const count = kind === T_UP ? 1 : n;
      const j = (len[x] as number) - count;
      const card = tab[x * COL + j] as number;
      this.toggle(card, j ? (tab[x * COL + j - 1] as number) : BASE);
      len[x] = j;
      if (kind === T_UP) (up[SUIT[card] as number] as number)++;
      else {
        const l = len[to] as number;
        this.toggle(card, l ? (tab[to * COL + l - 1] as number) : BASE);
        for (let i = 0; i < count; i++) tab[to * COL + l + i] = tab[x * COL + j + i] as number;
        len[to] = l + count;
      }
      if (j && this.down[x] === j) {
        this.down[x] = j - 1;
        const t = tab[x * COL + j - 1] as number;
        this.a ^= DOWN_A[t] as number;
        this.b ^= DOWN_B[t] as number;
      }
      return;
    }
    let card: number;
    if (kind === T_DOWN) card = x * 13 + --(up[x] as number);
    else {
      card = stock[x - 1] as number;
      for (let i = x; i < this.nStock; i++) stock[i - 1] = stock[i] as number;
      this.nStock--;
      this.waste = x - 1;
      if (!unlimited && n) this.recycles++;
      this.a ^= STOCK_A[card] as number;
      this.b ^= STOCK_B[card] as number;
      if (kind === T_STOCK_UP) {
        (up[SUIT[card] as number] as number)++;
        return;
      }
    }
    const l = len[to] as number;
    this.toggle(card, l ? (tab[to * COL + l - 1] as number) : BASE);
    tab[to * COL + l] = card;
    len[to] = l + 1;
  }

  /** Bucket of the current board: lower = looked at earlier. */
  private rate(w: Weights, cardsUp: number, step: number): number {
    const { tab, len, down, up } = this;
    let faceDown = 0;
    let downSq = 0;
    let blockDown = 0;
    let blockUp = 0;
    let empty = 0;
    for (let t = 0; t < 7; t++) {
      const l = len[t] as number;
      const d = down[t] as number;
      if (!l) {
        empty++;
        continue;
      }
      faceDown += d;
      downSq += d * d;
      // lowest rank per suit so far, 4 bits each
      let lowest = 0xffff;
      for (let j = 0; j < l; j++) {
        const c = tab[t * COL + j] as number;
        const shift = (SUIT[c] as number) * 4;
        const r = RANK[c] as number;
        if (((lowest >> shift) & 15) < r) {
          if (j < d) blockDown++;
          else blockUp++;
        } else lowest = (lowest & ~(15 << shift)) | (r << shift);
      }
    }
    const low = Math.min(up[0] as number, up[1] as number, up[2] as number, up[3] as number);
    const v =
      600 -
      w.up * cardsUp +
      w.down * faceDown +
      w.downSq * downSq +
      w.stock * this.nStock +
      w.blockDown * blockDown +
      w.blockUp * blockUp +
      w.step * step -
      w.low * low -
      w.empty * empty +
      w.recycle * this.recycles +
      ((w.waste * this.waste) >> 2);
    return v < 0 ? 0 : v >= BUCKETS ? BUCKETS - 1 : v;
  }

  private path(end: number): Step[] {
    const out: Step[] = [];
    for (let i = end; i > 0; i = this.parent[i] as number) {
      const c = this.via[i] as number;
      const x = (c >> 3) & 31;
      const to = (c >> 8) & 31;
      switch (c & 7) {
        case T_COLUMN:
          out.push({ t: 'column', from: x, to, cards: (c >> 13) & 31 });
          break;
        case T_UP:
          out.push({ t: 'up', from: x });
          break;
        case T_STOCK_UP:
          out.push({ t: 'stockUp', at: x });
          break;
        case T_STOCK_DOWN:
          out.push({ t: 'stockDown', at: x, to });
          break;
        default:
          out.push({ t: 'down', suit: x, to });
      }
    }
    return out.reverse();
  }
}
