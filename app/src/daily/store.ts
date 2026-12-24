/**
 * What the player did in the "Tagesaufgabe". DOM-free, additive storage (older builds ignore it):
 *
 *   daily/<year>  { v: 1, days: { 'MMDD': [best time in ms, fewest moves] | 0 } }
 *                 an array = solved (each number the best of all its wins, 0 = unknown), 0 = begun
 *                 but never solved. One small value per year (a full one is about 8 KB), so a
 *                 damaged value costs one year at most and ten years stay below 100 KB.
 *   daily/game    the running game, a saved game (persist/savegame.ts) plus its `day`. Its own slot:
 *                 it never touches `game/klondike`.
 *
 * Both are Leicht, the only level until Mittel and Schwer came; those have the same two under names of
 * their own: daily/<year>-medium, daily/<year>-hard, daily/game-medium, daily/game-hard. A build that
 * knows no levels reads and writes only its own, so its results stay true and a running game in Mittel
 * or Schwer waits untouched (in `daily/game` it would go on as the day's one deal and be ticked as such).
 *
 * Entries that make no sense are dropped one by one, an unusable value is quarantined (Kv), a value
 * of a newer build is left alone and never overwritten. What cannot be written (storage full or
 * missing) still counts until the app is closed.
 */

import { isNewerValue, type Kv } from '../persist/kv';
import { peekSavedGame, type SaveSummary } from '../persist/savegame';
import { DEAL_LEVELS, type DealLevel } from '../games/level';
import { dayIndex } from './days';

/** The game behind the challenge (its statistics and settings are the normal ones). */
export const DAILY_GAME = 'klondike';
const ofLevel = (level: DealLevel): string => (level === 'easy' ? '' : `-${level}`);
/** The running game's slot, one per level. */
export const dailySaveKey = (level: DealLevel): string => `daily/game${ofLevel(level)}`;
export const yearKey = (year: string, level: DealLevel = 'easy'): string => `daily/${year}${ofLevel(level)}`;

export interface DayResult {
  /** Best time and fewest moves of the day, each on its own; 0 = unknown (damaged). */
  timeMs: number;
  moves: number;
}

type Entry = 0 | readonly [number, number];
type Year = Record<string, Entry>;

const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.round(x) : 0);
const least = (a: number, b: number): number => (a && b ? Math.min(a, b) : a || b);

function validateYear(raw: unknown): Year | null {
  const r = raw as { v?: unknown; days?: unknown } | null;
  if (typeof r !== 'object' || r === null || r.v !== 1 || typeof r.days !== 'object' || r.days === null) return null;
  const out: Year = {};
  for (const [k, e] of Object.entries(r.days)) {
    if (!/^\d{4}$/.test(k)) continue;
    if (Array.isArray(e)) out[k] = [num(e[0]), num(e[1])];
    else if (e === 0) out[k] = 0;
  }
  return out;
}

/** Both together: solved beats begun, the better number beats the other. */
function merge(a: Year, b: Year): Year {
  const out = { ...a };
  for (const [k, e] of Object.entries(b)) {
    const o = out[k];
    out[k] = !e ? (o ?? 0) : !o ? e : [least(o[0], e[0]), least(o[1], e[1])];
  }
  return out;
}

export class DailyLog {
  /** Per year and level (its key): the stored text that was read, and what this session knows. */
  private readonly years = new Map<string, { raw: string | null; days: Year }>();

  constructor(private readonly kv: Kv) {}

  /** A year as stored now (another tab may have written it), plus what could not be stored. */
  private year(key: string): Year {
    const raw = this.kv.getRaw(key);
    const known = this.years.get(key);
    if (known && known.raw === raw) return known.days;
    const stored = this.kv.get(key, validateYear, { version: 1 }) ?? {};
    const days = known ? merge(stored, known.days) : stored;
    this.years.set(key, { raw, days });
    return days;
  }

  private entry(day: string, level: DealLevel): Entry | undefined {
    return this.year(yearKey(day.slice(0, 4), level))[day.slice(5, 7) + day.slice(8)];
  }

  private put(day: string, level: DealLevel, e: Entry): void {
    const key = yearKey(day.slice(0, 4), level);
    const days = merge(this.year(key), { [day.slice(5, 7) + day.slice(8)]: e });
    const known = { raw: this.kv.getRaw(key), days };
    this.years.set(key, known);
    try {
      if (known.raw !== null && isNewerValue(JSON.parse(known.raw), 1)) return;
    } catch {
      /* not JSON: nothing to keep */
    }
    if (this.kv.set(key, { v: 1, days })) known.raw = this.kv.getRaw(key);
  }

  /** The best of a day in one level, or null when it is not solved there. */
  solved(day: string, level: DealLevel = 'easy'): DayResult | null {
    const e = this.entry(day, level);
    return e ? { timeMs: e[0], moves: e[1] } : null;
  }

  /** The levels a day is solved in, from easy to hard: one is enough for its tick. */
  solvedLevels(day: string): DealLevel[] {
    return DEAL_LEVELS.filter((level) => !!this.entry(day, level));
  }

  /** The day's cards of this level were on the table before (solved or not): playing them again is a repetition. */
  begun(day: string, level: DealLevel = 'easy'): boolean {
    return this.entry(day, level) !== undefined;
  }

  markBegun(day: string, level: DealLevel = 'easy'): void {
    if (!this.begun(day, level)) this.put(day, level, 0);
  }

  recordWin(day: string, level: DealLevel, timeMs: number, moves: number): void {
    this.put(day, level, [num(timeMs), num(moves)]);
  }
}

export type DailySave = SaveSummary & { day: string; level: DealLevel };

/**
 * The running games of the "Tagesaufgabe" (at least one move made, not won), the one played last first.
 * There is one at a time: only an older build that knows no levels can have begun a second one meanwhile.
 */
export function runningDailies(kv: Kv): DailySave[] {
  const out: DailySave[] = [];
  for (const level of DEAL_LEVELS) {
    const s = peekSavedGame(kv, DAILY_GAME, dailySaveKey(level));
    if (s && s.started && !s.won && s.day !== undefined && (dayIndex(s.day) ?? -1) >= 0) out.push({ ...s, day: s.day, level });
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}

/** The running game, or null. A second one (see above) comes back when this one is over. */
export const runningDaily = (kv: Kv): DailySave | null => runningDailies(kv)[0] ?? null;
