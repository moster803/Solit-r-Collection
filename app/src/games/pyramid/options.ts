/**
 * Pyramide options (docs/analyse/schnelle-spiele.md §5.2): passes through the stock, 1 / 3 /
 * unlimited (0). Kept apart from the rules so the launcher (shelf.ts) can use them without
 * loading the game.
 */

import { levelOption, type LevelOption } from '../level';
import type { OptionSpec } from '../types';

export type Passes = 1 | 3 | 0;

export interface PyramidOptions extends LevelOption {
  /** Passes through the stock; 0 = unlimited. */
  passes: Passes;
}

export const DEFAULT_OPTIONS: PyramidOptions = { passes: 3 };

const PASSES: readonly Passes[] = [1, 3, 0];

export function normalizeOptions(raw: unknown): PyramidOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const n = typeof r.passes === 'string' && /^[013]$/.test(r.passes) ? Number(r.passes) : r.passes;
  return { passes: PASSES.find((p) => p === n) ?? DEFAULT_OPTIONS.passes, ...levelOption(r) };
}

/** Stats bucket: 'p1' / 'p3' / 'pu'. */
export const variantKey = (o: PyramidOptions): string => (o.passes === 0 ? 'pu' : `p${o.passes}`);

/** "1 Durchgang" / "3 Durchgänge" / "Unbegrenzt". */
export const variantLabel = (o: PyramidOptions): string => (o.passes === 0 ? 'Unbegrenzt' : o.passes === 1 ? '1 Durchgang' : `${o.passes} Durchgänge`);

export const OPTIONS: OptionSpec[] = [
  {
    key: 'passes',
    label: 'Durchgänge durch den Stapel',
    choices: [
      { value: 1, label: '1' },
      { value: 3, label: '3' },
      { value: 0, label: 'Unbegrenzt' },
    ],
    note: 'Nach dem letzten Durchgang lässt sich der Stapel nicht mehr umdrehen.',
  },
];
