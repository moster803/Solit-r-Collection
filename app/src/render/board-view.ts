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
 * - Flying cards sit at z = 1000 + final z until their own flight ends, so a card can
 *   never slip under the cards it lands on; the final z is committed when it lands.
 * - Flips use scaleX on the inner element plus a face swap at the midpoint (no 3D:
 *   cheaper, no backface glitches in Samsung Internet).
 * - Motion level (design.md §3): 'normal' = everything; 'reduced' = cards jump, flips are
 *   a 120 ms crossfade, the deal fades in, no tilt/shake/ripple; 'off' = nothing moves.
 * - `render(…, { animate: false })` is the universal "settle": it cancels every running
 *   animation and effect and puts every card exactly on its model place.
 */

import { RANK_LABELS_DE, cardName, isRed, rankOf, suitOf, type CardId } from '../engine/card';
import type { LayoutSpec, Orientation } from '../engine/pile';
import type { GameState, PileId } from '../engine/state';
import { faceMarkup } from './card-art';
import { buriedCards, chooseOrientation, computeLayout, landingRect, type BoardLayout, type CardPos, type LayoutTuning, type Rect, type Viewport } from './layout-engine';
import { EASE, MOTION, approach, liftScaleAt, tiltDecay, tiltFor, type MotionLevel } from './motion';

export type FxEvent = 'pick' | 'place' | 'nope' | 'flip' | 'draw' | 'recycle' | 'foundation' | 'suitComplete';
/** What a card's arrival sounds like (by the piles it left and reached). */
type LandFx = 'place' | 'draw' | 'recycle' | 'foundation';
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
}

const FLY_Z = 1000;
const DRAG_Z = 5000;
const GHOST_Z = 5600;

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
  /** Sound/haptics event due when this card lands (carried over when a new render retargets it). */
  fx?: LandFx;
  ctx?: FxContext;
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

/**
 * One card element: `.card` (positioned; its ::before/::after are the rest and lifted
 * shadows, whose OPACITY changes) > `.cin` (flip, pulse, shake) > `.front` + `.back`.
 */
export function createCardElement(c: CardId, labels: readonly string[] = RANK_LABELS_DE): { el: HTMLElement; inner: HTMLElement } {
  const r = rankOf(c);
  const s = suitOf(c);
  const el = document.createElement('div');
  el.className = `card down s${s}` + (isRed(c) ? ' red' : '') + (r > 10 ? ' court' : r === 1 ? ' ace' : '');
  el.dataset.card = String(c);
  el.setAttribute('aria-hidden', 'true');
  el.title = cardName(c);
  const inner = document.createElement('div');
  inner.className = 'cin';
  inner.innerHTML = `<div class="front">${faceMarkup(c, labels[r] ?? '?')}</div><div class="back"></div>`;
  el.append(inner);
  return { el, inner };
}

