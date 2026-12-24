/**
 * "Schwierigkeit": which deals the next games of a type get (games/level.ts). One calm row wherever a
 * new game begins (settings, menu, "Neues Spiel?", the sheets of a finished game); nobody has to touch
 * it. Needs no game module, so the start page can offer it too.
 */

import { DEAL_LEVELS, wantedLevel, type DealLevel } from '../../games/level';
import type { AppContext } from '../context';
import { h } from '../dom';
import { t } from '../i18n';
import { segment, type Choice } from './segment';

let seq = 0;

const LEVELS: readonly Choice<DealLevel>[] = DEAL_LEVELS.map((value) => ({ value, label: t.level.names[value] }));
const ANY_LEVEL: readonly Choice<DealLevel | null>[] = [{ value: null, label: t.level.any }, ...LEVELS];

/** A labelled row of choices; `note` is the line below it. */
function row<V>(name: string, choices: readonly Choice<V>[], current: V, onPick: (v: V) => void, note: HTMLElement | null): HTMLElement {
  const id = `level-lbl-${++seq}`;
  const seg = segment(name, choices, current, onPick);
  seg.setAttribute('aria-labelledby', id);
  return h('div', { class: 'level' }, h('div', { class: 'lbl', id }, t.level.title), seg, note);
}

export interface LevelControlOptions {
  /** After the choice is stored. */
  onPick?: () => void;
  /** The line that explains it. */
  note?: boolean;
  /** With `note`: the deal on the table is not one of the chosen level, it waits for the next game. */
  waits?: () => boolean;
}

/** The level of the next games of `gameId`, stored with the game's options as soon as it is tapped. */
export function levelControl(ctx: AppContext, gameId: string, o: LevelControlOptions = {}): HTMLElement {
  const next = h('span', { 'data-note': 'level-next' });
  const tell = (): void => {
    next.textContent = o.waits?.() ? `${t.settings.appliesNext} ` : '';
  };
  const el = row<DealLevel | null>(
    'level',
    ANY_LEVEL,
    wantedLevel(ctx.gameOptions(gameId)),
    (level) => {
      ctx.setLevel(gameId, level);
      o.onPick?.();
      tell();
    },
    o.note ? h('p', { class: 'note', 'aria-live': 'polite' }, next, t.level.note) : null,
  );
  tell();
  return el;
}

/**
 * The same row in the question "Neues Spiel?": what is tapped there is only stored with the answer
 * "Neues Spiel" (`store`), "Weiterspielen" and Back leave everything as it was.
 */
export function levelQuestion(ctx: AppContext, gameId: string): { el: HTMLElement; store: () => void } {
  const before = wantedLevel(ctx.gameOptions(gameId));
  let level = before;
  return {
    el: row('level', ANY_LEVEL, before, (l) => (level = l), h('p', { class: 'note' }, t.level.note)),
    store: () => {
      if (level !== before) ctx.setLevel(gameId, level);
    },
  };
}

/** The three levels of a "Tagesaufgabe" (no "Zufällig": every day has exactly one deal per level). */
export const dailyLevelControl = (current: DealLevel, onPick: (level: DealLevel) => void): HTMLElement =>
  row('daily-level', LEVELS, current, onPick, h('p', { class: 'note' }, t.daily.levelNote));
