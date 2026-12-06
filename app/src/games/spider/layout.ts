/**
 * Spider layout (docs/analyse/spider.md §11).
 *
 * Portrait (cols 10.54, rows 4):
 *   [f0][f1][f2][f3][f4][f5][f6][f7]   [stock ▸▸▸▸]     row 0
 *   [t0][t1][t2][t3][t4][t5][t6][t7][t8][t9]         row 1.15, filled down to the bottom edge
 *
 * Landscape (cols 14.2, rows 4.24): the stock as a vertical group fan on the left edge, the ten
 * columns in the middle, the foundations in a 2 × 4 block on the right.
 *
 * The stock shows one back per remaining deal (`fanGroup` 10) and their number (`countBadge`); below a 48 px grid card width the
 * board uses the big index. Left-hand mode is the generic `mirrorLayout()`; the foundations keep
 * their reading order (`keepOrder`).
 */

import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import type { SpiderOptions } from './options';
import { FOUNDATIONS, ROW, STOCK, TABLEAU } from './rules';

export const CARD_ASPECT = 1.4;
/** Horizontal gap between piles, in card widths. */
export const GAP = 0.06;
export const PITCH = 1 + GAP;
/** Below this grid card width (px) the board uses the big index (§11). */
export const BIG_INDEX_BELOW = 48;

/**
 * Face-up step 0.28·ch (design.md §2). Not larger on portrait phones (review UX polish 2): at
 * 0.42 the court picture's panel and the centre pip peek out 2.7–3.5 px under the next card at
 * 320–412 px (design.md §2: centre art on top cards only; look.spec centreClearance), and the
 * largest step that keeps them covered (≈ 0.33) gains only about 1 px over today's step.
 */
const COLUMN_FAN = { faceUp: 0.28, faceDown: 0.12 };
/** Portrait: top of the columns, in card heights. */
const TAB_ROW = 1.15;
/** Landscape: first column, first foundation column, vertical foundation pitch. */
const LAND_TAB0 = 1.3;
const LAND_FOUND = 12.14;
const STACK_PITCH = 1.08;
const LANDSCAPE_FILL = { minUpStep: 0.2, indexPad: 4, minScale: 0.8 };
/**
 * Portrait phones (29–38 px cards, big index): 3 px besides the rank's cap height. With 4 px the
 * face-up step reached the top of the court pictures' panel (< 1 px clearance at 320–360 px,
 * look.spec centreClearance); the rank still ends above the next card.
 */
const PORTRAIT_FILL = { indexPad: 3 };

export function spiderLayout(_o: SpiderOptions, orientation: Orientation): LayoutSpec {
  return orientation === 'portrait' ? portrait() : landscape();
}

function foundationSpec(i: number, col: number, row: number): PileSpec {
  return { id: FOUNDATIONS[i] as string, kind: 'foundation', fan: 'none', at: { col, row }, emptyHint: 'none', label: `Ablage ${i + 1}` };
}

function tableauSpec(i: number, col: number, row: number): PileSpec {
  return {
    id: TABLEAU[i] as string,
    kind: 'tableau',
    fan: 'down',
    at: { col, row },
    fanStep: COLUMN_FAN,
    extent: 'fill',
    emptyHint: 'none',
    label: `Spalte ${i + 1}`,
  };
}

function stockSpec(fan: 'left' | 'down', col: number, step: number, extent: number): PileSpec {
  return { id: STOCK, kind: 'stock', fan, at: { col, row: 0 }, fanStep: { faceUp: step, faceDown: step }, extent, fanGroup: ROW, countBadge: true, emptyHint: 'none', label: 'Stapel' };
}

function portrait(): LayoutSpec {
  return {
    orientation: 'portrait',
    cols: 10 * PITCH - GAP,
    rows: 4,
    cardAspect: CARD_ASPECT,
    keepOrder: [FOUNDATIONS],
    fill: PORTRAIT_FILL,
    bigIndex: { below: BIG_INDEX_BELOW },
    piles: [
      ...FOUNDATIONS.map((_, i) => foundationSpec(i, i * PITCH, 0)),
      stockSpec('left', 9 * PITCH, 0.2, 1.8),
      ...TABLEAU.map((_, i) => tableauSpec(i, i * PITCH, TAB_ROW)),
    ],
  };
}

function landscape(): LayoutSpec {
  return {
    orientation: 'landscape',
    cols: LAND_FOUND + PITCH + 1,
    rows: 3 * STACK_PITCH + 1,
    cardAspect: CARD_ASPECT,
    keepOrder: [FOUNDATIONS],
    fill: LANDSCAPE_FILL,
    bigIndex: { below: BIG_INDEX_BELOW },
    piles: [
      stockSpec('down', 0, 0.14, 1.56),
      ...TABLEAU.map((_, i) => tableauSpec(i, LAND_TAB0 + i * PITCH, 0)),
      ...FOUNDATIONS.map((_, i) => foundationSpec(i, LAND_FOUND + (i % 2) * PITCH, Math.floor(i / 2) * STACK_PITCH)),
    ],
  };
}