/** Changes the index letters of an existing card element (Beschriftung setting). */
export function relabelCard(el: HTMLElement, c: CardId, labels: readonly string[]): void {
  const label = labels[rankOf(c)] ?? '?';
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

/** The sound of a card arriving: on a foundation, coming off / going back to the stock, else a plain place. */
function landFx(fromKind: string | undefined, toKind: string | undefined): LandFx {
  if (toKind === 'foundation') return 'foundation';
  // cards going back onto the stock: the waste turned over (or an undone draw)
  if (toKind === 'stock') return 'recycle';
  if (fromKind === 'stock') return 'draw';
  return 'place';
}

const r2 = (n: number): number => Math.round(n * 100) / 100;
const restTransform = (x: number, y: number): string => `translate3d(${r2(x)}px,${r2(y)}px,0)`;
const fullTransform = (v: Vis): string => `translate3d(${r2(v.x)}px,${r2(v.y)}px,0) rotate(${r2(v.rot)}deg) scale(${r2(v.sc)})`;
const STATE_CLASSES = ['hint', 'target', 'target-hot', 'selected', 'excess', 'flying', 'dragging', 'nope', 'win'];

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
  onFx: ((e: FxEvent, c: CardId | null, ctx: FxContext) => void) | null = null;

  private cards: HTMLElement[] = [];
  private inners: HTMLElement[] = [];
  private fronts: HTMLElement[] = [];
  private backs: HTMLElement[] = [];
  private slots = new Map<PileId, HTMLElement>();
  private tgt: (Target | undefined)[] = [];
  private vis: Vis[] = [];
  private shownUp: boolean[] = [];
  /** Cards that currently carry the `deep` class (no resting shadow, see buriedCards). */
  private deep = new Set<CardId>();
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
  /** Called every drag frame with the lead card's rectangle (target preview). */
  private dragFrameCb: ((r: Rect) => void) | null = null;

  constructor(
    el: HTMLElement,
    private readonly specFor: (o: Orientation) => LayoutSpec,
    nCards: number,
  ) {
    this.el = el;
    el.classList.add('board');
    this.overlay = document.createElement('div');
    for (let c = 0; c < nCards; c++) {
      const { el: ce, inner } = createCardElement(c);
      this.cards.push(ce);
      this.inners.push(inner);
      this.fronts.push(inner.firstElementChild as HTMLElement);
      this.backs.push(inner.lastElementChild as HTMLElement);
      this.shownUp.push(false);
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
    this.cards.forEach((el, c) => relabelCard(el, c, labels));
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

  computeLayout(state: GameState): BoardLayout {
    const vp = this.viewport();
    const spec = this.specFor(chooseOrientation(vp.width, vp.height));
    return computeLayout(spec, state, vp, this.tuning);
  }

  cardElement(c: CardId): HTMLElement | undefined {
    return this.cards[c];
  }

  slotElement(id: PileId): HTMLElement | undefined {
    return this.slots.get(id);
  }

  /** True while any flight, flip, board effect or effect timer (the "nope" flash) is running (not the win celebration). */
  get animating(): boolean {
    return this.running.size > 0 || this.timers.size > 0;
  }

  /* ------------------------------------------------------------ render */

  private ensureSlots(L: BoardLayout): void {
    for (const [id, g] of L.piles) {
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
        if (L.piles.has(id)) continue;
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
    const L = this.computeLayout(state);
    this.layout = L;
    const st = this.el.style;
    st.setProperty('--cw', `${L.cw}px`);
    st.setProperty('--ch', `${L.ch}px`);
    st.setProperty('--r', `${L.radius}px`);
    // Big cards (tablets): full pip layouts and the mirrored bottom index (design.md §2).
    this.el.classList.toggle('lg', L.cw >= 72);
    this.el.classList.toggle('land', L.orientation === 'landscape');
    this.ensureSlots(L);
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
    const say = (e: FxEvent, c: CardId, cx: FxContext = ctx): void => {
      if (quiet || said.has(e)) return;
      said.add(e);
      this.onFx?.(e, c, cx);
    };
    const arrive = (c: CardId, ev: LandFx, cx: FxContext = ctx): void => {
      say(ev, c, cx);
      if (ev === 'foundation' && rankOf(c) === 13) say('suitComplete', c, cx);
    };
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
      delay: number;
      dur: number;
      ev: LandFx | undefined;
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
      const same = !this.dirty[c] && !dealSlot && !!prev && Math.abs(prev.x - p.x) < 0.5 && Math.abs(prev.y - p.y) < 0.5 && prev.z === p.z && prev.up === p.faceUp;
      if (same) continue;
      if (el.style.display === 'none') el.style.display = '';
      const from: Vis = dealSlot
        ? { x: dealSlot.x, y: dealSlot.y, rot: p.pile === o.dealFrom ? 0 : (Math.random() * 2 - 1) * MOTION.dealTilt, sc: 1 }
        : this.visualOf(c);
      const wasUp = dealSlot ? false : (this.shownUp[c] as boolean);
      const dist = Math.hypot(from.x - p.x, from.y - p.y);
      const moved = travel && (dist > 0.5 || Math.abs(from.rot) > 0.05 || Math.abs(from.sc - 1) > 0.002);
      const delay = travel && o.delay ? o.delay(c, p) : 0;
      const dur = moved ? durOf(dist) : 0;
      if (moved) landAt = Math.max(landAt, delay + dur);
      // a card that changes piles makes a sound when it arrives; one still flying keeps its due sound
      const ev = prev && prev.pile !== p.pile ? landFx(this.kindOf(L, prev.pile), this.kindOf(L, p.pile)) : this.flights[c]?.fx;
      changes.push({ c, p, from, wasUp, moved, delay, dur, ev });
    }

    // pass 2: commit final places, start flights and flips
    const flipStill = o.flipAt ?? (landAt > 0 ? landAt + MOTION.flipAfterLanding : 0);
    for (const ch of changes) {
      const { c, p, from, wasUp, moved, delay, dur, ev } = ch;
      const el = this.cards[c] as HTMLElement;
      this.stopCard(c);
      this.held.delete(c);
      el.style.transform = restTransform(p.x, p.y);
      el.classList.toggle('down', !p.faceUp);
      el.classList.remove('dragging');
      this.shownUp[c] = p.faceUp;
      this.dirty[c] = false;
      const to: Vis = { x: p.x, y: p.y, rot: 0, sc: 1 };
      this.vis[c] = to;
      this.tgt[c] = { x: p.x, y: p.y, z: p.z, up: p.faceUp, pile: p.pile };

      if (moved) {
        el.style.zIndex = String(FLY_Z + p.z);
        el.classList.add('flying');
        // dealt cards wait stacked on the stock: 28 lifted shadows there would add up
        el.classList.toggle('dealt', !!dealSlot);
        const anim = el.animate([{ transform: fullTransform(from) }, { transform: fullTransform(to) }], { duration: dur, delay, easing, fill: 'backwards' });
        const rec: Flight = { anim, from, to, ...(ev && !quiet ? { fx: ev, ctx } : {}) };
        this.flights[c] = rec;
        const kind = this.layout?.piles.get(p.pile)?.spec.kind;
        waits.push(
          this.track(anim, () => {
            if (this.flights[c] !== rec) return;
            this.flights[c] = null;
            el.style.zIndex = String(p.z);
            el.classList.remove('flying', 'dealt');
            if (kind === 'foundation' && o.land !== false) this.landed(c, p.pile);
            if (ev) arrive(c, ev);
          }),
        );
      } else {
        el.style.zIndex = String(p.z);
        el.classList.remove('flying', 'dealt');
        // no flight (reduced motion / off, or no distance): it has arrived now
        if (ev) arrive(c, ev);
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
    return Promise.all(waits).then(() => undefined);
  }

  /** Hides the resting shadow of buried cards (a class change only where it differs). */
  private updateDeep(state: GameState, L: BoardLayout): void {
    const next = buriedCards(L, state);
    for (const c of this.deep) if (!next.has(c)) this.cards[c]?.classList.remove('deep');
    for (const c of next) if (!this.deep.has(c)) this.cards[c]?.classList.add('deep');
    this.deep = next;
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

  /** Foundation landing: pulse on the card, ring ripple from the slot, sweep on a king. */
  private landed(c: CardId, pile: PileId): void {
    if (this.motion !== 'normal') return;
    const inner = this.inners[c] as HTMLElement;
    void this.track(
      inner.animate([{ transform: 'scale(1)' }, { transform: `scale(${MOTION.pulseScale})`, offset: 0.4 }, { transform: 'scale(1)' }], { duration: MOTION.pulseMs, easing: EASE.spring }),
    );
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
      const evs: FxEvent[] = f.fx === 'foundation' && rankOf(c) === 13 ? ['foundation', 'suitComplete'] : [f.fx];
      for (const e of evs) {
        if (said.has(e)) continue;
        said.add(e);
        this.onFx?.(e, c, f.ctx);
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
        // child cards trail by about a frame per index ("string of cards")
        const kj = Math.pow(k, 1 + (j - 1) * 0.35);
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
   * red outline flash instead (feedback must not depend on motion).
   */
  shake(c: CardId): void {
    const inner = this.inners[c];
    const el = this.cards[c];
    if (!inner || !el || !this.shownUp[c]) return;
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

  /**
   * Hint: a ghost copy of the run travels from its pile to the target (600 ms --ease-io),
   * fades out and repeats twice. Normal motion only; callers add the outlines.
   */
  hintGhost(run: readonly CardId[], to: PileId): void {
    this.clearGhosts();
    const L = this.layout;
    if (!L || this.motion !== 'normal' || !run.length) return;
    const land = landingRect(L, to);
    const first = this.tgt[run[0] as CardId];
    if (!land || !first) return;
    const cycle = MOTION.hintTravel + MOTION.hintFade;
    const at = MOTION.hintTravel / cycle;
    const op = MOTION.hintGhostOpacity;
    run.forEach((c, j) => {
      const src = this.tgt[c];
      const el = this.cards[c];
      if (!src || !el) return;
      const g = el.cloneNode(true) as HTMLElement;
      g.removeAttribute('data-card');
      g.removeAttribute('title');
      for (const cls of STATE_CLASSES) g.classList.remove(cls);
      g.classList.add('ghost');
      g.style.zIndex = String(GHOST_Z + j);
      const from = { x: src.x, y: src.y };
      const dst = { x: land.x + (src.x - first.x), y: land.y + (src.y - first.y) };
      g.style.transform = restTransform(dst.x, dst.y);
      g.style.opacity = '0';
      this.el.append(g);
      this.fxEls.add(g);
      const a = g.animate(
        [
          { transform: restTransform(from.x, from.y), opacity: op, easing: EASE.io },
          { transform: restTransform(dst.x, dst.y), opacity: op, offset: at, easing: 'linear' },
          { transform: restTransform(dst.x, dst.y), opacity: 0 },
        ],
        { duration: cycle, iterations: MOTION.hintRepeats },
      );
      void this.track(a).then(() => {
        g.remove();
        this.fxEls.delete(g);
      });
    });
  }

  clearGhosts(): void {
    for (const g of [...this.fxEls]) {
      if (!g.classList.contains('ghost')) continue;
      for (const a of g.getAnimations()) a.cancel();
      g.remove();
      this.fxEls.delete(g);
    }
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
      if (el.style.zIndex !== String(p.z)) out.push(`card ${c}: z ${el.style.zIndex}, expected ${p.z}`);
      for (const cls of ['flying', 'dragging', 'win', 'nope', 'excess']) if (el.classList.contains(cls)) out.push(`card ${c}: class ${cls}`);
      if (getComputedStyle(el).willChange !== 'auto') out.push(`card ${c}: will-change ${getComputedStyle(el).willChange}`);
      // (the 140 ms CSS fade of the lifted shadow after a drop is not a board animation)
      const anims = el.getAnimations({ subtree: true }).filter((a) => a.playState !== 'finished' && !(typeof CSSTransition === 'function' && a instanceof CSSTransition));
      if (anims.length) out.push(`card ${c}: ${anims.length} animation(s) still running`);
      if (el.style.display === 'none') out.push(`card ${c}: hidden`);
      if (el.classList.contains('deep') !== deep.has(c)) out.push(`card ${c}: ${deep.has(c) ? 'missing' : 'stray'} class deep`);
    }
    if (this.el.querySelector('.ghost, .sweep, canvas')) out.push('effect elements left on the board');
    if (this.running.size) out.push(`${this.running.size} tracked animation(s) running`);
    if (this.drag) out.push('drag still active');
    if (this.held.size) out.push(`${this.held.size} card(s) still lifted`);
    return out;
  }
}
