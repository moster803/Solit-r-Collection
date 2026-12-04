/**
 * Settings sheet, in groups: Darstellung (theme, light/dark, Animationen), Karten (labels, Großdruck,
 * suit colours, live preview), game rules (next game), Steuerung, Ton/Vibration, Über.
 */

import type { AnyGameModule, OptionValue } from '../../games/types';
import type { AutoPlayPolicy } from '../../engine/autoplay';
import { cardId, rankLabels, type CardId } from '../../engine/card';
import { createCardElement } from '../../render/board-view';
import type { AnimationChoice, CardLabels, ColorScheme, SuitColors } from '../../settings/settings';
import { h } from '../dom';
import { t } from '../i18n';
import type { AppContext } from '../context';
import { THEMES } from '../theme';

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
  /** Opens "Über & Lizenzen" on top of the settings. */
  openAbout?: () => void;
}

/** Four sample cards (A♠, 10♥, D♦, K♣) that follow the card settings live. */
const PREVIEW: CardId[] = [cardId(0, 1), cardId(1, 10), cardId(2, 12), cardId(3, 13)];

function cardPreview(labels: readonly string[]): HTMLElement {
  const row = h('div', { class: 'card-preview', 'aria-hidden': 'true', 'data-preview': '' });
  for (const c of PREVIEW) {
    const { el } = createCardElement(c, labels);
    el.classList.remove('down');
    el.removeAttribute('title');
    el.removeAttribute('data-card');
    row.append(el);
  }
  return row;
}

export function buildSettingsBody(o: SettingsViewOptions): HTMLElement[] {
  const { ctx } = o;
  const g = ctx.settings.global;
  const S = t.settings;
  const out: HTMLElement[] = [];
  const save = (): void => {
    ctx.saveSettings();
    o.onChange();
  };
  const label = (text: string): void => void out.push(h('div', { class: 'lbl' }, text));

  /* ---------------- Darstellung */
  out.push(h('h3', {}, S.groupLook));
  if (THEMES.length > 1) {
    label(S.theme);
    out.push(
      segment('theme', THEMES.map((x) => ({ value: x.id, label: x.label })), g.theme, (v) => {
        g.theme = v;
        save();
      }),
    );
  }
  const sc = S.schemeChoices;
  label(S.scheme);
  out.push(
    segment<ColorScheme>('scheme', [{ value: 'system', label: sc.system }, { value: 'light', label: sc.light }, { value: 'dark', label: sc.dark }], g.scheme, (v) => {
      g.scheme = v;
      save();
    }),
  );
  const theme = THEMES.find((x) => x.id === g.theme) ?? THEMES[0];
  if (theme) out.push(h('p', { class: 'note' }, S.schemeNote(theme.variants.dark, theme.variants.light)));
  const an = S.animationChoices;
  label(S.animation);
  out.push(
    segment<AnimationChoice>('animation', [{ value: 'normal', label: an.normal }, { value: 'reduced', label: an.reduced }, { value: 'off', label: an.off }], g.animation, (v) => {
      g.animation = v;
      save();
    }),
  );
  out.push(h('p', { class: 'note' }, S.animationNote));

  /* ---------------- Karten */
  out.push(h('h3', {}, S.groupCards));
  let preview = cardPreview(rankLabels(g.cardLabels));
  out.push(preview);
  const cardsChanged = (): void => {
    const next = cardPreview(rankLabels(g.cardLabels));
    preview.replaceWith(next);
    preview = next;
    save();
  };
  label(S.cardLabels);
  out.push(
    segment<CardLabels>('cardLabels', [{ value: 'de', label: S.cardLabelChoices.de }, { value: 'intl', label: S.cardLabelChoices.intl }], g.cardLabels, (v) => {
      g.cardLabels = v;
      cardsChanged();
    }),
  );
  label(S.largePrint);
  out.push(
    segment('largePrint', [{ value: true, label: S.on }, { value: false, label: S.off }], g.largePrint, (v) => {
      g.largePrint = v;
      cardsChanged();
    }),
  );
  out.push(h('p', { class: 'note' }, S.largePrintNote));
  const su = S.suitColorChoices;
  label(S.suitColors);
  out.push(
    segment<SuitColors>('suitColors', [{ value: 'two', label: su.two }, { value: 'international', label: su.international }, { value: 'tournament', label: su.tournament }], g.suitColors, (v) => {
      g.suitColors = v;
      cardsChanged();
    }),
  );
  out.push(h('p', { class: 'note' }, S.suitColorNote));

  /* ---------------- game rules */
  if (o.game) {
    const game = o.game;
    const opts = game.normalizeOptions(ctx.gameOptions(game.id)) as Record<string, OptionValue>;
    out.push(h('h3', {}, S.gameOptions(game.meta.title)));
    const nextNote = h('p', { class: 'note', 'data-note': 'next-game', hidden: !o.gameInProgress }, S.appliesNext);
    for (const spec of game.options) {
      label(spec.label);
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

  /* ---------------- Steuerung */
  out.push(h('h3', {}, S.groupPlay));
  label(S.autoPlay);
  const ap = S.autoPlayChoices;
  out.push(
    segment<AutoPlayPolicy>('autoPlay', [{ value: 'off', label: ap.off }, { value: 'safe', label: ap.safe }, { value: 'always', label: ap.always }], g.autoPlay, (v) => {
      g.autoPlay = v;
      save();
    }),
  );
  out.push(h('p', { class: 'note' }, S.autoPlayNote));

  label(S.tap);
  out.push(
    segment('tapToMove', [{ value: true, label: S.tapChoices.move }, { value: false, label: S.tapChoices.select }], g.tapToMove, (v) => {
      g.tapToMove = v;
      save();
    }),
  );

  const onOff = (name: string, text: string, value: boolean, set: (v: boolean) => void): void => {
    label(text);
    out.push(
      segment(name, [{ value: true, label: S.on }, { value: false, label: S.off }], value, (v) => {
        set(v);
        save();
      }),
    );
  };
  onOff('autoComplete', S.autoComplete, g.autoComplete, (v) => (g.autoComplete = v));
  onOff('leftHanded', S.leftHanded, g.leftHanded, (v) => (g.leftHanded = v));

  /* ---------------- Ton und Vibration: placeholders, arrive in a later phase (off, disabled) */
  out.push(h('h3', {}, S.groupFeedback));
  for (const [name, text] of [
    ['sound', S.sound],
    ['haptics', S.haptics],
  ] as const) {
    label(`${text} (${S.comingLater})`);
    out.push(segment(name, [{ value: true, label: S.on }, { value: false, label: S.off }], false, () => undefined, true));
  }

  /* ---------------- Über */
  out.push(h('h3', {}, S.groupAbout));
  out.push(h('p', { class: 'note' }, S.aboutText));
  if (o.openAbout) {
    const open = o.openAbout;
    out.push(h('button', { type: 'button', class: 'link-btn', 'data-action': 'about', onclick: () => open() }, S.aboutButton));
  }
  return out;
}
