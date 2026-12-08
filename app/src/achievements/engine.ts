/**
 * "Erfolge" evaluation (docs/analyse/yukon-erfolge.md §14.5). Pure and DOM-free: no clock, no
 * storage; the caller passes the event (with its time and local day), the stats and the
 * registered games. Stores are never mutated: every function returns a new one.
 */

import type { StatsData } from '../stats/stats';
import { CATALOGUE_VERSION, visibleAchievements, type AchievementDef, type EvalContext, type GameEndEvent, type GameRef, type Progress } from './catalogue';
import type { AchievementStore } from './store';

/** Local calendar day of `d` as 'YYYY-MM-DD' (the player's day, not UTC). */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function copy(store: AchievementStore): AchievementStore {
  return { ...store, unlocked: { ...store.unlocked }, days: { ...store.days }, bestChain: { ...store.bestChain }, pending: [...store.pending] };
}

/**
 * The event's effect on the store's own facts. Win days (wins only): a day counts once, only when
 * it is later than the last win day (no runs: nothing is lost by a day off). A day that goes back
 * (a flight west, a clock change, a second tab with an older clock) never counts again; 'YYYY-MM-DD'
 * compares as text. Chains: the longest chain per game (restarted deals excluded, like every record).
 */
export function applyEnd(store: AchievementStore, e: GameEndEvent): AchievementStore {
  const out = copy(store);
  const d = out.days;
  if (e.outcome === 'won' && (d.last === null || e.day > d.last)) {
    d.count += 1;
    d.last = e.day;
  }
  if (!e.restarted && e.maxChain > (out.bestChain[e.game] ?? 0)) out.bestChain[e.game] = e.maxChain;
  return out;
}

/**
 * A game ended: `applyEnd`, then every visible locked def whose `stats` or `event` rule holds is
 * unlocked at `e.at` (catalogue order). `stats` already includes this game. Idempotent: an
 * unlocked id is never unlocked again and its time never changes.
 */
export function evaluateEnd(store: AchievementStore, e: GameEndEvent, stats: StatsData, games: readonly GameRef[]): { store: AchievementStore; unlocked: string[] } {
  const next = applyEnd(store, e);
  const x: EvalContext = { stats, games, store: next };
  const unlocked: string[] = [];
  for (const def of visibleAchievements(games)) {
    if (next.unlocked[def.id] !== undefined) continue;
    if (def.stats?.(x) || def.event?.(e, x)) {
      next.unlocked[def.id] = e.at;
      unlocked.push(def.id);
    }
  }
  return { store: next, unlocked };
}

/**
 * Grants from the stats of earlier games: every visible locked def whose `stats` rule holds gets
 * time 0 ("Aus früheren Spielen"); `retro` becomes CATALOGUE_VERSION. Event rules are never
 * granted retroactively (nothing is known about those games).
 */
export function retroGrant(store: AchievementStore, stats: StatsData, games: readonly GameRef[]): { store: AchievementStore; granted: string[] } {
  const next = copy(store);
  const x: EvalContext = { stats, games, store: next };
  const granted: string[] = [];
  for (const def of visibleAchievements(games)) {
    if (next.unlocked[def.id] !== undefined || !def.stats?.(x)) continue;
    next.unlocked[def.id] = 0;
    granted.push(def.id);
  }
  next.retro = CATALOGUE_VERSION;
  return { store: next, granted };
}

/**
 * Boot (AppContext): the retroactive grant once per catalogue version. Only on the store's very
 * first creation do the grants become `pending` (the one-time launcher card "Neu: Erfolge");
 * later catalogue versions grant silently. `changed`: the store must be saved.
 */
export function bootAchievements(store: AchievementStore, created: boolean, stats: StatsData, games: readonly GameRef[]): { store: AchievementStore; granted: string[]; changed: boolean } {
  if (store.retro >= CATALOGUE_VERSION) return { store, granted: [], changed: created };
  const r = retroGrant(store, stats, games);
  if (created && r.granted.length) r.store.pending = [...r.granted];
  return { store: r.store, granted: r.granted, changed: true };
}

/** Progress of a locked def ("3 von 10"), or null when it has none to show. */
export function progressOf(def: AchievementDef, x: EvalContext): Progress | null {
  return def.progress?.(x) ?? null;
}

/** Unlocked visible defs / all visible defs ("9 von 24"). */
export function achievementCount(store: AchievementStore, games: readonly GameRef[]): { have: number; total: number } {
  const defs = visibleAchievements(games);
  return { have: defs.filter((d) => store.unlocked[d.id] !== undefined).length, total: defs.length };
}
