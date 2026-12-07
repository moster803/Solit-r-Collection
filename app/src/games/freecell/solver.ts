/**
 * FreeCell solver (docs/analyse/freecell.md §9.1) and the compact position it runs on.
 *
 * - Best-first search (binary heap), priority f = h + 0.5·g with
 *   h = (52 − cards home) + Σ columns #(cards lying above a card of lower rank) + 0.5 · occupied cells.
 * - Moves: exactly the canonical move set of §6 (the same list `legalMoves` returns), with
 *   supermoves as macro moves. Every single-card move is in it, so the move set is complete
 *   and an exhausted search proves the position unsolvable.
 * - After every move (and at the root) the safe rule (§8.1) plays cards home to a fixpoint;
 *   those moves are written into the plan EXPLICITLY, so the plan replays with autoplay off.
 * - Transposition table keyed by a permutation-invariant hash of the position: cells and
 *   columns are multisets (a sum of per-column Zobrist hashes), foundations follow from the
 *   rest. Two independent 32-bit hashes (64 bits) – a false "seen" needs a 64-bit collision
 *   (≈ 10⁻⁸ at a million states), which is the only caveat to "unsolvable = proof".
 * - Memory: stored nodes are two Int32 entries (parent, move); full positions (68 bytes)
 *   exist only for nodes in the open list, in a recycled byte arena.
 *
 * The same compact position also gives the canonical move list (`canonicalMoves`) and the
 * cheap "is any foundation move still reachable" closure behind `isStuck` (§9.4).
 * DOM-free and synchronous: it runs in the solver worker or, with a small budget, on the
 * main thread.
 */

