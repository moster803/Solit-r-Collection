/** "Tagesaufgabe": what a day is to the player (start page card, calendar, win sheet). DOM-free. */

import type { DealLevel } from '../games/level';
import { DAILY_START, dayAt, dayIndex, monthPage } from './days';
import type { DailyLog, DayResult } from './store';

export interface DayInfo {
  day: string;
  /** What to offer: a running day goes on, even one that is solved already or not due yet. */
  state: 'open' | 'running' | 'solved' | 'future';
  /** The levels it is solved in, from easy to hard. One is enough: the day is solved. */
  levels: DealLevel[];
  /** The level that stands for the day: the running one, else the one played last, but on a solved day a solved one. */
  level: DealLevel;
  /** Best time and moves in `level` once it is solved (also while it is played again). */
  done: DayResult | null;
}

/** `today` = the player's local day, `running` = the running game, `last` = the level played last. */
export function dayInfo(day: string, today: string, running: { day: string; level: DealLevel } | null, log: DailyLog, last: DealLevel = 'easy'): DayInfo {
  const levels = log.solvedLevels(day);
  const run = running?.day === day ? running : null;
  const level = run ? run.level : levels.includes(last) ? last : (levels.at(-1) ?? last);
  return { day, levels, level, done: log.solved(day, level), state: run ? 'running' : levels.length ? 'solved' : day > today ? 'future' : 'open' };
}

/** The most recent day that is not solved yet, today first (`but` = not this one); null when there is none. */
export function newestOpenDay(today: string, log: DailyLog, but?: string): string | null {
  for (let i = dayIndex(today) ?? -1; i >= 0; i--) {
    const day = dayAt(i);
    if (day !== but && !log.solvedLevels(day).length) return day;
  }
  return null;
}

/** How many days of a month ('YYYY-MM') are solved, in whatever level: "12 von 31 geschafft". */
export function monthCount(month: string, log: DailyLog): { done: number; all: number } {
  const { days } = monthPage(month);
  return { done: days.filter((d) => log.solvedLevels(d).length).length, all: days.length };
}

/** Whether there is a challenge for this day at all (the device's clock may be anywhere). */
export const hasChallenge = (day: string): boolean => day >= DAILY_START;
