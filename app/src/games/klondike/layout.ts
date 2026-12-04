/**
 * Klondike layout description for portrait and landscape (renderer comes in step 2).
 *
 * Portrait (phone upright, like the legacy app):
 *   [stock][waste→ ]      [f0][f1][f2][f3]
 *   [t0]   [t1] … [t6]   (fanned down to the bottom edge)
 *
 * Landscape (phone sideways; height is scarce, so foundations form a 2×2 block):
 *   [stock]  [t0] [t1] … [t6]  [f0][f1]
 *   [waste↓]                   [f2][f3]
 *
 * Left-hand mode = `mirrorLayout()` from engine/pile.ts (applied by the renderer).
 */

import type { LayoutSpec, Orientation, PileSpec } from '../../engine/pile';
import { FOUNDATIONS, TABLEAU, WASTE, STOCK, type KlondikeOptions } from './rules';

/** Card height / width (as the legacy app). */
export const CARD_ASPECT = 1.4;
/** Horizontal gap between piles, in card widths. */
const GAP = 0.12;
const PITCH = 1 + GAP;
/** Legacy fan offsets: face-up 0.28, face-down 0.11 card heights. */
const TABLEAU_FAN = { faceUp: 0.28, faceDown: 0.11 };

export function klondikeLayout(o: KlondikeOptions, orientation: Orientation): LayoutSpec {
  return orientation === 'portrait' ? portrait(o) : landscape(o);
}

function stockSpec(o: KlondikeOptions, col: number, row: number): PileSpec {
  return { id: STOCK, kind: 'stock', fan: 'none', at: { col, row }, emptyHint: o.passes === 1 ? 'none' : 'recycle', label: 'Stapel' };
}

function tableauSpecs(col0: number, row: number): PileSpec[] {
  return TABLEAU.map((id, i) => ({
    id,
    kind: 'tableau',
    fan: 'down',
    at: { col: col0 + i * PITCH, row },
    fanStep: TABLEAU_FAN,
    extent: 'fill',
    emptyHint: 'K',
    label: `Spalte ${i + 1}`,
  }));
}

function foundationSpec(i: number, col: number, row: number): PileSpec {
  return { id: FOUNDATIONS[i] as string, kind: 'foundation', fan: 'none', at: { col, row }, emptyHint: 'A', label: `Ablage ${i + 1}` };
}

function portrait(o: KlondikeOptions): LayoutSpec {
  const waste: PileSpec =
    o.draw === 3
      ? { id: WASTE, kind: 'waste', fan: 'right', at: { col: PITCH, row: 0 }, fanStep: { faceUp: 0.3, faceDown: 0.3 }, fanLimit: 3, extent: 1.6, emptyHint: 'none', label: 'Abwurfstapel' }
      : { id: WASTE, kind: 'waste', fan: 'none', at: { col: PITCH, row: 0 }, emptyHint: 'none', label: 'Abwurfstapel' };
  const tabRow = 1.25;
  return {
    orientation: 'portrait',
    cols: 7 * PITCH - GAP,
    // Design height used to size cards: top row + tableau with room for a typical fan
    // (the legacy app sized cards for 3.2 card heights).
    rows: 3.2,
    cardAspect: CARD_ASPECT,
    piles: [stockSpec(o, 0, 0), waste, ...FOUNDATIONS.map((_, i) => foundationSpec(i, (3 + i) * PITCH, 0)), ...tableauSpecs(0, tabRow)],
  };
}

function landscape(o: KlondikeOptions): LayoutSpec {
  const rowGap = 0.1;
  const waste: PileSpec =
    o.draw === 3
      ? { id: WASTE, kind: 'waste', fan: 'down', at: { col: 0, row: 1 + rowGap }, fanStep: { faceUp: 0.22, faceDown: 0.22 }, fanLimit: 3, extent: 1.44, emptyHint: 'none', label: 'Abwurfstapel' }
      : { id: WASTE, kind: 'waste', fan: 'none', at: { col: 0, row: 1 + rowGap }, emptyHint: 'none', label: 'Abwurfstapel' };
  const tab0 = 1 + GAP * 2.5;
  const f0 = tab0 + 7 * PITCH - GAP + GAP * 2.5;
  return {
    orientation: 'landscape',
    cols: f0 + 2 * PITCH - GAP,
    // Enough for stock + fanned draw-3 waste on the left; the tableau compresses to fit.
    rows: 2.6,
    cardAspect: CARD_ASPECT,
    piles: [
      stockSpec(o, 0, 0),
      waste,
      ...tableauSpecs(tab0, 0),
      foundationSpec(0, f0, 0),
      foundationSpec(1, f0 + PITCH, 0),
      foundationSpec(2, f0, 1 + rowGap),
      foundationSpec(3, f0 + PITCH, 1 + rowGap),
    ],
  };
}
