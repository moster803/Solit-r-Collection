/** Golf on the launcher: description, tile art, preview layout (no rules code). */

import type { GameShelf, ShelfCard } from '../types';
import { golfLayout } from './layout';
import { normalizeOptions, variantLabel } from './options';

export const GOLF_DESCRIPTION = 'Sieben offene Spalten: Lege Karten eins höher oder niedriger ab – je weniger übrig bleiben, desto besser.';

/** A card whose centre art is covered in the tile (`ShelfCard.bare`). */
const bare = (c: ShelfCard): ShelfCard => ({ ...c, bare: true });

export const golfShelf: GameShelf = {
  description: GOLF_DESCRIPTION,
  nCards: 52,
  layout: (raw, orientation) => golfLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  numbered: { isDefaultVariant: (raw) => normalizeOptions(raw).kings === 'wrap' },
  progressUnit: 'cleared',
  tableauCards: 35,
  result: 'left',
  art: [
    // two short fanned columns (♣4 ♦9 ♥6 / ♠B ♣7), the buried cards bare (≤ 6 art cards per tile)
    bare({ card: 42, up: true, x: 0, y: 0 }),
    bare({ card: 34, up: true, x: 0, y: 0.32 }),
    { card: 18, up: true, x: 0, y: 0.64 },
    bare({ card: 10, up: true, x: 1.1, y: 0.32 }),
    { card: 45, up: true, x: 1.1, y: 0.64 },
    // the waste: ♦5
    { card: 30, up: true, x: 2.3, y: 0.9, rot: 5 },
  ],
};
