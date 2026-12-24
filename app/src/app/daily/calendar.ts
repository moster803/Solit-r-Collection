/**
 * The calendar of the "Tagesaufgabe" (lazy chunk, precached): one month (Monday first), a tick for
 * every solved day, a triangle for the running one, a ring for today, and below it the chosen day
 * with its three levels, the best result in the chosen one and one button. Past days can be played
 * whenever the player likes; future days are shown but switched off. No streaks and no word about days
 * or levels that were not played: one solved level is a solved day, like all three.
 *
 * Keyboard and screen readers: a grid with one tab stop; the arrow keys choose a day (over the
 * month's edges), Home/End the week's ends, Page Up/Down the month. The month is always as high as
 * six weeks (four or five share the room), so nothing moves under the finger that pages through.
 */

import { DEAL_LEVELS, type DealLevel } from '../../games/level';
import { DAILY_START, addMonths, dayAt, dayIndex, monthOf, monthPage } from '../../daily/days';
import { dayInfo, monthCount, type DayInfo } from '../../daily/model';
import type { DailyLog, DailySave } from '../../daily/store';
import { ICONS, h, svg } from '../dom';
import { t } from '../i18n';
import { onNewDay, today } from './today';

export interface CalendarOptions {
  log: DailyLog;
  /** The running challenge. */
  running: DailySave | null;
  /** The day chosen first. */
  day: string;
  /** The level played last. */
  level: DealLevel;
  /** The day's button. */
  play: (day: string, level: DealLevel) => void;
  close: () => void;
}

export interface CalendarView {
  body: HTMLElement[];
  /** Puts the focus on the chosen day (once the sheet is open). */
  focus(): void;
  dispose(): void;
}

/** Only a real change: these texts are read out (aria-live). */
const setText = (el: HTMLElement, text: string): void => {
  if (el.textContent !== text) el.textContent = text;
};

const max = (...x: string[]): string => x.reduce((a, b) => (b > a ? b : a));

