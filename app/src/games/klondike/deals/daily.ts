/**
 * "Tagesaufgabe": which Klondike deal belongs to a calendar day. Pure and offline: the same day
 * gives the same deal on every device, whatever the time zone.
 *
 * Every deal of the list can be won with 1 card and with 3 cards per draw (unlimited passes), in
 * both cases proved by a solution replayed through the real rules, and a player who sees only the
 * open cards has a fair chance (scripts/klondike-deals/playout.ts).
 *
 * The list runs from DAILY_START for DAILY_DAYS days (to 31 December 2045). After that it starts
 * again from its first deal, so there is always one. A day's deal must never change: the list may
 * only get longer, and only before it has run out.
 */

import { dayIndex } from '../../../daily/days';
import { stepAt } from '../../../engine/deal-list';
import { DAILY, DAILY_BEFORE } from './daily-list';

export { DAILY_START, dayAt, dayIndex } from '../../../daily/days';
/** Days until the list starts again. */
export const DAILY_DAYS = DAILY.length;

/**
 * The deal number of a calendar day ('YYYY-MM-DD', e.g. `localDay(new Date())` for the player's
 * today); null before DAILY_START and for anything that is not a day. Knows no "today": whether a
 * future day may be played is up to the caller.
 */
export function dailyDeal(day: string): number | null {
  const i = dayIndex(day);
  return i === null || i < 0 ? null : stepAt(DAILY_BEFORE, DAILY, i % DAILY.length);
}
