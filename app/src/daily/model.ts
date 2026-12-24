/** "Tagesaufgabe": what a day is to the player (start page card, calendar, win sheet). DOM-free. */

import { DAILY_START, dayAt, dayIndex, monthPage } from './days';
import type { DailyLog, DayResult } from './store';

export interface DayInfo {
  day: string;
  /** What to offer: a running day goes on, even one that is solved already or not due yet. */
  state: 'open' | 'running' | 'solved' | 'future';
  /** Best time and moves once solved (also while it is played again). */
  done: DayResult | null;
}

/** `today` = the player's local day, `running` = the day of the running game. */
export function dayInfo(day: string, today: string, running: string | null, log: DailyLog): DayInfo {
  const done = log.solved(day);
  return { day, done, state: day === running ? 'running' : done ? 'solved' : day > today ? 'future' : 'open' };
}

/** The most recent day that is not solved yet, today first (`but` = not this one); null when there is none. */
export function newestOpenDay(today: string, log: DailyLog, but?: string): string | null {
  for (let i = dayIndex(today) ?? -1; i >= 0; i--) {
    const day = dayAt(i);
    if (day !== but && !log.solved(day)) return day;
  }
  return null;
}

/** How many days of a month ('YYYY-MM') are solved: "12 von 31 geschafft". */
export function monthCount(month: string, log: DailyLog): { done: number; all: number } {
  const { days } = monthPage(month);
  return { done: days.filter((d) => log.solved(d)).length, all: days.length };
}

/** Whether there is a challenge for this day at all (the device's clock may be anywhere). */
export const hasChallenge = (day: string): boolean => day >= DAILY_START;