export function buildCalendar(o: CalendarOptions): CalendarView {
  const D = t.daily;
  const running = o.running?.day ?? null;
  const info = (day: string): DayInfo => dayInfo(day, today(), o.running, o.log, o.level);
  /** The last day that can be chosen (the running one may be ahead of a clock that was set back). */
  const last = (): string => max(DAILY_START, today(), running ?? '');
  const clamp = (day: string): string => (day < DAILY_START ? DAILY_START : day > last() ? last() : day);
  /** For the keys: days still to come, between today and such a running one, are jumped over. */
  const reach = (day: string): string => {
    const d = clamp(day);
    return info(d).state !== 'future' ? d : d > chosen && running ? running : clamp(today());
  };

  let chosen = clamp(o.day);
  let month = monthOf(chosen);
  /** A level tapped here stays for the other days too, except on the running one. */
  let picked: DealLevel | null = null;
  const levelOf = (x: DayInfo): DealLevel => (x.state === 'running' ? x.level : (picked ?? x.level));
  let level = levelOf(info(chosen));

  const nav = (name: string, label: string, n: number): HTMLButtonElement =>
    h('button', { type: 'button', class: `cal-nav ${name}`, 'data-action': `month-${name}`, 'aria-label': label, title: label, onclick: () => page(n) }, svg(ICONS.chevron));
  const prev = nav('prev', D.prevMonth, -1);
  const next = nav('next', D.nextMonth, 1);
  const heading = h('h3', { id: 'cal-month' });
  const count = h('p', { class: 'cal-count', 'data-cal': 'count' });
  const rows = h('tbody', {});
  const grid = h(
    'table',
    { class: 'cal-grid', role: 'grid', 'aria-labelledby': 'cal-month', onkeydown: (e: Event) => onKey(e as KeyboardEvent) },
    h('thead', {}, h('tr', {}, ...D.weekdays.map(([short, long]) => h('th', { scope: 'col', abbr: long, 'aria-label': long }, short)))),
    rows,
  );
  const date = h('p', { class: 'cal-date', id: 'cal-date' });
  const state = h('p', { class: 'cal-state', 'data-cal': 'state' });
  const best = h('p', { class: 'cal-state', 'data-cal': 'best' });
  const go = h('button', { type: 'button', id: 'calendar-play', 'aria-describedby': 'cal-date', onclick: () => o.play(chosen, level) });
  const levels = DEAL_LEVELS.map((value) => {
    const mark = h('span', { class: 'lv-mark' });
    const pick = (): void => {
      level = picked = value;
      render();
    };
    return { value, mark, button: h('button', { type: 'button', 'data-value': value, onclick: pick }, t.level.names[value], mark) };
  });

  const result = h('div', { class: 'cal-info' }, date, h('div', { 'aria-live': 'polite' }, state, best));
  // in the row that stays in view: whoever comes for the levels finds them, also with large text
  const row = h(
    'div',
    { class: 'row' },
    h('div', { class: 'seg', role: 'group', 'aria-label': t.level.title, 'data-setting': 'daily-level' }, ...levels.map((l) => l.button)),
    h('button', { type: 'button', id: 'calendar-close', onclick: () => o.close() }, D.close),
    go,
  );

  /** The day a month opens with: today, the running one, the latest one still open, else its last. */
  const firstChoice = (m: string): string => {
    const days = monthPage(m).days.filter((d) => d <= last());
    const at = (want: (d: string) => boolean): string | undefined => [...days].reverse().find(want);
    return at((d) => d === today()) ?? at((d) => d === running) ?? at((d) => info(d).state === 'open') ?? (days[days.length - 1] as string);
  };

  function page(n: number): void {
    month = addMonths(month, n);
    chosen = firstChoice(month);
    level = levelOf(info(chosen));
    render();
    // the button may have become the last one: keep the focus in the header
    const [used, other] = n < 0 ? [prev, next] : [next, prev];
    if (used.disabled && !grid.contains(document.activeElement)) other.focus({ preventScroll: true });
  }

  function choose(day: string, focus: boolean): void {
    chosen = day;
    month = monthOf(chosen);
    level = levelOf(info(day));
    render();
    if (focus) focusChosen();
    showResult();
  }

  const focusChosen = (): void => rows.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });

  /**
   * A tapped day on small screens, large text: scrolls just as far as its result needs to stand above the levels
   * and the buttons, which stay at the bottom, but never past the chosen day (at most half its tile).
   */
  function showResult(): void {
    const scroller = row.closest('dialog, .sheet');
    const cell = rows.querySelector('[tabindex="0"]')?.getBoundingClientRect();
    if (!scroller || !cell) return;
    const hidden = result.getBoundingClientRect().bottom + 8 - row.getBoundingClientRect().top;
    const room = cell.top + cell.height / 2 - scroller.getBoundingClientRect().top;
    if (hidden > 0) scroller.scrollBy({ top: Math.min(hidden, room), behavior: 'instant' });
  }

  function onKey(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const i = dayIndex(chosen) as number;
    const weekday = (monthPage(month).lead + Number(chosen.slice(8)) - 1) % 7;
    const sameDay = (n: number): string => {
      const days = monthPage(addMonths(month, n)).days;
      return days[Math.min(Number(chosen.slice(8)), days.length) - 1] as string;
    };
    const to: Record<string, () => string> = {
      ArrowLeft: () => dayAt(i - 1),
      ArrowRight: () => dayAt(i + 1),
      ArrowUp: () => dayAt(i - 7),
      ArrowDown: () => dayAt(i + 7),
      Home: () => dayAt(i - weekday),
      End: () => dayAt(i + 6 - weekday),
      PageUp: () => sameDay(-1),
      PageDown: () => sameDay(1),
    };
    const target = to[e.key];
    if (!target) return;
    e.preventDefault();
    choose(reach(target()), true);
  }

  /** Beside the tick: which levels are done ("M", "LS"). A day solved in Leicht only has just its tick, as ever. */
  const initials = (done: readonly DealLevel[]): HTMLElement | null =>
    done.some((l) => l !== 'easy') ? h('span', { class: 'lv' }, done.map((l) => t.level.names[l].slice(0, 1)).join('')) : null;

  function cell(day: string): HTMLElement {
    const x = info(day);
    const isToday = day === today();
    const done = x.levels.length > 0;
    const words = [x.state === 'running' ? D.running : null, done ? D.solvedIn(x.levels.map((l) => t.level.names[l])) : null, x.state === 'open' ? D.open : null, x.state === 'future' ? D.future : null].filter((w) => w !== null);
    const label = `${D.fmtWeekday(day, day)}${isToday ? `, ${D.today}` : ''}, ${words.join(', ')}`;
    const cls = ['cal-day', x.state, done ? 'done' : '', isToday ? 'today' : ''].filter(Boolean).join(' ');
    return h(
      'td',
      { role: 'gridcell', 'aria-selected': String(day === chosen) },
      h(
        'button',
        {
          type: 'button',
          class: cls,
          'data-day': day,
          'data-state': x.state,
          'aria-label': label,
          'aria-current': isToday ? 'date' : undefined,
          tabindex: day === chosen ? '0' : '-1',
          disabled: x.state === 'future',
          onclick: () => choose(day, true),
        },
        h('span', { class: 'n' }, D.dayNumber(day)),
        h('span', { class: 'm' }, x.state === 'running' ? svg(ICONS.play) : done ? svg(ICONS.check) : null, x.state === 'running' ? null : initials(x.levels)),
      ),
    );
  }

  function render(): void {
    const { lead, days } = monthPage(month);
    setText(heading, D.fmtMonth(month));
    const c = monthCount(month, o.log);
    setText(count, D.count(c.done, c.all));
    prev.disabled = month <= monthOf(DAILY_START);
    next.disabled = month >= monthOf(last());
    const weeks = Math.ceil((lead + days.length) / 7);
    rows.style.setProperty('--weeks', String(weeks));
    rows.replaceChildren(
      ...Array.from({ length: weeks }, (_, w) =>
        h('tr', {}, ...Array.from({ length: 7 }, (_x, d) => {
          const day = days[w * 7 + d - lead];
          return day ? cell(day) : h('td', { class: 'none' });
        })),
      ),
    );
    const x = info(chosen);
    setText(date, D.fmtWeekday(chosen, today()));
    const runs = (l: DealLevel): boolean => x.state === 'running' && o.running?.level === l;
    const played = runs(level) ? o.running : null;
    const done = o.log.solved(chosen, level);
    // a day solved in another level is a solved day: never "offen" again
    const none = x.state === 'future' ? D.stateFuture : x.levels.length ? D.solvedIn(x.levels.map((l) => t.level.names[l])) : D.stateOpen;
    setText(state, played ? D.stateRunning(played.timeMs, played.moves) : done ? D.best(done.timeMs, done.moves) : none);
    // a solved day that is played again shows both
    setText(best, played && done ? D.best(done.timeMs, done.moves) : '');
    best.hidden = !best.textContent;
    setText(go, played ? D.resume : done ? D.again : D.play);
    // a month ahead of a clock that was set back has nothing to play
    go.disabled = x.state === 'future';
    // a solved day is offered, not asked for; a level the player tapped is what he wants
    go.classList.toggle('pri', !!played || (!go.disabled && (!x.levels.length || (picked === level && !done))));
    for (const l of levels) {
      const word = runs(l.value) ? D.running : x.levels.includes(l.value) ? D.solved : '';
      l.button.setAttribute('aria-pressed', String(l.value === level));
      l.button.setAttribute('aria-label', t.level.names[l.value] + (word && `, ${word}`));
      l.button.disabled = go.disabled;
      l.mark.classList.toggle('running', runs(l.value));
      l.mark.replaceChildren(...(word ? [svg(runs(l.value) ? ICONS.play : ICONS.check)] : []));
    }
  }

  render();
  // midnight while the calendar is open: another day is today, one more can be played
  const stop = onNewDay(() => {
    const focused = rows.contains(document.activeElement);
    render();
    if (focused) focusChosen();
  });

  return {
    body: [
      h(
        'div',
        { class: 'cal' },
        h('div', { class: 'cal-head' }, prev, h('div', { class: 'cal-title', 'aria-live': 'polite' }, heading, count), next),
        grid,
        result,
        row,
        h('p', { class: 'note' }, D.note),
      ),
    ],
    focus: focusChosen,
    dispose: stop,
  };
}
