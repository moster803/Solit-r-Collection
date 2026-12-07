/**
 * "Erfolge": the catalogue (docs/analyse/yukon-erfolge.md §13). DOM-free.
 *
 * Two kinds of rules:
 * - `stats`: holds from the statistics alone. Checked at every game end AND granted
 *   retroactively from the stats of earlier games (unlock time 0, "Aus früheren Spielen").
 * - `event`: holds for one game end (`GameEndEvent`); never retroactive.
 *
 * A def with `game` is hidden (and not counted) while that game is not registered. Titles and
 * descriptions live in de.ts (`t.achievements.items[id]`). Order = display order. Never reuse or
 * rename an id (stored in `AchievementStore.unlocked`); a new or changed rule that should be
 * granted from old stats raises CATALOGUE_VERSION.
 */

import { LEGACY_VARIANT, totals, type StatsData } from '../stats/stats';
import type { AchievementStore } from './store';

/** Catalogue version whose retroactive grants were applied (AchievementStore.retro). */
export const CATALOGUE_VERSION = 1;

/**
 * Badge glyph (src/app/achievements/badge.ts draws them): a general line glyph, or 'game' =
 * the glyph of the def's game.
 */
export type Glyph = 'star' | 'laurel' | 'compass' | 'feather' | 'sun' | 'calendar' | 'clock' | 'chain' | 'flag' | 'game';

/** A registered game as the rules see it (registry id and launcher group). */
export interface GameRef {
  id: string;
  group: 'classic' | 'quick';
}

/** One finished game (won, or ended by `GameModule.isOver`). Stuck or abandoned games are no event. */
export interface GameEndEvent {
  /** GameModule.id. */
  game: string;
  /** game.variantKey(opts). */
  variant: string;
  /** 'over' = `GameModule.isOver` ended it (quick games). */
  outcome: 'won' | 'over';
  timeMs: number;
  moves: number;
  /** SessionFlags.restarted ("Partie neu starten"): never counts toward records. */
  restarted: boolean;
  /** SessionFlags.assisted: undo or a shown hint was used. */
  assisted: boolean;
  /** session.score() for result games (points / cards left), else null. */
  result: number | null;
  /** Longest chain of this game's line (0 when the game has no `chain`; facts.ts lineMaxChain). */
  maxChain: number;
  /** Final state counters (Pyramide 'pass', …). */
  counters: Readonly<Record<string, number>>;
  /** Local calendar day 'YYYY-MM-DD' (engine.ts localDay). */
  day: string;
  /** Date.now() of the end. */
  at: number;
}

export interface EvalContext {
  /** Statistics, already including the game that just ended. */
  stats: StatsData;
  games: readonly GameRef[];
  store: AchievementStore;
  /**
   * Today's local day (progress only): a run of win days whose last day is neither today nor
   * yesterday is over and shows no "Gerade n Tage in Folge". Absent = the run as stored.
   */
  today?: string;
}

export interface Progress {
  have: number;
  need: number;
}

/** How a locked def's progress reads (view.ts): "3 von 10", "Gerade 2 Tage in Folge", … */
export type ProgressKind = 'count' | 'days' | 'chain' | 'time';

export interface AchievementDef {
  id: string;
  /** Game id: hidden while that game is not registered. */
  game?: string;
  glyph: Glyph;
  /** Small pill on the badge ("25", "3", "−3", "R"). */
  mark?: string;
  stats?(x: EvalContext): boolean;
  event?(e: GameEndEvent, x: EvalContext): boolean;
  progress?(x: EvalContext): Progress | null;
  /** Wording of `progress` (default 'count'). */
  progressKind?: ProgressKind;
}

/** Pyramide's pass counter (games/pyramid/rules.ts PASS, 1 = the stock was never turned); tests check it. */
export const PYRAMID_PASS = 'pass';
/** "Flinke Finger": a Klondike win under this time. */
export const FAST_KLONDIKE_MS = 180_000;

