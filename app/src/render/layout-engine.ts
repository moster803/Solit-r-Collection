/**
 * Layout engine: pure function from (LayoutSpec, board size, state) to pixels.
 *
 * DOM-free so it can be unit-tested in node. The board view applies the result with
 * transforms; input uses the pile rectangles for hit-testing.
 *
 * Sizing rules (in this order):
 * 1. Card width = largest width at which `cols` × `rows` of the spec fit the board.
 * 2. Fanned piles that grow to the board edge (`extent: 'fill'`) first compress their
 *    face-down steps, then their face-up steps, down to a minimum face-up overlap that
 *    keeps the corner index readable.
 * 3. Only if even the minimum overlap does not fit are the cards shrunk.
 */

import type { CardId } from '../engine/card';
import { mirrorLayout, type FanDirection, type LayoutSpec, type Orientation, type PileSpec } from '../engine/pile';
import type { GameState, PileId } from '../engine/state';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Viewport {
  width: number;
  height: number;
  /** Free space left/right (edge Back-swipe zone, safe areas). */
  padX: number;
  padTop: number;
  padBottom: number;
}

export interface LayoutTuning {
  leftHanded: boolean;
  /** Largest card width in px (tablets). */
  maxCardWidth: number;
  minCardWidth: number;
  /** Minimum face-up / face-down step for compressed fans, in card heights (or widths). */
  minUpStep: number;
  minDownStep: number;
}

export const DEFAULT_TUNING: LayoutTuning = {
  leftHanded: false,
  maxCardWidth: 118,
  minCardWidth: 16,
  minUpStep: 0.2,
  minDownStep: 0.07, // > the card back's frame (≈ 0.04 card heights), so a red strip shows
};

export interface CardPos {
  x: number;
  y: number;
  /** Stacking order (pile order × 200 + index + 1). Flying cards get 1000 + z. */
  z: number;
  faceUp: boolean;
  pile: PileId;
  index: number;
}

export interface PileGeom {
  spec: PileSpec;
  /** Base slot (empty pile outline). */
  slot: Rect;
  /** Generous touch / drop rectangle (slot + all cards + half gap around). */
  hit: Rect;
  /** Positions of the pile's cards, bottom first. */
  cards: { x: number; y: number }[];
}

export interface BoardLayout {
  orientation: Orientation;
  width: number;
  height: number;
  cw: number;
  ch: number;
  gap: number;
  radius: number;
  piles: Map<PileId, PileGeom>;
  /** By card id (undefined for ids not on the board). */
  cards: (CardPos | undefined)[];
}

/**
 * Picks the layout variant: phones held sideways (board clearly wider than tall) get
 * the landscape layout so the columns have height; everything else portrait.
 */
export function chooseOrientation(width: number, height: number): Orientation {
  return width > height * 1.3 ? 'landscape' : 'portrait';
}

/** Applies left-hand mirroring if requested. */
export function effectiveSpec(spec: LayoutSpec, leftHanded: boolean): LayoutSpec {
  return leftHanded ? mirrorLayout(spec) : spec;
}

const axis = (fan: FanDirection): { dx: number; dy: number } =>
  fan === 'down' ? { dx: 0, dy: 1 } : fan === 'up' ? { dx: 0, dy: -1 } : fan === 'right' ? { dx: 1, dy: 0 } : fan === 'left' ? { dx: -1, dy: 0 } : { dx: 0, dy: 0 };

/** Sum of minimal steps of a fill pile, in card units along its axis. */
function minSteps(s: GameState, p: PileSpec, cards: CardId[], t: LayoutTuning): number {
  if (!p.fanStep || p.fan === 'none') return 0;
  const minUp = Math.min(t.minUpStep, p.fanStep.faceUp);
  const minDown = Math.min(t.minDownStep, p.fanStep.faceDown);
  let n = 0;
  for (let j = 0; j < cards.length - 1; j++) n += s.faceUp[cards[j] as CardId] ? minUp : minDown;
  return n;
}

/**
 * Computes the per-card steps (in px) for a fanned pile with `avail` px of room for the
 * offsets (not counting the top card itself).
 */
