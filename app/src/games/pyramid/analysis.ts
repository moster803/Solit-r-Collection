/**
 * Pyramide move analysis (docs/analyse/schnelle-spiele.md §7, §9): tap (with the 'select' case),
 * refusal reasons and the blind hint planner. All pure; nothing here reads the stock.
 */

import { rankOf, type CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { MoveRefusal, TapResult } from '../types';
import type { PyramidOptions } from './options';
import {
  COVERED_BY,
  N_POS,
  OPEN,
  OUT,
  POSITIONS,
  SOURCES,
  STOCK,
  WASTE,
  canPickUp,
  canRecycle,
  freeCard,
  isFreePos,
  isOver,
  piles,
  posOf,
  rowOf,
  top,
  topIndex,
} from './rules';

/* ------------------------------------------------------------------ tap / refusal */

/** Other free cards whose rank sums to 13 with the top of `pile`. */
export function partners(s: GameState, pile: PileId): PileId[] {
  const c = freeCard(s, pile);
  if (c === undefined) return [];
  const need = 13 - rankOf(c);
  return SOURCES.filter((id) => {
    if (id === pile) return false;
    const b = freeCard(s, id);
    return b !== undefined && rankOf(b) === need;
  });
}

/**
 * §7.2: the stock → draw, else recycle, else null. A free King → to `out`. Otherwise the free
 * partners of the card: exactly one → that pair; two or more → 'select' (the player taps the
 * partner); none → null.
 */
export function tapAction(s: GameState, pile: PileId, index: number, o: PyramidOptions): TapResult {
  if (s.won) return null;
  if (pile === STOCK) {
    if (piles(s, STOCK).length) return { t: 'draw' };
    return canRecycle(s, o) ? { t: 'recycle' } : null;
  }
  if (!canPickUp(s, pile, index, o)) return null;
  if (rankOf(top(s, pile) as CardId) === 13) return { t: 'move', from: pile, index, to: OUT };
  const ps = partners(s, pile);
  if (ps.length === 1) return { t: 'move', from: pile, index, to: ps[0] as PileId };
  return ps.length > 1 ? 'select' : null;
}

/**
 * §7.3: a face-up pyramid card that is not free → covered (tap and drop); a tap on a free
 * non-King card without any free partner → noPair. Everything else (a drop on a non-partner, the
 * stock without passes) → null.
 */
export function whyNot(s: GameState, from: PileId, index: number, to: PileId | null, _o?: PyramidOptions): MoveRefusal | null {
  if (s.won) return null;
  const p = posOf(from);
  if (p >= 0) {
    const c = top(s, from);
    if (c === undefined || index !== 0) return null;
    if (!isFreePos(s, p)) return s.faceUp[c] === 1 ? { code: 'covered' } : null;
  } else if (from !== OPEN && from !== WASTE) return null;
  if (to !== null || index !== topIndex(s, from)) return null;
  const c = freeCard(s, from);
  if (c === undefined || rankOf(c) === 13) return null;
  return partners(s, from).length ? null : { code: 'noPair' };
}

/* ------------------------------------------------------------------ hints */

/** Every single move scores 0, so the session always asks `hintPlan` (§9). */
export function hintScore(_s?: GameState, _m?: Move, _o?: PyramidOptions): number {
  return 0;
}

/** Budget of one planner call. */
export const HINT_NODES = 20_000;
export const HINT_MS = 10;
/** Value bonus for a plan that clears the pyramid (it always wins over any other plan). */
const CLEAR = 10_000;

/** Planner statistics of the last `hintPlan` call (tests, measurements). */
export const lastHintStats = { nodes: 0 };

/** A removal in the planner: sources a (and b) by code: 0…27 pyramid, 28 open, 29 waste top. */
interface Best {
  value: number;
  tie: number;
  a: number;
  b: number;
}

const OPEN_CODE = 28;
const WASTE_CODE = 29;

/**
 * The best visible plan (§9): a DFS with memo (pyramid mask, open used, waste depth) over pair and
 * King removals among the face-up free cards: the pyramid, the open card and the waste from the
 * top down (all face up; the player has seen them). Value = Σ pyramid weights (row r: 8 − r) + 1
 * per talon card, a cleared pyramid above everything (the search stops there); ties → more talon
 * cards left whose partner is still in the pyramid, then the earlier removal. No removal: [draw],
 * else [recycle], else null (also when the game is over).
 */
export function hintPlan(s: GameState, o: PyramidOptions, maxNodes = HINT_NODES, maxMs = HINT_MS): Move[] | null {
  lastHintStats.nodes = 0;
  if (s.won) return null;
  const rank: number[] = [];
  let mask0 = 0;
  for (let p = 0; p < N_POS; p++) {
    const c = top(s, POSITIONS[p] as PileId);
    rank.push(c === undefined ? 0 : rankOf(c));
    if (c === undefined) mask0 |= 1 << p;
  }
  const full = (1 << N_POS) - 1;
  const openCard = top(s, OPEN);
  const openRank = openCard === undefined ? 0 : rankOf(openCard);
  const waste = piles(s, WASTE).map((c) => rankOf(c) as number);
  const wl = waste.length;
  const weight = (p: number): number => 7 - rowOf(p).row;
  const memo = new Map<number, Best>();
  const t0 = Date.now();
  let nodes = 0;
  let done = false;
  const freeIn = (mask: number, p: number): boolean => (COVERED_BY[p] as readonly number[]).every((j) => (mask >> j) & 1);
  /** Talon cards left (open unused, waste below depth d) whose partner is still in the pyramid. */
  const tie = (mask: number, openUsed: boolean, d: number): number => {
    const left = new Uint8Array(14);
    for (let p = 0; p < N_POS; p++) if (!((mask >> p) & 1)) left[rank[p] as number] = 1;
    let n = 0;
    if (!openUsed && openRank && left[13 - openRank]) n++;
    for (let k = wl - 1 - d; k >= 0; k--) if (left[13 - (waste[k] as number)]) n++;
    return n;
  };
  const search = (mask: number, openUsed: boolean, d: number): Best => {
    const key = (mask * 2 + (openUsed ? 1 : 0)) * 32 + d;
    const hit = memo.get(key);
    if (hit) return hit;
    const best: Best = { value: 0, tie: tie(mask, openUsed, d), a: -1, b: -1 };
    if (done || ++nodes > maxNodes || ((nodes & 255) === 0 && Date.now() - t0 > maxMs)) return best;
    // free sources: code → rank
    const src: number[] = [];
    for (let p = 0; p < N_POS; p++) if (!((mask >> p) & 1) && freeIn(mask, p)) src.push(p);
    if (!openUsed && openRank) src.push(OPEN_CODE);
    if (d < wl) src.push(WASTE_CODE);
    const rk = (x: number): number => (x === OPEN_CODE ? openRank : x === WASTE_CODE ? (waste[wl - 1 - d] as number) : (rank[x] as number));
    const take = (x: number, st: { mask: number; openUsed: boolean; d: number; v: number }): void => {
      if (x === OPEN_CODE) st.openUsed = true;
      else if (x === WASTE_CODE) st.d++;
      else st.mask |= 1 << x;
      st.v += x < N_POS ? weight(x) : 1;
    };
    const tryMove = (a: number, b: number): void => {
      const st = { mask, openUsed, d, v: 0 };
      take(a, st);
      if (b >= 0) take(b, st);
      let value: number;
      let t: number;
      if (st.mask === full) {
        value = st.v + CLEAR;
        t = tie(st.mask, st.openUsed, st.d);
        done = true;
      } else {
        const sub = search(st.mask, st.openUsed, st.d);
        value = st.v + sub.value;
        t = sub.tie;
      }
      if (value > best.value || (value === best.value && t > best.tie)) {
        best.value = value;
        best.tie = t;
        best.a = a;
        best.b = b;
      }
    };
    for (let i = 0; i < src.length && !done; i++) {
      const a = src[i] as number;
      const ra = rk(a);
      if (ra === 13) {
        tryMove(a, -1);
        continue;
      }
      for (let j = i + 1; j < src.length && !done; j++) {
        const b = src[j] as number;
        if (ra + rk(b) === 13) tryMove(a, b);
      }
    }
    memo.set(key, best);
    return best;
  };
  const plan: Move[] = [];
  let mask = mask0;
  let openUsed = false;
  let d = 0;
  if (mask0 !== full) {
    let b = search(mask, openUsed, d);
    while (b.a >= 0) {
      const pileOf = (x: number): PileId => (x === OPEN_CODE ? OPEN : x === WASTE_CODE ? WASTE : (POSITIONS[x] as PileId));
      const index = (x: number): number => (x === WASTE_CODE ? wl - 1 - d : 0);
      plan.push({ t: 'move', from: pileOf(b.a), index: index(b.a), to: b.b < 0 ? OUT : pileOf(b.b) });
      for (const x of [b.a, b.b]) {
        if (x < 0) continue;
        if (x === OPEN_CODE) openUsed = true;
        else if (x === WASTE_CODE) d++;
        else mask |= 1 << x;
      }
      if (mask === full) break;
      b = search(mask, openUsed, d);
    }
  }
  lastHintStats.nodes = nodes;
  if (plan.length) return plan;
  if (isOver(s, o)) return null;
  if (piles(s, STOCK).length) return [{ t: 'draw' }];
  return canRecycle(s, o) ? [{ t: 'recycle' }] : null;
}