const won = (x: EvalContext, g: string): number => totals(x.stats, g).won;
const bucketWon = (x: EvalContext, g: string, pred: (variant: string) => boolean): number => {
  let n = 0;
  for (const [variant, v] of Object.entries(x.stats.games[g] ?? {})) if (variant !== LEGACY_VARIANT && pred(variant)) n += v.won;
  return n;
};
/** Wins over all registered games (Klondike's legacy bucket included). */
const totalWon = (x: EvalContext): number => x.games.reduce((n, g) => n + won(x, g.id), 0);
const gamesWon = (x: EvalContext): number => x.games.filter((g) => won(x, g.id) >= 1).length;
const groupOf = (x: EvalContext, id: string): GameRef['group'] | undefined => x.games.find((g) => g.id === id)?.group;

/** Days in a row as shown now: 0 once the last win day is neither today nor yesterday. */
function liveRun(x: EvalContext): number {
  const d = x.store.days;
  if (!d.last || !x.today) return d.run;
  return d.last === x.today || d.last === prevDay(x.today) ? d.run : 0;
}

/** The calendar day before 'YYYY-MM-DD' (pure date arithmetic: no time zone, no DST). */
export function prevDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d) - 86_400_000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

const count = (have: number, need: number): Progress => ({ have: Math.min(have, need), need });
const winsAtLeast = (game: string, n: number) => (x: EvalContext): boolean => won(x, game) >= n;

