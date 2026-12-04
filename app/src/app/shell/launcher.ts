/** Launcher (#/): one tile per game, with "Weiterspielen" for a saved game. */

import { GAMES } from '../../games/registry';
import { peekSavedGame } from '../../persist/savegame';
import { h } from '../dom';
import { t } from '../i18n';
import { APP_VERSION, BUILD_ID, IS_BETA } from '../context';
import type { App } from '../app';

const DESCRIPTIONS: Record<string, string> = {
  klondike: 'Der Klassiker: Baue vier Ablagen von Ass bis König.',
};

function thumb(): HTMLElement {
  // a tiny original illustration: two face-down cards, then A♥, K♠
  return h(
    'div',
    { class: 'thumb', 'aria-hidden': 'true' },
    h('span', { class: 'back' }),
    h('span', { class: 'back' }),
    h('span', { class: 'red' }, 'A♥'),
    h('span', {}, 'K♠'),
  );
}

export function renderLauncher(app: App): HTMLElement {
  const L = t.launcher;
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
        thumb(),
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
    h('h1', {}, IS_BETA ? t.appNameBeta : L.title),
    h('p', { class: 'sub' }, L.subtitle),
    IS_BETA ? h('p', { class: 'beta-note' }, L.betaNote) : null,
    tiles,
    h(
      'div',
      { class: 'links' },
      h('button', { type: 'button', class: 'btn', 'data-action': 'stats', onclick: () => app.openStats('klondike') }, L.stats),
      h('button', { type: 'button', class: 'btn', 'data-action': 'settings', onclick: () => app.openSettings('klondike') }, L.settings),
    ),
    h('footer', {}, L.footer, h('br'), L.version(`${APP_VERSION} (${BUILD_ID})`)),
  );
  return h('section', { class: 'screen launcher', 'data-screen': 'launcher' }, inner);
}
