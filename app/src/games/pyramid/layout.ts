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
 *
 * Limited passes (1 or 3): "Durchgang 1 von 3" at the stock (review P8, `PileSpec.passCaption`).
 * Portrait: under the talon row, which gets PASS_CAP_ROWS more room (`rows` 5.7; portrait boards
 * are width-bound on phones, so the cards keep their size). Landscape: the open card is only 0.15
 * card heights below the stock, so the caption sits BESIDE the stock, towards the pyramid, at its
 * middle: there rows 0–1 of the pyramid end at col 4.85 (rows 2+ start lower than the caption),
 * leaving about 3 card widths for the words (≈ 2 at the usual sizes).
 */

import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import type { PyramidOptions } from './options';
import { N_POS, OPEN, OUT, PASS, POSITIONS, STOCK, WASTE, rowOf } from './rules';

export const CARD_ASPECT = 1.4;
export const PITCH = 1.1;
export const ROW_STEP = { portrait: 0.5, landscape: 0.42 } as const;
/** Extra portrait rows under the talon for the pass caption (font max(10 px, 0.2 cw) × 1.2 + gap). */
export const PASS_CAP_ROWS = 0.3;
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
  const limited = o.passes !== 0;
  const at = portrait
    ? { stock: { col: 5.5, row: 4.4 }, open: { col: 4.4, row: 4.4 }, waste: { col: 3.3, row: 4.4 }, out: { col: 6.6, row: 0 } }
    : { stock: { col: 8.0, row: 0 }, open: { col: 8.0, row: 1.15 }, waste: { col: 8.0, row: 2.3 }, out: { col: 0, row: 0 } };
  return {
    orientation,
    cols: portrait ? 7.6 : 9.0,
    rows: portrait ? 5.4 + (limited ? PASS_CAP_ROWS : 0) : 3.52,
    cardAspect: CARD_ASPECT,
    bigIndex: { below: BIG_INDEX_BELOW },
    piles: [
      ...Array.from({ length: N_POS }, (_, p) => positionSpec(p, orientation)),
      {
        id: STOCK,
        kind: 'stock',
        fan: 'none',
        at: at.stock,
        fanGroup: 1,
        countBadge: true,
        emptyHint: o.passes === 1 ? 'none' : 'recycle',
        label: 'Stapel',
        ...(limited ? { passCaption: { counter: PASS, of: o.passes }, captionSide: portrait ? ('below' as const) : ('left' as const) } : {}),
      },
      { id: OPEN, kind: 'waste', fan: 'none', at: at.open, emptyHint: 'none', label: 'Aufgedeckte Karte' },
      { id: WASTE, kind: 'waste', fan: 'none', at: at.waste, emptyHint: 'none', label: 'Abwurfstapel' },
      // out of play: dimmed cards under a small "Abgeräumt" with their count (review P5)
      // (portrait: in the board's right corner, so the word, wider than the card, ends with the slot)
      { id: OUT, kind: 'foundation', fan: 'none', at: at.out, emptyHint: 'none', label: 'Abgeräumt', land: 'chain', spent: true, caption: 'Abgeräumt', ...(portrait ? { captionAlign: 'right' as const } : { captionAlign: 'left' as const }), fanGroup: 1, countBadge: true },
    ],
    overlapping: true,
    ...(portrait ? { slack: { bottom: [STOCK, OPEN, WASTE], share: 0.5, maxGap: 1.5 } } : {}),
  };
}
