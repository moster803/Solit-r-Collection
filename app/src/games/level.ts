/**
 * "Schwierigkeit": the level of a game's options. It chooses which deals "Neues Spiel" gives and
 * never changes a rule. Absent = "Zufällig" (any deal, as always).
 *
 * Every game's options extend `LevelOption` and its `normalizeOptions` spreads `levelOption(raw)`.
 * The level is no part of `variantKey`/`variantLabel` (same statistics) and is left out when it is
 * not set, so settings and saves of everybody else look as they always did; an older build drops it.
 * The deals themselves are in games/level-lists.ts (lazy); this file is part of the start bundle.
 */

export type DealLevel = 'easy' | 'medium' | 'hard';

/** From easy to hard. */
export const DEAL_LEVELS: readonly DealLevel[] = ['easy', 'medium', 'hard'];

export interface LevelOption {
  level?: DealLevel;
}

/** The level field of a game's normalized options: `{}` for "Zufällig" and for anything unknown. */
export function levelOption(raw: unknown): LevelOption {
  const level = DEAL_LEVELS.find((l) => l === (raw as LevelOption | null | undefined)?.level);
  return level ? { level } : {};
}

/** The level these options ask for, or null ("Zufällig"). Whether there are deals for it says `dealPool`. */
export const wantedLevel = (opts: object): DealLevel | null => levelOption(opts).level ?? null;
