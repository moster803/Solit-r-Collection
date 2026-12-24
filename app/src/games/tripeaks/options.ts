/**
 * TriPeaks options (docs/analyse/schnelle-spiele.md §3.2): "Rundlauf" (an Ace on a King and a
 * King on an Ace) on or off. Kept apart from the rules so the launcher (shelf.ts) can use them
 * without loading the game.
 */

import { levelOption, type LevelOption } from '../level';
import type { OptionSpec } from '../types';

export interface TriPeaksOptions extends LevelOption {
  /** K↔A count as one rank apart. */
  wrap: boolean;
}

export const DEFAULT_OPTIONS: TriPeaksOptions = { wrap: true };

export function normalizeOptions(raw: unknown): TriPeaksOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const w = r.wrap === 'true' ? true : r.wrap === 'false' ? false : r.wrap;
  return { wrap: typeof w === 'boolean' ? w : DEFAULT_OPTIONS.wrap, ...levelOption(r) };
}

/** Stats bucket: 'wrap' / 'nowrap'. */
export const variantKey = (o: TriPeaksOptions): string => (o.wrap ? 'wrap' : 'nowrap');

/** "Rundlauf" / "Ohne Rundlauf". */
export const variantLabel = (o: TriPeaksOptions): string => (o.wrap ? 'Rundlauf' : 'Ohne Rundlauf');

export const OPTIONS: OptionSpec[] = [
  {
    key: 'wrap',
    label: 'König und Ass',
    choices: [
      { value: true, label: 'Rundlauf (Ass auf König, König auf Ass)' },
      { value: false, label: 'Kein Rundlauf' },
    ],
    note: 'Mit Rundlauf passt ein Ass auf einen König und ein König auf ein Ass.',
  },
];
