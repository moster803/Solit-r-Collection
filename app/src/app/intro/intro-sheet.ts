/**
 * "So geht’s: <Spiel>" (docs/analyse/yukon-erfolge.md §16.2): the goal, 3–4 bullets and, where the
 * text has one for the variant played (Yukon), a line about it, as a bottom sheet. Opens by itself on
 * a game's first start (GameScreen) and any time from the menu.
 */

import type { AnyGameModule } from '../../games/types';
import type { App } from '../app';
import type { DialogHandle, DialogOptions } from '../shell/dialogs';
import { h } from '../dom';
import { t } from '../i18n';

export interface IntroSheetOptions {
  /** Opened by itself on the first start: adds where to find it again. */
  first: boolean;
  /** Replace this dialog (the menu) instead of stacking on it. */
  replace?: DialogHandle;
  onClose?: () => void;
}

/** The sheet's body for a game id and variant key (null: no text for this game). */
export function introBody(gameId: string, variant: string, first: boolean): HTMLElement[] | null {
  const I = t.intro;
  const text = I.games[gameId];
  if (!text) return null;
  const body: HTMLElement[] = [
    h('p', { class: 'goal', 'data-intro': 'goal' }, h('b', {}, I.goal), ' ', text.goal),
    h('ul', { class: 'intro-list', 'data-intro': 'bullets' }, ...text.bullets.map((b) => h('li', {}, b))),
  ];
  const note = text.variants?.[variant];
  if (note) body.push(h('p', { 'data-intro': 'variant' }, note));
  if (first) body.push(h('p', { class: 'note', 'data-intro': 'later' }, I.later));
  return body;
}

/** `variant`: the running game's variant key (its rules may need an extra line). */
export function openIntro(app: App, game: AnyGameModule, variant: string, o: IntroSheetOptions): DialogHandle | null {
  const body = introBody(game.id, variant, o.first);
  if (!body) return null;
  const opts: DialogOptions = {
    name: 'intro',
    title: t.intro.title(game.meta.title),
    className: 'intro-panel',
    body,
    actions: [[{ label: t.intro.ok, primary: true, id: 'intro-ok' }]],
    ...(o.onClose ? { onClose: o.onClose } : {}),
  };
  return o.replace && !o.replace.closed ? app.dialogs.replace(o.replace, opts) : app.dialogs.open(opts);
}
