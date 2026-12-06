/** Spider on the launcher: description, tile art, preview layout and faces (no rules code). */

import type { GameShelf } from '../types';
import { spiderLayout } from './layout';
import { faces, normalizeOptions, variantLabel } from './options';

export const SPIDER_DESCRIPTION = 'Baue Folgen von König bis Ass in einer Farbe – mit 1, 2 oder 4 Farben.';

export const spiderShelf: GameShelf = {
  description: SPIDER_DESCRIPTION,
  nCards: 104,
  layout: (raw, orientation) => spiderLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  faces: (raw) => faces(normalizeOptions(raw)),
  progressUnit: 'run',
  previewCrop: true,
  numbered: { isDefaultVariant: (raw) => normalizeOptions(raw).suits === 1 },
  art: [
    // the stock: two backs
    { card: 40, up: false, x: 0, y: 0.12, rot: -3 },
    { card: 41, up: false, x: 0.14, y: 0.06, rot: -1 },
    // a column: two backs, then a natural run ♠K ♠D ♠B ♠10
    { card: 42, up: false, x: 1.3, y: 0 },
    { card: 43, up: false, x: 1.3, y: 0.14 },
    { card: 12, up: true, x: 1.3, y: 0.28 },
    { card: 11, up: true, x: 1.3, y: 0.66 },
    { card: 10, up: true, x: 1.3, y: 1.04 },
    { card: 9, up: true, x: 1.3, y: 1.42 },
    // a finished run, shown by its King
    { card: 25, up: true, x: 2.5, y: 0.16, rot: 6 },
  ],
};
