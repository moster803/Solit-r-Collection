/**
 * The calm unlock notice inside the win / "Keine Züge mehr" sheet (docs/analyse/yukon-erfolge.md
 * §15.1): one row above the sheet's buttons, up to three badges, "Neuer Erfolg: Ohne Netz" or
 * "3 neue Erfolge", and "Ansehen" (the view on top of the sheet). No toast, nothing over the board.
 */

import { findAchievement } from '../../achievements';
import { h } from '../dom';
import { t } from '../i18n';
import { badge } from './badge';

export const STRIP_MAX_BADGES = 3;

/**
 * The strip for the ids unlocked now (catalogue order), or null for none. `where` names the sheet
 * (`data-win` / `data-over` = "achievements"); `pop`: the badges scale in once (normal motion).
 */
export function achievementStrip(ids: readonly string[], where: 'win' | 'over', onShow: () => void, pop: boolean): HTMLElement | null {
  const A = t.achievements;
  const known = ids.filter((id) => findAchievement(id) && A.items[id]);
  if (!known.length) return null;
  const first = A.items[known[0] as string] as { title: string };
  const text = known.length === 1 ? A.stripOne(first.title) : A.stripMany(known.length);
  const badges = h('span', { class: 'ach-badges', 'aria-hidden': 'true' });
  for (const id of known.slice(0, STRIP_MAX_BADGES)) badges.append(badge(findAchievement(id) as NonNullable<ReturnType<typeof findAchievement>>));
  return h(
    'div',
    { class: 'ach-strip' + (pop ? ' pop' : ''), [`data-${where}`]: 'achievements', 'data-count': String(known.length) },
    badges,
    h('p', { class: 'ach-text' }, text),
    h('button', { type: 'button', class: 'link-btn ach-show', 'data-action': 'achievements', onclick: onShow }, A.stripShow),
  );
}
