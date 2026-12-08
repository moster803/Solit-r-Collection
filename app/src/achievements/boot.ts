/**
 * "Erfolge" at app start (AppContext): load the store, grant once per catalogue version what the
 * stats already prove (after the migrations: legacy Klondike and the beta import are in the stats
 * by then), and save. DOM-free.
 */

import type { Kv } from '../persist/kv';
import type { StatsData } from '../stats/stats';
import type { GameRef } from './catalogue';
import { bootAchievements } from './engine';
import { loadAchievements, saveAchievements, type AchievementStore } from './store';

export interface BootedAchievements {
  store: AchievementStore;
  /** Never written (read-only Kv, or a newer build's value is stored): no notices either. */
  locked: boolean;
  /** Ids granted from earlier games now (silently; on the store's first creation also `store.pending`). */
  granted: string[];
}

export function startAchievements(kv: Kv, stats: StatsData, games: readonly GameRef[]): BootedAchievements {
  const loaded = loadAchievements(kv);
  const locked = loaded.locked || kv.readOnly;
  const boot = bootAchievements(loaded.store, loaded.created, stats, games);
  if (boot.changed && !locked) saveAchievements(kv, boot.store);
  return { store: boot.store, locked, granted: boot.granted };
}
