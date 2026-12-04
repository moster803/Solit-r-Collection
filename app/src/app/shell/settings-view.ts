/** Settings sheet: game rules (next game), auto-move, tap behaviour, left-hand mode … */

import type { AnyGameModule, OptionValue } from '../../games/types';
import type { AutoPlayPolicy } from '../../engine/autoplay';
import { h } from '../dom';
import { t } from '../i18n';
import type { AppContext } from '../context';

interface Choice<V> {
  value: V;
  label: string;
}

/** Segmented control (aria-pressed buttons). */
function segment<V>(name: string, choices: Choice<V>[], current: V, onPick: (v: V) => void, disabled = false): HTMLElement {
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

export interface SettingsViewOptions {
  ctx: AppContext;
  game: AnyGameModule | null;
  /** A game of this type is running and already counted (rule changes wait). */
  gameInProgress: boolean;
  onChange: () => void;
}

export function buildSettingsBody(o: SettingsViewOptions): HTMLElement[] {
  const { ctx } = o;
  const g = ctx.settings.global;
  const out: HTMLElement[] = [];
  const save = (): void => {
    ctx.saveSettings();
    o.onChange();
  };

  if (o.game) {
    const game = o.game;
    const opts = game.normalizeOptions(ctx.gameOptions(game.id)) as Record<string, OptionValue>;
    out.push(h('h3', {}, t.settings.gameOptions(game.meta.title)));
    const nextNote = h('p', { class: 'note', 'data-note': 'next-game', hidden: !o.gameInProgress }, t.settings.appliesNext);
    for (const spec of game.options) {
      out.push(h('div', { class: 'lbl' }, spec.label));
      out.push(
        segment(`game.${spec.key}`, spec.choices, opts[spec.key] as OptionValue, (v) => {
          opts[spec.key] = v;
          ctx.setGameOptions(game.id, game.normalizeOptions(opts));
          o.onChange();
        }),
      );
      if (spec.note) out.push(h('p', { class: 'note' }, spec.note));
    }
    out.push(nextNote);
  }

  out.push(h('div', { class: 'lbl' }, t.settings.autoPlay));
  const ap = t.settings.autoPlayChoices;
  out.push(
    segment<AutoPlayPolicy>('autoPlay', [{ value: 'off', label: ap.off }, { value: 'safe', label: ap.safe }, { value: 'always', label: ap.always }], g.autoPlay, (v) => {
      g.autoPlay = v;
      save();
    }),
  );
  out.push(h('p', { class: 'note' }, t.settings.autoPlayNote));

  out.push(h('div', { class: 'lbl' }, t.settings.tap));
  out.push(
    segment('tapToMove', [{ value: true, label: t.settings.tapChoices.move }, { value: false, label: t.settings.tapChoices.select }], g.tapToMove, (v) => {
      g.tapToMove = v;
      save();
    }),
  );

  const onOff = (name: string, label: string, value: boolean, set: (v: boolean) => void): void => {
    out.push(h('div', { class: 'lbl' }, label));
    out.push(
      segment(name, [{ value: true, label: t.settings.on }, { value: false, label: t.settings.off }], value, (v) => {
        set(v);
        save();
      }),
    );
  };
  onOff('autoComplete', t.settings.autoComplete, g.autoComplete, (v) => (g.autoComplete = v));
  onOff('leftHanded', t.settings.leftHanded, g.leftHanded, (v) => (g.leftHanded = v));

  // Placeholders: sound and haptics arrive in a later phase; shown off and disabled.
  for (const [name, label] of [
    ['sound', t.settings.sound],
    ['haptics', t.settings.haptics],
  ] as const) {
    out.push(h('div', { class: 'lbl' }, `${label} (${t.settings.comingLater})`));
    out.push(segment(name, [{ value: true, label: t.settings.on }, { value: false, label: t.settings.off }], false, () => undefined, true));
  }

  out.push(h('h3', {}, t.settings.about));
  out.push(h('p', { class: 'note' }, t.settings.aboutText));
  return out;
}
