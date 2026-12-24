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
 *    keeps the corner index readable: max(minUpStep · ch, rank cap height + indexPad px)
 *    (design.md §2). The preferred face-up step is never smaller than that minimum.
 * 3. Only if even the minimum overlap does not fit are the cards shrunk (freely, or in the few
 *    steps of `LayoutSpec.fill.sizes`).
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
  /** Rank cap height of the card index, in card widths (font size × cap-height ratio). */
  indexCap: number;
  /** Clear space (px) a face-up step keeps besides the rank's cap height. */
  indexPad: number;
  /** `indexCap` of the big index (LayoutSpec.bigIndex, CSS `.board.bigix`), in card widths. */
  bigIndexCap: number;
  /** The width the cards have on the screen now (LayoutSpec.fill.sizes: they grow only with room to spare). */
  keepCw?: number;
}

export const DEFAULT_TUNING: LayoutTuning = {
  leftHanded: false,
  maxCardWidth: 118,
  minCardWidth: 16,
  minUpStep: 0.26,
  minDownStep: 0.07, // > the card back's margin (6 % of the width ≈ 0.043 card heights), so the back colour shows
  indexCap: 0.44 * 0.7, // Barlow Semi Condensed: rank 0.44 · cw, cap height 0.70 em
  indexPad: 6,
  bigIndexCap: 0.5 * 0.7, // .board.bigix: rank 0.50 · cw
};

/**
 * Tuning for "Großdruck": rank 0.52 · cw in Atkinson Hyperlegible Next (cap 0.668 em), face-up
 * step ≥ 0.34 · ch; big index rank 0.56 · cw.
 */
export const LARGE_PRINT_TUNING: Partial<LayoutTuning> = { minUpStep: 0.34, indexCap: 0.52 * 0.668, bigIndexCap: 0.56 * 0.668 };

/** Smallest face-up step (in card heights) that keeps the index readable at card width `cw`. */
export function minFaceUpStep(cw: number, aspect: number, t: LayoutTuning): number {
  return Math.max(t.minUpStep, (t.indexCap * cw + t.indexPad) / (cw * aspect));
}

/**
 * z distance between consecutive piles (pile order × stride + index + 1). 200 for up to 19 piles
 * (every board before the quick games: z stays below FLY_Z 4000 in board-view.ts); boards with more
 * piles (TriPeaks 30, Pyramide 32: one pile per position, 0–1 card each, ≤ 52 cards in a pile)
 * share 3800 so resting cards never reach the flights' layer.
 */
export function zStrideFor(nPiles: number): number {
  return nPiles <= 19 ? 200 : Math.floor(3800 / nPiles);
}

