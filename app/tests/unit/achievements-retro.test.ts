/**
 * The retroactive grant at app start, on real old data: the captured legacy Klondike saves go
 * through the real migrations (001 legacy Klondike, 002 beta import), then the achievements start
 * exactly like AppContext does (`startAchievements`). Existing players get what their stats prove,
 * once, as one summary (`pending`); nothing is granted twice and nothing is shown again.
 */
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS_KEY, startAchievements } from '../../src/achievements';
import { GAMES } from '../../src/games/registry';
import { BETA_PREFIX, DEFAULT_PREFIX, Kv, MemoryStorage } from '../../src/persist/kv';
import { LEGACY_STATS_KEY } from '../../src/persist/migrations/001-legacy-klondike';
import { runMigrations } from '../../src/persist/schema';
import { LEGACY_VARIANT, loadStats, recordStarted, recordWin, saveStats } from '../../src/stats/stats';
import { fixture } from './helpers';

type Scenario = Record<string, string | null>;
const { scenarios } = fixture<{ scenarios: Record<string, Scenario> }>('legacy-saves.json');
const games = GAMES.map((g) => ({ id: g.id, group: g.group ?? 'classic' }));

function phone(sc: Scenario | null, patch: Record<string, string> = {}): MemoryStorage {
  const st = new MemoryStorage();
  if (sc) for (const [k, v] of Object.entries(sc)) if (v !== null) st.setItem(k, v);
  for (const [k, v] of Object.entries(patch)) st.setItem(k, v);
  return st;
}

/** One app start on the stable channel: migrations, stats, achievements (as AppContext). */
function start(st: MemoryStorage): ReturnType<typeof startAchievements> {
  const kv = new Kv(st, DEFAULT_PREFIX);
  const m = runMigrations(kv, st);
  expect(m.failed).toEqual([]);
  return startAchievements(kv, loadStats(kv), games);
}

describe('retroactive grant from real old data', () => {
  it('legacy Klondike (3 wins, best 4:05): the migrated legacy bucket counts, once, as one summary', () => {
    const sc = scenarios['v1-won-then-draw3'] as Scenario;
    expect(JSON.parse(sc[LEGACY_STATS_KEY] as string)).toMatchObject({ won: 3, best: 245 });
    const st = phone(sc);
    const first = start(st);
    expect(first.granted).toEqual(['first-win', 'klondike-win']);
    expect(first.store.pending).toEqual(['first-win', 'klondike-win']);
    for (const id of first.granted) expect(first.store.unlocked[id]).toBe(0);
    // legacy wins cannot tell the draw mode; 4:05 is no "Flinke Finger"
    expect(first.store.unlocked['klondike-draw3']).toBeUndefined();
    expect(first.store.unlocked['klondike-fast']).toBeUndefined();
    expect(JSON.parse(st.getItem(DEFAULT_PREFIX + ACHIEVEMENTS_KEY) as string).pending).toEqual(['first-win', 'klondike-win']);

    // the next start: nothing granted again, the summary still waits until it was answered
    const second = start(st);
    expect(second.granted).toEqual([]);
    expect(second.store).toEqual(first.store);
  });

  it('a fast legacy player with many wins: wins-25 and klondike-fast from the legacy bucket alone', () => {
    const st = phone(scenarios['v1-won-then-draw3'] as Scenario, {
      [LEGACY_STATS_KEY]: JSON.stringify({ played: 140, won: 104, best: 151, streak: 3, bestStreak: 9 }),
    });
    const r = start(st);
    expect(loadStats(new Kv(st, DEFAULT_PREFIX)).games.klondike?.[LEGACY_VARIANT]?.won).toBe(104);
    expect(r.granted).toEqual(['first-win', 'wins-25', 'wins-100', 'klondike-win', 'klondike-fast']);
  });

  it('a legacy player without a win: nothing granted, no summary', () => {
    const r = start(phone(scenarios['v1-restarted'] as Scenario));
    expect(r.granted).toEqual([]);
    expect(r.store.pending).toEqual([]);
    expect(r.store.retro).toBe(1);
  });

  it('a brand-new player: nothing granted, no summary; a later win is no "earlier game"', () => {
    const st = phone(null);
    const r = start(st);
    expect(r.granted).toEqual([]);
    expect(r.store.pending).toEqual([]);
    // stats appear later (games played in this build): the store exists, so no card ever
    const kv = new Kv(st, DEFAULT_PREFIX);
    const s = loadStats(kv);
    recordStarted(s, 'golf', 'k-wrap');
    recordWin(s, 'golf', 'k-wrap', { timeMs: 60_000, moves: 30 });
    saveStats(kv, s);
    const again = start(st);
    expect(again.granted).toEqual([]);
    expect(again.store.pending).toEqual([]);
  });

  it('beta data imported by migration 002 counts too (FreeCell wins played in the retired beta)', () => {
    const st = phone(scenarios['v1-won-then-draw3'] as Scenario);
    // the beta ran migration 001 into its own namespace and then won FreeCell twice with 2 cells
    const beta = new Kv(st, BETA_PREFIX);
    runMigrations(beta, st, [], 1);
    runMigrations(beta, st);
    const bs = loadStats(beta);
    for (let i = 0; i < 2; i++) {
      recordStarted(bs, 'freecell', 'cells2');
      recordWin(bs, 'freecell', 'cells2', { timeMs: 200_000, moves: 90 });
    }
    saveStats(beta, bs);
    const r = start(st);
    expect(r.granted).toEqual(['first-win', 'klondike-win', 'freecell-win', 'freecell-2cells']);
  });

  it('the update that brings Yukon: a store of the build before it starts unchanged, nothing granted, nothing pending', () => {
    const six = games.filter((g) => g.id !== 'yukon');
    const st = phone(scenarios['v1-won-then-draw3'] as Scenario);
    const kv = new Kv(st, DEFAULT_PREFIX);
    runMigrations(kv, st);
    const s = loadStats(kv);
    for (const [g, v] of [['freecell', 'cells4'], ['spider', 'suits1'], ['tripeaks', 'k-wrap'], ['golf', 'k-wrap'], ['pyramid', 'p3']] as const) {
      recordStarted(s, g, v);
      recordWin(s, g, v, { timeMs: 200_000, moves: 90 });
    }
    saveStats(kv, s);
    const before = startAchievements(kv, loadStats(kv), six);
    expect(before.granted).toContain('all-games');
    const raw = st.getItem(DEFAULT_PREFIX + ACHIEVEMENTS_KEY);
    const now = start(st);
    expect(now.granted).toEqual([]);
    expect(now.store).toEqual(before.store);
    expect(st.getItem(DEFAULT_PREFIX + ACHIEVEMENTS_KEY)).toBe(raw);
  });

  it('read-only (data of a newer build): granted in memory only, nothing written, no notices', () => {
    const st = phone(scenarios['v1-won-then-draw3'] as Scenario);
    const kv = new Kv(st, DEFAULT_PREFIX);
    runMigrations(kv, st);
    kv.readOnly = true;
    const r = startAchievements(kv, loadStats(kv), games);
    expect(r.locked).toBe(true);
    expect(st.getItem(DEFAULT_PREFIX + ACHIEVEMENTS_KEY)).toBeNull();
  });
});
