/**
 * Migration 002: the real app ('solitaire/') takes over the retired /next/ beta's data
 * ('solitaire-beta/') once, without overwriting or double-counting anything.
 *
 * The beta data is made by the real code: the beta Kv runs the migrations on a captured
 * legacy save (exactly what the beta did on the phone), then games are played and saved.
 */

import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/engine/session';
import { freecell } from '../../src/games/freecell';
import { klondike } from '../../src/games/klondike';
import { BETA_PREFIX, DEFAULT_PREFIX, Kv, MemoryStorage } from '../../src/persist/kv';
import { LEGACY_GAME_KEY, LEGACY_PREF_KEY, LEGACY_STATS_KEY } from '../../src/persist/migrations/001-legacy-klondike';
import { BETA_MAX_SCHEMA } from '../../src/persist/migrations/002-beta-import';
import { gameKey, loadSavedGame, saveGame } from '../../src/persist/savegame';
import { META_KEY, runMigrations } from '../../src/persist/schema';
import { SETTINGS_KEY, defaultSettings, loadSettings, saveSettings } from '../../src/settings/settings';
import { addHole, loadRound, roundKey, saveRound } from '../../src/stats/round';
import { LEGACY_VARIANT, loadStats, recordStarted, recordWin, saveStats, totals } from '../../src/stats/stats';
import { fixture } from './helpers';

type Scenario = Record<string, string | null>;
const { scenarios } = fixture<{ scenarios: Record<string, Scenario> }>('legacy-saves.json');
const LEGACY = scenarios['v1-won-then-draw3'] as Scenario;

function withLegacy(sc: Scenario | null): MemoryStorage {
  const st = new MemoryStorage();
  if (sc) for (const [k, v] of Object.entries(sc)) if (v !== null) st.setItem(k, v);
  return st;
}

/** What the beta left behind: migrated legacy Klondike, FreeCell stats + a running game, a Golf round, own settings. */
function playBeta(st: MemoryStorage): Kv {
  const kv = new Kv(st, BETA_PREFIX);
  // the beta ran schema 1 (only migration 001)
  runMigrations(kv, st, [], 1);
  const m001 = runMigrations(kv, st);
  expect(m001.failed).toEqual([]);

  const settings = loadSettings(kv);
  settings.global.scheme = 'light';
  settings.global.sound = true;
  settings.global.cardLabels = 'intl';
  settings.games.freecell = { cells: 3 };
  settings.games.klondike = { ...(settings.games.klondike ?? {}), draw: 1, scoring: 'standard' };
  saveSettings(kv, settings);

  const stats = loadStats(kv);
  recordStarted(stats, 'freecell', 'cells4', 1);
  recordWin(stats, 'freecell', 'cells4', { timeMs: 200_000, moves: 90, score: null });
  recordStarted(stats, 'freecell', 'cells4', 2);
  recordStarted(stats, 'klondike', 'draw1', 3); // beta Klondike game on top of the legacy bucket
  recordStarted(stats, 'golf', 'k-wrap', 4);
  saveStats(kv, stats);

  const fc = GameSession.deal(freecell, 1234, freecell.defaultOptions);
  const mv = freecell.legalMoves(fc.state, fc.opts)[0];
  if (mv) fc.play(mv);
  saveGame(kv, fc);
  saveRound(kv, 'golf', addHole(null, 'k-wrap', 9, 77, 5));
  return kv;
}

const real = (st: MemoryStorage): Kv => new Kv(st, DEFAULT_PREFIX);

