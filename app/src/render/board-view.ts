/**
 * Board view: one persistent DOM element per card, positioned with transforms only.
 *
 * - `render(state)` lays the board out (layout-engine) and moves every CHANGED card to its
 *   spot; cards whose place did not change are not touched (their running flights go on).
 *   Moves are FLIP animations with the Web Animations API that start from where the card
 *   is *visually* right now – mid-flight (computed from the animation's progress, no
 *   style read), mid-drag, lifted or tilted.
 * - The inline transform always holds the card's FINAL place; animations only overlay
 *   it. So cancelling any animation leaves the card exactly at its model position.
 * - Flying cards sit at z = FLY_Z + final z until their own flight ends, so a card can
 *   never slip under the cards it lands on (or under any resting card on its way: resting z
 *   stays below FLY_Z); the final z is committed when it lands.
 * - Flips use scaleX on the inner element plus a face swap at the midpoint (no 3D:
 *   cheaper, no backface glitches in Samsung Internet).
 * - Motion level (design.md §3): 'normal' = everything; 'reduced' = cards jump, flips are
 *   a 120 ms crossfade, the deal fades in, no tilt/shake/ripple; 'off' = nothing moves.
 * - `render(…, { animate: false })` is the universal "settle": it cancels every running
 *   animation and effect and puts every card exactly on its model place.
 */

import { RANK_LABELS_DE, cardName, faceOf, isRed, rankOf, suitOf, type CardId, type FaceTable } from '../engine/card';
import type { LayoutSpec, Orientation } from '../engine/pile';
import type { GameState, PileId } from '../engine/state';
import { faceMarkup } from './card-art';
import { afterHint, hintFrames, type HintFrames, type HintView } from './hint-frames';
import { buriedCards, chooseOrientation, coveredCards, computeLayout, spentCards, type BoardLayout, type CardPos, type LayoutTuning, type Rect, type Viewport } from './layout-engine';
import { EASE, MOTION, approach, liftScaleAt, stackTrailK, tiltDecay, tiltFor, type MotionLevel } from './motion';

export type FxEvent = 'pick' | 'place' | 'nope' | 'flip' | 'draw' | 'recycle' | 'foundation' | 'suitComplete' | 'chain';
/**
 * What a card's arrival sounds like (by the piles it left and reached). 'complete' = the top card
 * of a collected run (RenderOptions.collect): only the suit-complete sound. 'chain' = a card
 * reaching a `land: 'chain'` pile from a non-stock pile (TriPeaks/Golf waste, Pyramide's
 * "Abgeräumt"): the rising chain note, never the King sweep.
 */
export type LandFx = 'place' | 'draw' | 'recycle' | 'foundation' | 'complete' | 'chain';
export type FxContext = 'player' | 'deal' | 'auto' | 'undo';

export interface RenderOptions {
  /** Animate changes (default true; ignored when motion is off). */
  animate?: boolean;
  /** Flight duration in ms, or a function of the travel distance in px. */
  duration?: number | ((dist: number) => number);
  /** Easing of the flights (default --ease-out). */
  easing?: string;
  /** Extra start delay per card (deal animation, sequences). */
  delay?: (c: CardId, p: CardPos) => number;
  /** Start every card from this pile's slot, face down (deal animation). */
  dealFrom?: PileId;
  /**
   * Like `dealFrom`, but from a point in board px (top-left of the card), for games without
   * a stock: every card starts there face down with a small random tilt. Ignored with `dealFrom`.
   */
  dealOrigin?: { x: number; y: number };
  /** Cards that move AND turn over do it on arrival (deal), not during the flight. */
  flipOnArrival?: boolean;
  /** Start of flips of cards that do not move, in ms (default: 60 ms after the last landing). */
  flipAt?: number;
  /** Foundation landing pulse + ripple (default true). */
  land?: boolean;
  /** Who caused this (sound/haptics: no vibration for deal, auto and undo). */
  context?: FxContext;
  /**
   * Leave lifted/dragged cards alone (they are about to be played: their flight must
   * start from where the finger left them, not from a snap).
   */
  keepHeld?: boolean;
  /**
   * Foundation piles that receive a collected run (Spider, a finished K→A run): cards moving into
   * one start `index in the pile × MOTION.collectStagger` ms after the first (bottom card first),
   * fly `MOTION.collectTravel` ms, and only the pile's top card gets the landing effects (pulse,
   * ripple, king sweep) and one 'suitComplete'; the other arrivals are silent.
   */
  collect?: PileId[];
  /**
   * Chain length after this move (GameModule.chain): a card landing on a `land: 'chain'` pile from
   * a non-stock pile sounds 'chain' with it as the count (the pitch), once per render, and gets a
   * pulse (no ripple, no King sweep).
   */
  chain?: number;
}

/**
 * Layers inside the board (its own stacking context). Resting cards use pile order × zStride +
 * index + 1 (layout-engine `zStrideFor`: 200 up to 19 piles, ⌊3800 / piles⌋ beyond, e.g. 126 for
 * Pyramide's 30+ piles), so every resting z stays below 3 800 < FLY_Z; flights stay below DRAG_Z
 * (max FLY_Z + 3 999; a collected card leaving its column: FLY_Z + COLLECT_Z + index). The win
 * rosette uses 4000+ (no flights then), the auto-complete button 9000 and the celebration canvas
 * 9100 (board.css).
 */
const FLY_Z = 4000;
/** Above FLY_Z: a collected card once it leaves its column (above any resting z, < 3800). */
const COLLECT_Z = 3800;
const DRAG_Z = 8000;

interface Vis {
  x: number;
  y: number;
  rot: number;
  sc: number;
}

interface Target {
  x: number;
  y: number;
  z: number;
  up: boolean;
  pile: PileId;
}

interface Flight {
  anim: Animation;
  from: Vis;
  to: Vis;
  /** Above the resting cards (a card that only changes its size stays where it lies). */
  lifted: boolean;
  /** Sound/haptics event due when this card lands (carried over when a new render retargets it). */
  fx?: LandFx;
  ctx?: FxContext;
  /** With fx 'chain': the chain length it sounds. */
  chain?: number;
}

interface DragState {
  cards: CardId[];
  base: { x: number; y: number }[];
  pos: { x: number; y: number }[];
  dx: number;
  dy: number;
  lift: number;
  liftFrom: number;
  liftTo: number;
  liftT: number;
  t0: number;
  last: number;
  angle: number;
  vx: number;
  sampleT: number;
  sampleX: number;
  dirty: boolean;
  raf: number;
}

/** Suit, colour and court classes of a card element showing `face`. */
const FACE_CLASSES = ['s0', 's1', 's2', 's3', 'red', 'court', 'ace'];
function faceClasses(face: CardId): string[] {
  const r = rankOf(face);
  const out = [`s${suitOf(face)}`];
  if (isRed(face)) out.push('red');
  if (r > 10) out.push('court');
  else if (r === 1) out.push('ace');
  return out;
}

/**
 * One card element: `.card` (positioned; its ::before/::after are the rest and lifted
 * shadows, whose OPACITY changes) > `.cin` (flip, pulse, shake) > `.front` + `.back`.
 * `face` = the face it shows (GameModule.faces, e.g. 1-suit Spider); `data-card` stays the id.
 */
