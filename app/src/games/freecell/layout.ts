/**
 * FreeCell layout (docs/analyse/freecell.md §11).
 *
 * Portrait (cols 8.49, rows 3.4):
 *   [c0][c1][c2][c3]   [f0♠][f1♥][f2♣][f3♦]     row 0
 *   [t0][t1] … [t7]                            row 1.18, fanned down to the bottom edge
 *
 * Landscape (cols 11.09, rows 4.24): cells stacked on the left edge, 8 columns, foundations
 * stacked on the right edge.
 *
 * With 3 or 2 cells the remaining cell positions stay empty (no slot). Left-hand mode is
 * the generic `mirrorLayout()`.
 */

import { SUIT_NAMES_DE, type Suit } from '../../engine/card';
import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import { FOUNDATIONS, FOUNDATION_SUIT, TABLEAU, cellIds, type FreeCellOptions } from './rules';

export const CARD_ASPECT = 1.4;
/** Horizontal gap between piles, in card widths. */
export const GAP = 0.07;
export const PITCH = 1 + GAP;
/**
 * Not wider in portrait even though there is room: a face-up step beyond the index band would show
 * the top of the centre pips / court panels (card-art.ts CENTRE.top 0.425 cw, look.spec "never peeks").
 */
const PORTRAIT_FAN = { faceUp: 0.28, faceDown: 0.28 };
const LANDSCAPE_FAN = { faceUp: 0.28, faceDown: 0.28 };
/**
 * Landscape (360 px tall): long late-game columns pack down to the rank's cap height plus 4 px
 * (rank still fully visible) and the cards never shrink below 80 % of the grid width.
 */
const LANDSCAPE_FILL = { minUpStep: 0.2, indexPad: 4, minScale: 0.8 };
/** Portrait: top of the columns, in card heights. */
const TAB_ROW = 1.18;
/** Landscape: vertical pitch of the cell / foundation stacks, in card heights. */
const STACK_PITCH = 1.08;
/** Landscape: first column and foundation stack position. */
const LAND_TAB0 = 1.3;
const LAND_FOUND = LAND_TAB0 + 8 * PITCH - GAP + 0.3;

export function freecellLayout(o: FreeCellOptions, orientation: Orientation): LayoutSpec {
  return orientation === 'portrait' ? portrait(o) : landscape(o);
}

function cellSpec(i: number, col: number, row: number): PileSpec {
  return { id: `c${i}`, kind: 'cell', fan: 'none', at: { col, row }, emptyHint: 'cell', label: `Zelle ${i + 1}` };
}

function foundationSpec(i: number, col: number, row: number): PileSpec {
  const suit = FOUNDATION_SUIT[i] as Suit;
  return { id: FOUNDATIONS[i] as string, kind: 'foundation', fan: 'none', at: { col, row }, emptyHint: 'suit', suit, label: `Ablage ${SUIT_NAMES_DE[suit]}` };
}

function tableauSpecs(col0: number, row: number, fanStep: { faceUp: number; faceDown: number }): PileSpec[] {
  return TABLEAU.map((id, i) => ({
    id,
    kind: 'tableau',
    fan: 'down',
    at: { col: col0 + i * PITCH, row },
    fanStep,
    extent: 'fill',
    emptyHint: 'none',
    label: `Spalte ${i + 1}`,
  }));
}

function portrait(o: FreeCellOptions): LayoutSpec {
  return {
    orientation: 'portrait',
    cols: 8 * PITCH - GAP,
    rows: 3.4,
    cardAspect: CARD_ASPECT,
    keepOrder: [FOUNDATIONS],
    piles: [
      ...cellIds(o).map((_, i) => cellSpec(i, i * PITCH, 0)),
      ...FOUNDATIONS.map((_, i) => foundationSpec(i, (4 + i) * PITCH, 0)),
      ...tableauSpecs(0, TAB_ROW, PORTRAIT_FAN),
    ],
  };
}

function landscape(o: FreeCellOptions): LayoutSpec {
  return {
    orientation: 'landscape',
    cols: LAND_FOUND + 1,
    rows: 4 + 3 * (STACK_PITCH - 1),
    cardAspect: CARD_ASPECT,
    fill: LANDSCAPE_FILL,
    keepOrder: [FOUNDATIONS],
    piles: [
      ...cellIds(o).map((_, i) => cellSpec(i, 0, i * STACK_PITCH)),
      ...tableauSpecs(LAND_TAB0, 0, LANDSCAPE_FAN),
      ...FOUNDATIONS.map((_, i) => foundationSpec(i, LAND_FOUND, i * STACK_PITCH)),
    ],
  };
}
