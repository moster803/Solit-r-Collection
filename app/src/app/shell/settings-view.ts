/**
 * Settings sheet, in groups: Darstellung (theme, light/dark, Animationen), Karten (labels, Großdruck,
 * suit colours, live preview), game rules (next game), Steuerung, Ton/Vibration, Über.
 */

import type { AnyGameModule, OptionValue } from '../../games/types';
import type { AutoPlayPolicy } from '../../engine/autoplay';
import { cardId, rankLabels, type CardId } from '../../engine/card';
import { createCardElement } from '../../render/board-view';
import type { AnimationChoice, CardLabels, ColorScheme, SuitColors } from '../../settings/settings';
import { VIBRATION_LEVELS, type VibrationLevel } from '../../fx/spec';
import type { FeedbackPlayer } from '../feedback-player';
import { h } from '../dom';
import { t } from '../i18n';
import type { AppContext } from '../context';
import { THEMES } from '../theme';
import { GAMES } from '../../games/registry';
import { wantedLevel } from '../../games/level';
import { levelControl } from './level-control';
import { segment } from './segment';

/** The quick games (TriPeaks, Golf, Pyramide) are installed: their notes on tapping and autoplay apply. */
const hasQuickGames = (): boolean => GAMES.some((e) => e.group === 'quick');

export interface SettingsViewOptions {
  ctx: AppContext;
  game: AnyGameModule | null;
  /** Further games whose rules are shown after `game` (from the launcher: every other game). */
  moreGames?: readonly AnyGameModule[];
  /** A game of type `game` is running and already counted (rule changes wait). */
  gameInProgress: boolean;
  /** Opened from a "Tagesaufgabe": says which of the game's rules count there. */
  daily?: boolean;
  onChange: () => void;
  /** Opens "Über & Lizenzen" on top of the settings. */
  openAbout?: () => void;
  /** Sound and vibration player (previews; absent: the controls only store the choice). */
  fx?: FeedbackPlayer;
}

/**
 * Volume slider 0–100 %. `onSet(value, done, sample)`: while dragging at most every 160 ms
 * (with a sample sound), and once more when the finger lets go (done).
 */
function volumeSlider(value: number, disabled: boolean, onSet: (v: number, done: boolean, sample: boolean) => void): { wrap: HTMLElement; input: HTMLInputElement } {
  const pct = Math.round(value * 100);
  // named by its "Lautstärke" label (linkLabels); the value is read as "70 Prozent", not "70"
  const input = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(pct), disabled, 'aria-valuetext': t.settings.volumeValue(pct) });
  const out = h('output', { 'aria-hidden': 'true' }, `${pct} %`);
  let last = 0;
  const read = (): number => Math.min(100, Math.max(0, Number(input.value) || 0));
  input.addEventListener('input', () => {
    const v = read();
    out.textContent = `${v} %`;
    input.setAttribute('aria-valuetext', t.settings.volumeValue(v));
    // a sample now and then while dragging, not one per step
    const now = performance.now();
    if (now - last < 160) return;
    last = now;
    onSet(v / 100, false, true);
  });
  input.addEventListener('change', () => {
    const now = performance.now();
    const sample = now - last >= 160;
    if (sample) last = now;
    onSet(read() / 100, true, sample);
  });
  return { wrap: h('div', { class: 'range', 'data-setting': 'volume' }, input, out), input };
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

let labelSeq = 0;

/**
 * Gives every control the text of the label above it as its accessible name: a screen reader
 * says "Vibration, Gruppe: Aus, Leicht …" instead of a bare "Aus" (there are several of those).
 */
