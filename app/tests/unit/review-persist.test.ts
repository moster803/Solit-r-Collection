/**
 * Regression tests for the Phase 1a review: rollback safety, quarantine copies, legacy
 * streak/replay import, redo of migrated legacy history, foundation → foundation.
 */

import { describe, expect, it } from 'vitest';
import { cloneState, statesEqual } from '../../src/engine/state';
import { GameSession } from '../../src/engine/session';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { DEFAULT_PREFIX, Kv, MemoryStorage } from '../../src/persist/kv';
import { LEGACY_GAME_KEY, LEGACY_PREF_KEY, LEGACY_STATS_KEY, convertLegacyGame } from '../../src/persist/migrations/001-legacy-klondike';
import { decodeSession, encodeSession, gameKey, loadSavedGame, saveGame } from '../../src/persist/savegame';
import { META_KEY, runMigrations } from '../../src/persist/schema';
import { SETTINGS_KEY, loadSettings, saveSettings, defaultSettings } from '../../src/settings/settings';
import { LEGACY_VARIANT, loadStats, recordAbandoned, recordStarted, recordWin, totals } from '../../src/stats/stats';
import { board, fixture } from './helpers';

type Scenario = Record<string, string | null>;
const { scenarios } = fixture<{ scenarios: Record<string, Scenario> }>('legacy-saves.json');
const o1: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };

function storageWith(sc: Scenario): MemoryStorage {
  const st = new MemoryStorage();
  for (const [k, v] of Object.entries(sc)) if (v !== null) st.setItem(k, v);
  return st;
}

describe('data from a newer app version is never deleted or overwritten', () => {
  it('a newer save and newer settings stay in place; the Kv goes read-only', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st, DEFAULT_PREFIX);
    const newerSave = JSON.stringify({ v: 2, game: 'klondike', whatever: [1, 2, 3] });
    const newerSettings = JSON.stringify({ v: 2, global: { autoPlay: 'never-heard-of' } });
    st.setItem(DEFAULT_PREFIX + gameKey('klondike'), newerSave);
    st.setItem(DEFAULT_PREFIX + SETTINGS_KEY, newerSettings);
    st.setItem(DEFAULT_PREFIX + META_KEY, JSON.stringify({ schema: 3, migrated: ['001-legacy-klondike', '002-beta-import', '003-future'], updatedAt: 1 }));

    const rep = runMigrations(kv, st);
    expect(rep.newer).toBe(true);
    kv.readOnly = rep.newer; // what AppContext does

    expect(loadSavedGame(kv, klondike)).toBeNull();
    expect(loadSettings(kv)).toEqual(defaultSettings());
    // Nothing was quarantined or removed …
    expect(st.getItem(DEFAULT_PREFIX + gameKey('klondike'))).toBe(newerSave);
    expect(st.getItem(DEFAULT_PREFIX + SETTINGS_KEY)).toBe(newerSettings);
    expect(new Kv(st).keys().filter((k) => k.includes('.corrupt'))).toEqual([]);
    // … and the old build cannot overwrite it while playing.
    expect(saveGame(kv, GameSession.deal(klondike, 1, o1))).toBe(false);
    expect(saveSettings(kv, defaultSettings())).toBe(false);
    kv.remove(gameKey('klondike'));
    expect(st.getItem(DEFAULT_PREFIX + gameKey('klondike'))).toBe(newerSave);
  });

  it('a newer save is skipped (not quarantined) even without a schema bump', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st, DEFAULT_PREFIX);
    st.setItem(DEFAULT_PREFIX + gameKey('klondike'), '{"v":3}');
    expect(loadSavedGame(kv, klondike)).toBeNull();
    expect(st.getItem(DEFAULT_PREFIX + gameKey('klondike'))).toBe('{"v":3}');
  });

  it('quarantine keeps the first and the latest corrupt value', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st, DEFAULT_PREFIX);
    for (const bad of ['{one', '{two', '{three']) {
      st.setItem(DEFAULT_PREFIX + 'x', bad);
      expect(kv.get('x', (r) => r)).toBeNull();
      expect(st.getItem(DEFAULT_PREFIX + 'x')).toBeNull();
    }
    expect(st.getItem(DEFAULT_PREFIX + 'x.corrupt')).toBe('{one');
    expect(st.getItem(DEFAULT_PREFIX + 'x.corrupt.last')).toBe('{three');
  });
});

