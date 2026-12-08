/** Yukon on the launcher: description, tile art, preview layout (no rules code). */

import { cardId } from '../../engine/card';
import type { GameShelf } from '../types';
import { yukonLayout } from './layout';
import { YUKON_DESCRIPTION, normalizeOptions, variantLabel } from './options';

export { YUKON_DESCRIPTION } from './options';

export const yukonShelf: GameShelf = {
  description: YUKON_DESCRIPTION,
  // The Yukon move in one picture (8 cards, 3.6 × 2.55 card widths at most): a column with a back
  // and an UNORDERED face-up stack (K♣, 4♦, B♥), a target ♠10, and a lifted group in flight onto
  // it: ♥9 with ♣D and ♠3 lying on it, out of order.
  art: [
    { card: cardId(2, 6), up: false, x: 0, y: 0 },
    { card: cardId(3, 13), up: true, x: 0, y: 0.15 },
    { card: cardId(2, 4), up: true, x: 0, y: 0.55 },
    { card: cardId(1, 11), up: true, x: 0, y: 0.95 },
    { card: cardId(0, 10), up: true, x: 1.25, y: 0.05 },
    { card: cardId(1, 9), up: true, x: 1.6, y: 0.4, rot: 5, bare: true },
    { card: cardId(3, 12), up: true, x: 1.6, y: 0.78, rot: 5, bare: true },
    { card: cardId(0, 3), up: true, x: 1.6, y: 1.16, rot: 5 },
  ],
  nCards: 52,
  layout: (raw, orientation) => yukonLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  numbered: { isDefaultVariant: (raw) => normalizeOptions(raw).variant === 'classic' },
};
