/** Klondike on the launcher: description, tile art, preview layout (no rules code). */

import { cardId } from '../../engine/card';
import type { GameShelf } from '../types';
import { klondikeLayout } from './layout';
import { normalizeOptions, variantLabel } from './options';

export const klondikeShelf: GameShelf = {
  description: 'Der Klassiker: Baue vier Ablagen von Ass bis König.',
  // a small table: the stock, a column (two covered cards, then K♠ D♥ B♣ in alternating
  // colours) and an ace on its way to a foundation
  art: [
    { card: cardId(2, 9), up: false, x: 0, y: 0.1, rot: -4 },
    { card: cardId(2, 5), up: false, x: 1.18, y: 0 },
    { card: cardId(0, 4), up: false, x: 1.18, y: 0.15 },
    { card: cardId(0, 13), up: true, x: 1.18, y: 0.3 },
    { card: cardId(1, 12), up: true, x: 1.18, y: 0.7 },
    { card: cardId(3, 11), up: true, x: 1.18, y: 1.1 },
    { card: cardId(1, 1), up: true, x: 2.4, y: 0.16, rot: 6 },
  ],
  nCards: 52,
  layout: (raw, orientation) => klondikeLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
};