describe('legacy import: streak and restarted deals', () => {
  it('the legacy streak continues in the draw mode being played, so abandoning resets "Gesamt"', () => {
    const st = new MemoryStorage();
    st.setItem(LEGACY_STATS_KEY, JSON.stringify({ played: 10, won: 6, best: 90, streak: 4, bestStreak: 5 }));
    const kv = new Kv(st, DEFAULT_PREFIX);
    runMigrations(kv, st, undefined, 1);
    const data = loadStats(kv);
    expect(totals(data, 'klondike').streak).toBe(4);
    expect(totals(data, 'klondike').bestStreak).toBe(5);
    expect(data.games.klondike?.[LEGACY_VARIANT]?.streak).toBe(0);
    expect(data.games.klondike?.draw1?.streak).toBe(4);
    for (let i = 0; i < 2; i++) {
      recordStarted(data, 'klondike', 'draw1');
      recordAbandoned(data, 'klondike', 'draw1');
    }
    expect(totals(data, 'klondike').streak).toBe(0);
    expect(totals(data, 'klondike').bestStreak).toBe(5);
    expect(totals(data, 'klondike').played).toBe(12);
  });

  it('a win extends the carried streak; the legacy draw preference picks the bucket', () => {
    const st = new MemoryStorage();
    st.setItem(LEGACY_STATS_KEY, JSON.stringify({ played: 3, won: 3, streak: 3, bestStreak: 3 }));
    st.setItem(LEGACY_PREF_KEY, JSON.stringify({ draw: 3 }));
    const kv = new Kv(st, DEFAULT_PREFIX);
    runMigrations(kv, st, undefined, 1);
    const data = loadStats(kv);
    expect(data.games.klondike?.draw3?.streak).toBe(3);
    recordStarted(data, 'klondike', 'draw3');
    recordWin(data, 'klondike', 'draw3', { timeMs: 1000, moves: 90 });
    expect(totals(data, 'klondike').streak).toBe(4);
    expect(totals(data, 'klondike').bestStreak).toBe(4);
  });

  it('a counted running legacy game carries the streak into its own draw mode', () => {
    const sc = scenarios['draw1-midgame'] as Scenario;
    const st = storageWith(sc);
    const g = JSON.parse(sc[LEGACY_GAME_KEY] as string) as { S: Record<string, unknown> };
    st.setItem(LEGACY_GAME_KEY, JSON.stringify({ ...g, S: { ...g.S, counted: true } }));
    st.setItem(LEGACY_STATS_KEY, JSON.stringify({ played: 5, won: 2, streak: 2, bestStreak: 2 }));
    st.setItem(LEGACY_PREF_KEY, JSON.stringify({ draw: 3 }));
    const kv = new Kv(st, DEFAULT_PREFIX);
    runMigrations(kv, st, undefined, 1);
    const data = loadStats(kv);
    const variant = klondike.variantKey({ ...o1, draw: g.S.draw as 1 | 3 });
    expect(data.games.klondike?.[variant]?.streak).toBe(2);
    expect(totals(data, 'klondike').played).toBe(5);
  });

  it('legacy S.replay (restarted deal) becomes flags.restarted', () => {
    const g = JSON.parse((scenarios['draw1-midgame'] as Scenario)[LEGACY_GAME_KEY] as string) as { S: Record<string, unknown> };
    expect(convertLegacyGame({ ...g, S: { ...g.S, replay: true } }, 0)?.saved.flags.restarted).toBe(true);
    expect(convertLegacyGame(g, 0)?.saved.flags.restarted).toBe(false);
  });
});

describe('redo of migrated legacy history survives a reload', () => {
  it('undo twice into legacy snapshots, save, load: both redo steps are back', () => {
    const st = storageWith(scenarios['draw1-midgame'] as Scenario);
    const kv = new Kv(st, DEFAULT_PREFIX);
    runMigrations(kv, st, undefined, 1);
    const loaded = loadSavedGame(kv, klondike);
    expect(loaded).not.toBeNull();
    const sess = loaded!.session;
    const end = cloneState(sess.state);
    expect(sess.undo()?.kind).toBe('legacy');
    const mid = cloneState(sess.state);
    sess.undo();
    expect(sess.history.redoCount).toBe(2);
    saveGame(kv, sess);

    const again = loadSavedGame(kv, klondike);
    expect(again?.outcome).toBe('replayed');
    const s2 = again!.session;
    expect(s2.history.redoCount).toBe(2);
    expect(statesEqual(s2.state, sess.state)).toBe(true);
    s2.redo();
    expect(statesEqual(s2.state, mid)).toBe(true);
    s2.redo();
    expect(statesEqual(s2.state, end)).toBe(true);
    expect(s2.history.redoCount).toBe(0);
  });

  it('legacy redo followed by normal redo entries', () => {
    const st = storageWith(scenarios['draw1-midgame'] as Scenario);
    const kv = new Kv(st, DEFAULT_PREFIX);
    runMigrations(kv, st, undefined, 1);
    const sess = loadSavedGame(kv, klondike)!.session;
    const m = sess.hint() ?? sess.legalMoves()[0]!;
    sess.play(m, 'off');
    const end = cloneState(sess.state);
    sess.undo();
    sess.undo(); // into legacy history
    const saved = JSON.parse(JSON.stringify(encodeSession(sess)));
    const back = decodeSession(klondike, saved)!;
    expect(back.session.history.redoCount).toBe(2);
    back.session.redo();
    back.session.redo();
    expect(statesEqual(back.session.state, end)).toBe(true);
  });
});

describe('foundation → foundation is not a move', () => {
  it('an ace cannot hop between empty foundation slots', () => {
    const s = board({ f0: ['As'], t0: ['Kh'] });
    const m = { t: 'move', from: 'f0', index: 0, to: 'f1' } as const;
    expect(klondike.canDrop(s, 'f0', 0, 'f1', o1)).toBe(false);
    expect(klondike.isLegal(s, m, o1)).toBe(false);
    const sess = new GameSession(klondike, o1, 1, s);
    expect(sess.play(m)).toBeNull();
    expect(sess.movesFrom('f0', 0)).toEqual([]);
  });
});
