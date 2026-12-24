/**
 * Layout description: where piles sit and how they fan. Pure data — the renderer
 * (render/layout-engine.ts, step 2) turns it into pixels.
 *
 * Units: 1 col = one card width, 1 row = one card height. Gaps between piles are part
 * of the positions (e.g. tableau columns at col 0, 1.12, 2.24 … for a 0.12 gap). The
 * renderer picks the card width so that `cols` × `rows` fits the board, then compresses
 * fanned piles that would overflow their `extent`.
 */

import type { Suit } from './card';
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
   * Consecutive cards sharing one fan position (Spider stock: 10 = one deal), for fixed-extent
   * fans: the pile shows one card per group of `fanGroup` cards, offset by one step per group
   * (step = min(fanStep.faceUp, (extent − 1) / (groups − 1))). Replaces `fanLimit`.
   */
  fanGroup?: number;
  /**
   * With `fanGroup`: a small number on the pile's top card says how many groups are left
   * (Spider stock: the deals left), since the fanned backs are only slivers on phones.
   */
  countBadge?: boolean;
  /**
   * How far the pile may grow along `fan`, in card units measured from `at` (incl. the
   * card itself). 'fill' = up to the board edge.
   */
  extent?: number | 'fill';
  /**
   * What an empty slot shows: a letter ('A', 'K'), the recycle arrow, nothing, a free-cell
   * well with a tray glyph ('cell') or the faint symbol of `suit` ('suit').
   */
  emptyHint?: 'A' | 'K' | 'recycle' | 'none' | 'cell' | 'suit';
  /** For emptyHint 'suit': the suit whose symbol the empty slot shows. */
  suit?: Suit;
  /** German accessible name ("Stapel", "Ablage 1", "Spalte 3" …). */
  label: string;
  /**
   * No slot outline and no hit area of its own when empty (pyramid and peak positions: a pile
   * that holds one card and is gone once it is played).
   */
  noSlot?: true;
  /**
   * Cards landing here from a non-stock pile are chain links (TriPeaks/Golf waste, Pyramide's
   * "Abgeräumt"): feedback 'chain' with `RenderOptions.chain`, a pulse, no ripple, never the King
   * sweep.
   */
  land?: 'chain';
  /**
   * Cards resting here are out of play (Pyramide's "Abgeräumt"): drawn dimmed once they have
   * landed (`.card.spent`), so the pile never looks like a live card.
   */
  spent?: true;
  /** A small word under the pile's slot that stays visible over its cards ("Abgeräumt"). */
  caption?: string;
  /**
   * A caption that follows the passes through the stock: "Durchgang n von N" (Pyramide with 1 or 3
   * passes, review P8), n = `state.counters[counter]` (1 when absent), N = `of`. The renderer asks
   * `BoardView.captionText` for the words (i18n) and updates them on every render (recycle, undo).
   */
  passCaption?: { counter: string; of: number };
  /**
   * Where the caption sits: under the slot (default) or beside it, vertically centred ('left' /
   * 'right', swapped by the left-hand mirror).
   */
  captionSide?: 'below' | 'left' | 'right';
  /**
   * A caption below the slot: centred (default) or flush with the slot's left / right edge (a
   * slot at the board's edge, whose caption is wider than the card; swapped by the mirror).
   */
  captionAlign?: 'center' | 'left' | 'right';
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
  /**
   * Optional tighter compression for 'fill' piles before the cards shrink (render/layout-engine):
   * `minUpStep` / `indexPad` lower the minimum face-up step (only ever lower, never raise),
   * `minScale` keeps the cards at least this fraction of the grid width, `minPx` at least this
   * many px wide (never above the grid width; the larger floor wins); a column that still does
   * not fit then packs its face-up steps tighter (FreeCell landscape, long Yukon columns).
   * `sizes`: between the grid width and that floor the cards take only these widths (fractions of
   * the grid width, largest first), and grow again only with room to spare (`LayoutTuning.keepCw`),
   * so the board does not change its size with every other move (Yukon landscape).
   */
  fill?: { minUpStep?: number; indexPad?: number; minScale?: number; minPx?: number; sizes?: readonly number[] };
  /**
   * Piles whose reading order survives left-hand mirroring (e.g. FreeCell's fixed-suit
   * foundations stay ♠ ♥ ♣ ♦ from left to right): the group takes the mirrored places, in its
   * original order.
   */
  keepOrder?: readonly (readonly PileId[])[];
  /**
   * Below this GRID card width (px, before 'fill' shrinking, so it never flickers) the board uses
   * the big card index (`BoardLayout.bigIndex`, CSS `.board.bigix`); fanned steps then keep room
   * for the larger rank (`LayoutTuning.bigIndexCap`). For boards with many narrow columns.
   */
  bigIndex?: { below: number };
  /**
   * Piles overlap (pyramid rows, peaks): a hit goes to the topmost card under the point (highest
   * z), not to the nearest slot centre.
   */
  overlapping?: true;
  /**
   * Fixed shapes on tall boards: free = H − rows·ch (≥ 0). Piles in `bottom` move down by
   * gap = min(free, maxGap·ch) (default maxGap ∞, so they reach the bottom edge); then every pile
   * moves down by (free − gap)·share (default share 0.5: the shape is centred in what is left).
   * Hit rects follow.
   */
  slack?: { bottom?: readonly PileId[]; share?: number; maxGap?: number };
  /** Centre of the chain pill ("Kette 5") in card units (mirrored with the layout). Absent = no pill. */
  chainAt?: { col: number; row: number };
}

/** Lookup helper. */
export function pileSpec(layout: LayoutSpec, id: PileId): PileSpec | undefined {
  return layout.piles.find((p) => p.id === id);
}

/**
 * Mirrors a layout horizontally (left-hand mode): stock goes to the other side.
 * Fan directions, caption sides and alignments 'left'/'right' are swapped; `chainAt` (a centre) goes to cols − col.
 */
export function mirrorLayout(layout: LayoutSpec): LayoutSpec {
  const piles: PileSpec[] = layout.piles.map((p) => ({
    ...p,
    at: { col: layout.cols - 1 - p.at.col, row: p.at.row },
    fan: p.fan === 'right' ? 'left' : p.fan === 'left' ? 'right' : p.fan,
    ...(p.captionSide === 'left' || p.captionSide === 'right' ? { captionSide: p.captionSide === 'left' ? ('right' as const) : ('left' as const) } : {}),
    ...(p.captionAlign === 'left' || p.captionAlign === 'right' ? { captionAlign: p.captionAlign === 'left' ? ('right' as const) : ('left' as const) } : {}),
  }));
  const byPos = (a: { at: { col: number; row: number } }, b: { at: { col: number; row: number } }): number => a.at.row - b.at.row || a.at.col - b.at.col;
  for (const group of layout.keepOrder ?? []) {
    const orig = layout.piles.filter((p) => group.includes(p.id)).sort(byPos);
    const places = piles.filter((p) => group.includes(p.id)).map((p) => p.at).sort((a, b) => byPos({ at: a }, { at: b }));
    orig.forEach((o, i) => {
      const m = piles.find((p) => p.id === o.id);
      const at = places[i];
      if (m && at) m.at = at;
    });
  }
  const out: LayoutSpec = { ...layout, piles };
  if (layout.chainAt) out.chainAt = { col: layout.cols - layout.chainAt.col, row: layout.chainAt.row };
  return out;
}
