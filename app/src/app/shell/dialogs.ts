/**
 * In-page dialogs (bottom sheets / centred alerts).
 *
 * - Native <dialog>.showModal() where supported, otherwise a scrim + div fallback with
 *   role="dialog" aria-modal="true".
 * - Every open dialog pushes a history entry, so Android's Back button / Back swipe
 *   closes the top dialog instead of leaving the page. Closing a dialog by a button pops
 *   that entry again (history.back), and `close()` resolves once that happened, so a
 *   following navigation never races with it.
 * - Motion (design.md §3): bottom sheets slide up (280 ms --ease-io) over a fading
 *   backdrop (CSS, keyed on <html data-motion>); closing slides a visual copy down while
 *   the real dialog is already gone (so input and history never wait for an animation).
 *   Swipe down on a bottom sheet closes it (> 0.5 px/ms or > 30 % of its height).
 *   Reduced motion: 150 ms fades; off: nothing.
 */

import { h } from '../dom';
import { EASE, MOTION, sheetShouldClose } from '../../render/motion';
import { motionLevel } from '../motion';
import { closeToast, refreshToastHost } from './toast';

export interface DialogAction {
  label: string;
  primary?: boolean;
  /** Runs after the dialog is closed (unless keepOpen). */
  onClick?: () => void;
  keepOpen?: boolean;
  /** For tests / a11y. */
  id?: string;
  disabled?: boolean;
}

export interface DialogOptions {
  title: string;
  /** Extra content between title and actions. */
  body?: (Node | string)[];
  /** Rows of buttons. */
  actions?: DialogAction[][];
  kind?: 'sheet' | 'center';
  role?: 'dialog' | 'alertdialog';
  /** Tap outside / Back / Escape closes (default true). */
  dismissible?: boolean;
  onClose?: () => void;
  className?: string;
  /**
   * Taps in the first `restMs` do nothing: this sheet comes up by itself under a finger that may
   * still be tapping (a double tap on the button that led to it).
   */
  restMs?: number;
  /** data-dialog attribute (tests). */
  name?: string;
}

export interface DialogHandle {
  readonly el: HTMLElement;
  readonly opts: DialogOptions;
  closed: boolean;
}

interface Entry extends DialogHandle {
  scrim: HTMLElement | null;
  native: boolean;
  prevFocus: Element | null;
}

const nativeSupported = (): boolean =>
  typeof HTMLDialogElement === 'function' && typeof (HTMLDialogElement.prototype as { showModal?: unknown }).showModal === 'function';

let uid = 0;

export class Dialogs {
  private stack: Entry[] = [];
  private expectPops = 0;
  private popWaiters: (() => void)[] = [];
  private listeners = new Set<(open: boolean) => void>();
  /** Set false in tests to force the fallback. */
  useNative = nativeSupported();

  get anyOpen(): boolean {
    return this.stack.length > 0;
  }

