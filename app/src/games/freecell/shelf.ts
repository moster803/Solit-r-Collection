/** FreeCell on the launcher: description, tile art, preview layout (no rules code). */

import { cardId } from '../../engine/card';
import type { GameShelf } from '../types';
import { freecellLayout } from './layout';
import { DEFAULT_OPTIONS, normalizeOptions, variantKey, variantLabel } from './options';

export const freecellShelf: GameShelf = {
  description: 'Alle Karten offen, vier freie Zellen: Fast jede Partie ist lösbar.',
  // an open column in alternating colours, a card resting in a free cell, an empty cell,
  // an ace going home
  art: [
    { card: cardId(0, 5), up: true, x: 0, y: 0.05 }, // ♠5 in a free cell
    { card: cardId(3, 13), up: true, x: 1.18, y: 0 }, // ♣K
    { card: cardId(1, 12), up: true, x: 1.18, y: 0.35 }, // ♥D
    { card: cardId(0, 11), up: true, x: 1.18, y: 0.7 }, // ♠B
    { card: cardId(2, 10), up: true, x: 1.18, y: 1.05 }, // ♦10
    { card: cardId(1, 1), up: true, x: 2.4, y: 0.16, rot: 6 }, // ♥A on its way home
  ],
  artSlots: [{ x: 0, y: 1.5, kind: 'cell' }], // an empty free cell below the occupied one (a small gap, like the board's cells)
  nCards: 52,
  layout: (raw, orientation) => freecellLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  numbered: { isDefaultVariant: (raw) => variantKey(normalizeOptions(raw)) === variantKey(DEFAULT_OPTIONS) },
};
