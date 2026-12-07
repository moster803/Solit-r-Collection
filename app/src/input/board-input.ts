/**
 * Pointer input on the board: tap, drag & drop.
 *
 * - Hit-testing is geometric (layout-engine `hitTest`), never by DOM target, so cards
 *   that are still flying can't be grabbed by accident.
 * - Only one pointer at a time: a second finger is ignored and does NOT abort the drag.
 * - A movable card lifts at once on pointer down (scale + shadow, design.md §3), before
 *   the drag threshold; the run follows the finger via BoardView's rAF loop, raised
 *   slightly above a touching finger so it stays visible.
 * - Target preview + magnet: every drag frame picks the best valid target
 *   (`resolveDrop`: magnet snap within 0.45·cw, else overlap, else the forgiving foundation
 *   drop) and outlines it; the drop uses the same choice.
 * - Any press while the deal animation runs only skips it to the end state.
 * - Double safety against state changes during a drag: the host calls `cancel()` on
 *   every external change (buttons, keys, dialogs, resize, visibility), and at drop
 *   time the version and the cards under the finger are checked again.
 * - A press on the stock only draws when the finger is lifted over the stock.
 * - A "slipped tap" (the finger moved just past the drag threshold, less than
 *   max(12 px, 0.3·cw) and within 250 ms, and the drop found no target) still counts as a tap.
 * - A press on cards that cannot move (Spider: a run of mixed suits) that is no longer a possible
 *   slipped tap (past max(12 px, 0.3·cw), or held 250 ms and past the drag threshold) asks the
 *   host (`dragRefused`): when the host tells why (shake + toast), the press is over for good, the
 *   release does nothing. Until then the release still counts as a tap.
 */

import type { CardId } from '../engine/card';
import type { GameState, PileId } from '../engine/state';
import { dropTarget, hitTest, resolveDrop, type BoardLayout, type Rect } from '../render/layout-engine';
import type { BoardView } from '../render/board-view';

export interface InputHost {
  /** False while a dialog is open, the game is won, etc. */
  canInteract(): boolean;
  /**
   * Called at the start of every press: finish running animations. Returns true if the
   * press only skipped an intro animation (the deal) and must do nothing else.
   */
  settle(): boolean;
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
  /**
   * Optional: a drop away from its own pile played nothing (after the "nope"). `to` = the
   * pile under the dragged card (any pile but the source), null over the bare table. The
   * host may tell why (game.whyNot → toast).
   */
  refused?(from: PileId, index: number, to: PileId | null): void;
  /**
   * Optional: how many cards at the bottom of the lifted run pile[index…] cannot move along
   * (more than the game allows at once). They are marked ('excess') while the drag lasts, so
   * the player sees the limit before the drop.
   */
  excess?(pile: PileId, index: number): number;
  /**
   * Optional: a press on pile[index], which cannot be picked up, became a drag (the finger
   * passed the drag threshold). Return true when the host refused it with a reason (shake +
   * toast); the release then does nothing. False: the release still counts as a tap.
   */
  dragRefused?(pile: PileId, index: number): boolean;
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
  /** Cards were lifted at pointer down. */
  lifted: boolean;
  targets: PileId[];
  hot: PileId | null;
  /** performance.now() at pointer down. */
  t0: number;
  /** `dragRefused`'s answer (null: not asked yet); true = refused with a reason, the release does nothing. */
  refused: boolean | null;
}

/** A drag shorter than max(SLIP_PX, SLIP_CW card widths) and quicker than SLIP_MS that hits no target is a tap. */
const SLIP_PX = 12;
const SLIP_CW = 0.3;
const SLIP_MS = 250;

const isStockLike = (L: BoardLayout, pile: PileId): boolean => L.piles.get(pile)?.spec.kind === 'stock';

