/** Pyramide on the launcher: description, tile art, preview layout (no rules code). */

import type { GameShelf, ShelfCard } from '../types';
import { pyramidLayout } from './layout';
import { normalizeOptions, variantLabel } from './options';

export const PYRAMID_DESCRIPTION = 'Nimm Paare weg, die zusammen 13 ergeben, bis die Pyramide abgetragen ist.';

/** A card whose centre art is covered in the tile (`ShelfCard.bare`). */
const bare = (c: ShelfCard): ShelfCard => ({ ...c, bare: true });

export const pyramidShelf: GameShelf = {
  description: PYRAMID_DESCRIPTION,
  nCards: 52,
  layout: (raw, orientation) => pyramidLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  numbered: { isDefaultVariant: (raw) => normalizeOptions(raw).passes === 3 },
  progressUnit: 'cleared',
  tableauCards: 28,
  result: 'points',
  art: [
    // a three-row pyramid (pitch 1.05, row step 0.5): ♣K / ♥5 ♠8 / ♦6 ♣7 ♥A — the covered three bare
    bare({ card: 51, up: true, x: 1.05, y: 0 }),
    bare({ card: 17, up: true, x: 0.525, y: 0.5 }),
    bare({ card: 7, up: true, x: 1.575, y: 0.5 }),
    { card: 31, up: true, x: 0, y: 1 },
    { card: 45, up: true, x: 1.05, y: 1 },
    { card: 13, up: true, x: 2.1, y: 1 },
  ],
};
