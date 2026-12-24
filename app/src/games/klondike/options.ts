/**
 * Klondike options: defaults, validation and the variant key / label. Kept apart from
 * index.ts so the launcher (games/klondike/shelf.ts) can use them without the rules.
 */

import { levelOption } from '../level';
import type { KlondikeOptions } from './rules';

export const DEFAULT_OPTIONS: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };

export function normalizeOptions(raw: unknown): KlondikeOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    draw: r.draw === 3 ? 3 : r.draw === 1 ? 1 : DEFAULT_OPTIONS.draw,
    passes: r.passes === 1 || r.passes === 3 || r.passes === 'unlimited' ? r.passes : DEFAULT_OPTIONS.passes,
    scoring: r.scoring === 'standard' || r.scoring === 'cash' || r.scoring === 'none' ? r.scoring : DEFAULT_OPTIONS.scoring,
    ...(r.solvable === true ? { solvable: true as const } : {}),
    ...levelOption(r),
  };
}

/** Stats bucket: 'draw1', 'draw3', 'draw1-p3' … */
export const variantKey = (o: KlondikeOptions): string => `draw${o.draw}` + (o.passes === 'unlimited' ? '' : `-p${o.passes}`);

/** "1 Karte", "3 Karten · 1 Durchgang" … */
export const variantLabel = (o: KlondikeOptions): string =>
  (o.draw === 3 ? '3 Karten' : '1 Karte') + (o.passes === 'unlimited' ? '' : o.passes === 1 ? ' · 1 Durchgang' : ` · ${o.passes} Durchgänge`);
