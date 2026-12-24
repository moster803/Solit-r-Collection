/**
 * Geometry of a shown hint (DOM-free, unit-tested): which outlines BoardView.showHint draws and
 * where. A hint never draws card faces, only outlines, so nothing muddies the pictures below:
 *
 * - `from`: one outline around everything that moves (a run gets one frame, not one per card),
 *   or around the stock's top card / empty slot ("tap here");
 * - `to`: where it goes. The outline starts at `from`, glides there once and stays (`end: 'stay'`),
 *   or fades there (`'leave'`: a Pyramide King onto "Abgeräumt", which is never lit itself);
 * - `base`: the card it is laid onto, when the landing place is a fan step below it: its strip that
 *   stays visible, open at the bottom, where the landing outline takes over.
 * - A pair (`'pair'`, Pyramide: both cards go) has two equal outlines, `from` and the whole partner
 *   (`base`), and nothing glides: on its way it would outline the cards in between.
 */

import type { CardId } from '../engine/card';
import type { GameState, PileId } from '../engine/state';
import type { BoardLayout, Rect } from './layout-engine';

export type HintEnd = 'stay' | 'leave' | 'pair';

export interface HintView {
  /** The cards that move, bottom first (or the stock's top card). Empty: `slot` is lit instead. */
  cards: readonly CardId[];
  /** An empty slot to tap (the stock when only turning over is left). */
  slot?: PileId;
  /** Target pile of a move. */
  to?: PileId;
  end?: HintEnd;
}

export interface HintFrames {
  from: Rect;
  to: Rect | null;
  base: Rect | null;
  end: HintEnd;
}

/** Bounding box of `cards` as they lie in layout `L`, or null if one of them is not on the board. */
function boxOf(L: BoardLayout, cards: readonly CardId[]): Rect | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of cards) {
    const p = L.cards[c];
    if (!p) return null;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x + L.cw);
    y1 = Math.max(y1, p.y + L.ch);
  }
  return cards.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** The board as it lies when the hinted cards are on the target pile (piles only; for the layout). */
export function afterHint(s: GameState, v: HintView): GameState | null {
  const dst = v.to === undefined ? undefined : s.piles[v.to];
  if (v.to === undefined || !dst || !v.cards.length) return null;
  const run = new Set(v.cards);
  const piles = { ...s.piles };
  for (const [id, cards] of Object.entries(piles)) if (cards.some((c) => run.has(c))) piles[id] = cards.filter((c) => !run.has(c));
  piles[v.to] = [...(piles[v.to] ?? []), ...v.cards];
  return { ...s, piles };
}

/**
 * The outlines of hint `v` on layout `L`. `after` = the layout of `afterHint` (null without a target):
 * the landing place is where the cards will lie. When the move squeezes the column or makes the whole
 * board change its card size (a very long column in a low window), that place is taken relative to the
 * pile as it lies now: the outline fits the cards on screen and never cuts through the index below.
 */
export function hintFrames(L: BoardLayout, after: BoardLayout | null, v: HintView): HintFrames | null {
  const slot = v.slot === undefined ? undefined : L.piles.get(v.slot)?.slot;
  const from = boxOf(L, v.cards) ?? (slot ? { ...slot } : null);
  if (!from) return null;
  const end = v.end ?? 'stay';
  const land = after && boxOf(after, v.cards);
  const g = v.to === undefined ? undefined : L.piles.get(v.to);
  if (!after || !land || !g || v.to === undefined) return { from, to: null, base: null, end };
  const top = g.cards[g.cards.length - 1];
  if (top && end === 'pair') return { from, to: null, base: { x: top.x, y: top.y, w: L.cw, h: L.ch }, end };
  const g2 = after.piles.get(v.to);
  const was = g2?.cards[g.cards.length - 1] ?? g2?.slot ?? land;
  const now = top ?? g.slot;
  const k = L.cw / after.cw;
  const y = now.y + (land.y - was.y) * k;
  const bottom = Math.max(land.y + land.h, now.y + L.ch); // stays on the board
  const to: Rect = { x: now.x + (land.x - was.x) * k, y, w: land.w * k, h: Math.min(land.h * k, bottom - y) };
  // stacked piles (foundations, the waste): the landing place IS the top card; a fan: the strip of the
  // card below that stays visible, the landing outline continues from there
  const strip = top ? to.y - top.y : 0;
  const base = top && strip > 1 ? { x: top.x, y: top.y, w: L.cw, h: Math.min(L.ch, strip) } : null;
  return { from, to, base, end };
}
