/**
 * App-wide services: namespaced storage, settings, stats. Created once at boot after
 * the storage migrations ran.
 */

import { BETA_PREFIX, DEFAULT_PREFIX, Kv, MemoryStorage, browserStorage } from '../persist/kv';
import { runMigrations, type MigrationReport } from '../persist/schema';
import { loadSettings, saveSettings, type Settings } from '../settings/settings';
import { loadStats, saveStats, type StatsData } from '../stats/stats';
import { bootAchievements, evaluateEnd, loadAchievements, saveAchievements, type AchievementStore, type GameEndEvent, type GameRef } from '../achievements';
import { GAMES } from '../games/registry';

export const CHANNEL: 'next' | 'stable' = typeof __APP_CHANNEL__ === 'string' ? __APP_CHANNEL__ : 'next';
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
export const IS_BETA = CHANNEL === 'next';

/** Test hooks (window.__solitaire) are enabled with ?test=1 in the page URL. */
export const TEST_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test');

/** A URL flag (e2e): `&ach=1` shows the achievement strip, chime and card in TEST_MODE; `&intro=1` the introductions. */
export const urlFlag = (name: string): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).has(name);

/** Achievement notices (strip, chime, summary card): always, except in TEST_MODE without `&ach=1`. */
export const SHOW_ACHIEVEMENTS = !TEST_MODE || urlFlag('ach');

/** The registered games as the achievement rules see them. */
export const gameRefs = (): GameRef[] => GAMES.map((g) => ({ id: g.id, group: g.group ?? 'classic' }));

export class AppContext {
  readonly kv: Kv;
  settings: Settings;
  stats: StatsData;
  readonly migration: MigrationReport;
  /** False when localStorage is unavailable (private mode): nothing is persisted. */
  readonly persistent: boolean;
  /** "Erfolge" (src/achievements): in memory, saved after every change. */
  achievements: AchievementStore;
  /** Achievements are never written (read-only Kv, or a newer build's value is stored): no notices either. */
  readonly achievementsLocked: boolean;
  /** The last game end handed to `recordEnd` (test hook). */
  lastEnd: GameEndEvent | null = null;

  constructor() {
    const storage = browserStorage();
    this.persistent = !!storage;
    this.kv = new Kv(storage ?? new MemoryStorage(), IS_BETA ? BETA_PREFIX : DEFAULT_PREFIX);
    // Copies the legacy klondike.* keys into our namespace (read-only on the originals).
    this.migration = runMigrations(this.kv, storage);
    // Data from a newer app version (rollback): play, but never overwrite anything.
    if (this.migration.newer) this.kv.readOnly = true;
    this.settings = loadSettings(this.kv);
    this.stats = loadStats(this.kv);
    // achievements after the stats: once per catalogue version, what the stats already prove is
    // granted silently; only on the store's first creation it also becomes the one-time card
    const loaded = loadAchievements(this.kv);
    this.achievementsLocked = loaded.locked || this.kv.readOnly;
    const boot = bootAchievements(loaded.store, loaded.created, this.stats, gameRefs());
    this.achievements = boot.store;
    if (boot.changed && !this.achievementsLocked) saveAchievements(this.kv, this.achievements);
  }

  /**
   * A game ended (won, or over): evaluates the achievements against the stats (which already
   * include it), saves, and returns the ids unlocked now in catalogue order ([] when locked).
   */
  recordEnd(e: GameEndEvent): string[] {
    this.lastEnd = e;
    if (this.achievementsLocked) return [];
    const r = evaluateEnd(this.achievements, e, this.stats, gameRefs());
    this.achievements = r.store;
    saveAchievements(this.kv, r.store);
    return r.unlocked;
  }

  /** The one-time launcher card was answered: never again. */
  clearAchievementsPending(): void {
    if (!this.achievements.pending.length) return;
    this.achievements = { ...this.achievements, pending: [] };
    if (!this.achievementsLocked) saveAchievements(this.kv, this.achievements);
  }

  saveSettings(): void {
    saveSettings(this.kv, this.settings);
  }

  saveStats(): void {
    saveStats(this.kv, this.stats);
  }

  /** Raw options for the next game of `gameId` (normalised by the game module). */
  gameOptions(gameId: string): Record<string, unknown> {
    return this.settings.games[gameId] ?? {};
  }

  setGameOptions(gameId: string, o: object): void {
    this.settings.games[gameId] = { ...o };
    this.saveSettings();
  }

  /** Ask the browser not to evict our data (Android may otherwise clear it). */
  requestPersistence(): void {
    try {
      const sto = navigator.storage;
      if (sto && sto.persisted && sto.persist) void sto.persisted().then((p) => p || sto.persist()).catch(() => undefined);
    } catch {
      /* ignore */
    }
  }
}
