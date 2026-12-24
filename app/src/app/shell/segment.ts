import { h } from '../dom';

export interface Choice<V> {
  value: V;
  label: string;
}

/** Segmented control (aria-pressed buttons). */
export function segment<V>(name: string, choices: readonly Choice<V>[], current: V, onPick: (v: V) => void, disabled = false): HTMLElement {
  const wrap = h('div', { class: 'seg', role: 'group', 'data-setting': name });
  const buttons: HTMLButtonElement[] = [];
  choices.forEach((c) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(c.value === current), 'data-value': String(c.value), disabled }, c.label);
    b.addEventListener('click', () => {
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onPick(c.value);
    });
    buttons.push(b);
    wrap.append(b);
  });
  return wrap;
}
