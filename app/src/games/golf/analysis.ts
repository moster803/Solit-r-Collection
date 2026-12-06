/**
 * Golf move analysis (docs/analyse/schnelle-spiele.md §7, §9): tap, refusal reasons and the
 * blind hint planner. All pure; nothing here reads the stock order.
 */

import { rankOf } from '../../engine/card';
import type { Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { MoveRefusal, TapResult } from '../types';
import type { GolfOptions } from './options';
import { STOCK, TABLEAU, WASTE, canPlay, columnOf, fits, piles, top } from './rules';

/* ------------------------------------------------------------------ tap / refusal */

/** The playable top card of a column → its move to the waste; the stock → draw (null when empty); else null. */
export function tapAction(s: GameState, pile: PileId, index: number, o: GolfOptions): TapResult {
  if (s.won) return null;
  if (pile === STOCK) return piles(s, STOCK).length ? { t: 'draw' } : null;
  const c = columnOf(pile);
  if (c < 0 || index !== piles(s, pile).length - 1 || !canPlay(s, c, o)) return null;
  return { t: 'move', from: pile, index, to: WASTE };
}

/**
 * Why a tap (`to` = null) or a drop on the waste is refused (§7.3): a card below a column's top →
 * covered; with kings 'stop' a Queen while a King is on the waste → kingStop; a tap on the empty
 * stock → stockEmpty. A plain rank mismatch → null (shake only).
 */
export function whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: GolfOptions): MoveRefusal | null {
  if (s.won) return null;
  if (from === STOCK) return to === null && !piles(s, STOCK).length ? { code: 'stockEmpty' } : null;
  if (columnOf(from) < 0 || (to !== null && to !== WASTE)) return null;
  const p = piles(s, from);
  if (index < 0 || index >= p.length) return null;
  if (index < p.length - 1) return { code: 'covered' };
  const w = top(s, WASTE);
  if (o.kings === 'stop' && w !== undefined && rankOf(w) === 13 && rankOf(p[index] as number) === 12) return { code: 'kingStop' };
  return null;
}

/* ------------------------------------------------------------------ hints */

/** Every single move scores 0, so the session always asks `hintPlan` (§9). */
export function hintScore(_s?: GameState, _m?: Move, _o?: GolfOptions): number {
  return 0;
}

/** Node budget of one planner call. */
export const HINT_NODES = 20_000;

/** Planner statistics of the last `hintPlan` call (tests, measurements). */
export const lastHintStats = { nodes: 0 };

interface Best {
  value: number;
  col: number;
}

/**
 * The best visible plan (§9): a DFS with memo (column heights, waste top) over the column tops;
 * value = cards played; ties → take from the taller column, then from the one whose next card is
 * one rank apart from more of the other tops. No play: [draw] when the stock has cards, else null
 * (the game is over).
 */
export function hintPlan(s: GameState, o: GolfOptions, maxNodes = HINT_NODES): Move[] | null {
  lastHintStats.nodes = 0;
  if (s.won) return null;
  const w = top(s, WASTE);
  const cols = TABLEAU.map((t) => piles(s, t).map((c) => rankOf(c) as number));
  const wrap = o.kings === 'wrap';
  const near = (a: number, b: number): boolean => {
    const d = Math.abs(a - b);
    return d === 1 || (wrap && d === 12);
  };
  const memo = new Map<number, Best>();
  let nodes = 0;
  const h = cols.map((c) => c.length);
  const total = (): number => h.reduce((a, x) => a + x, 0);
  const key = (rank: number): number => {
    let k = 0;
    for (const x of h) k = k * 6 + x;
    return k * 14 + rank;
  };
  const search = (rank: number): Best => {
    const k = key(rank);
    const hit = memo.get(k);
    if (hit) return hit;
    const best: Best = { value: 0, col: -1 };
    if (++nodes > maxNodes) return best;
    const left = total();
    const cand: { c: number; height: number; links: number }[] = [];
    for (let c = 0; c < 7; c++) {
      const n = h[c] as number;
      if (!n) continue;
      const r = (cols[c] as number[])[n - 1] as number;
      if (!fits(r, rank, o.kings)) continue;
      let links = 0;
      if (n > 1) {
        const next = (cols[c] as number[])[n - 2] as number;
        for (let d = 0; d < 7; d++) if (d !== c && h[d] && near(next, (cols[d] as number[])[(h[d] as number) - 1] as number)) links++;
      }
      cand.push({ c, height: n, links });
    }
    cand.sort((a, b) => b.height - a.height || b.links - a.links || a.c - b.c);
    for (const { c } of cand) {
      const n = h[c] as number;
      const r = (cols[c] as number[])[n - 1] as number;
      h[c] = n - 1;
      const v = 1 + search(r).value;
      h[c] = n;
      if (v > best.value) {
        best.value = v;
        best.col = c;
        if (v === left) break; // clears the board: nothing beats it
      }
    }
    memo.set(k, best);
    return best;
  };
  const plan: Move[] = [];
  if (w !== undefined) {
    let rank: number = rankOf(w);
    let b = search(rank);
    while (b.col >= 0) {
      const c = b.col;
      const n = h[c] as number;
      plan.push({ t: 'move', from: TABLEAU[c] as string, index: n - 1, to: WASTE });
      rank = (cols[c] as number[])[n - 1] as number;
      h[c] = n - 1;
      b = search(rank);
    }
  }
  lastHintStats.nodes = nodes;
  if (plan.length) return plan;
  return piles(s, STOCK).length ? [{ t: 'draw' }] : null;
}
