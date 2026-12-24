/**
 * App-wide services: namespaced storage, settings, stats. Created once at boot after
 * the storage migrations ran.
 */

import { BETA_PREFIX, DEFAULT_PREFIX, Kv, MemoryStorage, browserStorage } from '../persist/kv';
import { runMigrations, type MigrationReport } from '../persist/schema';
import { levelOption, type DealLevel } from '../games/level';
import { loadSettings, saveSettings, type Settings } from '../settings/settings';
import { loadStats, saveStats, type StatsData } from '../stats/stats';
import {
  answerSummary,
  evaluateEnd,
  loadAchievements,
  mergeAchievements,
  noteSummaryShown,
  saveAchievements,
  startAchievements,
  summaryDue,
  type AchievementStore,
  type GameEndEvent,
  type GameRef,
} from '../achievements';
import { DailyLog } from '../daily/store';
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
  achievementsLocked: boolean;
  /** "Tagesaufgabe": which days were played (read when needed: nothing at boot). */
  readonly daily: DailyLog;
  /** The last game end handed to `recordEnd` (test hook). */
  lastEnd: GameEndEvent | null = null;
  /** The one-time summary card's state in this session (takeAchievementsSummary). */
  private summary: 'waiting' | 'shown' | 'done' = 'waiting';

  constructor() {
    const storage = browserStorage();
    this.persistent = !!storage;
    this.kv = new Kv(storage ?? new MemoryStorage(), IS_BETA ? BETA_PREFIX : DEFAULT_PREFIX);
    // Copies the legacy klondike.* keys into our namespace (read-only on the originals).
    this.migration = runMigrations(this.kv, storage);
    // Data from a newer app version (rollback): play, but never overwrite anything.
    if (this.migration.newer) this.kv.readOnly = true;
    this.daily = new DailyLog(this.kv);
    this.settings = loadSettings(this.kv);
    this.stats = loadStats(this.kv);
    // achievements after the stats: once per catalogue version, what the stats already prove is
    // granted silently; only on the store's first creation it also becomes the one-time card
    const ach = startAchievements(this.kv, this.stats, gameRefs());
    this.achievements = ach.store;
    this.achievementsLocked = ach.locked;
  }

  /**
   * Changes the achievements and saves them. Another tab may have saved since this one loaded:
   * its value is merged in first (mergeAchievements), so neither tab's unlocks are lost. A newer
   * build's value stored meanwhile locks them (never overwritten).
   */
  private updateAchievements(change: (s: AchievementStore) => AchievementStore): void {
    if (this.achievementsLocked) return;
    const cur = loadAchievements(this.kv);
    if (cur.locked) {
      this.achievementsLocked = true;
      return;
    }
    const base = cur.created ? this.achievements : mergeAchievements(cur.store, this.achievements);
    this.achievements = change(base);
    saveAchievements(this.kv, this.achievements);
  }

  /**
   * A game ended (won, or over): evaluates the achievements against the stats (which already
   * include it), saves, and returns the ids unlocked now in catalogue order ([] when locked).
   */
  recordEnd(e: GameEndEvent): string[] {
    this.lastEnd = e;
    let unlocked: string[] = [];
    this.updateAchievements((s) => {
      const r = evaluateEnd(s, e, this.stats, gameRefs());
      unlocked = r.unlocked;
      return r.store;
    });
    return this.achievementsLocked ? [] : unlocked;
  }

  /**
   * The one-time summary card "Neu: Erfolge" (existing players, after the first retroactive grant).
   * It appears on at most two app starts (SUMMARY_SHOWS) until it is answered: a player who first
   * taps "Weiterspielen" still sees it next time. Within one start it stays on the start page until
   * it is answered or a game is opened (`endAchievementsSummary`). Never while locked.
   */
  takeAchievementsSummary(): boolean {
    if (this.summary === 'done' || this.achievementsLocked) return false;
    if (this.summary === 'waiting') {
      if (!summaryDue(this.achievements)) {
        this.summary = 'done';
        return false;
      }
      this.updateAchievements(noteSummaryShown);
      this.summary = 'shown';
    }
    return !this.achievementsLocked;
  }

  /** "Ansehen" or "Schließen" on the card: never again. */
  answerAchievementsSummary(): void {
    this.summary = 'done';
    this.updateAchievements(answerSummary);
  }

  /** A game was opened: the card leaves the start page for this app start. */
  endAchievementsSummary(): void {
    if (this.summary === 'shown') this.summary = 'done';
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

  /** "Schwierigkeit" of the next games of `gameId`; null = "Zufällig" (then the options look as they did before there were levels). */
  setLevel(gameId: string, level: DealLevel | null): void {
    const { level: _old, ...rules } = this.gameOptions(gameId);
    this.setGameOptions(gameId, { ...rules, ...levelOption({ level }) });
  }

  /**
   * The level of the "Tagesaufgabe" opened last. The player changed no setting, so only this field is
   * written: what another window has stored meanwhile stays.
   */
  setDailyLevel(level: DealLevel): void {
    if (this.settings.global.dailyLevel === level) return;
    this.settings.global.dailyLevel = level;
    const stored = loadSettings(this.kv);
    saveSettings(this.kv, { ...stored, global: { ...stored.global, dailyLevel: level } });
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