function linkLabels(out: HTMLElement[]): void {
  out.forEach((el, i) => {
    const next = out[i + 1];
    if (!el.classList.contains('lbl') || !next) return;
    const target = next.classList.contains('seg') ? next : next.querySelector('input');
    if (!target) return;
    el.id ||= `set-lbl-${++labelSeq}`;
    target.setAttribute('aria-labelledby', el.id);
  });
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

  /* ---------------- game rules (one section per game) */
  for (const game of [o.game, ...(o.moreGames ?? [])]) {
    if (!game) continue;
    const first = game === o.game;
    const opts = game.normalizeOptions(ctx.gameOptions(game.id)) as Record<string, OptionValue>;
    out.push(h('h3', {}, S.gameOptions(game.meta.title)));
    const nextNote = first ? h('p', { class: 'note', 'data-note': 'next-game', hidden: !o.gameInProgress }, S.appliesNext) : null;
    /** Klondike "Nur lösbare Spiele": a level includes it, so its own choice waits meanwhile. */
    let solvable = (): void => undefined;
    out.push(
      levelControl(ctx, game.id, {
        // once is enough: from the start page the rules of every game follow each other
        note: first,
        onPick: () => {
          solvable();
          o.onChange();
        },
      }),
    );
    for (const spec of game.options) {
      label(spec.label);
      // an on/off option may be left out of the options when it is off (Klondike "Nur lösbare Spiele")
      const row = segment(`game.${spec.key}`, spec.choices, opts[spec.key] ?? false, (v) => {
        ctx.setGameOptions(game.id, game.normalizeOptions({ ...ctx.gameOptions(game.id), [spec.key]: v }));
        o.onChange();
      });
      out.push(row);
      const note = spec.note ? h('p', { class: 'note' }, spec.note) : null;
      if (note) out.push(note);
      if (spec.key !== 'solvable' || !note) continue;
      solvable = (): void => {
        const now = game.normalizeOptions(ctx.gameOptions(game.id)) as Record<string, OptionValue>;
        const level = wantedLevel(now) !== null;
        for (const b of row.querySelectorAll('button')) {
          b.disabled = level;
          b.setAttribute('aria-pressed', String(b.dataset.value === String(level || (now[spec.key] ?? false))));
        }
        note.textContent = level ? t.level.solvable : (spec.note ?? '');
      };
      solvable();
    }
    if (nextNote) out.push(nextNote);
    if (first && o.daily) out.push(h('p', { class: 'note', 'data-note': 'daily' }, t.daily.settingsNote));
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
  const quick = hasQuickGames();
  out.push(h('p', { class: 'note' }, quick ? `${S.autoPlayNote} ${S.autoPlayQuickNote}` : S.autoPlayNote));

  label(S.tap);
  out.push(
    segment('tapToMove', [{ value: true, label: S.tapChoices.move }, { value: false, label: S.tapChoices.select }], g.tapToMove, (v) => {
      g.tapToMove = v;
      save();
    }),
  );
  if (quick) out.push(h('p', { class: 'note', 'data-note': 'tap-quick' }, S.tapNote));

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
  onOff('intros', S.intros, g.intros, (v) => (g.intros = v));
  out.push(h('p', { class: 'note' }, S.introsNote));

  /* ---------------- Ton und Vibration (design.md §3): independent of the motion level */
  out.push(h('h3', {}, S.groupFeedback));
  const fx = o.fx;
  const soundOk = !!fx?.sound.supported;
  const volume = volumeSlider(g.volume, !g.sound || !soundOk, (v, done, sample) => {
    g.volume = v;
    fx?.sound.configure(g.sound, v);
    if (sample) fx?.previewSound();
    // stored when the finger lets go (no settings write per slider step)
    if (done) save();
  });
  label(S.sound);
  out.push(
    segment('sound', [{ value: true, label: S.on }, { value: false, label: S.off }], g.sound && soundOk, (v) => {
      g.sound = v;
      volume.input.disabled = !v;
      save();
      if (v) fx?.previewSound();
    }, !soundOk),
  );
  out.push(h('p', { class: 'note' }, soundOk ? S.soundNote : S.noSound));
  label(S.volume);
  out.push(volume.wrap);
  const vibOk = !!fx?.canVibrate;
  const vc = S.vibrationChoices;
  label(S.vibration);
  out.push(
    segment<VibrationLevel>('vibration', VIBRATION_LEVELS.map((v) => ({ value: v, label: vc[v] })), g.vibration, (v) => {
      g.vibration = v;
      g.haptics = v !== 'off';
      save();
      fx?.previewVibration(v);
    }, !vibOk),
  );
  if (!vibOk) out.push(h('p', { class: 'note', 'data-note': 'no-vibration' }, S.noVibration));
  out.push(h('p', { class: 'note' }, S.feedbackNote));

  /* ---------------- Über */
  out.push(h('h3', {}, S.groupAbout));
  out.push(h('p', { class: 'note' }, S.aboutText));
  if (o.openAbout) {
    const open = o.openAbout;
    out.push(h('button', { type: 'button', class: 'link-btn', 'data-action': 'about', onclick: () => open() }, S.aboutButton));
  }
  linkLabels(out);
  return out;
}
