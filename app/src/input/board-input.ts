/**
 * Pointer input on the board: tap, drag & drop.
 *
 * - Hit-testing is geometric (layout-engine `hitTest`), never by DOM target, so cards
 *   that are still flying can't be grabbed by accident.
 * - Only one pointer at a time: a second finger is ignored and does NOT abort the drag.
 * - The dragged run is lifted slightly above a touching finger so it stays visible.
 * - Double safety against state changes during a drag: the host calls `cancel()` on
 *   every external change (buttons, keys, dialogs, resize, visibility), and at drop
 *   time the version and the cards under the finger are checked again.
 * - A press on the stock only draws when the finger is lifted over the stock.
 */

import type { CardId } from '../engine/card';
import type { GameState, PileId } from '../engine/state';
import { dropTarget, hitTest, type BoardLayout, type Rect } from '../render/layout-engine';
import type { BoardView } from '../render/board-view';

export interface InputHost {
  /** False while a dialog is open, the game is won, etc. */
  canInteract(): boolean;
  /** Called at the start of every press: finish running animations. */
  settle(): void;
  state(): GameState;
  /** Incremented on every state change. */
  version(): number;
  canPickUp(pile: PileId, index: number): boolean;
  /** Piles the run pile[index…] may be dropped on. */
  targets(pile: PileId, index: number): PileId[];
  /** Tap on pile[index] (index -1: empty pile). */
  tap(pile: PileId, index: number): void;
  /** Tap somewhere that is no pile. */
  tapNothing(): void;
  /** Play the drop; return false if it was not possible (cards then fly back). */
  drop(from: PileId, index: number, to: PileId): boolean;
  /** Drag started (clear hints/selection). */
  dragStarted(): void;
  /** Drag ended without a move: re-render so the cards fly back. */
  returnCards(): void;
}

interface Press {
  id: number;
  type: string;
  x0: number;
  y0: number;
  pile: PileId | null;
  index: number;
  version: number;
  cards: CardId[];
  pickable: boolean;
  dragging: boolean;
  dx: number;
  dy: number;
  lift: number;
  t0: number;
  targets: PileId[];
  hot: PileId | null;
}

const isStockLike = (L: BoardLayout, pile: PileId): boolean => L.piles.get(pile)?.spec.kind === 'stock';

export class BoardInput {
  private press: Press | null = null;
  private raf = 0;