export class BoardInput {
  private press: Press | null = null;
  /** Board position in the viewport, read once per press (no layout reads while dragging). */
  private origin = { x: 0, y: 0 };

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
    try {
      this.board.el.releasePointerCapture(p.id);
    } catch {
      /* ignore */
    }
    if (p.lifted) this.endDrag(false);
  }

  private local(e: PointerEvent): { x: number; y: number } {
    return { x: e.clientX - this.origin.x, y: e.clientY - this.origin.y };
  }

  private onDown = (e: PointerEvent): void => {
    if (this.press) return; // second finger: ignore, keep the first drag alive
    if (e.button > 0 || !e.isPrimary) return;
    if ((e.target as Element | null)?.closest?.('button')) return;
    if (!this.host.canInteract()) return;
    if (this.host.settle()) return; // the press skipped the deal animation
    const L = this.board.layout;
    if (!L) return;
    const r = this.board.el.getBoundingClientRect();
    this.origin = { x: r.left, y: r.top };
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
      lifted: false,
      targets: [],
      hot: null,
      t0: performance.now(),
      refused: null,
    };
    try {
      this.board.el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (pickable) {
      // lift at once, without waiting for the drag threshold (silent: it may still be a tap)
      this.board.beginDrag(cards, false);
      this.press.lifted = true;
    }
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const { x, y } = this.local(e);
    p.dx = x - p.x0;
    p.dy = y - p.y0;
    if (!p.dragging) {
      const th = p.type === 'mouse' ? 6 : 8;
      if (p.dx * p.dx + p.dy * p.dy < th * th) return;
      if (!p.pickable) {
        // a run that cannot move: say why now, not only when the finger lifts. Not while the press
        // may still be a slipped tap (in "Antippen: auswählen" it may be the tap on a target).
        if (p.refused === null && !this.pastSlip(p)) return;
        if (p.refused === null && p.pile !== null && p.index >= 0 && p.version === this.host.version() && this.host.canInteract()) {
          p.refused = this.host.dragRefused?.(p.pile, p.index) ?? false;
        }
        return;
      }
      if (p.version !== this.host.version()) {
        this.cancel();
        return;
      }
      this.startDrag(p);
    }
    this.board.dragTo(p.dx, p.dy);
  };

  private startDrag(p: Press): void {
    const L = this.board.layout;
    if (!L || p.pile === null) return;
    p.dragging = true;
    this.host.dragStarted();
    if (!p.lifted) {
      this.board.beginDrag(p.cards);
      p.lifted = true;
    } else this.board.announcePick();
    this.board.setDragLift(p.type === 'touch' || p.type === 'pen' ? Math.min(L.ch * 0.32, 30) : 0);
    p.targets = this.host.targets(p.pile, p.index);
    this.markTargets(p.targets, null);
    const n = this.host.excess?.(p.pile, p.index) ?? 0;
    if (n > 0) this.board.mark('excess', p.cards.slice(0, n));
    this.board.onDragFrame((r) => this.preview(r));
  }

  /** Target preview, once per drag frame: best valid target (magnet first). */
  private preview(r: Rect): void {
    const p = this.press;
    const L = this.board.layout;
    if (!p || !p.dragging || !L) return;
    const hot = resolveDrop(L, p.targets, r, p.hot, p.pile);
    if (hot !== p.hot) {
      p.hot = hot;
      this.markTargets(p.targets, hot);
    }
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
    try {
      this.board.el.releasePointerCapture(p.id);
    } catch {
      /* ignore */
    }
    if (p.dragging) {
      this.frameFinal(p, e);
      return;
    }
    if (p.refused) return; // told at the drag threshold already
    // a tap
    if (p.lifted) this.board.endDrag();
    const before = this.host.version();
    this.tapped(p, e);
    // nothing happened (invalid tap, selection): the lifted cards settle back
    if (p.lifted && this.host.version() === before) this.host.returnCards();
  };

  private tapped(p: Press, e: PointerEvent): void {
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
  }

  private frameFinal(p: Press, e: PointerEvent): void {
    const L = this.board.layout;
    const { x, y } = this.local(e);
    this.board.dragTo(x - p.x0, y - p.y0);
    let to: PileId | null = null;
    const r = this.board.dragRect();
    if (L && r) to = resolveDrop(L, p.targets, r, p.hot, p.pile);
    // second safety net: is the grabbed run still exactly where it was?
    const s = this.host.state();
    const pile = p.pile !== null ? (s.piles[p.pile] ?? []) : [];
    const same =
      p.version === this.host.version() &&
      p.pile !== null &&
      pile.length - p.index === p.cards.length &&
      p.cards.every((c, j) => pile[p.index + j] === c) &&
      this.host.canInteract();
    this.board.endDrag();
    if (to === null && same && L && this.slipped(p, x, y)) {
      // a sloppy tap: behave exactly like a tap (play the tap move, or select / shake)
      this.board.clearMarks('target', 'target-hot', 'excess');
      const before = this.host.version();
      this.tapped(p, e);
      if (this.host.version() === before) this.host.returnCards();
      return;
    }
    const played = same && to !== null && this.host.drop(p.pile as PileId, p.index, to);
    // dropped somewhere it cannot go (not just put back on its own pile): "nope" sound/buzz
    const away = !played && same && L && r && p.pile !== null && !insideRect(L.piles.get(p.pile)?.hit, r.x + r.w / 2, r.y + r.h / 2);
    if (away) this.board.onFx?.('nope', p.cards[0] ?? null, 'player');
    this.endDrag(played);
    if (away && L && r && p.pile !== null && this.host.refused) {
      const from = p.pile;
      const others = [...L.piles.keys()].filter((id) => id !== from);
      this.host.refused(from, p.index, dropTarget(L, others, r, r.x + r.w / 2, r.y + r.h / 2));
    }
  }

  /** The press is no longer a possible slipped tap: it went past the slip distance or lasted too long. */
  private pastSlip(p: Press): boolean {
    const L = this.board.layout;
    const r = Math.max(SLIP_PX, SLIP_CW * (L?.cw ?? 0));
    return Math.hypot(p.dx, p.dy) >= r || performance.now() - p.t0 >= SLIP_MS;
  }

  private slipped(p: Press, x: number, y: number): boolean {
    const L = this.board.layout;
    if (!L) return false;
    return Math.hypot(x - p.x0, y - p.y0) < Math.max(SLIP_PX, SLIP_CW * L.cw) && performance.now() - p.t0 < SLIP_MS;
  }

  private endDrag(played: boolean): void {
    this.board.clearMarks('target', 'target-hot', 'excess');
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

function insideRect(r: Rect | undefined, x: number, y: number): boolean {
  return !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}
