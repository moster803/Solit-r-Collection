/**
 * TriPeaks layout (docs/analyse/schnelle-spiele.md §10.2), the same in both orientations:
 *
 *        ▲         ▲         ▲            row 0      (pitch P = 1.05, row step V = 0.5)
 *       ▲ ▲       ▲ ▲       ▲ ▲           row 1
 *      ▲ ▲ ▲     ▲ ▲ ▲     ▲ ▲ ▲          row 2
 *     ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲                 row 3 (base, 10 cards)
 *             Kette  [waste] [stock ▸▸▸]  row 2.95
 *
 * Every position is its own single-card pile without a slot (`noSlot`); the rows overlap, so the
 * layout is `overlapping` (the topmost card wins a hit). `slack` moves the stock and waste
 * towards the thumb on tall boards and centres the peaks. Left hand = the generic mirror.
 */

import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import type { TriPeaksOptions } from './options';
import { N_POS, POSITIONS, STOCK, WASTE, rowOf } from './rules';

export const CARD_ASPECT = 1.4;
/** Column pitch (card + 0.05 gap) and row step, in card widths / heights. */
export const PITCH = 1.05;
export const ROW_STEP = 0.5;
export const COLS = 9 * PITCH + 1;
export const ROWS = 3.95;
/** Below this grid card width (px) the board uses the big index. */
export const BIG_INDEX_BELOW = 48;
export const WASTE_AT = { col: 4.725, row: 2.95 } as const;
export const STOCK_AT = { col: 6.1, row: 2.95 } as const;
export const CHAIN_AT = { col: 3.65, row: 3.45 } as const;

/** Top-left of position i in card units (§10.2). */
export function positionAt(i: number): { col: number; row: number } {
  const { row, index } = rowOf(i);
  if (row === 3) return { col: index * PITCH, row: 3 * ROW_STEP };
  if (row === 2) return { col: (index + 0.5) * PITCH, row: 2 * ROW_STEP };
  if (row === 1) {
    const k = Math.floor(index / 2);
    return { col: (3 * k + (index % 2) + 1) * PITCH, row: ROW_STEP };
  }
  return { col: (3 * index + 1.5) * PITCH, row: 0 };
}

/** "Reihe 2, Karte 5" (1-based). */
export function positionLabel(i: number): string {
  const { row, index } = rowOf(i);
  return `Reihe ${row + 1}, Karte ${index + 1}`;
}

function positionSpec(i: number): PileSpec {
  return { id: POSITIONS[i] as string, kind: 'tableau', fan: 'none', at: positionAt(i), emptyHint: 'none', label: positionLabel(i), noSlot: true };
}

export function tripeaksLayout(_o: TriPeaksOptions, orientation: Orientation): LayoutSpec {
  return {
    orientation,
    cols: COLS,
    rows: ROWS,
    cardAspect: CARD_ASPECT,
    bigIndex: { below: BIG_INDEX_BELOW },
    piles: [
      ...Array.from({ length: N_POS }, (_, i) => positionSpec(i)),
      {
        id: STOCK,
        kind: 'stock',
        fan: 'right',
        at: { ...STOCK_AT },
        fanStep: { faceUp: 0.12, faceDown: 0.12 },
        extent: 3.2,
        fanGroup: 1,
        countBadge: true,
        emptyHint: 'none',
        label: 'Stapel',
      },
      { id: WASTE, kind: 'waste', fan: 'none', at: { ...WASTE_AT }, emptyHint: 'none', label: 'Abwurfstapel', land: 'chain' },
    ],
    overlapping: true,
    slack: { bottom: [STOCK, WASTE], share: 0.5, maxGap: 2.5 },
    chainAt: { ...CHAIN_AT },
  };
}
