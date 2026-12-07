/** Non-modal messages at the bottom (status role, so screen readers announce them). */

import { h } from '../dom';

export interface ToastAction {
  label: string;
  primary?: boolean;
  /** Gets the button (e.g. to show it busy while a `keep` action works). */
  onClick: (button: HTMLButtonElement) => void;
  id?: string;
  /**
   * A short message's button does not close it: the message stays (no time-out) until the
   * action replaces or closes it, or the usual closers (board change, next hint, a sheet) do.
   */
  keep?: boolean;
}

export interface ToastHandle {
  el: HTMLElement;
  close(): void;
}

let container: HTMLElement | null = null;

/**
 * Where toasts must live to be seen and tappable: inside the top-most open modal
 * <dialog> (it sits in the browser's top layer and makes everything outside it inert),
 * else the body.
 */
function host(): HTMLElement {
  const open = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  return open[open.length - 1] ?? document.body;
}

function root(): HTMLElement {
  if (!container) container = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  const target = host();
  if (container.parentElement !== target) target.append(container);
  return container;
}

/** Re-homes visible toasts after a dialog opened or closed (called by Dialogs). */
export function refreshToastHost(): void {
  if (!container || !container.childElementCount) {
    container?.remove();
    return;
  }
  root();
}

/** What a short message is about: a hint answer goes stale as soon as the board changes. */
export type ToastKind = 'msg' | 'hint';

let simple: { el: HTMLElement; timer: number; kind: ToastKind } | null = null;

/**
 * Short message; replaces the previous short message. An `action` adds one button (it closes
 * the message when tapped). `ms` 0: no time-out (it waits for the usual closers).
 */
export function toast(message: string, ms = 2400, kind: ToastKind = 'msg', action?: ToastAction): void {
  closeToast();
  const el = h('div', { class: 'toast', 'data-toast': 'msg' }, action ? h('span', {}, message) : message);
  if (kind === 'hint') el.dataset.kind = 'hint';
  if (action) {
    const b = h('button', { type: 'button', class: action.primary ? 'pri' : '', id: action.id }, action.label);
    b.addEventListener('click', () => {
      if (action.keep) {
        if (simple?.el === el) clearTimeout(simple.timer);
      } else closeToast();
      action.onClick(b);
    });
    el.append(b);
  }
  root().append(el);
  const cur = { el, timer: 0, kind };
  if (ms > 0)
    cur.timer = window.setTimeout(() => {
      el.remove();
      if (simple === cur) simple = null;
    }, ms);
  simple = cur;
}

/**
 * A hint answer ("Zieh eine Karte", "Kein Tipp" …): closed by the next board change or hint. One
 * with a button ("Zug zurücknehmen", "Zurück bis lösbar") has no time-out: no decision against the
 * clock; it stays until a move, the next hint, a sheet or leaving the game closes it.
 */
export function hintToast(message: string, action?: ToastAction): void {
  toast(message, action ? 0 : 2400, 'hint', action);
}

/**
 * Closes the short message at once (all kinds, or only a hint answer). Dialogs call it when a
 * sheet opens, so an old message never sits on top of it; the game calls it with 'hint' on every
 * board change. Action toasts (update prompt) stay: they are re-homed into the dialog instead.
 */
export function closeToast(kind?: ToastKind): void {
  if (!simple || (kind && simple.kind !== kind)) return;
  clearTimeout(simple.timer);
  simple.el.remove();
  simple = null;
}

/**
 * A notice that must not be missed (data from a newer version: nothing is saved): like an action
 * toast it is not closed by a sheet (it moves into it) nor replaced by a short message; it goes
 * after `ms`.
 */
export function noticeToast(message: string, ms: number): ToastHandle {
  const el = h('div', { class: 'toast', 'data-toast': 'notice' }, message);
  const timer = window.setTimeout(() => handle.close(), ms);
  const handle: ToastHandle = {
    el,
    close: () => {
      clearTimeout(timer);
      el.remove();
      refreshToastHost();
    },
  };
  root().append(el);
  return handle;
}

/** Persistent toast with buttons (e.g. the update prompt). */
export function actionToast(message: string, actions: ToastAction[], name = 'action'): ToastHandle {
  const el = h('div', { class: 'toast', 'data-toast': name }, h('span', {}, message));
  const handle: ToastHandle = {
    el,
    close: () => {
      el.remove();
      refreshToastHost();
    },
  };
  for (const a of actions) {
    const b = h('button', { type: 'button', class: a.primary ? 'pri' : '', id: a.id }, a.label);
    b.addEventListener('click', () => a.onClick(b));
    el.append(b);
  }
  root().append(el);
  return handle;
}