export function createCardElement(c: CardId, labels: readonly string[] = RANK_LABELS_DE, face: CardId = c, withFront = true): { el: HTMLElement; inner: HTMLElement } {
  const el = document.createElement('div');
  el.className = `card down ${faceClasses(face).join(' ')}`;
  el.dataset.card = String(c);
  el.setAttribute('aria-hidden', 'true');
  el.title = cardName(face);
  const inner = document.createElement('div');
  inner.className = 'cin';
  // withFront false: an empty front (BoardView fills it when the card first turns face up)
  inner.innerHTML = `<div class="front">${withFront ? faceMarkup(face, labels[rankOf(face)] ?? '?') : ''}</div><div class="back"></div>`;
  el.append(inner);
  return { el, inner };
}

/** Changes the index letters of an existing card element showing `face` (Beschriftung setting). */
export function relabelCard(el: HTMLElement, face: CardId, labels: readonly string[]): void {
  const label = labels[rankOf(face)] ?? '?';
  for (const rk of el.querySelectorAll<HTMLElement>('.rk')) if (rk.textContent !== label) rk.textContent = label;
}

const RECYCLE_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg>';
/** Free cell well: a small open tray (rounded square with a slot line). */
const CELL_SVG =
  '<svg class="tray" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="3"/><path d="M8 10.5h8"/></svg>';
/** Foundation with a fixed suit: the suit symbol from the sprite in index.html (#s0 … #s3). */
const suitGhost = (suit: number): string => `<svg class="suit-ghost" viewBox="0 0 100 100" aria-hidden="true"><use href="#s${suit}"/></svg>`;

/** Glyph markup of an empty free cell ('cell') or a fixed-suit foundation ('suit'); '' otherwise. Also used by the launcher art. */
export function slotGlyph(hint: 'cell' | 'suit', suit?: number): string {
  if (hint === 'cell') return CELL_SVG;
  return suit === undefined ? '' : suitGhost(suit);
}

/** The sound/haptic events of an arrival (a king on a foundation also completes its suit; a chain link never does). */
function landEvents(fx: LandFx, c: CardId): FxEvent[] {
  if (fx === 'complete') return ['suitComplete'];
  return fx === 'foundation' && rankOf(c) === 13 ? ['foundation', 'suitComplete'] : [fx];
}

/**
 * The sound of a card arriving: a chain link (onto a `land: 'chain'` pile, not from the stock), on
 * a foundation, coming off / going back to the stock, else a plain place. A card moving between
 * two talon piles (Pyramide's draw: the open card onto the waste while the next one opens) is
 * part of the draw: it sounds 'draw' too, so the two landings merge into one sound and one buzz.
 */
export function landFx(fromKind: string | undefined, toKind: string | undefined, toLand?: 'chain'): LandFx {
  if (toLand === 'chain' && fromKind !== 'stock' && toKind !== 'stock') return 'chain';
  if (toKind === 'foundation') return 'foundation';
  // cards going back onto the stock: the waste turned over (or an undone draw)
  if (toKind === 'stock') return 'recycle';
  if (fromKind === 'stock') return 'draw';
  if (fromKind === 'waste' && toKind === 'waste') return 'draw';
  return 'place';
}

const r2 = (n: number): number => Math.round(n * 100) / 100;
const restTransform = (x: number, y: number): string => `translate3d(${r2(x)}px,${r2(y)}px,0)`;
const fullTransform = (v: Vis): string => `translate3d(${r2(v.x)}px,${r2(v.y)}px,0) rotate(${r2(v.rot)}deg) scale(${r2(v.sc)})`;

/** Strength of the lifted shadow (CSS `--lift`) of each card in a group of `n`: overlapping ones add up, so big groups get less each. */
const groupShadow = (n: number): string => (n <= 5 ? '1' : Math.max(0.3, 5 / n).toFixed(2));

export class BoardView {
  readonly el: HTMLElement;
  layout: BoardLayout | null = null;
  motion: MotionLevel = 'normal';
  tuning: Partial<LayoutTuning> = {};
  /** Extra layer for overlays (auto-complete button, celebration canvas). */
  readonly overlay: HTMLElement;
  /**
   * Sound/haptics hook (src/app/feedback.ts): pick-up, landings (place / draw / foundation /
   * suitComplete), flips in place, invalid moves. Fired for every motion level, at the
   * moment the card visibly arrives; each event at most once per render.
   */
  onFx: ((e: FxEvent, c: CardId | null, ctx: FxContext, count?: number) => void) | null = null;

  private cards: HTMLElement[] = [];
  private inners: HTMLElement[] = [];
  private fronts: HTMLElement[] = [];
  private backs: HTMLElement[] = [];
  private slots = new Map<PileId, HTMLElement>();
  private tgt: (Target | undefined)[] = [];
  private vis: Vis[] = [];
  private shownUp: boolean[] = [];
  /**
   * Cards whose front markup exists. Fronts are built when a card first shows its face (a face
   * that is never seen costs nothing: Spider opens with 94 of 104 cards face down).
   */
  private frontBuilt: boolean[] = [];
  /** Cards that currently carry the `deep` class (no resting shadow, see buriedCards). */
  private deep = new Set<CardId>();
  /** Cards that currently carry the `covered` class (no centre art, see coveredCards). */
  private covered = new Set<CardId>();
  /** Cards that currently carry the `spent` class (on a `PileSpec.spent` pile, drawn dimmed). */
  private spent = new Set<CardId>();
  private dirty: boolean[] = [];
  private flights: (Flight | null)[] = [];
  private flips: Animation[][] = [];
  private running = new Set<Animation>();
  private fxEls = new Set<HTMLElement>();
  private timers = new Set<number>();
  private drag: DragState | null = null;
  /** Cards lifted by a press and not yet put back by a render. */
  private held = new Set<CardId>();
  private labels: readonly string[] = RANK_LABELS_DE;
  /** Displayed face per card id (null = the ids are the faces). */
  private faces: FaceTable | null = null;
  /** Called every drag frame with the lead card's rectangle (target preview). */
  private dragFrameCb: ((r: Rect) => void) | null = null;

  constructor(
    el: HTMLElement,
    private readonly specFor: (o: Orientation) => LayoutSpec,
    nCards: number,
    faces?: FaceTable,
  ) {
    this.el = el;
    el.classList.add('board');
    this.overlay = document.createElement('div');
    this.faces = faces ?? null;
    for (let c = 0; c < nCards; c++) {
      const { el: ce, inner } = createCardElement(c, RANK_LABELS_DE, faceOf(this.faces, c), false);
      this.cards.push(ce);
      this.inners.push(inner);
      this.fronts.push(inner.firstElementChild as HTMLElement);
      this.backs.push(inner.lastElementChild as HTMLElement);
      this.shownUp.push(false);
      this.frontBuilt.push(false);
      this.dirty.push(true);
      this.flights.push(null);
      this.flips.push([]);
      this.vis.push({ x: 0, y: 0, rot: 0, sc: 1 });
      el.append(ce);
    }
  }

  /** Index letters (Settings → Karten → Beschriftung); applies at once. */
  setLabels(labels: readonly string[]): void {
    if (labels === this.labels) return;
    this.labels = labels;
    this.cards.forEach((el, c) => {
      if (this.frontBuilt[c]) relabelCard(el, faceOf(this.faces, c), labels);
    });
  }