  get top(): DialogHandle | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  onChange(cb: (open: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb(this.anyOpen);
  }

  open(opts: DialogOptions): DialogHandle {
    const entry = this.build(opts);
    this.stack.push(entry);
    history.pushState({ ...(history.state as object | null), dlg: this.stack.length }, '');
    this.show(entry);
    this.emit();
    return entry;
  }

  /** Replaces the top dialog by a new one, reusing its history entry. */
  replace(handle: DialogHandle, opts: DialogOptions): DialogHandle {
    const i = this.stack.indexOf(handle as Entry);
    if (i < 0 || i !== this.stack.length - 1) return this.open(opts);
    const old = this.stack[i] as Entry;
    this.teardown(old, false);
    const entry = this.build(opts);
    entry.prevFocus = old.prevFocus;
    this.stack[i] = entry;
    this.show(entry);
    this.emit();
    return entry;
  }

  /** Closes a dialog (and pops its history entry). Resolves when history settled. */
  close(handle: DialogHandle | null): Promise<void> {
    const entry = handle as Entry | null;
    if (!entry || entry.closed) return Promise.resolve();
    const i = this.stack.indexOf(entry);
    if (i < 0) return Promise.resolve();
    // Dialogs above it go too.
    const removed = this.stack.splice(i);
    for (let k = removed.length - 1; k >= 0; k--) this.teardown(removed[k] as Entry, true);
    this.emit();
    return this.popHistory(removed.length);
  }

  closeAll(): Promise<void> {
    const first = this.stack[0];
    return first ? this.close(first) : Promise.resolve();
  }

  /**
   * Called by the router on popstate BEFORE it handles routes. Returns true if the event
   * belonged to the dialogs (our own history.back, or Back pressed with a dialog open).
   */
  handlePop(): boolean {
    if (this.expectPops > 0) {
      this.expectPops--;
      if (this.expectPops === 0) this.flushWaiters();
      return true;
    }
    if (!this.stack.length) return false;
    const depth = typeof (history.state as { dlg?: unknown } | null)?.dlg === 'number' ? ((history.state as { dlg: number }).dlg) : 0;
    // Close every dialog above the history depth we are now at (normally just the top one).
    while (this.stack.length > depth) {
      const e = this.stack.pop() as Entry;
      this.teardown(e, true);
    }
    this.emit();
    return true;
  }

  private popHistory(n: number): Promise<void> {
    const cur = (history.state as { dlg?: unknown } | null)?.dlg;
    if (typeof cur !== 'number' || cur <= 0) return Promise.resolve();
    const steps = Math.min(n, cur);
    this.expectPops += 1; // history.go(-n) fires a single popstate
    const p = new Promise<void>((resolve) => {
      this.popWaiters.push(resolve);
      // Safety net: never hang if the browser swallows the popstate.
      setTimeout(() => {
        if (this.popWaiters.includes(resolve)) {
          this.expectPops = Math.max(0, this.expectPops - 1);
          this.popWaiters = this.popWaiters.filter((r) => r !== resolve);
          resolve();
        }
      }, 600);
    });
    history.go(-steps);
    return p;
  }

  private flushWaiters(): void {
    const w = this.popWaiters;
    this.popWaiters = [];
    for (const r of w) r();
  }

  private build(opts: DialogOptions): Entry {
    const titleId = `dlg-title-${++uid}`;
    const panel = h('div', { class: 'panel' + (opts.className ? ' ' + opts.className : '') }, h('h2', { id: titleId }, opts.title));
    for (const b of opts.body ?? []) panel.append(b);
    const entry: Entry = { el: panel, opts, closed: false, scrim: null, native: false, prevFocus: document.activeElement };
    for (const row of opts.actions ?? []) {
      const r = h('div', { class: 'row' });
      for (const a of row) {
        const b = h('button', { type: 'button', class: a.primary ? 'pri' : '', id: a.id, disabled: a.disabled ?? false }, a.label);
        b.addEventListener('click', () => {
          if (a.keepOpen) {
            a.onClick?.();
            return;
          }
          void this.close(entry).then(() => a.onClick?.());
        });
        r.append(b);
      }
      panel.append(r);
    }
    const kindCls = opts.kind === 'center' ? ' center' : '';
    const attrs = { role: opts.role ?? 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, 'data-dialog': opts.name ?? '' };
    let root: HTMLElement;
    if (this.useNative) {
      root = h('dialog', { class: 'sheet' + kindCls, ...attrs }, panel);
      entry.native = true;
      root.addEventListener('cancel', (e) => {
        e.preventDefault();
        if (opts.dismissible !== false) void this.close(entry);
      });
      // A tap on the backdrop closes, but only a tap that also STARTED there: the click that
      // follows a board tap (pointerup → dialog opens at once → click) must not close it.
      let downOnRoot = false;
      root.addEventListener('pointerdown', (e) => (downOnRoot = e.target === root));
      root.addEventListener('click', (e) => {
        const outside = e.target === root && downOnRoot;
        downOnRoot = false;
        if (outside && opts.dismissible !== false) void this.close(entry);
      });
    } else {
      root = h('div', { class: 'sheet-fallback' + kindCls, ...attrs }, panel);
      const scrim = h('div', { class: 'sheet-scrim' });
      entry.scrim = scrim;
      let downOnScrim = false;
      scrim.addEventListener('pointerdown', (e) => (downOnScrim = e.target === scrim));
      scrim.addEventListener('click', () => {
        const outside = downOnScrim;
        downOnScrim = false;
        if (outside && opts.dismissible !== false) void this.close(entry);
      });
      root.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && opts.dismissible !== false) void this.close(entry);
      });
    }
    (entry as { el: HTMLElement }).el = root;
    if (opts.restMs) {
      const until = performance.now() + opts.restMs;
      const rest = (e: Event): void => {
        if (performance.now() >= until) return;
        e.stopImmediatePropagation();
        e.preventDefault();
      };
      root.addEventListener('click', rest, true);
      entry.scrim?.addEventListener('click', rest, true);
    }
    if (opts.kind !== 'center' && opts.dismissible !== false) this.bindSwipe(entry, root);
    return entry;
  }

  /**
   * Swipe down to close a bottom sheet (touch only; scrolling content scrolls first).
   * Uses touch events so that the pull can cancel the browser's own pan at the top.
   */
  private bindSwipe(entry: Entry, root: HTMLElement): void {
    let y0 = 0;
    let x0 = 0;
    let dy = 0;
    let height = 1;
    let state: 'idle' | 'maybe' | 'pull' | 'off' = 'idle';
    let samples: { t: number; y: number }[] = [];
    let swallowClick = false;
    root.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1 || entry.closed) {
          state = 'off';
          return;
        }
        const t = e.touches[0] as Touch;
        y0 = t.clientY;
        x0 = t.clientX;
        dy = 0;
        samples = [{ t: e.timeStamp, y: t.clientY }];
        state = root.scrollTop <= 0 ? 'maybe' : 'off';
        if (state === 'maybe') height = root.getBoundingClientRect().height || 1;
      },
      { passive: true },
    );
    root.addEventListener(
      'touchmove',
      (e) => {
        if (state === 'idle' || state === 'off') return;
        const t = e.touches[0] as Touch;
        const ddy = t.clientY - y0;
        const ddx = t.clientX - x0;
        if (state === 'maybe') {
          if (Math.abs(ddy) < 8 && Math.abs(ddx) < 8) return;
          state = ddy > 0 && ddy > Math.abs(ddx) && root.scrollTop <= 0 ? 'pull' : 'off';
          if (state !== 'pull') return;
        }
        if (e.cancelable) e.preventDefault();
        dy = Math.max(0, ddy);
        samples.push({ t: e.timeStamp, y: t.clientY });
        if (samples.length > 6) samples.shift();
        root.style.transform = `translateY(${dy}px)`;
      },
      { passive: false },
    );
    const end = (e: TouchEvent): void => {
      if (state !== 'pull') {
        state = 'idle';
        return;
      }
      state = 'idle';
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 350);
      const a = samples[0];
      const b = samples[samples.length - 1];
      const v = a && b && b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0;
      if (e.type === 'touchend' && sheetShouldClose(dy, v, height)) {
        this.exitFrom = dy;
        void this.close(entry);
        return;
      }
      root.style.transform = '';
      if (motionLevel() === 'normal' && dy > 0) root.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0px)' }], { duration: MOTION.returnMs, easing: EASE.spring });
    };
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', end);
    // a pull must not end as a tap on a button under the finger
    root.addEventListener(
      'click',
      (e) => {
        if (!swallowClick) return;
        e.stopPropagation();
        e.preventDefault();
      },
      true,
    );
  }

  /** Offset the sheet had when a swipe closed it (the exit continues from there). */
  private exitFrom = 0;

  /**
   * Closing animation on a visual copy (the real dialog is removed at once): bottom sheets
   * slide down over a fading backdrop, centred dialogs fade; reduced motion: 150 ms fade.
   */
  private animateOut(e: Entry): void {
    const from = this.exitFrom;
    this.exitFrom = 0;
    const level = motionLevel();
    if (level === 'off' || !e.el.isConnected || typeof e.el.animate !== 'function') return;
    const r = e.el.getBoundingClientRect();
    if (!r.height) return;
    const center = e.opts.kind === 'center';
    const copy = e.el.firstElementChild?.cloneNode(true) as HTMLElement | null;
    if (!copy) return;
    // the copy is decoration only: no ids, no test hooks, no live regions, not focusable
    for (const n of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
      n.removeAttribute('id');
      for (const a of [...n.attributes]) if (a.name.startsWith('data-') || a.name.startsWith('aria-')) n.removeAttribute(a.name);
    }
    for (const t of copy.querySelectorAll('.toasts')) t.remove();
    const ghost = h('div', { class: 'sheet-exit' + (center ? ' center' : ''), 'aria-hidden': 'true', inert: true }, copy);
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const scrim = h('div', { class: 'sheet-scrim sheet-exit-scrim', 'aria-hidden': 'true' });
    document.body.append(scrim, ghost);
    ghost.scrollTop = e.el.scrollTop;
    const reduced = level === 'reduced';
    const duration = reduced ? MOTION.reducedSheet : MOTION.sheetOut;
    const frames: Keyframe[] = reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : center
        ? [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.97)' }]
        : [{ transform: `translateY(${from}px)` }, { transform: 'translateY(100%)' }];
    const a = ghost.animate(frames, { duration, easing: EASE.io, fill: 'forwards' });
    scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'linear', fill: 'forwards' });
    const done = (): void => {
      ghost.remove();
      scrim.remove();
    };
    a.finished.then(done, done);
    // safety net: never leave a copy behind
    setTimeout(done, duration + 400);
  }

  private show(e: Entry): void {
    if (e.scrim) document.body.append(e.scrim);
    document.body.append(e.el);
    if (e.native) (e.el as HTMLDialogElement).showModal();
    // a short message belongs to what was on screen before: it never sits on (or in) a new sheet
    // and never covers its buttons; action toasts (update prompt) move into the sheet instead
    closeToast();
    refreshToastHost();
    const focus = e.el.querySelector<HTMLElement>('button.pri') ?? e.el.querySelector<HTMLElement>('button');
    focus?.focus({ preventScroll: true });
    // showModal() focused (and scrolled to) the first focusable element, e.g. a <summary>
    // halfway down "Über & Lizenzen": every sheet opens at its top.
    e.el.scrollTop = 0;
  }

  private teardown(e: Entry, notify: boolean): void {
    if (e.closed) return;
    e.closed = true;
    // replace() swaps content in place: no exit animation then
    if (notify) this.animateOut(e);
    if (e.native) {
      try {
        (e.el as HTMLDialogElement).close();
      } catch {
        /* ignore */
      }
    }
    e.el.remove();
    e.scrim?.remove();
    refreshToastHost();
    if (e.prevFocus instanceof HTMLElement && document.contains(e.prevFocus)) e.prevFocus.focus({ preventScroll: true });
    if (notify) e.opts.onClose?.();
  }
}
