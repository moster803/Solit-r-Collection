/** Statistics sheet: per variant, totals, and the legacy bucket shown separately. */

import type { AnyGameModule, OptionValue } from '../../games/types';
import { LEGACY_VARIANT, averageWinTimeMs, emptyVariant, totals, winRate, type StatsData, type VariantStats } from '../../stats/stats';
import { h } from '../dom';
import { t } from '../i18n';

/** variantKey → label, by enumerating all option combinations of the game. */
export function variantLabels(game: AnyGameModule): Map<string, string> {
  const out = new Map<string, string>();
  let combos: Record<string, OptionValue>[] = [{}];
  for (const spec of game.options) {
    const next: Record<string, OptionValue>[] = [];
    for (const c of combos) for (const ch of spec.choices) next.push({ ...c, [spec.key]: ch.value });
    combos = next;
  }
  for (const c of combos) {
    const o = game.normalizeOptions(c);
    const k = game.variantKey(o);
    if (!out.has(k)) out.set(k, game.variantLabel(o));
  }
  return out;
}

function grid(v: VariantStats): HTMLElement {
  const S = t.stats;
  const none = S.none;
  const avg = averageWinTimeMs(v);
  const cells: [string, string, string][] = [
    [String(v.played), S.played, 'played'],
    [String(v.won), S.won, 'won'],
    [v.played ? t.fmtPercent(winRate(v)) : none, S.rate, 'rate'],
    [String(v.streak), S.streak, 'streak'],
    [String(v.bestStreak), S.bestStreak, 'bestStreak'],
    [v.bestTimeMs !== null ? t.fmtTime(v.bestTimeMs) : none, S.bestTime, 'bestTime'],
    [v.fewestMoves !== null ? String(v.fewestMoves) : none, S.fewestMoves, 'fewestMoves'],
    [avg !== null ? t.fmtTime(avg) : none, S.avgTime, 'avgTime'],
  ];
  if (v.bestScore !== null) cells.push([t.fmtInt(v.bestScore), S.bestScore, 'bestScore']);
  return h('div', { class: 'stats-grid' }, ...cells.map(([val, label, key]) => h('div', { 'data-stat': key }, h('b', {}, val), h('span', {}, label))));
}

export function buildStatsBody(stats: StatsData, game: AnyGameModule, currentVariant: string): HTMLElement[] {
  const labels = variantLabels(game);
  const buckets = stats.games[game.id] ?? {};
  const keys: string[] = [];
  for (const k of labels.keys()) if (buckets[k] || k === currentVariant) keys.push(k);
  for (const k of Object.keys(buckets)) if (!keys.includes(k) && k !== LEGACY_VARIANT) keys.push(k);
  const legacy = buckets[LEGACY_VARIANT];
  const hasLegacy = !!legacy && legacy.played > 0;

  const choices: { key: string; label: string }[] = [{ key: '*', label: t.stats.all }, ...keys.map((k) => ({ key: k, label: labels.get(k) ?? k }))];
  const content = h('div', { 'data-stats-view': '' });
  const seg = h('div', { class: 'seg', role: 'group', 'data-setting': 'variant' });
  const show = (key: string): void => {
    content.replaceChildren();
    if (key === '*') {
      const tot = totals(stats, game.id);
      content.append(grid(tot));
      if (tot.includesLegacy) content.append(h('p', { class: 'note' }, t.stats.allNote));
    } else {
      const v = buckets[key] ?? emptyVariant();
      content.append(grid(v));
      if (!v.played) content.append(h('p', { class: 'note' }, t.stats.empty));
    }
    content.setAttribute('data-variant', key);
    for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.value === key));
  };
  for (const c of choices) {
    const b = h('button', { type: 'button', 'data-value': c.key, 'aria-pressed': 'false' }, c.label);
    b.addEventListener('click', () => show(c.key));
    seg.append(b);
  }
  show(keys.includes(currentVariant) ? currentVariant : '*');

  const out: HTMLElement[] = [seg, content];
  if (hasLegacy && legacy) {
    out.push(h('h3', {}, t.stats.legacy), h('div', { 'data-stats-legacy': '' }, grid(legacy)), h('p', { class: 'note' }, t.stats.legacyNote));
  }
  return out;
}