  /** Builds the front of card `c` (face and labels of now) the first time it is needed. */
  private ensureFront(c: CardId): void {
    if (this.frontBuilt[c]) return;
    this.frontBuilt[c] = true;
    const face = faceOf(this.faces, c);
    (this.fronts[c] as HTMLElement).innerHTML = faceMarkup(face, this.labels[rankOf(face)] ?? '?');
  }

  /** The face card `c` shows. */
  faceOf(c: CardId): CardId {
    return faceOf(this.faces, c);
  }

  /**
   * Switches the face table (a new game with other options, e.g. 1 → 2 suits). Only the cards
   * whose face changes get a new front (classes, title, markup); labels are kept.
   */
  setFaces(faces: FaceTable | null): void {
    if (faces === this.faces) return;
    const old = this.faces;
    this.faces = faces;
    this.cards.forEach((el, c) => {
      const face = faceOf(faces, c);
      if (face === faceOf(old, c)) return;
      el.classList.remove(...FACE_CLASSES);
      el.classList.add(...faceClasses(face));
      el.title = cardName(face);
      if (!this.frontBuilt[c]) return; // built with the new face when it first shows
      const front = this.fronts[c] as HTMLElement;
      front.innerHTML = faceMarkup(face, this.labels[rankOf(face)] ?? '?');
    });
  }

  /* ------------------------------------------------------------ geometry */

  viewport(): Viewport {
    const width = this.el.clientWidth;
    const height = this.el.clientHeight;
    const landscape = chooseOrientation(width, height) === 'landscape';
    // Keep cards away from the screen edges: Android's Back swipe starts there.
    const padX = landscape ? 20 : Math.max(6, Math.round(width * 0.02));
    return { width, height, padX, padTop: landscape ? 8 : 6, padBottom: 6 };
  }

  /** Where every card goes for `state`; `fresh`: as if nothing were on the screen yet (a deal). */
  computeLayout(state: GameState, fresh = false): BoardLayout {
    const vp = this.viewport();
    const spec = this.specFor(chooseOrientation(vp.width, vp.height));
    const keep = fresh ? undefined : this.layout?.cw;
    return computeLayout(spec, state, vp, keep === undefined ? this.tuning : { ...this.tuning, keepCw: keep });
  }

  cardElement(c: CardId): HTMLElement | undefined {
    return this.cards[c];
  }

  slotElement(id: PileId): HTMLElement | undefined {
    return this.slots.get(id);
  }

  /** Count badges by pile (PileSpec.countBadge). */
  private badges = new Map<PileId, HTMLElement>();

  /**
   * The number of `fanGroup` groups left, in the top card's bottom-right corner (hidden when the pile is
   * empty). It jumps to the new top at once; flying cards pass over it.
   */
  private syncBadges(L: BoardLayout, state: GameState): void {
    for (const [id, g] of L.piles) {
      if (!g.spec.countBadge || !g.spec.fanGroup) continue;
      let b = this.badges.get(id);
      if (!b) {
        b = document.createElement('span');
        b.className = 'count-badge';
        b.dataset.pile = id;
        b.setAttribute('aria-hidden', 'true');
        this.el.append(b);
        this.badges.set(id, b);
      }
      const n = Math.ceil((state.piles[id]?.length ?? 0) / g.spec.fanGroup);
      const top = g.cards[g.cards.length - 1];
      const topCard = state.piles[id]?.at(-1);
      b.hidden = n === 0 || !top || topCard === undefined;
      if (b.hidden || !top || topCard === undefined) continue;
      // above its own pile's cards (z = pile order × zStride + index), below later piles, flights and drags
      const zs = L.zStride;
      const z = String(Math.floor((L.cards[topCard]?.z ?? 0) / zs) * zs + zs - 1);
      if (b.style.zIndex !== z) b.style.zIndex = z;
      const text = String(n);
      if (b.textContent !== text) b.textContent = text;
      const tr = `translate3d(${top.x + L.cw}px,${top.y + L.ch}px,0)`;
      if (b.style.transform !== tr) b.style.transform = tr;
    }
    for (const [id, b] of this.badges) {
      if (L.piles.get(id)?.spec.countBadge) continue;
      b.remove();
      this.badges.delete(id);
    }
  }

  /**
   * Words for a `PileSpec.passCaption` ("Durchgang 2 von 3"), set by the game screen (i18n lives
   * outside the renderer). Without it such a pile shows no caption.
   */
  captionText: ((pass: number, of: number) => string) | null = null;

  /** Slot captions by pile (PileSpec.caption / passCaption). */
  private caps = new Map<PileId, HTMLElement>();

  /**
   * The small words at a slot: a fixed `caption` ("Abgeräumt") or the pass caption, whose number
   * follows `state.counters` (recycle, undo, a new deal). Side per orientation and hand.
   */
  private syncCaptions(L: BoardLayout, state: GameState): void {
    for (const [id, g] of L.piles) {
      const slot = this.slots.get(id);
      if (!slot) continue;
      const pc = g.spec.passCaption;
      const text = pc ? (this.captionText?.(Math.max(1, state.counters[pc.counter] ?? 1), pc.of) ?? '') : (g.spec.caption ?? '');
      let cap = this.caps.get(id);
      if (cap && cap.parentElement !== slot) {
        this.caps.delete(id);
        cap = undefined;
      }
      if (!text) {
        cap?.remove();
        this.caps.delete(id);
        continue;
      }
      if (!cap) {
        cap = document.createElement('span');
        cap.className = 'slot-cap';
        slot.append(cap);
        this.caps.set(id, cap);
      }
      if (cap.textContent !== text) cap.textContent = text;
      if (pc) cap.dataset.pass = '';
      else delete cap.dataset.pass;
      const side = g.spec.captionSide ?? 'below';
      if (cap.dataset.side !== side) cap.dataset.side = side;
      const align = g.spec.captionAlign ?? 'center';
      if (cap.dataset.align !== align) cap.dataset.align = align;
    }
  }

  /** True while any flight, flip, board effect or effect timer (the "nope" flash) is running (not the win celebration). */
  get animating(): boolean {
    return this.running.size > 0 || this.timers.size > 0;
  }

  /* ------------------------------------------------------------ render */

  private ensureSlots(L: BoardLayout): void {
    for (const [id, g] of L.piles) {
      // pyramid and peak positions (PileSpec.noSlot): no outline when empty
      if (g.spec.noSlot) continue;
      let s = this.slots.get(id);
      if (!s) {
        s = document.createElement('div');
        s.className = 'slot';
        s.dataset.pile = id;
        s.dataset.kind = g.spec.kind;
        s.setAttribute('aria-hidden', 'true');
        const hint = g.spec.emptyHint ?? 'none';
        s.dataset.hint = hint;
        if (hint === 'recycle') s.innerHTML = RECYCLE_SVG;
        else if (hint === 'A' || hint === 'K') s.textContent = hint;
        else if (hint === 'cell' || hint === 'suit') s.innerHTML = slotGlyph(hint, g.spec.suit);
        this.el.prepend(s);
        this.slots.set(id, s);
      }
      const tr = `translate3d(${g.slot.x}px,${g.slot.y}px,0)`;
      if (s.style.transform !== tr) s.style.transform = tr;
    }
    // piles that the options removed (e.g. fewer free cells in the next game)
    if (this.slots.size > L.piles.size) {
      for (const [id, s] of this.slots) {
        if (L.piles.has(id) && !L.piles.get(id)?.spec.noSlot) continue;
        s.remove();
        this.slots.delete(id);
      }
    }
  }

