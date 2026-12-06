/**
 * Pyramide layout (docs/analyse/schnelle-spiele.md §10.4).
 *
 * Portrait (cols 7.6, rows 5.4; pitch P = 1.1, row step V = 0.5):
 *                 ▲                [out]    row 0, out in the free top-right corner
 *               ▲   ▲
 *                 …                          7 rows, place (r, i) at ((6 − r)·P/2 + i·P, r·V)
 *         ▲ ▲ ▲ ▲ ▲ ▲ ▲                      base row 3.0
 *             [waste][open][stock]           row 4.4, the stock under the thumb
 *
 * Landscape (cols 9.0, rows 3.52; V = 0.42): "Abgeräumt" top-left, the talon as a column on the
 * right (stock, open, waste from the top). Every place is its own single-card pile without a slot
 * (`noSlot`), the rows overlap (`overlapping`). No chain pill. Left hand = the generic mirror.
 */

import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import type { PyramidOptions } from './options';
import { N_POS, OPEN, OUT, POSITIONS, STOCK, WASTE, rowOf } from './rules';

export const CARD_ASPECT = 1.4;
export const PITCH = 1.1;
export const ROW_STEP = { portrait: 0.5, landscape: 0.42 } as const;
/** Below this grid card width (px) the board uses the big index. */
export const BIG_INDEX_BELOW = 44;

/** Top-left of position p in card units (§10.4). */
export function positionAt(p: number, orientation: Orientation): { col: number; row: number } {
  const { row, index } = rowOf(p);
  return { col: ((6 - row) * PITCH) / 2 + index * PITCH, row: row * ROW_STEP[orientation] };
}

/** "Reihe 3, Karte 2" (1-based). */
export function positionLabel(p: number): string {
  const { row, index } = rowOf(p);
  return `Reihe ${row + 1}, Karte ${index + 1}`;
}

function positionSpec(p: number, orientation: Orientation): PileSpec {
  return { id: POSITIONS[p] as string, kind: 'tableau', fan: 'none', at: positionAt(p, orientation), emptyHint: 'none', label: positionLabel(p), noSlot: true };
}

export function pyramidLayout(o: PyramidOptions, orientation: Orientation): LayoutSpec {
  const portrait = orientation === 'portrait';
  const at = portrait
    ? { stock: { col: 5.5, row: 4.4 }, open: { col: 4.4, row: 4.4 }, waste: { col: 3.3, row: 4.4 }, out: { col: 6.6, row: 0 } }
    : { stock: { col: 8.0, row: 0 }, open: { col: 8.0, row: 1.15 }, waste: { col: 8.0, row: 2.3 }, out: { col: 0, row: 0 } };
  return {
    orientation,
    cols: portrait ? 7.6 : 9.0,
    rows: portrait ? 5.4 : 3.52,
    cardAspect: CARD_ASPECT,
    bigIndex: { below: BIG_INDEX_BELOW },
    piles: [
      ...Array.from({ length: N_POS }, (_, p) => positionSpec(p, orientation)),
      { id: STOCK, kind: 'stock', fan: 'none', at: at.stock, fanGroup: 1, countBadge: true, emptyHint: o.passes === 1 ? 'none' : 'recycle', label: 'Stapel' },
      { id: OPEN, kind: 'waste', fan: 'none', at: at.open, emptyHint: 'none', label: 'Aufgedeckte Karte' },
      { id: WASTE, kind: 'waste', fan: 'none', at: at.waste, emptyHint: 'none', label: 'Abwurfstapel' },
      // out of play: dimmed cards under a small "Abgeräumt" with their count (review P5)
      { id: OUT, kind: 'foundation', fan: 'none', at: at.out, emptyHint: 'none', label: 'Abgeräumt', land: 'chain', spent: true, caption: 'Abgeräumt', fanGroup: 1, countBadge: true },
    ],
    overlapping: true,
    ...(portrait ? { slack: { bottom: [STOCK, OPEN, WASTE], share: 0.5, maxGap: 1.5 } } : {}),
  };
}