function fanSteps(s: GameState, p: PileSpec, cards: CardId[], unit: number, avail: number, t: LayoutTuning): number[] {
  const steps: number[] = [];
  if (!p.fanStep || p.fan === 'none' || cards.length < 2) return cards.map(() => 0);
  const prefUp = p.fanStep.faceUp;
  const prefDown = p.fanStep.faceDown;
  const minUp = Math.min(t.minUpStep, prefUp);
  const minDown = Math.min(t.minDownStep, prefDown);
  let nUp = 0;
  let nDown = 0;
  for (let j = 0; j < cards.length - 1; j++) {
    if (s.faceUp[cards[j] as CardId]) nUp++;
    else nDown++;
  }
  const room = avail / unit;
  let up = prefUp;
  let down = prefDown;
  if (nUp * prefUp + nDown * prefDown > room) {
    // 1) squeeze face-down cards
    if (nUp * prefUp + nDown * minDown <= room) {
      down = nDown ? (room - nUp * prefUp) / nDown : prefDown;
    } else {
      down = minDown;
      // 2) squeeze face-up cards
      up = nUp ? Math.max(minUp, (room - nDown * minDown) / nUp) : prefUp;
    }
  }
  for (let j = 0; j < cards.length; j++) steps.push(j === cards.length - 1 ? 0 : (s.faceUp[cards[j] as CardId] ? up : down) * unit);
  return steps;
}

export function computeLayout(specIn: LayoutSpec, s: GameState, vp: Viewport, tuning: Partial<LayoutTuning> = {}): BoardLayout {
  const t: LayoutTuning = { ...DEFAULT_TUNING, ...tuning };
  const spec = effectiveSpec(specIn, t.leftHanded);
  const aspect = spec.cardAspect;
  const W = Math.max(1, vp.width - 2 * vp.padX);
  const H = Math.max(1, vp.height - vp.padTop - vp.padBottom);

  // 1. fit the design grid
  let cw = Math.min(W / spec.cols, H / (spec.rows * aspect), t.maxCardWidth);
  // 2./3. fill piles must fit with their minimum overlap, else shrink the cards
  for (const p of spec.piles) {
    if (p.extent !== 'fill' || p.fan === 'none') continue;
    const cards = s.piles[p.id] ?? [];
    const need = minSteps(s, p, cards, t);
    if (p.fan === 'down') cw = Math.min(cw, H / (aspect * (p.at.row + 1 + need)));
    else if (p.fan === 'right') cw = Math.min(cw, W / (p.at.col + 1 + need));
  }
  cw = Math.max(t.minCardWidth, cw);
  const ch = cw * aspect;
  const gap = cw * 0.12;
  const x0 = vp.padX + (W - spec.cols * cw) / 2;
  const y0 = vp.padTop;
  const bottom = vp.padTop + H;
  const right = vp.padX + W;

  const piles = new Map<PileId, PileGeom>();
  const cardsOut: (CardPos | undefined)[] = [];

  spec.piles.forEach((p, order) => {
    const cards = s.piles[p.id] ?? [];
    const bx = x0 + p.at.col * cw;
    const by = y0 + p.at.row * ch;
    const slot: Rect = { x: bx, y: by, w: cw, h: ch };
    const { dx, dy } = axis(p.fan);
    const unit = dy ? ch : cw;
    let steps: number[];
    if (p.fan === 'none' || !p.fanStep) {
      steps = cards.map(() => 0);
    } else if (p.extent === 'fill') {
      const avail = dy > 0 ? bottom - by - ch : dy < 0 ? by - vp.padTop : dx > 0 ? right - bx - cw : bx - vp.padX;
      steps = fanSteps(s, p, cards, unit, Math.max(0, avail), t);
    } else {
      // fixed extent, optionally only the top `fanLimit` cards spread (draw-3 waste)
      const limit = p.fanLimit ?? cards.length;
      const shown = Math.min(limit, cards.length);
      let step = p.fanStep.faceUp;
      if (typeof p.extent === 'number' && shown > 1) step = Math.min(step, (p.extent - 1) / (shown - 1));
      steps = cards.map((_, j) => (j >= cards.length - shown && j < cards.length - 1 ? step * unit : 0));
    }
    const pos: { x: number; y: number }[] = [];
    let ox = 0;
    let oy = 0;
    for (let j = 0; j < cards.length; j++) {
      const x = bx + ox;
      const y = by + oy;
      pos.push({ x, y });
      const c = cards[j] as CardId;
      cardsOut[c] = { x, y, z: order * 200 + j + 1, faceUp: s.faceUp[c] === 1, pile: p.id, index: j };
      ox += dx * (steps[j] ?? 0);
      oy += dy * (steps[j] ?? 0);
    }
    // hit rect: slot ∪ cards, + half gap around; fill piles reach the board edge
    let minX = bx;
    let minY = by;
    let maxX = bx + cw;
    let maxY = by + ch;
    for (const q of pos) {
      minX = Math.min(minX, q.x);
      minY = Math.min(minY, q.y);
      maxX = Math.max(maxX, q.x + cw);
      maxY = Math.max(maxY, q.y + ch);
    }
    if (p.extent === 'fill' && dy > 0) maxY = Math.max(maxY, bottom);
    const g = gap / 2;
    const hit: Rect = { x: minX - g, y: minY - g, w: maxX - minX + 2 * g, h: maxY - minY + 2 * g };
    piles.set(p.id, { spec: p, slot, hit, cards: pos });
  });

  return {
    orientation: spec.orientation,
    width: vp.width,
    height: vp.height,
    cw,
    ch,
    gap,
    radius: Math.max(3, cw * 0.08),
    piles,
    cards: cardsOut,
  };
}

