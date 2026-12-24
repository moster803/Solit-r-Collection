/**
 * "Tagesaufgabe": which Klondike deal belongs to a calendar day, in Leicht, Mittel and Schwer. Pure and
 * offline: the same day and level give the same deal on every device, whatever the time zone.
 *
 * Every deal of the three lists can be won with 1 card and with 3 cards per draw (unlimited passes), in
 * both cases proved by a solution replayed through the real rules. How hard it is says a player who
 * sees only the open cards (scripts/klondike-deals/playout.ts): with Leicht he has a fair chance, Mittel
 * is as hard as the level of that name, with 1 card as well as with 3. Schwer is hard, but without the
 * hardest tenth, where hardly a card goes home. No deal is in two lists.
 *
 * The lists run from DAILY_START for DAILY_DAYS days (to 31 December 2045). After that they start
 * again from their first deal, so there is always one. A day's deal must never change: the lists may
 * only get longer, and only before they have run out.
 */

import { dayIndex } from '../../../daily/days';
import { stepAt, unpackGaps } from '../../../engine/deal-list';
import type { DealLevel } from '../../level';
import { DAILY_LEVELS, DAILY_LEVELS_BEFORE } from './daily-levels-list';
import { DAILY, DAILY_BEFORE } from './daily-list';

export { DAILY_START, dayAt, dayIndex } from '../../../daily/days';
/** Days until the lists start again. */
export const DAILY_DAYS = DAILY.length;

/** The lists of Mittel and Schwer, read when they are asked for. */
const read: Partial<Record<DealLevel, number[]>> = {};

/**
 * The deal number of a calendar day ('YYYY-MM-DD', e.g. `localDay(new Date())` for the player's
 * today) in a level; null before DAILY_START and for anything that is not a day. Knows no "today":
 * whether a future day may be played is up to the caller.
 */
export function dailyDeal(day: string, level: DealLevel = 'easy'): number | null {
  const index = dayIndex(day);
  if (index === null || index < 0) return null;
  const i = index % DAILY_DAYS;
  if (level === 'easy') return stepAt(DAILY_BEFORE, DAILY, i);
  return DAILY_LEVELS_BEFORE + ((read[level] ??= unpackGaps(DAILY_LEVELS[level]))[i] as number);
}
