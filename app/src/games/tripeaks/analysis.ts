/**
 * TriPeaks move analysis (docs/analyse/schnelle-spiele.md §7, §9): tap, refusal reasons and the
 * blind hint planner. All pure; nothing here reads a face-down card or the stock order.
 */

import { rankOf } from '../../engine/card';
import type { Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { MoveRefusal, TapResult } from '../types';
import type { TriPeaksOptions } from './options';
import { COVERED_BY, COVERS, N_POS, POSITIONS, STOCK, WASTE, adjacent, canPlay, piles, posOf, top } from './rules';

/* ------------------------------------------------------------------ tap / refusal */

/** A playable card → its move to the waste; the stock → draw (null when empty); else null. */
export function tapAction(s: GameState, pile: PileId, _index: number, o: TriPeaksOptions): TapResult {
  if (s.won) return null;
  if (pile === STOCK) return piles(s, STOCK).length ? { t: 'draw' } : null;
  const i = posOf(pile);
  return i >= 0 && canPlay(s, i, o) ? { t: 'move', from: pile, index: 0, to: WASTE } : null;
}

/** Only an empty stock has a reason worth a toast (`stockEmpty`); a plain rank mismatch is null. */
export function whyNot(s: GameState, from: PileId, _index: number, to: PileId | null, _o?: TriPeaksOptions): MoveRefusal | null {
  if (s.won || from !== STOCK || to !== null) return null;
  return piles(s, STOCK).length ? null : { code: 'stockEmpty' };
}

/* ------------------------------------------------------------------ hints */

/** Every single move scores 0, so the session always asks `hintPlan` (§9). */
export function hintScore(_s?: GameState, _m?: Move, _o?: TriPeaksOptions): number {
  return 0;
}

/** Node budget of one planner call. */
export const HINT_NODES = 20_000;
/**
 * Value of a freed (face-down) card. §9 says 2; 5 measured better for the blind hint player over
 * 1000 deals (wrap 45.7 % instead of 41.6 % wins, no wrap 17.2 % instead of 14.7 %); ≥ 5 is flat.
 */
export const REVEAL_WEIGHT = 5;

interface Best {
  value: number;
  tie: number;
  /** Position played first from this node (-1: none). */
  pos: number;
  /** That play reveals a face-down card (the plan ends with it). */
  reveal: boolean;
}

/** Planner statistics of the last `hintPlan` call (tests, measurements). */
export const lastHintStats = { nodes: 0 };

/**
 * The best visible plan (§9): a DFS with memo over plays of face-up free cards only. A play that
 * frees face-down cards scores REVEAL_WEIGHT per freed card and ends its branch (its card is
 * unknown). Value = cards played + 5·reveals + 3·peak tops; ties → more face-up free cards one
 * rank apart from the final waste card, then the lower position. The plan ends after its first
 * revealing play. No play: [draw] when the stock has cards, null when the game is over.
 */
export function hintPlan(s: GameState, o: TriPeaksOptions, maxNodes = HINT_NODES): Move[] | null {
  lastHintStats.nodes = 0;
  if (s.won) return null;
  const w = top(s, WASTE);
  // what the player sees: face-up cards of the positions (face up ⇔ free in a valid state)
  const known: number[] = [];
  let mask0 = 0;
  for (let i = 0; i < N_POS; i++) {
    const c = top(s, POSITIONS[i] as PileId);
    if (c === undefined) mask0 |= 1 << i;
    known.push(c !== undefined && s.faceUp[c] === 1 ? rankOf(c) : 0);
  }
  const memo = new Map<number, Best>();
  let nodes = 0;
  const freeIn = (mask: number, i: number): boolean => (COVERED_BY[i] as readonly number[]).every((j) => (mask >> j) & 1);
  /** Known face-up free cards (not removed) one rank apart from `rank`. */
  const openLinks = (mask: number, rank: number): number => {
    let n = 0;
    for (let i = 0; i < N_POS; i++) if (!((mask >> i) & 1) && known[i] && freeIn(mask, i) && adjacent(known[i] as number, rank, o.wrap)) n++;
    return n;
  };
  const search = (mask: number, rank: number): Best => {
    const key = mask * 16 + rank;
    const hit = memo.get(key);
    if (hit) return hit;
    const best: Best = { value: 0, tie: 0, pos: -1, reveal: false };
    if (++nodes > maxNodes) return best;
    for (let i = 0; i < N_POS; i++) {
      const r = known[i] as number;
      if (!r || (mask >> i) & 1 || !freeIn(mask, i) || !adjacent(r, rank, o.wrap)) continue;
      const next = mask | (1 << i);
      let reveals = 0;
      for (const j of COVERS[i] as readonly number[]) if (!((next >> j) & 1) && !known[j] && freeIn(next, j)) reveals++;
      const peak = i < 3 ? 3 : 0;
      let value: number;
      let tie: number;
      if (reveals) {
        value = 1 + REVEAL_WEIGHT * reveals + peak;
        tie = openLinks(next, r);
      } else {
        const sub = search(next, r);
        value = 1 + peak + sub.value;
        tie = sub.pos < 0 ? openLinks(next, r) : sub.tie;
      }
      if (value > best.value || (value === best.value && tie > best.tie)) {
        best.value = value;
        best.tie = tie;
        best.pos = i;
        best.reveal = reveals > 0;
      }
    }
    memo.set(key, best);
    return best;
  };
  const plan: Move[] = [];
  if (w !== undefined) {
    let mask = mask0;
    let rank: number = rankOf(w);
    let b = search(mask, rank);
    while (b.pos >= 0) {
      plan.push({ t: 'move', from: POSITIONS[b.pos] as PileId, index: 0, to: WASTE });
      if (b.reveal) break;
      mask |= 1 << b.pos;
      rank = known[b.pos] as number;
      b = search(mask, rank);
    }
  }
  lastHintStats.nodes = nodes;
  if (plan.length) return plan;
  if (piles(s, STOCK).length) return [{ t: 'draw' }];
  return null;
}
