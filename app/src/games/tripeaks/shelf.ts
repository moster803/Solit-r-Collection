/** TriPeaks on the launcher: description, tile art, preview layout (no rules code). */

import type { GameShelf, ShelfCard } from '../types';
import { tripeaksLayout } from './layout';
import { normalizeOptions, variantLabel } from './options';

export const TRIPEAKS_DESCRIPTION = 'Räume drei Gipfel ab: Karten eins höher oder niedriger, in langen Ketten.';

/** A card whose centre art is covered in the tile (`ShelfCard.bare`). */
const bare = (c: ShelfCard): ShelfCard => ({ ...c, bare: true });

export const tripeaksShelf: GameShelf = {
  description: TRIPEAKS_DESCRIPTION,
  nCards: 52,
  layout: (raw, orientation) => tripeaksLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  numbered: { isDefaultVariant: (raw) => normalizeOptions(raw).wrap },
  progressUnit: 'cleared',
  tableauCards: 28,
  result: 'points',
  art: [
    // three peak tops, face down
    { card: 30, up: false, x: 0, y: 0.1, rot: -4 },
    { card: 31, up: false, x: 1.05, y: 0, rot: 0 },
    { card: 32, up: false, x: 2.1, y: 0.1, rot: 4 },
    // two open base cards ♥7 ♣8, partly under the waste card
    bare({ card: 19, up: true, x: 0.5, y: 0.75 }),
    bare({ card: 46, up: true, x: 1.6, y: 0.75 }),
    // the waste: ♠9
    { card: 8, up: true, x: 1.05, y: 1.45 },
  ],
};
