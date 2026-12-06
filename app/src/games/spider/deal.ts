/**
 * Spider deals (deal version 1, docs/analyse/spider.md §3): the engine's seeded shuffle of two
 * decks. The deal does not depend on the options: the 1-, 2- and 4-suit games of one number
 * have the same card ids in the same places and differ only in their faces.
 */

import { newDeck, type CardId } from '../../engine/card';
import { shuffledDeckV1 } from '../../engine/rng';
import { createState, type GameState } from '../../engine/state';
import type { SpiderOptions } from './options';
import { N_CARDS, STOCK, TABLEAU, pileIds } from './rules';

/** Deal numbers offered in the UI. */
export const DEAL_MIN = 1;
export const DEAL_MAX = 1_000_000;
/** Cards dealt to the columns (t0…t3 get 6, t4…t9 get 5). */
export const TABLEAU_CARDS = 54;

/**
 * d = shuffledDeckV1(seed, newDeck(2)); d[i] → t(i mod 10) for i < 54, the top card of each
 * column face up; stock = d[54…103] face down (the last element is the top, dealt to t0 first).
 */
export function deal(seed: number, o?: SpiderOptions): GameState {
  const s = createState(N_CARDS, pileIds(o));
  const d = shuffledDeckV1(seed, newDeck(2));
  for (let i = 0; i < TABLEAU_CARDS; i++) (s.piles[TABLEAU[i % 10] as string] as CardId[]).push(d[i] as CardId);
  for (const t of TABLEAU) {
    const p = s.piles[t] as CardId[];
    s.faceUp[p[p.length - 1] as CardId] = 1;
  }
  s.piles[STOCK] = d.slice(TABLEAU_CARDS);
  return s;
}

/** Deal number for "Neues Spiel": uniform in 1…1 000 000 (not filtered for solvability). */
export function randomDeal(_o: SpiderOptions, random: () => number): number {
  const n = DEAL_MIN + Math.floor(random() * (DEAL_MAX - DEAL_MIN + 1));
  return Number.isFinite(n) ? Math.max(DEAL_MIN, Math.min(DEAL_MAX, n)) : DEAL_MIN;
}
