/**
 * In-page dialogs (bottom sheets / centred alerts).
 *
 * - Native <dialog>.showModal() where supported, otherwise a scrim + div fallback with
 *   role="dialog" aria-modal="true".
 * - Every open dialog pushes a history entry, so Android's Back button / Back swipe
 *   closes the top dialog instead of leaving the page. Closing a dialog by a button pops
 *   that entry again (history.back), and `close()` resolves once that happened, so a
 *   following navigation never races with it.
 */

import { h } from '../dom';
import { refreshToastHost } from './toast';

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
      root.addEventListener('click', (e) => {
        if (e.target === root && opts.dismissible !== false) void this.close(entry);
      });
    } else {
      root = h('div', { class: 'sheet-fallback' + kindCls, ...attrs }, panel);
      entry.scrim = h('div', { class: 'sheet-scrim' });
      entry.scrim.addEventListener('click', () => {
        if (opts.dismissible !== false) void this.close(entry);
      });
      root.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && opts.dismissible !== false) void this.close(entry);
      });
    }
    (entry as { el: HTMLElement }).el = root;
    return entry;
  }

  private show(e: Entry): void {
    if (e.scrim) document.body.append(e.scrim);
    document.body.append(e.el);
    if (e.native) (e.el as HTMLDialogElement).showModal();
    refreshToastHost();
    const focus = e.el.querySelector<HTMLElement>('button.pri') ?? e.el.querySelector<HTMLElement>('button');
    focus?.focus({ preventScroll: true });
  }

  private teardown(e: Entry, notify: boolean): void {
    if (e.closed) return;
    e.closed = true;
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
