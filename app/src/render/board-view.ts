/**
 * Board view: one persistent DOM element per card, positioned with transforms only.
 *
 * - `render(state)` lays the board out (layout-engine) and moves every card to its spot.
 *   Moves are FLIP animations with the Web Animations API, starting from where the card
 *   is *visually* right now (also mid-flight or mid-drag).
 * - Flying cards sit at z = 1000 + final z until their own animation ends, so a card can
 *   never slip under the cards it lands on; the final z is committed in `finished`.
 * - Flips rotate the inner element (front/back faces with backface-visibility).
 * - Everything respects `motion = 'off'` (prefers-reduced-motion / setting).
 */

import { RANK_LABELS_DE, cardName, isRed, rankOf, suitOf, type CardId } from '../engine/card';
import type { LayoutSpec, Orientation } from '../engine/pile';
import type { GameState, PileId } from '../engine/state';
import { chooseOrientation, computeLayout, type BoardLayout, type CardPos, type LayoutTuning, type Viewport } from './layout-engine';

export interface RenderOptions {
  /** Animate changes (default true; ignored when motion is off). */
  animate?: boolean;
  /** Flight duration in ms. */
  duration?: number;
  /** Extra start delay per card (deal animation, sequences). */
  delay?: (c: CardId, p: CardPos) => number;
  /** Start every card from this pile's slot, face down (deal animation). */
  dealFrom?: PileId;
}

const EASE = 'cubic-bezier(.2,.75,.3,1)';
const FLY_Z = 1000;
const DRAG_Z = 5000;

export function createCardElement(c: CardId, labels: readonly string[] = RANK_LABELS_DE): { el: HTMLElement; inner: HTMLElement } {
  const r = rankOf(c);
  const s = suitOf(c);
  const el = document.createElement('div');
  el.className = 'card down' + (isRed(c) ? ' red' : '') + (r > 10 ? ' court' : '');
  el.dataset.card = String(c);
  el.setAttribute('aria-hidden', 'true');
  el.title = cardName(c);
  const inner = document.createElement('div');
  inner.className = 'cin';
  inner.innerHTML =
    `<div class="front"><span class="ix">${labels[r] ?? '?'}</span>` +
    `<svg class="is" aria-hidden="true"><use href="#s${s}"/></svg>` +
    `<svg class="big" aria-hidden="true"><use href="#s${s}"/></svg></div><div class="back"></div>`;
  el.append(inner);
  return { el, inner };
}

const RECYCLE_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg>';

function readTranslate(el: HTMLElement): { x: number; y: number } | null {
  const tr = getComputedStyle(el).transform;
  if (!tr || tr === 'none') return null;
  try {
    const m = new DOMMatrixReadOnly(tr);
    return { x: m.m41, y: m.m42 };
  } catch {
    return null;
  }
}

export class BoardView {
  readonly el: HTMLElement;
  layout: BoardLayout | null = null;
  motion: 'normal' | 'off' = 'normal';
  tuning: Partial<LayoutTuning> = {};
  /** Extra layer for overlays (auto-complete button, celebration canvas). */
  readonly overlay: HTMLElement;

