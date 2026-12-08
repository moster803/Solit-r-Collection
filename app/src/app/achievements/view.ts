/**
 * The "Erfolge" view (lazy chunk, precached; docs/analyse/yukon-erfolge.md §15.2): how many are
 * reached, then "Allgemein" and one section per registered game (registry order), each item with
 * its badge, title, goal and status. Locked items: a faded badge with a dashed ring, the text in
 * full colour (the goal must stay readable), a quiet progress line only once there is progress.
 * Items unlocked just now carry a small "Neu" tag. Two columns from 34rem.
 */

import { progressOf, visibleAchievements, type AchievementDef, type AchievementStore, type EvalContext, type GameRef } from '../../achievements';
import type { StatsData } from '../../stats/stats';
import { h } from '../dom';
import { t } from '../i18n';
import { badge } from './badge';

export interface AchievementsViewData {
  store: AchievementStore;
  stats: StatsData;
  /** Registered games in registry order (id, group, title). */
  games: readonly (GameRef & { title: string })[];
  /** Ids unlocked just now (the view opened from the strip): tagged "Neu". */
  fresh?: readonly string[];
}

/**
 * "Erreicht am 7. Dezember 2026" / "Aus früheren Spielen" / a progress line once there is some
 * ("3 von 10", never "0 von 100") / null: nothing yet (the dashed badge says so; the item's label
 * says "Noch offen").
 */
export function statusText(def: AchievementDef, x: EvalContext): string | null {
  const A = t.achievements;
  const at = x.store.unlocked[def.id];
  if (at !== undefined) return at > 0 ? A.unlockedOn(new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })) : A.earlier;
  const p = progressOf(def, x);
  if (!p || p.have <= 0) return null;
  switch (def.progressKind ?? 'count') {
    case 'chain':
      return A.bestChain(p.have);
    case 'time':
      return A.bestTime(t.fmtTime(p.have));
    default:
      return A.progress(p.have, p.need);
  }
}

function item(def: AchievementDef, x: EvalContext, fresh: boolean): HTMLElement {
  const A = t.achievements;
  const text = A.items[def.id] ?? { title: def.id, desc: '' };
  const done = x.store.unlocked[def.id] !== undefined;
  const status = statusText(def, x);
  const isFresh = done && fresh;
  return h(
    'li',
    {
      class: 'ach-item' + (done ? '' : ' locked') + (isFresh ? ' fresh' : ''),
      'data-ach': def.id,
      'data-state': done ? 'unlocked' : 'locked',
      'aria-label': A.itemAria(isFresh ? `${text.title} (${A.fresh})` : text.title, status ?? A.locked),
    },
    h('span', { class: 'ach-b' }, badge(def)),
    h(
      'span',
      { class: 'ach-t' },
      h('b', { class: 'ach-title' }, text.title, isFresh ? h('span', { class: 'ach-new' }, A.fresh) : null),
      h('span', { class: 'ach-desc' }, text.desc),
      status ? h('span', { class: 'ach-status' }, status) : null,
    ),
  );
}

export function buildAchievementsBody(d: AchievementsViewData): HTMLElement[] {
  const A = t.achievements;
  const games: GameRef[] = d.games.map((g) => ({ id: g.id, group: g.group }));
  const x: EvalContext = { stats: d.stats, games, store: d.store };
  const fresh = new Set(d.fresh ?? []);
  const defs = visibleAchievements(games);
  const have = defs.filter((def) => d.store.unlocked[def.id] !== undefined).length;
  const pct = defs.length ? Math.round((100 * have) / defs.length) : 0;
  const head = h(
    'div',
    { class: 'ach-head' },
    h('p', { class: 'ach-count', 'data-ach-count': `${have}/${defs.length}` }, A.count(have, defs.length)),
    h('span', { class: 'ach-meter', style: `--p:${pct}%`, 'aria-hidden': 'true' }),
  );
  const sections: { id: string; title: string; defs: AchievementDef[] }[] = [{ id: 'general', title: A.general, defs: defs.filter((def) => !def.game) }];
  for (const g of d.games) sections.push({ id: g.id, title: g.title, defs: defs.filter((def) => def.game === g.id) });
  const view = h('div', { class: 'ach-view' });
  for (const sec of sections) {
    if (!sec.defs.length) continue;
    const hid = `ach-h-${sec.id}`;
    view.append(
      h(
        'section',
        { class: 'ach-sec', 'data-ach-section': sec.id, 'aria-labelledby': hid },
        h('h3', { id: hid }, sec.title),
        h('ul', { class: 'ach-list' }, ...sec.defs.map((def) => item(def, x, fresh.has(def.id)))),
      ),
    );
  }
  return [head, view, h('p', { class: 'note ach-note' }, A.note)];
}
