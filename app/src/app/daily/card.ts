/**
 * "Tagesaufgabe" on the start page: one slim card with today's date and state, and a button for the
 * calendar, where the other levels are. Part of the start bundle, so it stays cheap: a few small reads
 * from the storage, no list of deals, no Intl.
 */

import { dayInfo, hasChallenge } from '../../daily/model';
import { runningDaily, type DailySave } from '../../daily/store';
import { ICONS, h, svg } from '../dom';
import { t } from '../i18n';
import type { App } from '../app';
import { today } from './today';

/** A calendar leaf with the date, ticked when the day is solved (start page, win sheet). Decoration: the text says it too. */
export function leaf(day: string, done: boolean): HTMLElement {
  return h(
    'span',
    { class: 'leaf' + (done ? ' done' : ''), 'aria-hidden': 'true' },
    h('span', { class: 'leaf-m' }, t.daily.monthShort(day)),
    h('span', { class: 'leaf-d' }, t.daily.dayNumber(day)),
    done ? h('span', { class: 'leaf-tick' }, svg(ICONS.check)) : null,
  );
}

/** Null when the device's clock is before the first day. */
export function dailyCard(app: App, running: DailySave | null): HTMLElement | null {
  const D = t.daily;
  const day = today();
  if (!hasChallenge(day)) return null;
  const { state, levels, level, done } = dayInfo(day, day, running, app.ctx.daily, app.ctx.settings.global.dailyLevel);
  const name = t.level.names[level];
  const word = state === 'running' ? D.running : state === 'solved' ? D.solved : D.openCard(name);
  const time = state === 'running' ? running?.timeMs : done?.timeMs;
  return h(
    'section',
    { class: 'daily', 'data-state': state, 'data-day': day },
    h(
      'button',
      {
        type: 'button',
        class: 'daily-main',
        'data-action': 'daily',
        'aria-label': D.cardAria(day, name, state === 'open' ? D.open : word),
        // a solved day is not dealt again by accident: the calendar shows its best and offers it
        onclick: () => (state === 'solved' ? void app.openCalendar(day) : app.playDaily(day, level)),
      },
      leaf(day, levels.length > 0),
      h(
        'span',
        { class: 'daily-text' },
        h('span', { class: 'daily-title' }, D.title),
        h('span', { class: 'daily-date' }, D.fmtShort(day)),
        // a mark only while it runs, as in the calendar (a solved day has its tick on the leaf)
        h('span', { class: 'daily-state' }, state === 'running' ? svg(ICONS.play) : null, h('span', {}, word + (time ? ` · ${t.fmtTime(time)}` : ''))),
      ),
    ),
    h('button', { type: 'button', class: 'daily-cal', 'data-action': 'calendar', 'aria-label': D.calendarAria, title: D.calendarAria, onclick: () => void app.openCalendar() }, svg(ICONS.calendar), h('span', { 'aria-hidden': 'true' }, D.calendar, h('br', {}), D.calendarLevels)),
  );
}

/** The day changed while the start page is open: only the card is built anew (the focus stays on it). */
export function refreshDailyCard(app: App): void {
  const old = document.querySelector<HTMLElement>('.launcher .daily');
  const card = old && dailyCard(app, runningDaily(app.ctx.kv));
  if (!old || !card) return;
  const focused = old.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.action : undefined;
  old.replaceWith(card);
  if (focused) card.querySelector<HTMLElement>(`[data-action=${focused}]`)?.focus({ preventScroll: true });
}