  private cards: HTMLElement[] = [];
  private inners: HTMLElement[] = [];
  private slots = new Map<PileId, HTMLElement>();
  private vis: ({ x: number; y: number } | undefined)[] = [];
  private shownUp: boolean[] = [];
  private seq: number[] = [];
  private running = new Set<Animation>();
  private dragged: CardId[] = [];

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
      this.shownUp.push(false);
      this.seq.push(0);
      el.append(ce);
    }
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

  get animating(): boolean {
    return this.running.size > 0;
  }

  /* ------------------------------------------------------------ render */

  private ensureSlots(L: BoardLayout): void {
    for (const [id, g] of L.piles) {
      let s = this.slots.get(id);
      if (!s) {
        s = document.createElement('div');
        s.className = 'slot';
        s.dataset.pile = id;
        s.setAttribute('aria-hidden', 'true');
        const hint = g.spec.emptyHint ?? 'none';
        if (hint === 'recycle') s.innerHTML = RECYCLE_SVG;
        else if (hint === 'A' || hint === 'K') s.textContent = hint;
        this.el.prepend(s);
        this.slots.set(id, s);
      }
      s.style.transform = `translate3d(${g.slot.x}px,${g.slot.y}px,0)`;
    }
  }

  /**
   * Moves every card to its place for `state`. Resolves when all animations started
   * by this call have ended (or immediately without animation).
   */
  render(state: GameState, o: RenderOptions = {}): Promise<void> {
    const L = this.computeLayout(state);
    this.layout = L;
    const st = this.el.style;
    st.setProperty('--cw', `${L.cw}px`);
    st.setProperty('--ch', `${L.ch}px`);
    st.setProperty('--r', `${L.radius}px`);
    this.ensureSlots(L);
    const animate = (o.animate ?? true) && this.motion !== 'off';
    const duration = o.duration ?? 200;
    const waits: Promise<unknown>[] = [];
    const dealSlot = o.dealFrom ? L.piles.get(o.dealFrom)?.slot : undefined;

    for (let c = 0; c < this.cards.length; c++) {
      const p = L.cards[c];
      const el = this.cards[c] as HTMLElement;
      if (!p) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = '';
      el.classList.remove('dragging');
      const target = `translate3d(${p.x}px,${p.y}px,0)`;
      let from = this.vis[c];
      let wasUp = this.shownUp[c] as boolean;
      if (animate && dealSlot) {
        from = { x: dealSlot.x, y: dealSlot.y };
        wasUp = false;
      }
      // where is the card *now*? (mid-flight cards: read the computed transform)
      if (animate && !dealSlot && el.getAnimations().length) from = readTranslate(el) ?? from;
      const moved = !!from && (Math.abs(from.x - p.x) > 0.5 || Math.abs(from.y - p.y) > 0.5);
      const flips = wasUp !== p.faceUp;
      const delay = o.delay ? o.delay(c, p) : 0;
      const id = (this.seq[c] = (this.seq[c] ?? 0) + 1);

      for (const a of el.getAnimations()) a.cancel();
      el.style.transform = target;
      el.classList.toggle('down', !p.faceUp);
      this.shownUp[c] = p.faceUp;
      this.vis[c] = { x: p.x, y: p.y };

      if (animate && moved && from) {
        el.style.zIndex = String(FLY_Z + p.z);
        el.classList.add('flying');
        const a = el.animate([{ transform: `translate3d(${from.x}px,${from.y}px,0)` }, { transform: target }], {
          duration,
          delay,
          easing: EASE,
          fill: 'backwards',
        });
        waits.push(this.track(a, () => {
          if (this.seq[c] === id) {
            el.style.zIndex = String(p.z);
            el.classList.remove('flying');
          }
        }));
      } else {
        el.style.zIndex = String(p.z);
        el.classList.remove('flying');
      }

      const inner = this.inners[c] as HTMLElement;
      for (const a of inner.getAnimations()) a.cancel();
      if (animate && flips) {
        const back = 'rotateY(180deg)';
        const front = 'rotateY(0deg)';
        const fa = inner.animate([{ transform: p.faceUp ? back : front }, { transform: p.faceUp ? front : back }], {
          duration: Math.max(160, duration),
          delay: delay + (moved ? duration * 0.25 : 0),
          easing: 'ease-in-out',
          fill: 'backwards',
        });
        waits.push(this.track(fa));
      }
    }
    return Promise.all(waits).then(() => undefined);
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

  /** Jumps every running animation to its end state. */
  finish(): void {
    for (const a of [...this.running]) {
      try {
        a.finish();
      } catch {
        a.cancel();
      }
    }
    // finish() resolves `finished` asynchronously; commit z-order right away.
    const L = this.layout;
    if (!L) return;
    for (let c = 0; c < this.cards.length; c++) {
      const p = L.cards[c];
      const el = this.cards[c] as HTMLElement;
      if (p && !el.classList.contains('dragging')) {
        el.style.zIndex = String(p.z);
        el.classList.remove('flying');
      }
    }
  }

  /* ------------------------------------------------------------ drag */

  /** Lifts `cards` (bottom first) into the drag layer, offset by (dx, dy) from their spots. */
  drag(cards: CardId[], dx: number, dy: number): void {
    const L = this.layout;
    if (!L) return;
    this.dragged = cards;
    cards.forEach((c, j) => {
      const p = L.cards[c];
      const el = this.cards[c];
      if (!p || !el) return;
      for (const a of el.getAnimations()) a.cancel();
      el.classList.add('dragging');
      el.classList.remove('flying');
      el.style.zIndex = String(DRAG_Z + j);
      const x = p.x + dx;
      const y = p.y + dy;
      el.style.transform = `translate3d(${x}px,${y}px,0)`;
      this.vis[c] = { x, y };
    });
  }

  get draggedCards(): readonly CardId[] {
    return this.dragged;
  }

  endDrag(): void {
    for (const c of this.dragged) this.cards[c]?.classList.remove('dragging');
    this.dragged = [];
  }

  /* ------------------------------------------------------------ decorations */

  /** Adds `cls` to cards / slots for `ms` (0 = until clearMarks). */
  mark(cls: string, cards: readonly CardId[], piles: readonly PileId[] = []): void {
    for (const c of cards) this.cards[c]?.classList.add(cls);
    for (const p of piles) this.slots.get(p)?.classList.add(cls);
  }

  clearMarks(...classes: string[]): void {
    for (const cls of classes) {
      for (const el of this.el.querySelectorAll('.' + cls)) el.classList.remove(cls);
    }
  }

  /** Short horizontal shake (illegal tap). */
  shake(c: CardId): void {
    if (this.motion === 'off') return;
    const inner = this.inners[c];
    if (!inner || !this.shownUp[c]) return;
    inner.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }],
      { duration: 280 },
    );
  }

  /** All card elements (for the win celebration). */
  get cardElements(): readonly HTMLElement[] {
    return this.cards;
  }
}
