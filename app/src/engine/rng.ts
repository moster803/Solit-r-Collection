/**
 * Seeded randomness and deal numbers.
 *
 * `mulberry32` and `shuffleV1` are BIT-IDENTICAL to the legacy `klondike/index.html`
 * (`rng()` and the Fisher–Yates loop in `deal()`). Golden tests in
 * `tests/unit/golden-deal.test.ts` guard this: if it ever changes, old seeds deal
 * different games ("Partie neu starten" on a migrated game would break) and every
 * shipped list of winnable seeds becomes invalid. Never edit these two functions; add
 * `shuffleV2` + bump the game's `dealVersion` instead.
 */

import type { CardId } from './card';

export type Rng = () => number;

/** Largest deal number. Seeds are non-negative int32 values. */
export const MAX_SEED = 0x7fffffff;

/**
 * mulberry32 PRNG. Returns floats in [0, 1).
 * Legacy source (verbatim):
 * `a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296`
 */
export function mulberry32(seed: number): Rng {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Legacy Fisher–Yates (in place, from the end): `for i=n-1..1: j=floor(r()*(i+1)); swap(i,j)`.
 * Returns the same array for convenience.
 */
export function shuffleV1<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i] as T;
    items[i] = items[j] as T;
    items[j] = tmp;
  }
  return items;
}

/** Shuffled deck for a seed (deal version 1). */
export function shuffledDeckV1(seed: number, cards: CardId[]): CardId[] {
  return shuffleV1(cards, mulberry32(seed));
}

/** A fresh random seed in the legacy range 0 … 2147483646. */
export function randomSeed(random: () => number = Math.random): number {
  return Math.floor(random() * MAX_SEED);
}

/** True if `n` is a valid seed / deal number. */
export function isValidSeed(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_SEED;
}

/**
 * Human-readable deal number ("Spiel Nr."), German digit grouping with dots:
 * 1234567 → "1.234.567". Use `{ group: false }` for the plain digits.
 */
export function formatDealNumber(seed: number, opts: { group?: boolean } = {}): string {
  const digits = String(Math.trunc(Math.abs(seed)));
  if (opts.group === false) return digits;
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Parses what a user typed or pasted as a deal number. Accepts an optional "Spiel",
 * "Nr."/"Nummer"/"#" prefix and digit grouping in threes with dots, commas, spaces (incl.
 * no-break and narrow no-break spaces), straight or typographic apostrophes or
 * underscores ("1.234.567", "1’234"). Anything else ("12,5", "1.5e3") and numbers out of
 * range give null.
 */
export function parseDealNumber(text: string): number | null {
  const t = text
    .trim()
    .replace(/^(?:spiel[\s:-]*)?(?:nr\.?|nummer|#)?[\s:]*/i, '')
    .trim();
  const sep = "[\\s.,'_   ’ʼ]";
  if (!new RegExp(`^(?:\\d{1,10}|\\d{1,3}(?:${sep}\\d{3})+)$`).test(t)) return null;
  const n = Number(t.replace(/\D/g, ''));
  return isValidSeed(n) ? n : null;
}