export interface CardPos {
  x: number;
  y: number;
  /** Stacking order (pile order × zStride + index + 1). Flying cards get FLY_Z (4000) + z (board-view.ts). */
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
  /** The board uses the big card index (LayoutSpec.bigIndex; the view sets `.board.bigix`). */
  bigIndex: boolean;
  /** z distance between piles (`zStrideFor(piles)`; 200 up to 19 piles). */
  zStride: number;
  /** Centre of the chain pill in px (LayoutSpec.chainAt after slack and mirroring), or null. */
  chainAt: { x: number; y: number } | null;
  /** LayoutSpec.overlapping: hit-tests pick the topmost card under the point. */
  overlapping: boolean;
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

function countUpDown(s: GameState, cards: CardId[]): { nUp: number; nDown: number } {
  let nUp = 0;
  let nDown = 0;
  for (let j = 0; j < cards.length - 1; j++) {
    if (s.faceUp[cards[j] as CardId]) nUp++;
    else nDown++;
  }
  return { nUp, nDown };
}

/**
 * Largest card width at which a 'fill' pile fits with its minimum steps. The minimum
 * face-up step is max(a · ch, b · cw + pad), so both linear constraints must hold.
 */
function maxWidthForFill(s: GameState, p: PileSpec, cards: CardId[], room: number, aspect: number, t: LayoutTuning): number {
  if (!p.fanStep || p.fan === 'none') return Infinity;
  const { nUp, nDown } = countUpDown(s, cards);
  const minDown = Math.min(t.minDownStep, p.fanStep.faceDown);
  if (p.fan === 'down') {
    const base = aspect * (p.at.row + 1 + nDown * minDown);
    const byRatio = room / (base + nUp * aspect * t.minUpStep);
    const byIndex = nUp ? (room - nUp * t.indexPad) / (base + nUp * t.indexCap) : Infinity;
    return Math.min(byRatio, byIndex);
  }
  if (p.fan === 'right') return room / (p.at.col + 1 + nDown * minDown + nUp * t.minUpStep);
  return Infinity;
}

/**
 * Computes the per-card steps (in px) for a fanned pile with `avail` px of room for the
 * offsets (not counting the top card itself).
 */
function fanSteps(s: GameState, p: PileSpec, cards: CardId[], unit: number, avail: number, minUp: number, t: LayoutTuning, packTight = false): number[] {
  const steps: number[] = [];
  if (!p.fanStep || p.fan === 'none' || cards.length < 2) return cards.map(() => 0);
  const prefUp = Math.max(p.fanStep.faceUp, minUp);
  const prefDown = p.fanStep.faceDown;
  const minDown = Math.min(t.minDownStep, prefDown);
  const { nUp, nDown } = countUpDown(s, cards);
  const room = avail / unit;
  let up = prefUp;
  let down = prefDown;
  if (nUp * prefUp + nDown * prefDown > room) {
    // 1) squeeze face-down cards
    if (nUp * prefUp + nDown * minDown <= room) {
      down = nDown ? (room - nUp * prefUp) / nDown : prefDown;
    } else {
      down = minDown;
      // 2) squeeze face-up cards (below the minimum only when the cards may not shrink further)
      up = nUp ? Math.max(packTight ? 0 : minUp, (room - nDown * minDown) / nUp) : prefUp;
    }
  }
  for (let j = 0; j < cards.length; j++) steps.push(j === cards.length - 1 ? 0 : (s.faceUp[cards[j] as CardId] ? up : down) * unit);
  return steps;
}

/** `fill.sizes`: the cards grow to a larger size once the columns would allow cards this many times as wide. */
export const GROW_ROOM = 1.15;

/**
 * The largest of `sizes` (descending, the last one always goes) that fits columns which would allow
 * cards `fit` px wide. Cards `keep` px wide now stay that size until the next one fits with
 * GROW_ROOM to spare: a column that comes and goes must not zoom the board back and forth.
 */
function stepWidth(sizes: readonly number[], fit: number, keep: number | undefined): number {
  const last = sizes[sizes.length - 1] as number;
  const size = sizes.find((x) => x <= fit + 0.01) ?? last;
  // (another size: the board was turned or resized)
  const now = keep === undefined ? undefined : sizes.find((x) => Math.abs(x - keep) < 0.5);
  if (now === undefined || size <= now) return size;
  return Math.max(now, sizes.find((x) => x * GROW_ROOM <= fit) ?? last);
}

export function computeLayout(specIn: LayoutSpec, s: GameState, vp: Viewport, tuning: Partial<LayoutTuning> = {}): BoardLayout {
  const t: LayoutTuning = { ...DEFAULT_TUNING, ...tuning };
  const spec = effectiveSpec(specIn, t.leftHanded);
  const f = spec.fill;
  if (f?.minUpStep !== undefined) t.minUpStep = Math.min(t.minUpStep, f.minUpStep);
  if (f?.indexPad !== undefined) t.indexPad = Math.min(t.indexPad, f.indexPad);
  const aspect = spec.cardAspect;
  const W = Math.max(1, vp.width - 2 * vp.padX);
  const H = Math.max(1, vp.height - vp.padTop - vp.padBottom);

  // 1. fit the design grid
  const gridCw = Math.min(W / spec.cols, H / (spec.rows * aspect), t.maxCardWidth);
  // big index: decided from the grid width (before fill shrinking), so it does not flicker
  const bigIndex = !!spec.bigIndex && gridCw < spec.bigIndex.below;
  if (bigIndex) t.indexCap = t.bigIndexCap;
  // 2./3. fill piles must fit with their minimum overlap, else shrink the cards
  let fit = Infinity;
  for (const p of spec.piles) {
    if (p.extent !== 'fill' || p.fan === 'none') continue;
    const cards = s.piles[p.id] ?? [];
    fit = Math.min(fit, maxWidthForFill(s, p, cards, p.fan === 'right' ? W : H, aspect, t));
  }
  let cw = Math.min(gridCw, fit);
  // the layout's shrink floor: long columns pack tighter instead of zooming the whole board out
  // (the larger of `minScale`, relative, and `minPx`; never above the grid width)
  const floor = Math.min(gridCw, Math.max(gridCw * (f?.minScale ?? 0), f?.minPx ?? 0));
  const packTight = cw < floor;
  if (packTight) cw = floor;
  else if (f?.sizes) cw = stepWidth([...f.sizes.map((x) => x * gridCw).filter((x) => x > floor), floor], fit, t.keepCw);
  cw = Math.max(t.minCardWidth, cw);
  const ch = cw * aspect;
  const minUpV = minFaceUpStep(cw, aspect, t);
  const gap = cw * 0.12;
  const x0 = vp.padX + (W - spec.cols * cw) / 2;
  const y0 = vp.padTop;
  const bottom = vp.padTop + H;
  const right = vp.padX + W;
  // fixed shapes on tall boards (LayoutSpec.slack): the `bottom` group sinks towards the thumb,
  // then everything is centred in what is left
  const sl = slackOffsets(spec, H, ch);
  const zStride = zStrideFor(spec.piles.length);

  const piles = new Map<PileId, PileGeom>();
  const cardsOut: (CardPos | undefined)[] = [];

  spec.piles.forEach((p, order) => {
    const cards = s.piles[p.id] ?? [];
    const bx = x0 + p.at.col * cw;
    const by = y0 + p.at.row * ch + (sl.bottom.has(p.id) ? sl.low : sl.all);
    const slot: Rect = { x: bx, y: by, w: cw, h: ch };
    const { dx, dy } = axis(p.fan);
    const unit = dy ? ch : cw;
    let steps: number[];
    if (p.fan === 'none' || !p.fanStep) {
      steps = cards.map(() => 0);
    } else if (p.extent === 'fill') {
      const avail = dy > 0 ? bottom - by - ch : dy < 0 ? by - vp.padTop : dx > 0 ? right - bx - cw : bx - vp.padX;
      steps = fanSteps(s, p, cards, unit, Math.max(0, avail), dy ? minUpV : t.minUpStep, t, packTight);
    } else if (p.fanGroup && p.fanGroup > 0) {
      // fixed extent in groups: one step between groups (Spider stock: one back per deal)
      const g = p.fanGroup;
      const groups = Math.ceil(cards.length / g);
      let step = p.fanStep.faceUp;
      if (typeof p.extent === 'number' && groups > 1) step = Math.min(step, (p.extent - 1) / (groups - 1));
      steps = cards.map((_, j) => (j < cards.length - 1 && Math.floor(j / g) !== Math.floor((j + 1) / g) ? step * unit : 0));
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
      cardsOut[c] = { x, y, z: order * zStride + j + 1, faceUp: s.faceUp[c] === 1, pile: p.id, index: j };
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
    radius: Math.max(3, cw * 0.07),
    piles,
    cards: cardsOut,
    bigIndex,
    zStride,
    overlapping: !!spec.overlapping,
    chainAt: spec.chainAt ? { x: x0 + spec.chainAt.col * cw, y: y0 + spec.chainAt.row * ch + (sl.bottom.size ? sl.low : sl.all) } : null,
  };
}

/**
 * Vertical offsets of LayoutSpec.slack (px): free = H − rows·ch (≥ 0); the `bottom` piles move
 * down by gap = min(free, maxGap·ch) plus the shared shift, every other pile by the shared shift
 * (free − gap)·share. Without slack both are 0. The chain pill moves with the bottom group.
 */
export function slackOffsets(spec: LayoutSpec, H: number, ch: number): { all: number; low: number; bottom: ReadonlySet<PileId> } {
  const sl = spec.slack;
  if (!sl) return { all: 0, low: 0, bottom: new Set() };
  const free = Math.max(0, H - spec.rows * ch);
  const bottom = new Set<PileId>(sl.bottom ?? []);
  const gap = bottom.size ? Math.min(free, (sl.maxGap ?? Infinity) * ch) : 0;
  const all = (free - gap) * (sl.share ?? 0.5);
  return { all, low: all + gap, bottom };
}

/* ------------------------------------------------------------------ hit-testing */

export interface Hit {
  pile: PileId;
  /** Card index in the pile, or -1 for an empty pile / the slot. */
  index: number;
}

/** Overlapping layouts: a touch this close to a card (in card widths) still hits it (≈ 7 px on 36 px cards). */
export const HIT_SLOP = 0.2;

const inside = (r: Rect, x: number, y: number): boolean => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/**
 * Cards lying exactly under the card two above them (stock, foundations, the hidden part
 * of the waste): their resting shadows would add up to a dark halo, so the view hides
 * them. Every pile keeps the shadow on its top two cards.
 */
export function buriedCards(L: BoardLayout, s: GameState): Set<CardId> {
  const out = new Set<CardId>();
  for (const [id, g] of L.piles) {
    const cards = s.piles[id] ?? [];
    for (let i = 0; i + 2 < cards.length; i++) {
      const a = g.cards[i];
      const b = g.cards[i + 2];
      if (a && b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5) out.add(cards[i] as CardId);
    }
  }
  return out;
}

/**
 * Overlapping layouts (`L.overlapping`: pyramid rows, peaks): top cards whose centre art would only
 * peek out as slivers between the cards lying on them (another pile's top card with a higher z
 * whose rectangle intersects), so BoardView hides it (`covered`). A card that shows at least half
 * of its centre area (`CENTRE_BOX`, e.g. one of its two covering cards is gone) keeps its art: a
 * half court picture reads as a card, a blank face with a lone corner index looked broken (review
 * D8). Empty set for every other layout.
 */
export function coveredCards(L: BoardLayout, s: GameState): Set<CardId> {
  const out = new Set<CardId>();
  if (!L.overlapping) return out;
  const tops: { c: CardId; x: number; y: number; z: number }[] = [];
  for (const [id, g] of L.piles) {
    const cards = s.piles[id] ?? [];
    const c = cards[cards.length - 1];
    const q = g.cards[cards.length - 1];
    if (c === undefined || !q) continue;
    tops.push({ c, x: q.x, y: q.y, z: L.cards[c]?.z ?? 0 });
  }
  for (const a of tops) {
    const over: Rect[] = [];
    for (const b of tops) {
      if (b.z <= a.z || Math.abs(a.x - b.x) >= L.cw - 0.5 || Math.abs(a.y - b.y) >= L.ch - 0.5) continue;
      over.push({ x: b.x, y: b.y, w: L.cw, h: L.ch });
    }
    if (over.length && centreShown(a, over, L.cw, L.ch) < 0.5) out.add(a.c);
  }
  return out;
}

/** Cards on piles whose cards are out of play (`PileSpec.spent`: Pyramide's "Abgeräumt"). */
export function spentCards(L: BoardLayout, s: GameState): Set<CardId> {
  const out = new Set<CardId>();
  for (const [id, g] of L.piles) if (g.spec.spent) for (const c of s.piles[id] ?? []) out.add(c);
  return out;
}

/** The centre art's box (pip in the lower part, court picture) as fractions of the card. */
export const CENTRE_BOX = { x0: 0.12, x1: 0.88, y0: 0.38, y1: 0.92 } as const;

/** Share (0…1) of a card's centre box at (a.x, a.y) that none of `over` hides (8 × 8 samples). */
function centreShown(a: { x: number; y: number }, over: readonly Rect[], cw: number, ch: number): number {
  const N = 8;
  let shown = 0;
  for (let i = 0; i < N; i++) {
    const x = a.x + cw * (CENTRE_BOX.x0 + ((CENTRE_BOX.x1 - CENTRE_BOX.x0) * (i + 0.5)) / N);
    for (let j = 0; j < N; j++) {
      const y = a.y + ch * (CENTRE_BOX.y0 + ((CENTRE_BOX.y1 - CENTRE_BOX.y0) * (j + 0.5)) / N);
      if (!over.some((r) => inside(r, x, y))) shown++;
    }
  }
  return shown / (N * N);
}

/**
 * What is under (x, y)? Uses pile rectangles, not DOM targets, so cards that are still
 * flying or partly hidden never confuse it. Within a fanned pile every card owns the
 * strip from its own top edge to the next card's top edge (the top card owns its whole
 * face), so buried face-up cards are easy to grab. Overlapping layouts (`L.overlapping`)
 * first look for the topmost card (highest z) under the point, then for the nearest top card
 * within HIT_SLOP; an empty `noSlot` pile is never hit.
 */
export function hitTest(L: BoardLayout, s: GameState, x: number, y: number): Hit | null {
  // overlapping piles (pyramid rows, peaks; LayoutSpec.overlapping): the topmost card under the point wins
  if (L.overlapping) {
    let top: { pile: PileId; index: number; z: number } | null = null;
    for (const [id, g] of L.piles) {
      const cards = s.piles[id] ?? [];
      for (let j = 0; j < cards.length; j++) {
        const q = g.cards[j];
        const z = L.cards[cards[j] as CardId]?.z ?? 0;
        if (!q || !inside({ x: q.x, y: q.y, w: L.cw, h: L.ch }, x, y) || (top && top.z >= z)) continue;
        // only tableau-like fans let you grab a buried card; elsewhere a touch means the top card
        const fanned = g.spec.fan !== 'none' && g.spec.kind === 'tableau';
        top = { pile: id, index: fanned ? j : cards.length - 1, z };
      }
    }
    if (top) return { pile: top.pile, index: top.index };
    // no card under the point: the nearest top card within HIT_SLOP card widths (small cards in
    // overlapping rows, a thumb landing just below the base row; review D7), the upper one on a tie
    const slop = HIT_SLOP * L.cw;
    let near: { pile: PileId; index: number; d: number; z: number } | null = null;
    for (const [id, g] of L.piles) {
      const cards = s.piles[id] ?? [];
      const q = g.cards[cards.length - 1];
      if (!q) continue;
      const dx = Math.max(q.x - x, 0, x - (q.x + L.cw));
      const dy = Math.max(q.y - y, 0, y - (q.y + L.ch));
      const d = Math.hypot(dx, dy);
      const z = L.cards[cards[cards.length - 1] as CardId]?.z ?? 0;
      if (d > slop || (near && (d > near.d + 0.01 || (Math.abs(d - near.d) <= 0.01 && near.z >= z)))) continue;
      near = { pile: id, index: cards.length - 1, d, z };
    }
    if (near) return { pile: near.pile, index: near.index };
  }
  let best: { id: PileId; d: number } | null = null;
  for (const [id, g] of L.piles) {
    if (!inside(g.hit, x, y)) continue;
    // a position without a slot (PileSpec.noSlot) is only ever hit through its card
    if (g.spec.noSlot && !(s.piles[id] ?? []).length) continue;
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

/* ------------------------------------------------------------------ magnet */

/**
 * Where a card dropped on `pile` would come to rest (approximately: the next fan step
 * after the top card, the slot for an empty or stacked pile). Used for the drag
 * magnet; the hint outline takes the real place from a layout after the move (hint-frames.ts).
 */
export function landingRect(L: BoardLayout, pile: PileId): Rect | null {
  const g = L.piles.get(pile);
  if (!g) return null;
  const n = g.cards.length;
  const top = g.cards[n - 1];
  if (!top) return { ...g.slot };
  const { dx, dy } = axis(g.spec.fan);
  if (!dx && !dy) return { x: top.x, y: top.y, w: L.cw, h: L.ch };
  const unit = dy ? L.ch : L.cw;
  const pref = (g.spec.fanStep?.faceUp ?? 0) * unit;
  const prev = g.cards[n - 2];
  const last = prev ? Math.abs(dy ? top.y - prev.y : top.x - prev.x) : 0;
  // compressed fans: the last step is the best guess, but a card never lands closer than half a step
  const step = last > 0 ? Math.min(pref || last, Math.max(last, pref * 0.5)) : pref;
  return { x: top.x + dx * step, y: top.y + dy * step, w: L.cw, h: L.ch };
}

export interface MagnetResult {
  pile: PileId | null;
  /** True if the choice came from the magnet radius (snap), false for plain overlap. */
  locked: boolean;
}

/**
 * Best drop target for a dragged card at `rect` (design.md §3 "Magnet"): if the card
 * centre is within `radius · cw` of a valid target's landing spot (or of its top card),
 * the nearest one wins and stays locked while the centre is within 1.25 × the radius
 * (hysteresis against flicker between neighbours). Otherwise the overlap rule decides.
 */
export function magnetTarget(L: BoardLayout, candidates: readonly PileId[], rect: Rect, prev: PileId | null = null, radius = 0.45): MagnetResult {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const r = radius * L.cw;
  let best: PileId | null = null;
  let bestD = Infinity;
  let prevD = Infinity;
  for (const id of candidates) {
    const land = landingRect(L, id);
    if (!land) continue;
    let d = Math.hypot(land.x + land.w / 2 - cx, land.y + land.h / 2 - cy);
    const g = L.piles.get(id);
    const top = g?.cards[g.cards.length - 1];
    if (top) d = Math.min(d, Math.hypot(top.x + L.cw / 2 - cx, top.y + L.ch / 2 - cy));
    if (id === prev) prevD = d;
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  if (prev !== null && prevD <= r * 1.25 && candidates.includes(prev)) return { pile: prev, locked: true };
  if (best !== null && bestD <= r) return { pile: best, locked: true };
  return { pile: dropTarget(L, candidates, rect, cx, cy), locked: false };
}

/**
 * The pile a drag released (or hovering) at `rect` plays to: the magnet / overlap choice among
 * the valid `targets` (`magnetTarget`), else the "forgiving foundation drop": when the card
 * lies over a foundation that is not a valid target (another suit's slot, any pile of `L`
 * except `exclude`, normally the source pile) and exactly one valid target is a foundation,
 * that one. Null = no move. Used by the drag preview and the drop alike.
 */
export function resolveDrop(L: BoardLayout, targets: readonly PileId[], rect: Rect, prevHot: PileId | null = null, exclude: PileId | null = null): PileId | null {
  const hit = magnetTarget(L, targets, rect, prevHot).pile;
  if (hit !== null) return hit;
  const all = [...L.piles.keys()].filter((id) => id !== exclude);
  const under = dropTarget(L, all, rect, rect.x + rect.w / 2, rect.y + rect.h / 2);
  if (under === null || L.piles.get(under)?.spec.kind !== 'foundation' || targets.includes(under)) return null;
  const homes = targets.filter((id) => L.piles.get(id)?.spec.kind === 'foundation');
  return homes.length === 1 ? (homes[0] as PileId) : null;
}