  /** Where card `c` is drawn right now (mid-flight: from the animation's progress). */
  private visualOf(c: CardId): Vis {
    const f = this.flights[c];
    if (f) {
      const p = f.anim.effect?.getComputedTiming().progress;
      if (typeof p === 'number') {
        const k = p;
        return {
          x: f.from.x + (f.to.x - f.from.x) * k,
          y: f.from.y + (f.to.y - f.from.y) * k,
          rot: f.from.rot + (f.to.rot - f.from.rot) * k,
          sc: f.from.sc + (f.to.sc - f.from.sc) * k,
        };
      }
      return f.to;
    }
    return this.vis[c] as Vis;
  }

  /** `v` for cards that are `k` times smaller than when it was drawn: the same place and size on the screen. */
  private zoomed(v: Vis, k: number, L: BoardLayout): Vis {
    if (k === 1) return v;
    // (cards scale around their centre)
    return { x: v.x + (L.cw * (k - 1)) / 2, y: v.y + (L.ch * (k - 1)) / 2, rot: v.rot, sc: v.sc * k };
  }

  private stopCard(c: CardId): void {
    const f = this.flights[c];
    if (f) {
      this.flights[c] = null;
      f.anim.cancel();
    }
    const fl = this.flips[c] as Animation[];
    if (fl.length) {
      this.flips[c] = [];
      for (const a of fl) a.cancel();
    }
  }