/* ------------------------------------------------------------------ hit-testing */

export interface Hit {
  pile: PileId;
  /** Card index in the pile, or -1 for an empty pile / the slot. */
  index: number;
}

const inside = (r: Rect, x: number, y: number): boolean => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/**
 * What is under (x, y)? Uses pile rectangles, not DOM targets, so cards that are still
 * flying or partly hidden never confuse it. Within a fanned pile every card owns the
 * strip from its own top edge to the next card's top edge (the top card owns its whole
 * face), so buried face-up cards are easy to grab.
 */
export function hitTest(L: BoardLayout, s: GameState, x: number, y: number): Hit | null {
  let best: { id: PileId; d: number } | null = null;
  for (const [id, g] of L.piles) {
    if (!inside(g.hit, x, y)) continue;
    // prefer the pile whose own cards/slot contain the point, then the nearest slot centre
    const cx = g.slot.x + g.slot.w / 2;
    const cy = g.slot.y + g.slot.h / 2;
    const own = g.cards.some((q) => inside({ x: q.x, y: q.y, w: L.cw, h: L.ch }, x, y)) || inside(g.slot, x, y);
    const d = (own ? 0 : 1e6) + Math.hypot(x - cx, (y - cy) * 0.25);
    if (!best || d < best.d) best = { id, d };
  }
  if (!best) return null;
  const g = L.piles.get(best.id) as PileGeom;
  const cards = s.piles[best.id] ?? [];
  if (!cards.length) return { pile: best.id, index: -1 };
  const { dx, dy } = axis(g.spec.fan);
  // only tableau-like piles let you grab a buried card; elsewhere a touch means the top card
  if ((!dx && !dy) || g.spec.kind !== 'tableau') return { pile: best.id, index: cards.length - 1 };
  // walk from the top card down: the first card whose leading edge is "before" the point
  for (let j = cards.length - 1; j >= 0; j--) {
    const q = g.cards[j] as { x: number; y: number };
    const lead = dy > 0 ? y >= q.y : dy < 0 ? y <= q.y + L.ch : dx > 0 ? x >= q.x : x <= q.x + L.cw;
    if (lead) return { pile: best.id, index: j };
  }
  return { pile: best.id, index: 0 };
}

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Best drop pile among `candidates` for a dragged card at `rect`, with the finger at
 * (px, py): the pile under the finger wins, otherwise the largest overlap.
 */
export function dropTarget(L: BoardLayout, candidates: readonly PileId[], rect: Rect, px: number, py: number): PileId | null {
  let best: PileId | null = null;
  let bestV = 0;
  for (const id of candidates) {
    const g = L.piles.get(id);
    if (!g) continue;
    let v = overlapArea(rect, g.hit);
    if (inside(g.hit, px, py)) v += L.cw * L.ch * 4;
    if (v > bestV) {
      bestV = v;
      best = id;
    }
  }
  return best;
}
