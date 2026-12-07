/**
 * Yukon deals (deal version 1, docs/analyse/yukon-erfolge.md §3): the engine's seeded shuffle of
 * one deck, popped like Klondike's tableau (row i fills columns i…6, the first card of each row
 * face up), then the remaining 24 cards, four rows of six, face up onto columns 2…7. So the first
 * 28 cards equal Klondike's deal of the same number. The options do not change the deal.
 */

import { newDeck, type CardId } from '../../engine/card';
import { shuffledDeckV1 } from '../../engine/rng';
import { createState, type GameState } from '../../engine/state';
import type { YukonOptions } from './options';
import { HOLD, N_CARDS, PILE_IDS, TABLEAU } from './rules';

/** Deal numbers offered in the UI (unfiltered: no solvability check). */
export const DEAL_MIN = 1;
export const DEAL_MAX = 1_000_000;

export function deal(seed: number, _o?: YukonOptions): GameState {
  const d = shuffledDeckV1(seed, newDeck(1));
  const s = createState(N_CARDS, PILE_IDS);
  for (let i = 0; i < 7; i++) {
    for (let j = i; j < 7; j++) {
      const c = d.pop() as CardId;
      (s.piles[TABLEAU[j] as string] as CardId[]).push(c);
      if (j === i) s.faceUp[c] = 1;
    }
  }
  for (let r = 0; r < 4; r++) {
    for (let j = 1; j < 7; j++) {
      const c = d.pop() as CardId;
      (s.piles[TABLEAU[j] as string] as CardId[]).push(c);
      s.faceUp[c] = 1;
    }
  }
  s.counters[HOLD] = 0;
  return s;
}

/** Deal number for "Neues Spiel": uniform in 1…1 000 000. */
export function randomDeal(_o: YukonOptions, random: () => number): number {
  const n = DEAL_MIN + Math.floor(random() * (DEAL_MAX - DEAL_MIN + 1));
  return Number.isFinite(n) ? Math.max(DEAL_MIN, Math.min(DEAL_MAX, n)) : DEAL_MIN;
}