  /**
   * Moves every card to its place for `state`. Resolves when all animations started
   * by this call have ended or were cancelled (immediately without animation).
   */
  render(state: GameState, o: RenderOptions = {}): Promise<void> {
    const before = this.layout;
    const L = this.computeLayout(state, !!(o.dealFrom || o.dealOrigin));
    this.layout = L;
    const st = this.el.style;
    st.setProperty('--cw', `${L.cw}px`);
    st.setProperty('--ch', `${L.ch}px`);
    st.setProperty('--r', `${L.radius}px`);
    // Big cards (tablets): full pip layouts and the mirrored bottom index (design.md §2).
    this.el.classList.toggle('lg', L.cw >= 72);
    // Narrow cards on many-column boards (LayoutSpec.bigIndex): the bigger index.
    this.el.classList.toggle('bigix', L.bigIndex);
    this.el.classList.toggle('land', L.orientation === 'landscape');
    this.ensureSlots(L);
    this.syncCaptions(L, state);
    this.syncBadges(L, state);
    const level = this.motion;
    const animate = (o.animate ?? true) && level !== 'off';
    const travel = animate && level === 'normal';
    const dealSlot: { x: number; y: number } | undefined = !animate ? undefined : o.dealFrom ? L.piles.get(o.dealFrom)?.slot : o.dealOrigin;
    // an explicit settle (or a new deal) ends everything; with motion off, renders just jump
    if (o.animate === false || dealSlot) {
      // cards snapped mid-flight have landed now (a quick next tap must not swallow their sound)
      if (!dealSlot) this.flushLandings();
      this.stopAll();
    }
    const ctx = o.context ?? 'player';
    // Sound/haptics. A settle and the deal are silent here (the game screen sounds the
    // deal); otherwise each event once per render, when its first card arrives.
    const quiet = o.animate === false || ctx === 'deal';
    const said = new Set<FxEvent>();
    const say = (e: FxEvent, c: CardId, cx: FxContext = ctx, n?: number): void => {
      if (quiet || said.has(e)) return;
      said.add(e);
      if (e === 'chain') this.onFx?.(e, c, cx, n ?? 1);
      else this.onFx?.(e, c, cx);
    };
    const arrive = (c: CardId, ev: LandFx, cx: FxContext = ctx, n?: number): void => {
      for (const e of landEvents(ev, c)) say(e, c, cx, n);
    };
    const collect = o.collect?.length ? new Set<PileId>(o.collect) : null;
    /** Top card of a collect pile (the only one with landing effects). */
    const collectTop = (p: CardPos): boolean => !!collect?.has(p.pile) && p.index === (state.piles[p.pile]?.length ?? 0) - 1;
    // The cards change their size (long columns, `--cw`): each one glides from its old size as well. Cards
    // that stay in their pile do so where they lie; only the ones that change piles are lifted over them.
    const zoom = travel && !dealSlot && before && Math.abs(before.cw - L.cw) > 0.5 ? before.cw / L.cw : 1;
    const durOf = (dist: number): number => (typeof o.duration === 'function' ? o.duration(dist) : (o.duration ?? MOTION.dropMs));
    const easing = o.easing ?? EASE.out;
    const waits: Promise<unknown>[] = [];

    // pass 1: what changes, and from where
    interface Change {
      c: CardId;
      p: CardPos;
      from: Vis;
      wasUp: boolean;
      moved: boolean;
      /** Moves above the resting cards, with the lifted shadow. */
      lifted: boolean;
      delay: number;
      dur: number;
      ev: LandFx | undefined;
      /** With ev 'chain': the chain length it sounds (this render's, or the one a retargeted flight carries). */
      chainN: number | undefined;
      /** Moving into a collect pile: z before the flight starts (the column's order), else null. */
      waitZ: number | null;
    }
    const changes: Change[] = [];
    let landAt = 0;
    for (let c = 0; c < this.cards.length; c++) {
      const p = L.cards[c];
      const el = this.cards[c] as HTMLElement;
      if (!p) {
        if (el.style.display !== 'none') {
          this.stopCard(c);
          el.style.display = 'none';
        }
        this.tgt[c] = undefined;
        continue;
      }
      if (o.keepHeld && this.held.has(c)) continue;
      const prev = this.tgt[c];
      const same = zoom === 1 && !this.dirty[c] && !dealSlot && !!prev && Math.abs(prev.x - p.x) < 0.5 && Math.abs(prev.y - p.y) < 0.5 && prev.z === p.z && prev.up === p.faceUp;
      if (same) continue;
      if (el.style.display === 'none') el.style.display = '';
      const from: Vis = dealSlot
        ? { x: dealSlot.x, y: dealSlot.y, rot: p.pile === o.dealFrom ? 0 : (Math.random() * 2 - 1) * MOTION.dealTilt, sc: 1 }
        : this.zoomed(this.visualOf(c), zoom, L);
      const wasUp = dealSlot ? false : (this.shownUp[c] as boolean);
      const dist = Math.hypot(from.x - p.x, from.y - p.y);
      const moved = travel && (dist > 0.5 || Math.abs(from.rot) > 0.05 || Math.abs(from.sc - 1) > 0.002);
      const collecting = !!collect?.has(p.pile) && !!prev && prev.pile !== p.pile;
      const delay = travel ? (collecting ? p.index * MOTION.collectStagger : o.delay ? o.delay(c, p) : 0) : 0;
      const dur = moved ? (collecting ? MOTION.collectTravel : durOf(dist)) : 0;
      if (moved) landAt = Math.max(landAt, delay + dur);
      // a card that changes piles makes a sound when it arrives; one still flying keeps its due sound
      // (a collected run: only its top card, with the suit-complete sound)
      const changedPile = !collecting && !!prev && prev.pile !== p.pile;
      const ev = collecting
        ? collectTop(p)
          ? 'complete'
          : undefined
        : changedPile && prev
          ? landFx(this.kindOf(L, prev.pile), this.kindOf(L, p.pile), L.piles.get(p.pile)?.spec.land)
          : this.flights[c]?.fx;
      const chainN = ev !== 'chain' ? undefined : changedPile ? (o.chain ?? 1) : this.flights[c]?.chain;
      const lifted = zoom === 1 || !prev || prev.pile !== p.pile || !!this.flights[c]?.lifted;
      changes.push({ c, p, from, wasUp, moved, lifted, delay, dur, ev, chainN, waitZ: collecting && prev ? prev.z : null });
    }

    // pass 2: commit final places, start flights and flips
    const group = new Map<PileId, number>();
    for (const ch of changes) if (ch.moved && ch.lifted) group.set(ch.p.pile, (group.get(ch.p.pile) ?? 0) + 1);
    const flipStill = o.flipAt ?? (landAt > 0 ? landAt + MOTION.flipAfterLanding : 0);
    for (const ch of changes) {
      const { c, p, from, wasUp, moved, lifted, delay, dur, ev, chainN, waitZ } = ch;
      const el = this.cards[c] as HTMLElement;
      this.stopCard(c);
      this.held.delete(c);
      el.style.transform = restTransform(p.x, p.y);
      if (p.faceUp) this.ensureFront(c);
      el.classList.toggle('down', !p.faceUp);
      el.classList.remove('dragging');
      this.shownUp[c] = p.faceUp;
      this.dirty[c] = false;
      const to: Vis = { x: p.x, y: p.y, rot: 0, sc: 1 };
      this.vis[c] = to;
      this.tgt[c] = { x: p.x, y: p.y, z: p.z, up: p.faceUp, pile: p.pile };

      if (moved) {
        // A collected run waits in its column in the column's order (the King under the Queen)
        // and only takes its foundation order when it leaves, above everything still waiting
        // (the King, leaving last, lands on top).
        const collectZ = waitZ !== null && delay > 0;
        el.style.zIndex = String(collectZ ? FLY_Z + waitZ : waitZ !== null ? FLY_Z + COLLECT_Z + p.index : lifted ? FLY_Z + p.z : p.z);
        el.classList.toggle('flying', lifted);
        if (lifted) el.style.setProperty('--lift', groupShadow(group.get(p.pile) ?? 1));
        // dealt cards wait stacked on the stock: 28 lifted shadows there would add up
        el.classList.toggle('dealt', !!dealSlot);
        const anim = el.animate([{ transform: fullTransform(from) }, { transform: fullTransform(to) }], { duration: dur, delay, easing, fill: 'backwards' });
        const rec: Flight = { anim, from, to, lifted, ...(ev && !quiet ? { fx: ev, ctx } : {}), ...(chainN !== undefined ? { chain: chainN } : {}) };
        this.flights[c] = rec;
        if (collectZ)
          this.later(delay, () => {
            if (this.flights[c] === rec) el.style.zIndex = String(FLY_Z + COLLECT_Z + p.index);
          });
        const spec = this.layout?.piles.get(p.pile)?.spec;
        // a chain pile (PileSpec.land) pulses only for a chain link (not for a card drawn onto it)
        const pulse = spec?.land === 'chain' ? ev === 'chain' : spec?.kind === 'foundation';
        waits.push(
          this.track(anim, () => {
            if (this.flights[c] !== rec) return;
            this.flights[c] = null;
            el.style.zIndex = String(p.z);
            el.classList.remove('flying', 'dealt');
            // (a card that only took its new size has not landed)
            if (pulse && lifted && o.land !== false && (!collect?.has(p.pile) || collectTop(p))) this.landed(c, p.pile);
            if (ev) arrive(c, ev, ctx, chainN);
          }),
        );
      } else {
        el.style.zIndex = String(p.z);
        el.classList.remove('flying', 'dealt');
        // no flight (reduced motion / off, or no distance): it has arrived now
        if (ev) arrive(c, ev, ctx, chainN);
      }
      // a card turning over in place (revealed tableau card, undo turning it back): when the flip starts
      const flipsHere = !dealSlot && !ev && wasUp !== p.faceUp;

      if (dealSlot && level === 'reduced') {
        // reduced motion: the whole deal fades in at once
        waits.push(this.trackFlip(c, el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.reducedDealFade, easing: 'linear' })));
        continue;
      }
      if (flipsHere && !quiet && !said.has('flip')) {
        const at = travel ? (moved ? delay + dur * 0.3 : flipStill) : 0;
        if (at > 0) {
          said.add('flip');
          this.later(at, () => this.onFx?.('flip', c, ctx));
        } else say('flip', c);
      }
      if (!animate || wasUp === p.faceUp) continue;
      if (travel) {
        const at = moved ? (o.flipOnArrival ? delay + dur : delay + dur * 0.3) : flipStill;
        waits.push(this.flip(c, p.faceUp, at));
      } else {
        waits.push(this.crossfade(c, p.faceUp));
      }
    }
    this.updateDeep(state, L);
    // the board was laid out again (rotation, settings) while a hint shows: its outlines follow
    if (this.hint) {
      const f = this.framesOf(this.hint.view, state);
      if (f) this.hint.frames = f;
      this.drawHint();
    }
    return Promise.all(waits).then(() => undefined);
  }

  /** Hides the resting shadow of buried cards (a class change only where it differs). */
  private updateDeep(state: GameState, L: BoardLayout): void {
    const next = buriedCards(L, state);
    for (const c of this.deep) if (!next.has(c)) this.cards[c]?.classList.remove('deep');
    for (const c of next) if (!this.deep.has(c)) this.cards[c]?.classList.add('deep');
    this.deep = next;
    const cov = coveredCards(L, state);
    for (const c of this.covered) if (!cov.has(c)) this.cards[c]?.classList.remove('covered');
    for (const c of cov) if (!this.covered.has(c)) this.cards[c]?.classList.add('covered');
    this.covered = cov;
    const sp = spentCards(L, state);
    for (const c of this.spent) if (!sp.has(c)) this.cards[c]?.classList.remove('spent');
    for (const c of sp) if (!this.spent.has(c)) this.cards[c]?.classList.add('spent');
    this.spent = sp;
  }

  /** scaleX flip: 1→0 (70 ms ease-in), face swap + 2 px lift at the midpoint, 0→1 (90 ms ease-out). */
  private flip(c: CardId, up: boolean, delay: number): Promise<void> {
    const inner = this.inners[c] as HTMLElement;
    const show = (up ? this.fronts[c] : this.backs[c]) as HTMLElement;
    const hide = (up ? this.backs[c] : this.fronts[c]) as HTMLElement;
    const duration = MOTION.flipOut + MOTION.flipIn;
    const mid = MOTION.flipOut / duration;
    const timing: KeyframeAnimationOptions = { duration, delay, fill: 'backwards' };
    const a = inner.animate(
      [
        { transform: 'translateY(0px) scaleX(1)', easing: EASE.in },
        { transform: 'translateY(-2px) scaleX(0)', offset: mid, easing: EASE.out },
        { transform: 'translateY(0px) scaleX(1)' },
      ],
      timing,
    );
    const b = show.animate([{ opacity: 0 }, { opacity: 0, offset: mid }, { opacity: 1, offset: mid }, { opacity: 1 }], timing);
    const d = hide.animate([{ opacity: 1 }, { opacity: 1, offset: mid }, { opacity: 0, offset: mid }, { opacity: 0 }], timing);
    return Promise.all([this.trackFlip(c, a), this.trackFlip(c, b), this.trackFlip(c, d)]).then(() => undefined);
  }

  /** Reduced motion: a 120 ms crossfade instead of the flip. */
  private crossfade(c: CardId, up: boolean): Promise<void> {
    const show = (up ? this.fronts[c] : this.backs[c]) as HTMLElement;
    const hide = (up ? this.backs[c] : this.fronts[c]) as HTMLElement;
    const timing: KeyframeAnimationOptions = { duration: MOTION.reducedFlip, easing: 'linear' };
    const b = show.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    const d = hide.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    return Promise.all([this.trackFlip(c, b), this.trackFlip(c, d)]).then(() => undefined);
  }

  private trackFlip(c: CardId, a: Animation): Promise<void> {
    (this.flips[c] as Animation[]).push(a);
    return this.track(a, () => {
      const list = this.flips[c] as Animation[];
      const i = list.indexOf(a);
      if (i >= 0) list.splice(i, 1);
    });
  }

  /**
   * Foundation landing: pulse on the card, ring ripple from the slot, sweep on a king. A chain pile
   * (PileSpec.land 'chain': TriPeaks/Golf waste, Pyramide's "Abgeräumt") only pulses.
   */
  private landed(c: CardId, pile: PileId): void {
    if (this.motion !== 'normal') return;
    const inner = this.inners[c] as HTMLElement;
    void this.track(
      inner.animate([{ transform: 'scale(1)' }, { transform: `scale(${MOTION.pulseScale})`, offset: 0.4 }, { transform: 'scale(1)' }], { duration: MOTION.pulseMs, easing: EASE.spring }),
    );
    if (this.layout?.piles.get(pile)?.spec.land === 'chain') return;
    const slot = this.slots.get(pile);
    if (slot) {
      let ring = slot.querySelector<HTMLElement>(':scope > .ripple');
      if (!ring) {
        ring = document.createElement('i');
        ring.className = 'ripple';
        slot.append(ring);
      }
      void this.track(
        ring.animate([{ transform: 'scale(1)', opacity: 0.5 }, { transform: `scale(${MOTION.rippleScale})`, opacity: 0 }], { duration: MOTION.rippleMs, easing: EASE.out }),
      );
    }
    if (rankOf(c) === 13) {
      const front = this.fronts[c] as HTMLElement;
      const sweep = document.createElement('i');
      sweep.className = 'sweep';
      front.append(sweep);
      this.fxEls.add(sweep);
      const a = sweep.animate([{ transform: 'translateX(-110%)' }, { transform: 'translateX(110%)' }], { duration: MOTION.sweepMs, easing: EASE.io, delay: 40, fill: 'backwards' });
      void this.track(a, () => undefined).then(() => {
        sweep.remove();
        this.fxEls.delete(sweep);
      });
    }
  }

  private track(a: Animation, done?: () => void): Promise<void> {
    this.running.add(a);
    return a.finished
      .then(
        () => done?.(),
        () => undefined, // cancelled: the canceller sets the final state
      )
      .finally(() => {
        this.running.delete(a);
      });
  }

  private later(ms: number, fn: () => void): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  private kindOf(L: BoardLayout, pile: PileId): string | undefined {
    return L.piles.get(pile)?.spec.kind;
  }

  /** Plays the due landing sounds of cards still in flight (before a settle snaps them home). */
  private flushLandings(): void {
    const said = new Set<string>();
    for (let c = 0; c < this.flights.length; c++) {
      const f = this.flights[c];
      if (!f?.fx || !f.ctx) continue;
      for (const e of landEvents(f.fx, c)) {
        if (said.has(e)) continue;
        said.add(e);
        if (e === 'chain') this.onFx?.(e, c, f.ctx, f.chain ?? 1);
        else this.onFx?.(e, c, f.ctx);
      }
    }
  }

  /**
   * Cancels every running animation, effect and timer of the board, and marks all cards
   * so that the next render puts each one exactly on its place (z-order, face, classes).
   */
  stopAll(): void {
    this.stopDragLoop();
    for (const a of [...this.running]) a.cancel();
    this.running.clear();
    for (const el of this.fxEls) el.remove();
    this.fxEls.clear();
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    for (let c = 0; c < this.cards.length; c++) {
      this.flights[c] = null;
      this.flips[c] = [];
      this.dirty[c] = true;
      const el = this.cards[c] as HTMLElement;
      el.classList.remove('flying', 'dealt', 'nope');
    }
  }

  /** The next render re-applies every card (after the celebration moved them). */
  invalidate(): void {
    this.dirty.fill(true);
  }

  /** Jumps every running animation to its end state (cards on their last rendered places). */
  finish(): void {
    this.stopAll();
    for (let c = 0; c < this.cards.length; c++) {
      const t = this.tgt[c];
      const el = this.cards[c] as HTMLElement;
      if (!t) continue;
      el.style.transform = restTransform(t.x, t.y);
      el.style.zIndex = String(t.z);
      if (t.up) this.ensureFront(c);
      el.classList.toggle('down', !t.up);
      el.classList.remove('dragging');
      this.shownUp[c] = t.up;
      this.vis[c] = { x: t.x, y: t.y, rot: 0, sc: 1 };
      this.dirty[c] = false;
    }
    this.held.clear();
  }

  /* ------------------------------------------------------------ drag */

  /**
   * Lifts `cards` (bottom first) at once (pointer down, before the drag threshold): they
   * scale to 1.04 and get the lifted shadow. `dragTo` then moves them. `announce: false`
   * lifts silently (the press may still become a tap; `announcePick` sounds it once it drags).
   */
  beginDrag(cards: CardId[], announce = true): void {
    if (!this.layout) return;
    this.endDrag();
    const now = performance.now();
    const base: { x: number; y: number }[] = [];
    cards.forEach((c, j) => {
      const el = this.cards[c];
      const t = this.tgt[c];
      if (!el || !t) return;
      this.stopCard(c);
      el.classList.add('dragging');
      el.style.setProperty('--lift', groupShadow(cards.length));
      el.classList.remove('flying', 'dealt');
      el.style.zIndex = String(DRAG_Z + j);
      base.push({ x: t.x, y: t.y });
      this.dirty[c] = true;
      this.held.add(c);
    });
    if (base.length !== cards.length) return;
    this.drag = {
      cards: cards.slice(),
      base,
      pos: base.map((b) => ({ ...b })),
      dx: 0,
      dy: 0,
      lift: 0,
      liftFrom: 0,
      liftTo: 0,
      liftT: now,
      t0: now,
      last: now,
      angle: 0,
      vx: 0,
      sampleT: now,
      sampleX: 0,
      dirty: true,
      raf: 0,
    };
    if (announce) this.announcePick();
    this.kick();
  }

  /**
   * Sound/haptic "pick" for the lifted cards. Only for a real drag: a tap-to-move already
   * sounds where the card lands, so a tap gives one buzz, not two (pick + place).
   */
  announcePick(): void {
    const c = this.drag?.cards[0];
    if (c !== undefined) this.onFx?.('pick', c, 'player');
  }

  /** Moves the lifted cards by (dx, dy) from their places (follows the finger 1:1). */
  dragTo(dx: number, dy: number): void {
    const d = this.drag;
    if (!d) return;
    const now = performance.now();
    const dt = now - d.sampleT;
    if (dt > 0) {
      const v = (dx - d.sampleX) / dt;
      // light smoothing of the horizontal velocity (pointer events are noisy)
      d.vx = d.vx * 0.5 + v * 0.5;
      d.sampleT = now;
      d.sampleX = dx;
    }
    d.dx = dx;
    d.dy = dy;
    d.dirty = true;
    this.kick();
  }

  /** Raises the run above a touching finger (eases in over --t-xs). */
  setDragLift(px: number): void {
    const d = this.drag;
    if (!d || d.liftTo === px) return;
    d.liftFrom = d.lift;
    d.liftTo = px;
    d.liftT = performance.now();
    this.kick();
  }

  /** Called with the lead card's rectangle on every drag frame. */
  onDragFrame(cb: ((r: Rect) => void) | null): void {
    this.dragFrameCb = cb;
  }

  get draggedCards(): readonly CardId[] {
    return this.drag?.cards ?? [];
  }

  /** Current rectangle of the lead dragged card (incl. finger lift), or null. */
  dragRect(): Rect | null {
    const d = this.drag;
    const L = this.layout;
    const b = d?.base[0];
    if (!d || !L || !b) return null;
    // the same (eased) lift the last frame drew and previewed, so drop = outlined target
    return { x: b.x + d.dx, y: b.y + d.dy - d.lift, w: L.cw, h: L.ch };
  }

  /**
   * Ends the drag loop. The cards keep their lifted look until the next render flies
   * them to their place (drop) or back home (return).
   */
  endDrag(): void {
    this.stopDragLoop();
    this.drag = null;
    this.dragFrameCb = null;
  }

  private stopDragLoop(): void {
    if (this.drag?.raf) cancelAnimationFrame(this.drag.raf);
    if (this.drag) this.drag.raf = 0;
  }

  private kick(): void {
    const d = this.drag;
    if (!d || d.raf) return;
    d.raf = requestAnimationFrame((t) => this.dragFrame(t));
  }

  /** One drag frame: writes transforms only (no layout reads). */
  private dragFrame(now: number): void {
    const d = this.drag;
    if (!d) return;
    d.raf = 0;
    const dt = Math.min(64, Math.max(0, now - d.last));
    d.last = now;
    const normal = this.motion === 'normal';
    const sc = normal ? liftScaleAt(now - d.t0) : 1;
    const lk = Math.min(1, (now - d.liftT) / MOTION.liftMs);
    d.lift = d.liftFrom + (d.liftTo - d.liftFrom) * (1 - (1 - lk) * (1 - lk));
    // the finger stopped: velocity goes to 0, so the tilt springs back
    if (now - d.sampleT > 40) d.vx *= Math.exp(-dt / 30);
    const want = normal ? tiltFor(d.vx) : 0;
    d.angle += (want - d.angle) * tiltDecay(dt);
    if (Math.abs(d.angle) < 0.01 && want === 0) d.angle = 0;
    const b0 = d.base[0] as { x: number; y: number };
    const lx = b0.x + d.dx;
    const ly = b0.y + d.dy - d.lift;
    let unsettled = d.dirty || sc < MOTION.liftScale - 1e-3 || lk < 1 || Math.abs(d.angle) > 0.01 || Math.abs(d.vx) > 0.001;
    const k = normal ? approach(MOTION.stackLerp, dt) : 1;
    d.cards.forEach((c, j) => {
      const b = d.base[j] as { x: number; y: number };
      const q = d.pos[j] as { x: number; y: number };
      const tx = lx + (b.x - b0.x);
      const ty = ly + (b.y - b0.y);
      if (j === 0) {
        q.x = tx;
        q.y = ty;
      } else {
        // child cards trail by about a frame per index ("string of cards"), the 5th and later ones alike
        const kj = stackTrailK(k, j);
        q.x += (tx - q.x) * kj;
        q.y += (ty - q.y) * kj;
        if (Math.abs(tx - q.x) > 0.2 || Math.abs(ty - q.y) > 0.2) unsettled = true;
        else {
          q.x = tx;
          q.y = ty;
        }
      }
      const v: Vis = { x: q.x, y: q.y, rot: d.angle, sc };
      this.vis[c] = v;
      (this.cards[c] as HTMLElement).style.transform = fullTransform(v);
    });
    d.dirty = false;
    const L = this.layout;
    if (L && this.dragFrameCb) this.dragFrameCb({ x: lx, y: ly, w: L.cw, h: L.ch });
    if (unsettled) this.kick();
  }

  /* ------------------------------------------------------------ decorations */

  /** Adds `cls` to cards / slots (until clearMarks). */
  mark(cls: string, cards: readonly CardId[], piles: readonly PileId[] = []): void {
    for (const c of cards) this.cards[c]?.classList.add(cls);
    for (const p of piles) this.slots.get(p)?.classList.add(cls);
  }

  clearMarks(...classes: string[]): void {
    for (const cls of classes) {
      for (const el of this.el.querySelectorAll('.' + cls)) el.classList.remove(cls);
    }
  }

  /**
   * Invalid tap: 3 shake cycles over 260 ms at ±4 px. Reduced motion / off: a 300 ms
   * red outline flash instead (feedback must not depend on motion). Only face-up cards shake,
   * unless `faceDown` (a refused deal shakes the stock's top card).
   */
  shake(c: CardId, opts?: { faceDown?: boolean }): void {
    const inner = this.inners[c];
    const el = this.cards[c];
    if (!inner || !el || (!this.shownUp[c] && !opts?.faceDown)) return;
    this.onFx?.('nope', c, 'player');
    if (this.motion !== 'normal') {
      el.classList.add('nope');
      this.later(MOTION.nopeFlash, () => el.classList.remove('nope'));
      return;
    }
    const px = MOTION.shakePx;
    const frames: Keyframe[] = [{ transform: 'translateX(0px)' }];
    for (let i = 0; i < MOTION.shakeCycles; i++) frames.push({ transform: `translateX(${-px}px)` }, { transform: `translateX(${px}px)` });
    frames.push({ transform: 'translateX(0px)' });
    void this.track(inner.animate(frames, { duration: MOTION.shakeMs, easing: 'ease-in-out' }));
  }

  /** The hint on show (GameScreen.showHint) and its outlines. */
  private hint: { view: HintView; el: HTMLElement; frames: HintFrames } | null = null;

  /**
   * Hint: outlines only, no card copies (hint-frames.ts). One solid outline around what moves; a
   * dashed one leaves it, glides once to the place where it goes and stays there. Reduced motion /
   * off: the same picture at once, without the glide. The outlines stay until `clearHint` (after
   * MOTION.hintOutline, or with the next touch); left alone, they fade out just before it.
   */
  showHint(view: HintView, state: GameState): void {
    this.clearHint();
    const f = this.framesOf(view, state);
    if (!f) return;
    const el = document.createElement('div');
    el.className = 'hint-layer';
    el.setAttribute('aria-hidden', 'true');
    this.hint = { view, el, frames: f };
    const glide = this.motion === 'normal';
    this.drawHint(glide);
    this.el.append(el);
    // not tracked: a board at rest stays at rest while a hint shows
    if (glide) el.animate([{ opacity: 1 }, { opacity: 0 }], { delay: MOTION.hintOutline - MOTION.hintFade, duration: MOTION.hintFade, fill: 'forwards' });
    const go = el.querySelector('.hint-to');
    if (!glide || !go || !f.to) return;
    const [dx, dy] = [f.from.x - f.to.x, f.from.y - f.to.y];
    const at = (x: number, y: number): string => `translate(${r2(x)}px,${r2(y)}px)`;
    const travel = MOTION.hintWait + MOTION.hintTravel;
    // 'leave' ends in a fade: nothing stays on "Abgeräumt"
    const total = travel + (f.end === 'stay' ? 0 : MOTION.hintFade);
    void this.track(
      go.animate(
        [
          { transform: at(dx, dy), opacity: 0 },
          { transform: at(dx, dy), opacity: 0, offset: MOTION.hintWait / total, easing: EASE.io },
          { opacity: 1, offset: (MOTION.hintWait + MOTION.hintAppear) / total },
          { transform: at(0, 0), opacity: 1, offset: travel / total },
          { transform: at(0, 0), opacity: f.end === 'stay' ? 1 : 0 },
        ],
        { duration: total },
      ),
    ).then(() => {
      if (f.end !== 'stay') go.remove();
    });
  }

  private framesOf(view: HintView, state: GameState): HintFrames | null {
    const after = afterHint(state, view);
    return this.layout && hintFrames(this.layout, after && this.computeLayout(after), view);
  }

  /** (Re)builds the outlines. The target of a 'leave' hint only exists while it glides. */
  private drawHint(gliding = false): void {
    if (!this.hint) return;
    const f = this.hint.frames;
    const at = (r: Rect): string => `left:${r2(r.x)}px;top:${r2(r.y)}px;width:${r2(r.w)}px;height:${r2(r.h)}px`;
    const box = (cls: string, r: Rect): string => `<i class="${cls}" style="${at(r)}"></i>`;
    // the dashed outline: a line on a contrasting halo, so it reads on white faces, pictures and the
    // table alike; the dash length is fitted, so the pattern closes without a stub
    const dashed = (r: Rect): string => {
      const rx = (this.layout?.radius ?? 4) + 1;
      const len = 2 * (r.w + 2 + r.h + 2) - (8 - 2 * Math.PI) * rx;
      const step = len / Math.round(len / Math.min(22, Math.max(12, (this.layout?.cw ?? 48) * 0.3)));
      const rect = (cls: string): string => `<rect class="${cls}" x="-1" y="-1" width="${r2(r.w + 2)}" height="${r2(r.h + 2)}" rx="${r2(rx)}"/>`;
      // (one that only passes rests invisible: it must not flash when its glide ends)
      return `<svg class="hint-to" style="${at(r)};${f.end === 'stay' ? '' : 'opacity:0;'}--dash:${r2(step * 0.62)}px ${r2(step * 0.38)}px">${rect('halo')}${rect('line')}</svg>`;
    };
    this.hint.el.innerHTML = (f.base ? box(f.end === 'pair' ? 'hint-from' : 'hint-base', f.base) : '') + box('hint-from', f.from) + (f.to && (f.end === 'stay' || gliding) ? dashed(f.to) : '');
  }

  clearHint(): void {
    if (!this.hint) return;
    for (const a of this.hint.el.getAnimations({ subtree: true })) a.cancel();
    this.hint.el.remove();
    this.hint = null;
  }

  /** All card elements (for the win celebration). */
  get cardElements(): readonly HTMLElement[] {
    return this.cards;
  }

  /* ------------------------------------------------------------ consistency check */

  /**
   * Compares the DOM with `state` (tests, `?test=1`): every card exactly on its layout
   * place, correct face and z-order, no leftover flight/drag classes, no running card
   * animation, no effect elements. Returns the list of problems (empty = consistent).
   */
  audit(state: GameState): string[] {
    const out: string[] = [];
    const L = this.computeLayout(state);
    const deep = buriedCards(L, state);
    const covered = coveredCards(L, state);
    const spent = spentCards(L, state);
    for (let c = 0; c < this.cards.length; c++) {
      const p = L.cards[c];
      const el = this.cards[c] as HTMLElement;
      if (!p) continue;
      const m = /translate3d\(\s*([-\d.e]+)px,\s*([-\d.e]+)px/.exec(el.style.transform);
      const x = m ? Number(m[1]) : NaN;
      const y = m ? Number(m[2]) : NaN;
      if (!(Math.abs(x - p.x) < 0.6 && Math.abs(y - p.y) < 0.6)) out.push(`card ${c}: at ${el.style.transform}, expected ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      if (/rotate|scale/.test(el.style.transform)) out.push(`card ${c}: still tilted/scaled (${el.style.transform})`);
      if (el.classList.contains('down') === p.faceUp) out.push(`card ${c}: wrong face`);
      if (p.faceUp && !(this.fronts[c] as HTMLElement).firstChild) out.push(`card ${c}: face up without a front`);
      if (el.style.zIndex !== String(p.z)) out.push(`card ${c}: z ${el.style.zIndex}, expected ${p.z}`);
      for (const cls of ['flying', 'dragging', 'win', 'win-out', 'win-gone', 'nope', 'excess']) if (el.classList.contains(cls)) out.push(`card ${c}: class ${cls}`);
      if (getComputedStyle(el).willChange !== 'auto') out.push(`card ${c}: will-change ${getComputedStyle(el).willChange}`);
      // (the 140 ms CSS fade of the lifted shadow after a drop and the "draw now" glow of the stock
      // are not board animations)
      const anims = el
        .getAnimations({ subtree: true })
        .filter((a) => a.playState !== 'finished' && !(typeof CSSTransition === 'function' && a instanceof CSSTransition) && !(typeof CSSAnimation === 'function' && a instanceof CSSAnimation && a.animationName === 'nudge-glow'));
      if (anims.length) out.push(`card ${c}: ${anims.length} animation(s) still running`);
      if (el.style.display === 'none') out.push(`card ${c}: hidden`);
      if (el.classList.contains('deep') !== deep.has(c)) out.push(`card ${c}: ${deep.has(c) ? 'missing' : 'stray'} class deep`);
      if (el.classList.contains('covered') !== covered.has(c)) out.push(`card ${c}: ${covered.has(c) ? 'missing' : 'stray'} class covered`);
      if (el.classList.contains('spent') !== spent.has(c)) out.push(`card ${c}: ${spent.has(c) ? 'missing' : 'stray'} class spent`);
    }
    if (this.el.querySelector('.sweep, canvas')) out.push('effect elements left on the board');
    if (this.el.querySelectorAll('.hint-layer').length !== (this.hint ? 1 : 0)) out.push('stray hint outlines');
    if (this.running.size) out.push(`${this.running.size} tracked animation(s) running`);
    if (this.drag) out.push('drag still active');
    if (this.held.size) out.push(`${this.held.size} card(s) still lifted`);
    return out;
  }
}
