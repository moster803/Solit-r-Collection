/**
 * Layout description: where piles sit and how they fan. Pure data — the renderer
 * (render/layout-engine.ts, step 2) turns it into pixels.
 *
 * Units: 1 col = one card width, 1 row = one card height. Gaps between piles are part
 * of the positions (e.g. tableau columns at col 0, 1.12, 2.24 … for a 0.12 gap). The
 * renderer picks the card width so that `cols` × `rows` fits the board, then compresses
 * fanned piles that would overflow their `extent`.
 */

import type { PileId } from './state';

export type PileKind = 'stock' | 'waste' | 'foundation' | 'tableau' | 'cell' | 'reserve';
export type FanDirection = 'none' | 'down' | 'up' | 'right' | 'left';
export type Orientation = 'portrait' | 'landscape';

export interface PileSpec {
  id: PileId;
  kind: PileKind;
  /** Direction in which cards of this pile are spread. */
  fan: FanDirection;
  /**
   * Top-left corner of the pile's base slot (where the first/bottom card lies), in card
   * units. Fanned cards are offset from it in the `fan` direction ('left'/'up' fans
   * therefore grow towards smaller coordinates).
   */
  at: { col: number; row: number };
  /**
   * Preferred offset between consecutive cards along `fan`, as a fraction of the card
   * size on that axis, separately for face-up and face-down cards. The renderer may
   * compress down to a minimum to fit `extent`.
   */
  fanStep?: { faceUp: number; faceDown: number };
  /** Only the top N cards are spread (draw-3 waste); the rest stack under the first. */
  fanLimit?: number;
  /**
   * How far the pile may grow along `fan`, in card units measured from `at` (incl. the
   * card itself). 'fill' = up to the board edge.
   */
  extent?: number | 'fill';
  /** What an empty slot shows. */
  emptyHint?: 'A' | 'K' | 'recycle' | 'none';
  /** German accessible name ("Stapel", "Ablage 1", "Spalte 3" …). */
  label: string;
}

export interface LayoutSpec {
  orientation: Orientation;
  /** Width of the whole layout in card widths (incl. gaps). */
  cols: number;
  /**
   * Design height in card heights. The renderer sizes cards so that `cols` × `rows`
   * fits the board; piles with extent 'fill' then use whatever height is left and
   * compress their fan when needed.
   */
  rows: number;
  /** Card height / card width. */
  cardAspect: number;
  piles: PileSpec[];
}

/** Lookup helper. */
export function pileSpec(layout: LayoutSpec, id: PileId): PileSpec | undefined {
  return layout.piles.find((p) => p.id === id);
}

/**
 * Mirrors a layout horizontally (left-hand mode): stock goes to the other side.
 * Fan directions 'left'/'right' are swapped.
 */
export function mirrorLayout(layout: LayoutSpec): LayoutSpec {
  return {
    ...layout,
    piles: layout.piles.map((p) => ({
      ...p,
      at: { col: layout.cols - 1 - p.at.col, row: p.at.row },
      fan: p.fan === 'right' ? 'left' : p.fan === 'left' ? 'right' : p.fan,
    })),
  };
}
