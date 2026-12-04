/**
 * App-wide services: namespaced storage, settings, stats. Created once at boot after
 * the storage migrations ran.
 */

import { BETA_PREFIX, DEFAULT_PREFIX, Kv, MemoryStorage, browserStorage } from '../persist/kv';
import { runMigrations, type MigrationReport } from '../persist/schema';
import { loadSettings, saveSettings, type Settings } from '../settings/settings';
import { loadStats, saveStats, type StatsData } from '../stats/stats';

export const CHANNEL: 'next' | 'stable' = typeof __APP_CHANNEL__ === 'string' ? __APP_CHANNEL__ : 'next';
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
export const IS_BETA = CHANNEL === 'next';

/** Test hooks (window.__solitaire) are enabled with ?test=1 in the page URL. */
export const TEST_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test');

export class AppContext {
  readonly kv: Kv;
  settings: Settings;
  stats: StatsData;
  readonly migration: MigrationReport;
  /** False when localStorage is unavailable (private mode): nothing is persisted. */
  readonly persistent: boolean;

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
