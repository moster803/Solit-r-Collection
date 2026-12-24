/**
 * Yukon layout (docs/analyse/yukon-erfolge.md §10).
 *
 * Portrait (like Klondike without stock and waste):
 *                   [f0][f1][f2][f3]
 *   [t0][t1][t2][t3][t4][t5][t6]       (fanned down to the bottom edge)
 *
 * Landscape (height is scarce; foundations form a 2 × 2 block on the right):
 *   [t0] … [t6]   [f0][f1]
 *                 [f2][f3]
 *
 * Left-hand mode = `mirrorLayout()` (generic; foundations take any suit, so no keepOrder).
 */

import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import type { YukonOptions } from './options';

/** Card height / width. */
export const CARD_ASPECT = 1.4;
/** Horizontal gap between piles, in card widths. */
export const GAP = 0.12;
export const PITCH = 1 + GAP;
/** Face-up 0.28 is the most that keeps court and pip art hidden under the next card. */
const COLUMN_FAN = { faceUp: 0.28, faceDown: 0.11 };

// (pile ids repeated here so the launcher's shelf needs no rules code)
const FOUNDATION_IDS = ['f0', 'f1', 'f2', 'f3'] as const;
const COLUMN_IDS = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'] as const;

/** Width of the seven columns in card widths (7.72). */
const COLUMNS_W = 7 * PITCH - GAP;

export function yukonLayout(_o: YukonOptions, orientation: Orientation): LayoutSpec {
  return orientation === 'portrait' ? portrait() : landscape();
}

function columns(row: number): PileSpec[] {
  return COLUMN_IDS.map((id, i) => ({
    id,
    kind: 'tableau',
    fan: 'down',
    at: { col: i * PITCH, row },
    fanStep: COLUMN_FAN,
    extent: 'fill',
    emptyHint: 'K',
    label: `Spalte ${i + 1}`,
  }));
}

function foundation(i: number, col: number, row: number): PileSpec {
  return { id: FOUNDATION_IDS[i] as string, kind: 'foundation', fan: 'none', at: { col, row }, emptyHint: 'A', label: `Ablage ${i + 1}` };
}

function portrait(): LayoutSpec {
  return {
    orientation: 'portrait',
    cols: COLUMNS_W,
    // the 11-card start columns fit on square boards
    rows: 4.2,
    cardAspect: CARD_ASPECT,
    piles: [...FOUNDATION_IDS.map((_, i) => foundation(i, (3 + i) * PITCH, 0)), ...columns(1.2)],
    fill: { indexPad: 3, minScale: 0.85 },
  };
}

function landscape(): LayoutSpec {
  const f0 = COLUMNS_W + 0.3;
  const row2 = 1.1;
  return {
    orientation: 'landscape',
    cols: f0 + 2 * PITCH - GAP,
    rows: 2.6,
    cardAspect: CARD_ASPECT,
    piles: [...columns(0), foundation(0, f0, 0), foundation(1, f0 + PITCH, 0), foundation(2, f0, row2), foundation(3, f0 + PITCH, row2)],
    // Long columns pack tighter once the cards are down to 34 px (then the indices overlap, §10). Between
    // that and the full size there are only a few steps: columns grow and shrink all the time here, and with a
    // free size nearly every third move changed it.
    fill: { minUpStep: 0.16, indexPad: 2, minPx: 34, sizes: [1, 0.72, 0.5, 0.4] },
  };
}
