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
 * Entries that make no sense are dropped one by one, an unusable value is quarantined (Kv), a value
 * of a newer build is left alone and never overwritten. What cannot be written (storage full or
 * missing) still counts until the app is closed.
 */

import { isNewerValue, type Kv } from '../persist/kv';
import { peekSavedGame, type SaveSummary } from '../persist/savegame';
import { dayIndex } from './days';

/** The game behind the challenge (its statistics and settings are the normal ones). */
export const DAILY_GAME = 'klondike';
export const DAILY_SAVE_KEY = 'daily/game';
export const yearKey = (year: string): string => `daily/${year}`;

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
  /** Per year: the stored text that was read, and what this session knows. */
  private readonly years = new Map<string, { raw: string | null; days: Year }>();

  constructor(private readonly kv: Kv) {}

  /** A year as stored now (another tab may have written it), plus what could not be stored. */
  private year(y: string): Year {
    const raw = this.kv.getRaw(yearKey(y));
    const known = this.years.get(y);
    if (known && known.raw === raw) return known.days;
    const stored = this.kv.get(yearKey(y), validateYear, { version: 1 }) ?? {};
    const days = known ? merge(stored, known.days) : stored;
    this.years.set(y, { raw, days });
    return days;
  }

  private entry(day: string): Entry | undefined {
    return this.year(day.slice(0, 4))[day.slice(5, 7) + day.slice(8)];
  }

  private put(day: string, e: Entry): void {
    const y = day.slice(0, 4);
    const days = merge(this.year(y), { [day.slice(5, 7) + day.slice(8)]: e });
    const known = { raw: this.kv.getRaw(yearKey(y)), days };
    this.years.set(y, known);
    try {
      if (known.raw !== null && isNewerValue(JSON.parse(known.raw), 1)) return;
    } catch {
      /* not JSON: nothing to keep */
    }
    if (this.kv.set(yearKey(y), { v: 1, days })) known.raw = this.kv.getRaw(yearKey(y));
  }

  /** The best of a solved day, or null. */
  solved(day: string): DayResult | null {
    const e = this.entry(day);
    return e ? { timeMs: e[0], moves: e[1] } : null;
  }

  /** The day's cards were on the table before (solved or not): playing it again is a repetition. */
  begun(day: string): boolean {
    return this.entry(day) !== undefined;
  }

  markBegun(day: string): void {
    if (!this.begun(day)) this.put(day, 0);
  }

  recordWin(day: string, timeMs: number, moves: number): void {
    this.put(day, [num(timeMs), num(moves)]);
  }
}

export type DailySave = SaveSummary & { day: string };

/** The running game of the "Tagesaufgabe": at least one move made, not won. */
export function runningDaily(kv: Kv): DailySave | null {
  const s = peekSavedGame(kv, DAILY_GAME, DAILY_SAVE_KEY);
  return s && s.started && !s.won && s.day !== undefined && (dayIndex(s.day) ?? -1) >= 0 ? { ...s, day: s.day } : null;
}
