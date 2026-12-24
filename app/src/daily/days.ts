/**
 * Calendar days of the "Tagesaufgabe" as text ('YYYY-MM-DD'). DOM-free.
 *
 * The player's day is `localDay(new Date())` (src/achievements): the only place where the clock and
 * the time zone matter. Everything after that counts whole days in UTC, so a day with 23 or 25 hours
 * (clock change) and 29 February are days like any other. 'YYYY-MM-DD' compares as text.
 */

/** First day with a challenge. */
export const DAILY_START = '2026-01-01';

const DAY_MS = 86_400_000;
const START_MS = Date.UTC(2026, 0, 1);
/** 1 January 2026 was a Thursday (Monday = 0). */
const START_WEEKDAY = 3;

/** Days from DAILY_START to `day` ('YYYY-MM-DD', a real calendar day), or null. No time zones involved. */
export function dayIndex(day: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day);
  if (!m) return null;
  const n = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(n).toISOString().slice(0, 10) === day ? (n - START_MS) / DAY_MS : null;
}

/** The day `index` days after DAILY_START, as 'YYYY-MM-DD'. */
export function dayAt(index: number): string {
  return new Date(START_MS + index * DAY_MS).toISOString().slice(0, 10);
}

/** The month of a day: 'YYYY-MM' (compares as text, too). */
export const monthOf = (day: string): string => day.slice(0, 7);

/** The month `n` months after `month` ('YYYY-MM'). */
export function addMonths(month: string, n: number): string {
  const all = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + n;
  return `${Math.floor(all / 12)}-${String((all % 12) + 1).padStart(2, '0')}`;
}

/** A calendar page: how many cells stay empty before the 1st (weeks start on Monday), and its days. */
export function monthPage(month: string): { lead: number; days: string[] } {
  const first = dayIndex(`${month}-01`) as number;
  const n = (dayIndex(`${addMonths(month, 1)}-01`) as number) - first;
  return { lead: (((first + START_WEEKDAY) % 7) + 7) % 7, days: Array.from({ length: n }, (_, i) => dayAt(first + i)) };
}