import { mulberry32 } from '../../engine/rng';
import type { Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { SolveBudget, SolveResult } from '../types';
import { ALL_CELLS, FOUNDATIONS, FOUNDATION_SUIT, TABLEAU, type FreeCellOptions } from './rules';

/* ------------------------------------------------------------------ tables */

const NONE = 255;
/** Column stride: room for every card in one column. */
const CW = 52;
/** Move target code for "its foundation". */
const TO_FOUNDATION = 12;
/** Bytes per stored position: 8 column lengths, 4 cells, 4 foundation heights, ≤ 52 cards. */
const SLOT = 68;

const RANK = new Uint8Array(52);
const SUIT = new Uint8Array(52);
const RED = new Uint8Array(52);
for (let c = 0; c < 52; c++) {
  RANK[c] = (c % 13) + 1;
  SUIT[c] = Math.floor(c / 13);
  RED[c] = SUIT[c] === 1 || SUIT[c] === 2 ? 1 : 0;
}
/** Foundation number of each engine suit. */
const FOUNDATION_INDEX = [0, 0, 0, 0];
FOUNDATION_SUIT.forEach((suit, i) => (FOUNDATION_INDEX[suit] = i));

/** Zobrist tables: ZA/ZB[pos · 52 + card] for columns, ZCA/ZCB[card] for cells. Fixed seed. */
const ZA = new Int32Array(CW * 52);
const ZB = new Int32Array(CW * 52);
const ZCA = new Int32Array(52);
const ZCB = new Int32Array(52);
{
  const r = mulberry32(0x0f4ee11);
  const rnd = (): number => (Math.floor(r() * 4294967296) | 0) ^ (Math.floor(r() * 65536) << 16);
  for (let i = 0; i < ZA.length; i++) {
    ZA[i] = rnd();
    ZB[i] = rnd();
  }
  for (let i = 0; i < 52; i++) {
    ZCA[i] = rnd();
    ZCB[i] = rnd();
  }
}

/* ------------------------------------------------------------------ compact position */

/** A FreeCell position in typed arrays, with make/unmake moves and incremental hashes. */
export class Pos {
  readonly n: number;
  readonly col = new Uint8Array(8 * CW);
  readonly len = new Uint8Array(8);
  readonly cell = new Uint8Array(4);
  /** Cards home per engine suit. */
  readonly found = new Uint8Array(4);
  readonly hA = new Int32Array(8);
  readonly hB = new Int32Array(8);
  cA = 0;
  cB = 0;
  home = 0;
  /** Undo stack: pairs (move code, card). */
  stack = new Int32Array(512);
  sp = 0;

  constructor(n: number) {
    this.n = n;
    this.cell.fill(NONE);
  }

  static from(s: GameState, o: FreeCellOptions): Pos {
    const p = new Pos(o.cells);
    for (let i = 0; i < 8; i++) for (const c of s.piles[TABLEAU[i] as string] ?? []) p.push(i, c);
    for (let j = 0; j < o.cells; j++) {
      const c = (s.piles[ALL_CELLS[j] as string] ?? [])[0];
      if (c !== undefined) p.setCell(j, c);
    }
    for (let f = 0; f < 4; f++) {
      const h = (s.piles[FOUNDATIONS[f] as string] ?? []).length;
      p.found[FOUNDATION_SUIT[f] as number] = h;
      p.home += h;
    }
    return p;
  }

  hashA(): number {
    const h = this.hA;
    return ((h[0] as number) + (h[1] as number) + (h[2] as number) + (h[3] as number) + (h[4] as number) + (h[5] as number) + (h[6] as number) + (h[7] as number) + this.cA) | 0;
  }

  hashB(): number {
    const h = this.hB;
    return ((h[0] as number) + (h[1] as number) + (h[2] as number) + (h[3] as number) + (h[4] as number) + (h[5] as number) + (h[6] as number) + (h[7] as number) + this.cB) | 0;
  }

  push(i: number, c: number): void {
    const pos = this.len[i] as number;
    this.col[i * CW + pos] = c;
    this.len[i] = pos + 1;
    const z = pos * 52 + c;
    this.hA[i] = (this.hA[i] as number) ^ (ZA[z] as number);
    this.hB[i] = (this.hB[i] as number) ^ (ZB[z] as number);
  }

  pop(i: number): number {
    const pos = (this.len[i] as number) - 1;
    const c = this.col[i * CW + pos] as number;
    this.len[i] = pos;
    const z = pos * 52 + c;
    this.hA[i] = (this.hA[i] as number) ^ (ZA[z] as number);
    this.hB[i] = (this.hB[i] as number) ^ (ZB[z] as number);
    return c;
  }

  top(i: number): number {
    const l = this.len[i] as number;
    return l ? (this.col[i * CW + l - 1] as number) : NONE;
  }

  setCell(j: number, c: number): void {
    this.cell[j] = c;
    this.cA = (this.cA + (ZCA[c] as number)) | 0;
    this.cB = (this.cB + (ZCB[c] as number)) | 0;
  }

  clearCell(j: number): number {
    const c = this.cell[j] as number;
    this.cell[j] = NONE;
    this.cA = (this.cA - (ZCA[c] as number)) | 0;
    this.cB = (this.cB - (ZCB[c] as number)) | 0;
    return c;
  }

  freeCount(): number {
    let f = 0;
    for (let j = 0; j < this.n; j++) if (this.cell[j] === NONE) f++;
    return f;
  }

  emptyCount(): number {
    let e = 0;
    for (let i = 0; i < 8; i++) if (!this.len[i]) e++;
    return e;
  }

  /** Length of the run at the top of column i. */
  runLen(i: number): number {
    const l = this.len[i] as number;
    if (!l) return 0;
    const base = i * CW;
    let k = 1;
    while (k < l) {
      const a = this.col[base + l - k - 1] as number;
      const b = this.col[base + l - k] as number;
      if (RED[a] !== RED[b] && RANK[a] === (RANK[b] as number) + 1) k++;
      else break;
    }
    return k;
  }

  /** Can card c go home now? */
  fitsHome(c: number): boolean {
    return this.found[SUIT[c] as number] === (RANK[c] as number) - 1;
  }

  /** Extended safe rule (§8.1) for a card that fits its foundation. */
  safe(c: number): boolean {
    const r = RANK[c] as number;
    if (r <= 2) return true;
    const f = this.found;
    const opp = RED[c] ? Math.min(f[0] as number, f[3] as number) : Math.min(f[1] as number, f[2] as number);
    if (opp >= r - 1) return true;
    return opp >= r - 2 && (f[3 - (SUIT[c] as number)] as number) >= r - 3;
  }

  private bump(card: number, d: number): void {
    const su = SUIT[card] as number;
    this.found[su] = (this.found[su] as number) + d;
    this.home += d;
  }

  /** Performs move `code` (from | to << 4 | k << 8) and pushes it on the undo stack. */
  make(code: number): void {
    const from = code & 15;
    const to = (code >> 4) & 15;
    const k = code >> 8;
    let card: number;
    if (from < 8) {
      if (to < 8) {
        const base = from * CW + (this.len[from] as number) - k;
        card = this.col[base] as number;
        for (let t = 0; t < k; t++) this.push(to, this.col[base + t] as number);
        for (let t = 0; t < k; t++) this.pop(from);
      } else {
        card = this.pop(from);
        if (to < TO_FOUNDATION) this.setCell(to - 8, card);
        else {
          this.bump(card, 1);
        }
      }
    } else {
      card = this.clearCell(from - 8);
      if (to < 8) this.push(to, card);
      else {
        this.bump(card, 1);
      }
    }
    if (this.sp + 2 > this.stack.length) {
      const bigger = new Int32Array(this.stack.length * 2);
      bigger.set(this.stack);
      this.stack = bigger;
    }
    this.stack[this.sp++] = code;
    this.stack[this.sp++] = card;
  }

  /** Takes back moves until the undo stack is at `mark`. */
  undoTo(mark: number): void {
    while (this.sp > mark) {
      const card = this.stack[--this.sp] as number;
      const code = this.stack[--this.sp] as number;
      const from = code & 15;
      const to = (code >> 4) & 15;
      const k = code >> 8;
      if (to < 8) {
        if (from < 8) {
          const base = to * CW + (this.len[to] as number) - k;
          for (let t = 0; t < k; t++) this.push(from, this.col[base + t] as number);
          for (let t = 0; t < k; t++) this.pop(to);
        } else this.setCell(from - 8, this.pop(to));
      } else {
        if (to < TO_FOUNDATION) this.clearCell(to - 8);
        else {
          this.bump(card, -1);
        }
        if (from < 8) this.push(from, card);
        else this.setCell(from - 8, card);
      }
    }
  }

  /**
   * Plays safe cards home to a fixpoint (lowest rank first, cells before columns, then left
   * to right – the order of `autoMove`). With `rec`, the moves are appended as real Moves.
   */
  autoplay(rec: Move[] | null): void {
    for (;;) {
      let best = -1;
      let bestRank = 99;
      for (let j = 0; j < this.n; j++) {
        const c = this.cell[j] as number;
        if (c !== NONE && (RANK[c] as number) < bestRank && this.fitsHome(c) && this.safe(c)) {
          best = j + 8;
          bestRank = RANK[c] as number;
        }
      }
      for (let i = 0; i < 8; i++) {
        const c = this.top(i);
        if (c !== NONE && (RANK[c] as number) < bestRank && this.fitsHome(c) && this.safe(c)) {
          best = i;
          bestRank = RANK[c] as number;
        }
      }
      if (best < 0) return;
      const code = best | (TO_FOUNDATION << 4) | (1 << 8);
      if (rec) rec.push(this.toMove(code));
      this.make(code);
    }
  }

  /**
   * Canonical move list (§6) into `out`; returns the count. Order: to foundation (cells,
   * then columns); column → non-empty column; cell → non-empty column; column → first
   * empty column (k from min(run, cap) down to 1, never a whole column); cell → first empty
   * column; column top → first free cell.
   */
  gen(out: Int32Array): number {
    let m = 0;
    const n = this.n;
    let free = 0;
    let firstFree = -1;
    for (let j = 0; j < n; j++) {
      if (this.cell[j] === NONE) {
        free++;
        if (firstFree < 0) firstFree = j;
      }
    }
    let empty = 0;
    let firstEmpty = -1;
    for (let i = 0; i < 8; i++) {
      if (!this.len[i]) {
        empty++;
        if (firstEmpty < 0) firstEmpty = i;
      }
    }
    const capN = (free + 1) << empty;
    const capE = empty ? (free + 1) << (empty - 1) : 0;
    // 1. to foundation
    for (let j = 0; j < n; j++) {
      const c = this.cell[j] as number;
      if (c !== NONE && this.fitsHome(c)) out[m++] = (j + 8) | (TO_FOUNDATION << 4) | (1 << 8);
    }
    for (let i = 0; i < 8; i++) {
      const c = this.top(i);
      if (c !== NONE && this.fitsHome(c)) out[m++] = i | (TO_FOUNDATION << 4) | (1 << 8);
    }
    // 2. column → non-empty column
    for (let i = 0; i < 8; i++) {
      const l = this.len[i] as number;
      if (!l) continue;
      const L = this.runLen(i);
      const tc0 = RANK[this.col[i * CW + l - 1] as number] as number;
      for (let t = 0; t < 8; t++) {
        if (t === i || !this.len[t]) continue;
        const tc = this.top(t);
        const k = (RANK[tc] as number) - tc0;
        if (k < 1 || k > L || k > capN) continue;
        if (RED[this.col[i * CW + l - k] as number] === RED[tc]) continue;
        out[m++] = i | (t << 4) | (k << 8);
      }
    }
    // 3. cell → non-empty column
    for (let j = 0; j < n; j++) {
      const c = this.cell[j] as number;
      if (c === NONE) continue;
      for (let t = 0; t < 8; t++) {
        if (!this.len[t]) continue;
        const tc = this.top(t);
        if (RED[tc] !== RED[c] && RANK[c] === (RANK[tc] as number) - 1) out[m++] = (j + 8) | (t << 4) | (1 << 8);
      }
    }
    if (firstEmpty >= 0) {
      // 4. column → first empty column
      for (let i = 0; i < 8; i++) {
        const l = this.len[i] as number;
        if (!l) continue;
        for (let k = Math.min(this.runLen(i), capE); k >= 1; k--) if (k !== l) out[m++] = i | (firstEmpty << 4) | (k << 8);
      }
      // 5. cell → first empty column
      for (let j = 0; j < n; j++) if (this.cell[j] !== NONE) out[m++] = (j + 8) | (firstEmpty << 4) | (1 << 8);
    }
    // 6. column top → first free cell
    if (firstFree >= 0) for (let i = 0; i < 8; i++) if (this.len[i]) out[m++] = i | ((firstFree + 8) << 4) | (1 << 8);
    return m;
  }

  /** The real Move for `code` in the current position (before it is made). */
  toMove(code: number): Move {
    const from = code & 15;
    const to = (code >> 4) & 15;
    const k = code >> 8;
    const fromId = from < 8 ? (TABLEAU[from] as PileId) : (ALL_CELLS[from - 8] as PileId);
    const index = from < 8 ? (this.len[from] as number) - k : 0;
    let toId: PileId;
    if (to < 8) toId = TABLEAU[to] as PileId;
    else if (to < TO_FOUNDATION) toId = ALL_CELLS[to - 8] as PileId;
    else {
      const card = from < 8 ? this.top(from) : (this.cell[from - 8] as number);
      toId = FOUNDATIONS[FOUNDATION_INDEX[SUIT[card] as number] as number] as PileId;
    }
    return { t: 'move', from: fromId, index, to: toId };
  }

  /** 2 · h (integer): 2·(52 − home) + 2·disorder + occupied cells. */
  h2(): number {
    let dis = 0;
    for (let i = 0; i < 8; i++) {
      const l = this.len[i] as number;
      const base = i * CW;
      let minR = 99;
      for (let k = 0; k < l; k++) {
        const r = RANK[this.col[base + k] as number] as number;
        if (r > minR) dis++;
        else minR = r;
      }
    }
    let occ = 0;
    for (let j = 0; j < this.n; j++) if (this.cell[j] !== NONE) occ++;
    return 2 * (52 - this.home) + 2 * dis + occ;
  }

  encode(buf: Uint8Array, off: number): void {
    buf.set(this.len, off);
    buf.set(this.cell, off + 8);
    buf.set(this.found, off + 12);
    let o = off + 16;
    for (let i = 0; i < 8; i++) {
      const l = this.len[i] as number;
      if (l) buf.set(this.col.subarray(i * CW, i * CW + l), o);
      o += l;
    }
  }

  decode(buf: Uint8Array, off: number): void {
    this.home = 0;
    this.cA = 0;
    this.cB = 0;
    for (let f = 0; f < 4; f++) {
      this.found[f] = buf[off + 12 + f] as number;
      this.home += this.found[f] as number;
    }
    for (let j = 0; j < 4; j++) {
      const c = buf[off + 8 + j] as number;
      this.cell[j] = NONE;
      if (c !== NONE) this.setCell(j, c);
    }
    let o = off + 16;
    for (let i = 0; i < 8; i++) {
      const l = buf[off + i] as number;
      this.len[i] = 0;
      this.hA[i] = 0;
      this.hB[i] = 0;
      for (let k = 0; k < l; k++) this.push(i, buf[o + k] as number);
      o += l;
    }
    this.sp = 0;
  }
}

/* ------------------------------------------------------------------ containers */

function growI32(a: Int32Array<ArrayBuffer>, need: number): Int32Array<ArrayBuffer> {
  if (need <= a.length) return a;
  let n = a.length * 2;
  while (n < need) n *= 2;
  const b = new Int32Array(n);
  b.set(a);
  return b;
}

/** Open-addressing set of 64-bit position hashes (two Int32 halves). */
class StateSet {
  private a: Int32Array;
  private b: Int32Array;
  private used: Uint8Array;
  private mask: number;
  size = 0;

  constructor(bits = 14) {
    this.a = new Int32Array(1 << bits);
    this.b = new Int32Array(1 << bits);
    this.used = new Uint8Array(1 << bits);
    this.mask = (1 << bits) - 1;
  }

  /** Adds (ha, hb); false if it was already there. */
  add(ha: number, hb: number): boolean {
    let i = (ha ^ (hb >>> 13)) & this.mask;
    while (this.used[i]) {
      if (this.a[i] === ha && this.b[i] === hb) return false;
      i = (i + 1) & this.mask;
    }
    this.used[i] = 1;
    this.a[i] = ha;
    this.b[i] = hb;
    this.size++;
    if (this.size * 2 > this.mask) this.rehash();
    return true;
  }

  private rehash(): void {
    const { a, b, used } = this;
    const cap = (this.mask + 1) * 2;
    this.a = new Int32Array(cap);
    this.b = new Int32Array(cap);
    this.used = new Uint8Array(cap);
    this.mask = cap - 1;
    for (let i = 0; i < used.length; i++) {
      if (!used[i]) continue;
      const ha = a[i] as number;
      const hb = b[i] as number;
      let k = (ha ^ (hb >>> 13)) & this.mask;
      while (this.used[k]) k = (k + 1) & this.mask;
      this.used[k] = 1;
      this.a[k] = ha;
      this.b[k] = hb;
    }
  }
}

/** Byte arena of SLOT-sized positions with a free list. */
class Arena {
  bytes = new Uint8Array(SLOT * 1024);
  private free: number[] = [];
  private next = 0;

  alloc(): number {
    const f = this.free.pop();
    if (f !== undefined) return f;
    const s = this.next++;
    if ((s + 1) * SLOT > this.bytes.length) {
      const b = new Uint8Array(this.bytes.length * 2);
      b.set(this.bytes);
      this.bytes = b;
    }
    return s;
  }

  release(slot: number): void {
    this.free.push(slot);
  }
}

/** Binary min-heap of (priority, sequence, slot); equal priorities: newest first. */
class Heap {
  private pr = new Int32Array(1024);
  private sq = new Int32Array(1024);
  private sl = new Int32Array(1024);
  size = 0;
  private seq = 0;

  private less(i: number, j: number): boolean {
    const a = this.pr[i] as number;
    const b = this.pr[j] as number;
    return a < b || (a === b && (this.sq[i] as number) > (this.sq[j] as number));
  }

  private swap(i: number, j: number): void {
    const p = this.pr[i] as number;
    const q = this.sq[i] as number;
    const s = this.sl[i] as number;
    this.pr[i] = this.pr[j] as number;
    this.sq[i] = this.sq[j] as number;
    this.sl[i] = this.sl[j] as number;
    this.pr[j] = p;
    this.sq[j] = q;
    this.sl[j] = s;
  }

  push(prio: number, slot: number): void {
    if (this.size === this.pr.length) {
      this.pr = growI32(this.pr, this.size + 1);
      this.sq = growI32(this.sq, this.size + 1);
      this.sl = growI32(this.sl, this.size + 1);
    }
    let i = this.size++;
    this.pr[i] = prio;
    this.sq[i] = this.seq++;
    this.sl[i] = slot;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (!this.less(i, j)) break;
      this.swap(i, j);
      i = j;
    }
  }

  pop(): number {
    const slot = this.sl[0] as number;
    const last = --this.size;
    if (last > 0) {
      this.pr[0] = this.pr[last] as number;
      this.sq[0] = this.sq[last] as number;
      this.sl[0] = this.sl[last] as number;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < last && this.less(l, m)) m = l;
        if (r < last && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return slot;
  }
}

/* ------------------------------------------------------------------ public API */

/** Most moves one position can have (generous: 4 + 8·7 + 4·8 + 8·13 + 4 + 8). */
const MAX_MOVES = 256;

/** The canonical legal moves of §6 (what `legalMoves` returns). */
export function canonicalMoves(s: GameState, o: FreeCellOptions): Move[] {
  const p = Pos.from(s, o);
  const buf = new Int32Array(MAX_MOVES);
  const n = p.gen(buf);
  const out: Move[] = [];
  for (let i = 0; i < n; i++) out.push(p.toMove(buf[i] as number));
  return out;
}

/** Replays search move codes from `s` with explicit autoplay moves (root included). */
function buildPlan(s: GameState, o: FreeCellOptions, codes: readonly number[]): Move[] {
  const p = Pos.from(s, o);
  const moves: Move[] = [];
  p.autoplay(moves);
  for (const code of codes) {
    moves.push(p.toMove(code));
    p.make(code);
    p.autoplay(moves);
    p.sp = 0;
  }
  return moves;
}

/** Result of a search from a compact position: `codes` are the move codes (autoplay moves implicit). */
interface SearchOut {
  status: SolveResult['status'];
  nodes: number;
  codes: number[];
}

/**
 * Best-first search from `start` (safe cards already played home; `start` is not changed).
 * Stops after `maxNodes` expansions, at `deadline` or at 4 · maxNodes stored states (`unknown`).
 */
function search(start: Pos, maxNodes: number, deadline: number): SearchOut {
  const maxStored = 4 * maxNodes + 1;
  const p = new Pos(start.n);
  const seen = new StateSet();
  let parent = new Int32Array(4096);
  let move = new Int32Array(4096);
  parent[0] = -1;
  let stored = 1;
  const arena = new Arena();
  let slotNode = new Int32Array(1024);
  let slotG = new Int32Array(1024);
  const heap = new Heap();
  const buf = new Int32Array(MAX_MOVES);

  const root = arena.alloc();
  start.encode(arena.bytes, root * SLOT);
  p.decode(arena.bytes, root * SLOT);
  seen.add(p.hashA(), p.hashB());
  slotNode[root] = 0;
  slotG[root] = 0;
  heap.push(p.h2(), root);

  let nodes = 0;
  while (heap.size) {
    if (nodes >= maxNodes) return { status: 'unknown', nodes, codes: [] };
    if ((nodes & 1023) === 1023 && Date.now() > deadline) return { status: 'unknown', nodes, codes: [] };
    const slot = heap.pop();
    const node = slotNode[slot] as number;
    const g = (slotG[slot] as number) + 1;
    p.decode(arena.bytes, slot * SLOT);
    arena.release(slot);
    nodes++;
    const n = p.gen(buf);
    for (let i = 0; i < n; i++) {
      const code = buf[i] as number;
      p.make(code);
      p.autoplay(null);
      if (p.home === 52) {
        const codes = [code];
        for (let k = node; k > 0; k = parent[k] as number) codes.push(move[k] as number);
        codes.reverse();
        return { status: 'solved', nodes, codes };
      }
      if (seen.add(p.hashA(), p.hashB())) {
        if (stored >= maxStored) return { status: 'unknown', nodes, codes: [] };
        const id = stored++;
        parent = growI32(parent, stored);
        move = growI32(move, stored);
        parent[id] = node;
        move[id] = code;
        const cs = arena.alloc();
        slotNode = growI32(slotNode, cs + 1);
        slotG = growI32(slotG, cs + 1);
        slotNode[cs] = id;
        slotG[cs] = g;
        p.encode(arena.bytes, cs * SLOT);
        heap.push(p.h2() + g, cs);
      }
      p.undoTo(0);
    }
  }
  return { status: 'unsolvable', nodes, codes: [] };
}

/**
 * Solves the position. `solved`: `moves` lead from `s` to the win (autoplay moves
 * explicit, replay with autoplay off). `unsolvable`: the search space is exhausted (proof).
 * `unknown`: budget ran out (`maxNodes` expansions, `maxMs`, or 4 · maxNodes stored states).
 */
export function solve(s: GameState, o: FreeCellOptions, budget: SolveBudget): SolveResult {
  const deadline = budget.maxMs === undefined ? Infinity : Date.now() + budget.maxMs;
  const maxNodes = Math.max(0, Math.floor(budget.maxNodes));
  const p = Pos.from(s, o);
  p.autoplay(null);
  if (p.home === 52) return { status: 'solved', moves: buildPlan(s, o, []), nodes: 0 };
  const r = search(p, maxNodes, deadline);
  return r.status === 'solved' ? { status: 'solved', moves: buildPlan(s, o, r.codes), nodes: r.nodes } : { status: r.status, nodes: r.nodes };
}

/* ------------------------------------------------------------------ natural hints */

/** How many plan moves `solveNatural` re-chooses (the hints a player follows first). */
export const NATURAL_STEPS = 10;
/**
 * Nodes `solveNatural` may spend in all (plain solve + checks, within the budget): a hard deal
 * keeps more of its own plan, and a hint never takes much longer than the plain solve would.
 */
export const NATURAL_NODES = 12_000;
/** At most this many better candidates are checked per move. */
const NATURAL_TRIES = 3;
/** Node cap of one candidate check: a little more than the first solve needed (at least this). */
const NATURAL_CHECK_MIN = 1_000;

/**
 * How a person ranks a move (lower = more natural): 0 a card home; 1 a card from a free cell
 * onto a column; 2 a whole run onto a column (it builds, and what lay under it comes free);
 * 3 into an empty column; 4 part of a run (a sideways shuffle); 5 a card into a free cell.
 */
export function moveNature(p: Pos, code: number): number {
  const from = code & 15;
  const to = (code >> 4) & 15;
  const k = code >> 8;
  if (to === TO_FOUNDATION) return 0;
  if (to >= 8) return 5;
  if (from >= 8) return p.len[to] ? 1 : 3;
  if (k < p.runLen(from)) return 4;
  return p.len[to] ? 2 : 3;
}

/**
 * The plan with `code` played first, if the plan plays that very move later anyway and the
 * reordered plan still wins (every move legal where it now stands); else null. Free: no search.
 */
function hoisted(p: Pos, plan: readonly number[], code: number, buf: Int32Array): number[] | null {
  const j = plan.indexOf(code, 1);
  if (j < 0) return null;
  const order = [code, ...plan.slice(0, j), ...plan.slice(j + 1)];
  const mark = p.sp;
  let ok = true;
  for (const c of order) {
    const n = p.gen(buf);
    let legal = false;
    for (let i = 0; i < n && !legal; i++) legal = buf[i] === c;
    if (!legal) {
      ok = false;
      break;
    }
    p.make(c);
    p.autoplay(null);
  }
  ok &&= p.home === 52;
  p.undoTo(mark);
  return ok ? order : null;
}

/** Exact position key (cell slots and column order included), as the session's plan keys see it. */
function exactKey(p: Pos, buf: Uint8Array): string {
  buf.fill(0);
  p.encode(buf, 0);
  return String.fromCharCode(...buf);
}

/** Cuts loops out of a code list (a board met twice: the moves in between go), so a plan never repeats a board. */
function withoutLoops(root: Pos, codes: number[]): number[] {
  const p = new Pos(root.n);
  const tmp = new Uint8Array(SLOT);
  root.encode(tmp, 0);
  p.decode(tmp, 0);
  const keys: string[] = [exactKey(p, tmp)];
  const out: number[] = [];
  for (const code of codes) {
    p.make(code);
    p.autoplay(null);
    p.sp = 0;
    const key = exactKey(p, tmp);
    const seen = keys.indexOf(key);
    out.push(code);
    keys.push(key);
    if (seen >= 0) {
      out.length = seen;
      keys.length = seen + 1;
    }
  }
  return out;
}

/**
 * Like `solve`, but the first `NATURAL_STEPS` moves of the plan read like a person's
 * (docs/analyse/freecell.md §20): where the solver's next move is a less natural one
 * (`moveNature`: a card into a free cell, say), the more natural moves are tried first, best
 * first, and one is taken if a bounded search proves the board still solvable after it; that
 * search's plan then continues; a candidate the plan plays later anyway is just moved to the
 * front when the reordered plan still wins (no search). Every search counts against `budget`
 * (and `NATURAL_NODES` in all); when it runs out the solver's own moves stay. The result is
 * always a complete, loop-free plan; `unsolvable` / `unknown` are exactly those of `solve`.
 */
export function solveNatural(s: GameState, o: FreeCellOptions, budget: SolveBudget): SolveResult {
  const deadline = budget.maxMs === undefined ? Infinity : Date.now() + budget.maxMs;
  const maxNodes = Math.max(0, Math.floor(budget.maxNodes));
  const p = Pos.from(s, o);
  p.autoplay(null);
  if (p.home === 52) return { status: 'solved', moves: buildPlan(s, o, []), nodes: 0 };
  const first = search(p, maxNodes, deadline);
  if (first.status !== 'solved') return { status: first.status, nodes: first.nodes };
  let nodes = first.nodes;
  let left = Math.min(NATURAL_NODES - nodes, maxNodes - nodes);
  const checkCap = Math.max(NATURAL_CHECK_MIN, 2 * first.nodes);
  const root = new Pos(p.n);
  const tmp = new Uint8Array(SLOT);
  p.encode(tmp, 0);
  root.decode(tmp, 0);

  const buf = new Int32Array(MAX_MOVES);
  const chosen: number[] = [];
  let rest = first.codes;
  // (reordering the plan is free, so it goes on when the search budget is used up)
  for (let step = 0; step < NATURAL_STEPS && rest.length && Date.now() <= deadline; step++) {
    const own = rest[0] as number;
    const ownNature = moveNature(p, own);
    let pick = own;
    let next = rest.slice(1);
    if (ownNature > 0) {
      const n = p.gen(buf);
      const cands: { code: number; v: number }[] = [];
      for (let i = 0; i < n; i++) {
        const code = buf[i] as number;
        const nat = moveNature(p, code);
        if (nat >= ownNature) continue;
        const mark = p.sp;
        p.make(code);
        p.autoplay(null);
        // more natural first; among equals the one that leaves the board closest to done
        cands.push({ code, v: nat * 4096 + p.h2() });
        p.undoTo(mark);
      }
      cands.sort((a, b) => a.v - b.v);
      // a move the plan makes later anyway: just play it first (no search needed)
      for (const c of cands) {
        const early = hoisted(p, rest, c.code, buf);
        if (!early) continue;
        pick = c.code;
        next = early.slice(1);
        cands.length = 0;
        break;
      }
      for (const c of cands.slice(0, NATURAL_TRIES)) {
        if (left <= 0) break;
        const mark = p.sp;
        p.make(c.code);
        p.autoplay(null);
        const r = p.home === 52 ? { status: 'solved' as const, nodes: 0, codes: [] } : search(p, Math.min(left, checkCap), deadline);
        p.undoTo(mark);
        nodes += r.nodes;
        left -= r.nodes;
        if (r.status === 'solved') {
          pick = c.code;
          next = r.codes;
          break;
        }
      }
    }
    p.make(pick);
    p.autoplay(null);
    chosen.push(pick);
    rest = next;
  }
  return { status: 'solved', moves: buildPlan(s, o, withoutLoops(root, chosen.concat(rest))), nodes };
}

/**
 * Closure search for `isStuck` (§9.4): breadth-first over the canonical moves WITHOUT
 * autoplay. 'yes' as soon as some reachable position has a legal foundation move, 'no' when
 * the closure is exhausted without one, 'unknown' when it holds more than `maxStates`.
 */
export function foundationReachable(s: GameState, o: FreeCellOptions, maxStates = 2000): 'yes' | 'no' | 'unknown' {
  const p = Pos.from(s, o);
  const seen = new StateSet(12);
  seen.add(p.hashA(), p.hashB());
  const queue = new Arena();
  p.encode(queue.bytes, queue.alloc() * SLOT); // first slot: no growth
  let count = 1;
  const buf = new Int32Array(MAX_MOVES);
  for (let head = 0; head < count; head++) {
    p.decode(queue.bytes, head * SLOT);
    const n = p.gen(buf);
    for (let i = 0; i < n; i++) if (((buf[i] as number) >> 4 & 15) === TO_FOUNDATION) return 'yes';
    for (let i = 0; i < n; i++) {
      p.make(buf[i] as number);
      if (seen.add(p.hashA(), p.hashB())) {
        if (count >= maxStates) return 'unknown';
        const slot = queue.alloc(); // may grow the arena: read `bytes` after it
        p.encode(queue.bytes, slot * SLOT);
        count++;
      }
      p.undoTo(0);
    }
  }
  return 'no';
}
