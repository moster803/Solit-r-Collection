/** Non-modal messages at the bottom (status role, so screen readers announce them). */

import { h } from '../dom';

export interface ToastAction {
  label: string;
  primary?: boolean;
  onClick: () => void;
  id?: string;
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

let simple: { el: HTMLElement; timer: number } | null = null;

/** Short message; replaces the previous short message. */
export function toast(message: string, ms = 2400): void {
  if (simple) {
    clearTimeout(simple.timer);
    simple.el.remove();
  }
  const el = h('div', { class: 'toast', 'data-toast': 'msg' }, message);
  root().append(el);
  const cur = { el, timer: 0 };
  cur.timer = window.setTimeout(() => {
    el.remove();
    if (simple === cur) simple = null;
  }, ms);
  simple = cur;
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
    b.addEventListener('click', () => a.onClick());
    el.append(b);
  }
  root().append(el);
  return handle;
}
