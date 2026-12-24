/**
 * FreeCell options: defaults, validation, variant key / label and the option spec. Kept
 * apart from index.ts so the launcher (games/freecell/shelf.ts) can use them without the rules.
 */

import { levelOption } from '../level';
import type { OptionSpec } from '../types';
import type { FreeCellOptions } from './rules';

export const DEFAULT_OPTIONS: FreeCellOptions = { cells: 4 };

export function normalizeOptions(raw: unknown): FreeCellOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return { cells: r.cells === 2 || r.cells === 3 || r.cells === 4 ? r.cells : DEFAULT_OPTIONS.cells, ...levelOption(r) };
}

/** Stats bucket: 'cells4', 'cells3', 'cells2'. */
export const variantKey = (o: FreeCellOptions): string => `cells${o.cells}`;

/** "4 Zellen", "3 Zellen", "2 Zellen". */
export const variantLabel = (o: FreeCellOptions): string => `${o.cells} Zellen`;

export const OPTIONS: OptionSpec[] = [
  {
    key: 'cells',
    label: 'Freie Zellen',
    choices: [
      { value: 4, label: '4 (klassisch)' },
      { value: 3, label: '3' },
      { value: 2, label: '2' },
    ],
    note: 'Weniger Zellen sind schwerer. Auch mit Zufällig ist bei 4 Zellen jedes neue Spiel lösbar, bei 3 Zellen fast jedes, bei 2 Zellen etwa 4 von 5.',
  },
];