export const ACHIEVEMENTS = [
  /* ---------------- Allgemein */
  { id: 'first-win', glyph: 'star', stats: (x) => totalWon(x) >= 1 },
  { id: 'wins-25', glyph: 'laurel', mark: '25', stats: (x) => totalWon(x) >= 25, progress: (x) => count(totalWon(x), 25) },
  { id: 'wins-100', glyph: 'laurel', mark: '100', stats: (x) => totalWon(x) >= 100, progress: (x) => count(totalWon(x), 100) },
  {
    id: 'all-games',
    glyph: 'compass',
    stats: (x) => x.games.length > 0 && gamesWon(x) === x.games.length,
    progress: (x) => count(gamesWon(x), x.games.length),
  },
  { id: 'no-help', glyph: 'feather', event: (e, x) => e.outcome === 'won' && groupOf(x, e.game) === 'classic' && !e.assisted && !e.restarted },
  {
    id: 'days-3',
    glyph: 'sun',
    mark: '3',
    event: (e, x) => e.outcome === 'won' && x.store.days.run >= 3,
    progress: (x) => (liveRun(x) > 0 ? count(liveRun(x), 3) : null),
    progressKind: 'days',
  },
  {
    id: 'days-7',
    glyph: 'sun',
    mark: '7',
    event: (e, x) => e.outcome === 'won' && x.store.days.run >= 7,
    progress: (x) => (liveRun(x) > 0 ? count(liveRun(x), 7) : null),
    progressKind: 'days',
  },
  {
    id: 'days-10',
    glyph: 'calendar',
    mark: '10',
    event: (e, x) => e.outcome === 'won' && x.store.days.count >= 10,
    progress: (x) => count(x.store.days.count, 10),
  },
  /* ---------------- Klondike */
  { id: 'klondike-win', game: 'klondike', glyph: 'game', stats: winsAtLeast('klondike', 1) },
  { id: 'klondike-draw3', game: 'klondike', glyph: 'game', mark: '3', stats: (x) => bucketWon(x, 'klondike', (v) => v.startsWith('draw3')) >= 1 },
  {
    id: 'klondike-fast',
    game: 'klondike',
    glyph: 'clock',
    stats: (x) => {
      const best = totals(x.stats, 'klondike').bestTimeMs;
      return best !== null && best < FAST_KLONDIKE_MS;
    },
    progress: (x) => {
      const best = totals(x.stats, 'klondike').bestTimeMs;
      return best === null ? null : { have: best, need: FAST_KLONDIKE_MS };
    },
    progressKind: 'time',
  },
  /* ---------------- FreeCell */
  { id: 'freecell-win', game: 'freecell', glyph: 'game', stats: winsAtLeast('freecell', 1) },
  { id: 'freecell-10', game: 'freecell', glyph: 'game', mark: '10', stats: winsAtLeast('freecell', 10), progress: (x) => count(won(x, 'freecell'), 10) },
  { id: 'freecell-2cells', game: 'freecell', glyph: 'game', mark: '2', stats: (x) => bucketWon(x, 'freecell', (v) => v === 'cells2') >= 1 },
  /* ---------------- Spider */
  { id: 'spider-win', game: 'spider', glyph: 'game', stats: winsAtLeast('spider', 1) },
  { id: 'spider-2', game: 'spider', glyph: 'game', mark: '2', stats: (x) => bucketWon(x, 'spider', (v) => v === 'suits2') >= 1 },
  { id: 'spider-4', game: 'spider', glyph: 'game', mark: '4', stats: (x) => bucketWon(x, 'spider', (v) => v === 'suits4') >= 1 },
  /* ---------------- Yukon (hidden until it is registered) */
  { id: 'yukon-win', game: 'yukon', glyph: 'game', stats: winsAtLeast('yukon', 1) },
  { id: 'yukon-10', game: 'yukon', glyph: 'game', mark: '10', stats: winsAtLeast('yukon', 10), progress: (x) => count(won(x, 'yukon'), 10) },
  { id: 'yukon-russian', game: 'yukon', glyph: 'game', mark: 'R', stats: (x) => bucketWon(x, 'yukon', (v) => v === 'russian') >= 1 },
  /* ---------------- TriPeaks */
  { id: 'tripeaks-win', game: 'tripeaks', glyph: 'game', stats: winsAtLeast('tripeaks', 1) },
  {
    id: 'tripeaks-chain',
    game: 'tripeaks',
    glyph: 'chain',
    mark: '10',
    // won or over; a restarted deal (known cards) is no record
    event: (e) => e.game === 'tripeaks' && !e.restarted && e.maxChain >= 10,
    progress: (x) => {
      const n = x.store.bestChain.tripeaks ?? 0;
      return n > 0 ? count(n, 10) : null;
    },
    progressKind: 'chain',
  },
  /* ---------------- Golf */
  { id: 'golf-win', game: 'golf', glyph: 'game', stats: winsAtLeast('golf', 1) },
  {
    id: 'golf-under',
    game: 'golf',
    glyph: 'game',
    mark: '−3',
    // restarted deals never set a best result (stats)
    stats: (x) => {
      const best = totals(x.stats, 'golf', true).bestResult;
      return best !== null && best <= -3;
    },
  },
  { id: 'golf-round', game: 'golf', glyph: 'flag', mark: '9', stats: (x) => totals(x.stats, 'golf').rounds >= 1 },
  /* ---------------- Pyramide */
  { id: 'pyramid-win', game: 'pyramid', glyph: 'game', stats: winsAtLeast('pyramid', 1) },
  {
    id: 'pyramid-pass1',
    game: 'pyramid',
    glyph: 'game',
    mark: '1',
    event: (e) => e.game === 'pyramid' && e.outcome === 'won' && (e.counters[PYRAMID_PASS] ?? 1) === 1,
  },
] as const satisfies readonly AchievementDef[];

export type AchievementId = (typeof ACHIEVEMENTS)[number]['id'];

/** The defs a player sees: general ones and those of registered games, in catalogue order. */
export function visibleAchievements(games: readonly GameRef[]): readonly AchievementDef[] {
  return (ACHIEVEMENTS as readonly AchievementDef[]).filter((d) => !d.game || games.some((g) => g.id === d.game));
}

export function findAchievement(id: string): AchievementDef | undefined {
  return (ACHIEVEMENTS as readonly AchievementDef[]).find((d) => d.id === id);
}
