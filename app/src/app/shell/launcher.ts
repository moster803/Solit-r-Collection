/** Launcher (#/): one tile per game, with "Weiterspielen" for a saved game. */

import { GAMES } from '../../games/registry';
import { cardId, rankLabels } from '../../engine/card';
import { createCardElement } from '../../render/board-view';
import { peekSavedGame } from '../../persist/savegame';
import { h } from '../dom';
import { t } from '../i18n';
import { APP_VERSION, BUILD_ID, IS_BETA } from '../context';
import type { App } from '../app';

const DESCRIPTIONS: Record<string, string> = {
  klondike: 'Der Klassiker: Baue vier Ablagen von Ass bis König.',
};

/** A small fan of real cards (same component as the board): two backs, A♥, K♠. */
function thumb(labels: readonly string[]): HTMLElement {
  const fan = h('div', { class: 'thumb', 'aria-hidden': 'true' });
  const cards = [
    { c: cardId(0, 7), up: false },
    { c: cardId(3, 2), up: false },
    { c: cardId(1, 1), up: true },
    { c: cardId(0, 13), up: true },
  ];
  for (const { c, up } of cards) {
    const { el } = createCardElement(c, labels);
    el.removeAttribute('title');
    el.removeAttribute('data-card');
    if (up) el.classList.remove('down');
    fan.append(el);
  }
  return fan;
}

export function renderLauncher(app: App): HTMLElement {
  const L = t.launcher;
  const labels = rankLabels(app.ctx.settings.global.cardLabels);
  const tiles = h('div', { class: 'tiles' });
  for (const g of GAMES) {
    const save = peekSavedGame(app.ctx.kv, g.id);
    const resumable = !!save && save.started && !save.won;
    const actions = h('div', { class: 'actions' });
    if (resumable) {
      actions.append(
        h('button', { type: 'button', class: 'btn pri', 'data-action': 'resume', onclick: () => app.playGame(g.id) }, L.resume),
        h('button', { type: 'button', class: 'btn', 'data-action': 'new', onclick: () => app.confirmNewFromLauncher(g.id) }, L.newGame),
      );
    } else {
      actions.append(h('button', { type: 'button', class: 'btn pri', 'data-action': 'play', onclick: () => app.playGame(g.id) }, L.play));
    }
    tiles.append(
      h(
        'article',
        { class: 'tile', 'data-game': g.id },
        thumb(labels),
        h('h2', {}, g.title),
        h('p', {}, DESCRIPTIONS[g.id] ?? ''),
        resumable && save ? h('div', { class: 'resume-info' }, L.resumeInfo(save.moves, save.timeMs)) : null,
        actions,
      ),
    );
  }
  const inner = h(
    'div',
    { class: 'inner' },
    // the last word and the TEST badge stay together when the name wraps (320 px phones)
    h(
      'h1',
      {},
      L.title.slice(0, L.title.lastIndexOf(' ') + 1),
      h('span', { class: 'nowrap' }, L.title.slice(L.title.lastIndexOf(' ') + 1), IS_BETA ? h('span', { class: 'badge', title: t.appNameBeta }, L.testBadge) : null),
    ),
    h('p', { class: 'sub' }, L.subtitle),
    IS_BETA ? h('p', { class: 'beta-note' }, L.betaNote) : null,
    tiles,
    h(
      'div',
      { class: 'links' },
      h('button', { type: 'button', class: 'btn', 'data-action': 'stats', onclick: () => app.openStats('klondike') }, L.stats),
      h('button', { type: 'button', class: 'btn', 'data-action': 'settings', onclick: () => app.openSettings('klondike') }, L.settings),
    ),
    h('button', { type: 'button', class: 'link-btn', 'data-action': 'about', onclick: () => app.openAbout() }, L.about),
    h('footer', {}, L.footer, h('br'), L.version(`${APP_VERSION} (${BUILD_ID})`)),
  );
  return h('section', { class: 'screen launcher', 'data-screen': 'launcher' }, inner);
}
