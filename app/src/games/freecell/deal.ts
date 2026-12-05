/**
 * FreeCell deals (deal version 1): the classic, publicly documented linear congruential
 * "game number" scheme (docs/analyse/freecell.md §3), so "Spiel Nr. 11982" is the same deal
 * players know from elsewhere.
 */

import { cardId, type CardId, type Rank, type Suit } from '../../engine/card';
import { createState, type GameState } from '../../engine/state';
import { TABLEAU, pileIds, type FreeCellOptions } from './rules';

/** Deal numbers offered in the UI. */
export const DEAL_MIN = 1;
export const DEAL_MAX = 1_000_000;

/** The deals in 1…1 000 000 that cannot be won with 4 free cells (each proved by search). */
export const UNSOLVABLE_4: readonly number[] = [11982, 146692, 186216, 455889, 495505, 512118, 517776, 781948];

/**
 * The 8 columns of game number `seed`, bottom (deepest) card first.
 *
 *   state = (state · 214013 + 2531011) mod 2^32;  rand = (state >> 16) & 0x7fff
 *   deck = [51 … 0] in "ms index" m (rank = ⌊m/4⌋ + 1, msSuit = m mod 4: ♣ ♦ ♥ ♠)
 *   for i = 0…51: j = 51 − (rand mod (52 − i)); swap(deck[i], deck[j])
 *   card i → column i mod 8; engine suit = 3 − msSuit
 *
 * Total and deterministic for any integer seed (taken mod 2^32).
 */
export function msDeal(seed: number): CardId[][] {
  let state = seed >>> 0;
  const rand = (): number => {
    state = (Math.imul(state, 214013) + 2531011) >>> 0;
    return (state >>> 16) & 0x7fff;
  };
  const deck: number[] = [];
  for (let m = 51; m >= 0; m--) deck.push(m);
  for (let i = 0; i < 52; i++) {
    const j = 51 - (rand() % (52 - i));
    const t = deck[i] as number;
    deck[i] = deck[j] as number;
    deck[j] = t;
  }
  const cols: CardId[][] = [[], [], [], [], [], [], [], []];
  deck.forEach((m, i) => (cols[i % 8] as CardId[]).push(cardId((3 - (m & 3)) as Suit, ((m >> 2) + 1) as Rank)));
  return cols;
}

/** Fresh state for game number `seed`: 8 columns (4 × 7, 4 × 6), all face up, no counters. */
export function deal(seed: number, o: FreeCellOptions): GameState {
  const s = createState(52, pileIds(o));
  msDeal(seed).forEach((col, i) => (s.piles[TABLEAU[i] as string] = col));
  s.faceUp.fill(1);
  return s;
}

/**
 * Game number for "Neues Spiel": uniform in 1…1 000 000. With 4 cells the 8 unsolvable
 * deals are skipped (they stay playable via "Spiel wählen").
 */
export function randomDeal(o: FreeCellOptions, random: () => number): number {
  const draw = (): number => {
    const n = DEAL_MIN + Math.floor(random() * (DEAL_MAX - DEAL_MIN + 1));
    return Number.isFinite(n) ? Math.max(DEAL_MIN, Math.min(DEAL_MAX, n)) : DEAL_MIN; // guards a broken source
  };
  let n = draw();
  for (let guard = 0; o.cells === 4 && UNSOLVABLE_4.includes(n); guard++) {
    // A broken random source could keep hitting the list: step off it deterministically.
    n = guard < 64 ? draw() : n + 1;
  }
  return n;
}