describe('migration 002: beta import', () => {
  it('imports the other games, keeps legacy Klondike, and the beta keys stay untouched', () => {
    const st = withLegacy(LEGACY);
    const betaKv = playBeta(st);
    const betaRaw = new Map(betaKv.keys().map((k) => [k, betaKv.getRaw(k)]));
    const legacyStats = JSON.parse(LEGACY[LEGACY_STATS_KEY] as string) as { played: number; won: number };

    const kv = real(st);
    const rep = runMigrations(kv, st);
    expect(rep.ran).toEqual(['001-legacy-klondike', '002-beta-import']);
    expect(rep.failed).toEqual([]);

    // FreeCell: stats and the running game came over
    const stats = loadStats(kv);
    expect(totals(stats, 'freecell')).toMatchObject({ played: 2, won: 1 });
    const fc = loadSavedGame(kv, freecell);
    expect(fc?.session.seed).toBe(1234);
    expect(fc?.session.state.moves).toBe(1);
    // Golf: stats bucket and round
    expect(totals(stats, 'golf').played).toBe(1);
    expect(loadRound(kv, 'golf')?.results).toEqual([{ seed: 77, score: 5 }]);

    // Klondike: the legacy totals exactly once, plus the game really played in the beta
    // (its draw1 bucket; the beta's own copy of the legacy totals is not taken), legacy game kept
    const k = totals(stats, 'klondike');
    expect(k.played).toBe(legacyStats.played + 1);
    expect(k.won).toBe(legacyStats.won);
    expect(stats.games.klondike?.[LEGACY_VARIANT]).toBeDefined();
    expect(stats.games.klondike?.draw1).toEqual(loadStats(betaKv).games.klondike?.draw1);
    const legacyGame = JSON.parse(LEGACY[LEGACY_GAME_KEY] as string) as { S: { seed: number; draw: number } };
    expect(loadSavedGame(kv, klondike)?.session.seed).toBe(legacyGame.S.seed);

    // Settings: the beta's look and options, but the legacy draw preference (3) wins
    const s = loadSettings(kv);
    expect(s.global).toMatchObject({ scheme: 'light', sound: true, cardLabels: 'intl' });
    expect(s.games.freecell).toEqual({ cells: 3 });
    expect(s.games.klondike).toEqual({ draw: 3, scoring: 'standard' });
    expect(JSON.parse(LEGACY[LEGACY_PREF_KEY] as string)).toEqual({ draw: 3 });

    // beta namespace and legacy keys unchanged
    for (const [k2, v] of betaRaw) expect(betaKv.getRaw(k2), k2).toBe(v);
    for (const [k2, v] of Object.entries(LEGACY)) expect(st.getItem(k2)).toBe(v);
  });

  it('runs once: later beta changes are not imported again, real data is never overwritten', () => {
    const st = withLegacy(LEGACY);
    const betaKv = playBeta(st);
    const kv = real(st);
    runMigrations(kv, st);
    const after = new Map(kv.keys().map((k) => [k, kv.getRaw(k)]));
    // beta changes later (e.g. an old tab) → nothing happens on the next start
    const bs = loadStats(betaKv);
    recordStarted(bs, 'spider', 'suits1', 9);
    saveStats(betaKv, bs);
    expect(runMigrations(kv, st).ran).toEqual([]);
    for (const [k, v] of after) expect(kv.getRaw(k)).toBe(v);
    // even forcing it to run again (meta lost) keeps every existing value; only the new game comes over
    kv.remove(META_KEY);
    runMigrations(kv, st);
    for (const [k, v] of after) if (k !== META_KEY && k !== 'stats') expect(kv.getRaw(k), k).toBe(v);
    const stats = loadStats(kv);
    expect(totals(stats, 'freecell')).toMatchObject({ played: 2, won: 1 });
    expect(totals(stats, 'spider').played).toBe(1);
  });

  it('a game the real app already has is skipped as a whole (stats, save and round)', () => {
    const st = withLegacy(null);
    playBeta(st);
    const kv = real(st);
    // the real app was already used (schema 1 = before this release) and has its own FreeCell game
    runMigrations(kv, st, [], 1);
    const own = GameSession.deal(freecell, 99, freecell.defaultOptions);
    saveGame(kv, own);
    const s = defaultSettings();
    s.global.scheme = 'dark';
    saveSettings(kv, s);
    runMigrations(kv, st);
    expect(loadSavedGame(kv, freecell)?.session.seed).toBe(99);
    expect(loadStats(kv).games.freecell).toBeUndefined();
    expect(loadSettings(kv).global.scheme).toBe('dark'); // real settings win as a whole
    expect(loadRound(kv, 'golf')).not.toBeNull(); // other games still come over
  });

  it('with legacy data: only beta Klondike buckets really played in and missing in the real app come over', () => {
    const st = withLegacy(LEGACY);
    const betaKv = playBeta(st);
    const bs = loadStats(betaKv);
    // the beta's migration 001 put the running legacy draw-3 game into its draw3 bucket
    const betaDraw3 = bs.games.klondike?.draw3;
    expect(betaDraw3?.played).toBe(1);
    expect(betaDraw3?.lastPlayedAt).toBeNull();
    // a bucket the beta's migration created but nobody played in (lastPlayedAt null) …
    bs.games.klondike = { ...bs.games.klondike, 'draw1-vegas': { ...(betaDraw3 as NonNullable<typeof betaDraw3>), played: 0, streak: 1, bestStreak: 1 } };
    saveStats(betaKv, bs);
    const kv = real(st);
    runMigrations(kv, st);
    const stats = loadStats(kv);
    const legacyStats = JSON.parse(LEGACY[LEGACY_STATS_KEY] as string) as { played: number };
    // … is not taken, nor is draw3 (the real app has it: the same legacy game), nor 'legacy'
    expect(Object.keys(stats.games.klondike ?? {}).sort()).toEqual(['draw1', 'draw3', LEGACY_VARIANT].sort());
    expect(stats.games.klondike?.draw3?.played).toBe(1);
    expect(totals(stats, 'klondike').played).toBe(legacyStats.played + 1);
    // the beta's Klondike save never replaces the legacy game
    expect(kv.has(gameKey('klondike'))).toBe(true);
  });

  it('without legacy data, the beta Klondike data is taken over (nothing to double-count)', () => {
    const st = withLegacy(null);
    playBeta(st);
    const kv = real(st);
    runMigrations(kv, st);
    expect(totals(loadStats(kv), 'klondike').played).toBe(1);
    expect(loadSettings(kv).games.klondike).toEqual({ draw: 1, scoring: 'standard' });
  });

  it('the beta prefix itself never imports, and newer beta data is left alone', () => {
    const st = withLegacy(LEGACY);
    playBeta(st);
    const before = new Map(Array.from({ length: st.length }, (_, i) => st.key(i) as string).map((k) => [k, st.getItem(k)]));
    const again = new Kv(st, BETA_PREFIX);
    expect(runMigrations(again, st).failed).toEqual([]);
    for (const [k, v] of before) if (k !== BETA_PREFIX + META_KEY) expect(st.getItem(k), k).toBe(v);

    const st2 = withLegacy(LEGACY);
    playBeta(st2);
    st2.setItem(BETA_PREFIX + META_KEY, JSON.stringify({ schema: BETA_MAX_SCHEMA + 1, migrated: [], updatedAt: 1 }));
    const kv = real(st2);
    runMigrations(kv, st2);
    expect(loadStats(kv).games.freecell).toBeUndefined();
    expect(kv.has(gameKey('freecell'))).toBe(false);
    expect(kv.has(roundKey('golf'))).toBe(false);
  });

  it('broken beta values are skipped without failing', () => {
    const st = withLegacy(LEGACY);
    st.setItem(BETA_PREFIX + SETTINGS_KEY, '{oops');
    st.setItem(BETA_PREFIX + 'stats', '"nonsense"');
    st.setItem(BETA_PREFIX + 'game/freecell', '{"v":1,"game":"spider"}');
    st.setItem(BETA_PREFIX + 'round/golf', '{"v":1}');
    st.setItem(BETA_PREFIX + 'game/Bad Id', '{}');
    const kv = real(st);
    const rep = runMigrations(kv, st);
    expect(rep.failed).toEqual([]);
    expect(kv.has(gameKey('freecell'))).toBe(false);
    expect(kv.has(roundKey('golf'))).toBe(false);
    expect(kv.keys().sort()).toEqual(['game/klondike', 'meta', 'settings', 'stats']);
    expect(st.getItem(BETA_PREFIX + SETTINGS_KEY)).toBe('{oops');
  });
});