  constructor(
    private readonly board: BoardView,
    private readonly host: InputHost,
  ) {
    const el = board.el;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('lostpointercapture', this.onCancel);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get dragging(): boolean {
    return !!this.press?.dragging;
  }

  get busy(): boolean {
    return !!this.press;
  }

  /** Abort any press/drag (external state change). Dragged cards fly back. */
  cancel(): void {
    const p = this.press;
    if (!p) return;
    this.press = null;
    cancelAnimationFrame(this.raf);
    try {
      this.board.el.releasePointerCapture(p.id);
    } catch {
      /* ignore */
    }
    if (p.dragging) this.endDrag(false);
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.board.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent): void => {
    if (this.press) return; // second finger: ignore, keep the first drag alive
    if (e.button > 0 || !e.isPrimary) return;
    if ((e.target as Element | null)?.closest?.('button')) return;
    if (!this.host.canInteract()) return;
    this.host.settle();
    const L = this.board.layout;
    if (!L) return;
    const { x, y } = this.local(e);
    const s = this.host.state();
    const hit = hitTest(L, s, x, y);
    let cards: CardId[] = [];
    let pickable = false;
    if (hit && hit.index >= 0 && !isStockLike(L, hit.pile)) {
      pickable = this.host.canPickUp(hit.pile, hit.index);
      if (pickable) cards = (s.piles[hit.pile] ?? []).slice(hit.index);
    }
    this.press = {
      id: e.pointerId,
      type: e.pointerType,
      x0: x,
      y0: y,
      pile: hit?.pile ?? null,
      index: hit?.index ?? -1,
      version: this.host.version(),
      cards,
      pickable,
      dragging: false,
      dx: 0,
      dy: 0,
      lift: 0,
      t0: 0,
      targets: [],
      hot: null,
    };
    try {
      this.board.el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const { x, y } = this.local(e);
    p.dx = x - p.x0;
    p.dy = y - p.y0;
    if (!p.dragging) {
      const th = p.type === 'mouse' ? 6 : 9;
      if (!p.pickable || p.dx * p.dx + p.dy * p.dy < th * th) return;
      if (p.version !== this.host.version()) {
        this.cancel();
        return;
      }
      this.startDrag(p);
    }
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.frame());
  };

  private startDrag(p: Press): void {
    const L = this.board.layout;
    if (!L || p.pile === null) return;
    p.dragging = true;
    p.t0 = performance.now();
    p.lift = p.type === 'touch' || p.type === 'pen' ? Math.min(L.ch * 0.32, 30) : 0;
    this.host.dragStarted();
    p.targets = this.host.targets(p.pile, p.index);
    this.markTargets(p.targets, null);
  }

  private dragRect(p: Press, L: BoardLayout): Rect | null {
    const c = p.cards[0];
    const pos = c === undefined ? undefined : L.cards[c];
    if (!pos) return null;
    const lift = p.lift * Math.min(1, (performance.now() - p.t0) / 90);
    return { x: pos.x + p.dx, y: pos.y + p.dy - lift, w: L.cw, h: L.ch };
  }

  private frame(): void {
    const p = this.press;
    const L = this.board.layout;
    if (!p || !p.dragging || !L) return;
    const r = this.dragRect(p, L);
    if (!r) return;
    const c0 = p.cards[0] as CardId;
    const base = L.cards[c0] as { x: number; y: number };
    this.board.drag(p.cards, r.x - base.x, r.y - base.y);
    const hot = dropTarget(L, p.targets, r, r.x + r.w / 2, r.y + r.h / 2);
    if (hot !== p.hot) {
      p.hot = hot;
      this.markTargets(p.targets, hot);
    }
    // keep easing the lift in
    if (performance.now() - p.t0 < 100) this.raf = requestAnimationFrame(() => this.frame());
  }

  private markTargets(targets: PileId[], hot: PileId | null): void {
    const s = this.host.state();
    this.board.clearMarks('target', 'target-hot');
    for (const id of targets) {
      const pile = s.piles[id] ?? [];
      const top = pile[pile.length - 1];
      const cls = id === hot ? 'target-hot' : 'target';
      if (top === undefined) this.board.mark(cls, [], [id]);
      else this.board.mark(cls, [top]);
    }
  }

  private onUp = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    cancelAnimationFrame(this.raf);
    try {
      this.board.el.releasePointerCapture(p.id);
    } catch {
      /* ignore */
    }
    if (p.dragging) {
      this.frameFinal(p, e);
      return;
    }
    // a tap
    if (p.version !== this.host.version() || !this.host.canInteract()) return;
    const L = this.board.layout;
    if (!L) return;
    if (p.pile === null) {
      this.host.tapNothing();
      return;
    }
    if (isStockLike(L, p.pile)) {
      // only if the finger is still over the stock
      const { x, y } = this.local(e);
      const g = L.piles.get(p.pile);
      if (!g || x < g.hit.x || x > g.hit.x + g.hit.w || y < g.hit.y || y > g.hit.y + g.hit.h) return;
    }
    this.host.tap(p.pile, p.index);
  };

  private frameFinal(p: Press, e: PointerEvent): void {
    const L = this.board.layout;
    const { x, y } = this.local(e);
    p.dx = x - p.x0;
    p.dy = y - p.y0;
    let to: PileId | null = null;
    if (L) {
      const r = this.dragRect(p, L);
      if (r) to = dropTarget(L, p.targets, r, r.x + r.w / 2, r.y + r.h / 2);
    }
    // second safety net: is the grabbed run still exactly where it was?
    const s = this.host.state();
    const pile = p.pile !== null ? (s.piles[p.pile] ?? []) : [];
    const same =
      p.version === this.host.version() &&
      p.pile !== null &&
      pile.length - p.index === p.cards.length &&
      p.cards.every((c, j) => pile[p.index + j] === c) &&
      this.host.canInteract();
    this.endDrag(same && to !== null && this.host.drop(p.pile as PileId, p.index, to));
  }

  private endDrag(played: boolean): void {
    this.board.clearMarks('target', 'target-hot');
    this.board.endDrag();
    if (!played) this.host.returnCards();
  }

  private onCancel = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.cancel();
  };

  dispose(): void {
    this.cancel();
    const el = this.board.el;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onCancel);
    el.removeEventListener('lostpointercapture', this.onCancel);
  }
}
