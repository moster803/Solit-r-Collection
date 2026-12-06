/**
 * Golf layout (docs/analyse/schnelle-spiele.md §10.3).
 *
 * Portrait (cols 7.72, rows 3.89):
 *   [t0][t1][t2][t3][t4][t5][t6]       row 0, five cards fanned down (step 0.36, extent 2.44)
 *        Kette [waste][stock ▸▸▸]       row 2.89 (waste under the middle column)
 *
 * Landscape (cols 9.12, rows 2.66): the seven columns, the waste and the stock in a column on the
 * right, the chain pill under the stock. `slack` (portrait) moves the waste and the stock towards
 * the thumb on tall boards. Left hand = the generic mirror.
 */

import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import type { GolfOptions } from './options';
import { STOCK, TABLEAU, WASTE } from './rules';

export const CARD_ASPECT = 1.4;
/** Column pitch (card + 0.12 gap), in card widths. */
export const PITCH = 1.12;
/** Face-up step of the columns (keeps the index readable incl. Großdruck) and their fixed extent. */
export const COLUMN_STEP = 0.36;
export const COLUMN_EXTENT = 2.44;
/** Landscape board height: the columns (2.44) plus room for the chain pill under the stock. */
export const LANDSCAPE_ROWS = 2.66;

function columnSpec(c: number): PileSpec {
  return {
    id: TABLEAU[c] as string,
    kind: 'tableau',
    fan: 'down',
    at: { col: c * PITCH, row: 0 },
    fanStep: { faceUp: COLUMN_STEP, faceDown: COLUMN_STEP },
    extent: COLUMN_EXTENT,
    emptyHint: 'none',
    label: `Spalte ${c + 1}`,
    // nothing ever goes back onto a column: an emptied one is no target, so it leaves no outline (review P10)
    noSlot: true,
  };
}

const wasteSpec = (col: number, row: number): PileSpec =>
  ({ id: WASTE, kind: 'waste', fan: 'none', at: { col, row }, emptyHint: 'none', label: 'Abwurfstapel', land: 'chain' });

export function golfLayout(_o: GolfOptions, orientation: Orientation): LayoutSpec {
  const columns = TABLEAU.map((_, c) => columnSpec(c));
  if (orientation === 'portrait') {
    return {
      orientation,
      cols: 6 * PITCH + 1,
      rows: 3.89,
      cardAspect: CARD_ASPECT,
      piles: [
        ...columns,
        {
          id: STOCK,
          kind: 'stock',
          fan: 'right',
          at: { col: 4.72, row: 2.89 },
          fanStep: { faceUp: 0.12, faceDown: 0.12 },
          extent: 2.9,
          fanGroup: 1,
          countBadge: true,
          emptyHint: 'none',
          label: 'Stapel',
        },
        wasteSpec(3 * PITCH, 2.89),
      ],
      slack: { bottom: [STOCK, WASTE], share: 0.5, maxGap: 2 },
      chainAt: { col: 2.1, row: 3.39 },
    };
  }
  // the pill sits under the stock with a clear gap (review D2: at row 2.32 it covered the stock's
  // lower edge and its count); the extra height is free, landscape boards are width-bound
  return {
    orientation,
    cols: 9.12,
    rows: LANDSCAPE_ROWS,
    cardAspect: CARD_ASPECT,
    piles: [
      ...columns,
      { id: STOCK, kind: 'stock', fan: 'none', at: { col: 8.12, row: 1.08 }, fanGroup: 1, countBadge: true, emptyHint: 'none', label: 'Stapel' },
      wasteSpec(8.12, 0),
    ],
    chainAt: { col: 8.62, row: 2.46 },
  };
}
