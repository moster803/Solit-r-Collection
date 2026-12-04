import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/engine/session';
import { statesEqual } from '../../src/engine/state';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { Kv, MemoryStorage } from '../../src/persist/kv';
import { decodeSession, encodeSession, gameKey, loadSavedGame, peekSavedGame, saveGame } from '../../src/persist/savegame';
import { CURRENT_SCHEMA, META_KEY, runMigrations, type Migration } from '../../src/persist/schema';
import { emptyStats, loadStats, recordAbandoned, recordStarted, recordWin, saveStats, totals, validateStats } from '../../src/stats/stats';
import { defaultSettings, loadSettings, saveSettings } from '../../src/settings/settings';

const o3: KlondikeOptions = { draw: 3, passes: 'unlimited', scoring: 'standard' };

function playedSession(n = 30): GameSession<KlondikeOptions> {
  const s = GameSession.deal(klondike, 777, o3);
  for (let i = 0; i < n; i++) {
    const m = s.hint() ?? s.legalMoves()[0];
    if (!m) break;
    s.play(m, 'safe');
  }
  s.state.timeMs = 65_000;
  return s;
}

describe('Kv', () => {
  it('namespaces keys and round-trips JSON', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st, 'solitaire/');
    expect(kv.set('x', { a: 1 })).toBe(true);
    expect(st.getItem('solitaire/x')).toBe('{"a":1}');
    expect(kv.get('x', (r) => r as { a: number })).toEqual({ a: 1 });
    expect(kv.keys()).toEqual(['x']);
    const beta = new Kv(st, 'solitaire-beta/');
    expect(beta.get('x', (r) => r)).toBeNull();
  });

  it('quarantines invalid JSON and rejected values instead of throwing', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st);
    st.setItem('solitaire/bad', '{not json');
    expect(kv.get('bad', (r) => r)).toBeNull();
    expect(st.getItem('solitaire/bad')).toBeNull();
    expect(st.getItem('solitaire/bad.corrupt')).toBe('{not json');
    st.setItem('solitaire/wrong', '{"v":99}');
    expect(kv.get('wrong', () => null)).toBeNull();
    expect(st.getItem('solitaire/wrong.corrupt')).toBe('{"v":99}');
    expect(kv.get('missing', (r) => r)).toBeNull();
  });

  it('survives missing storage and quota errors', () => {
    const none = new Kv(null);
    expect(none.set('a', 1)).toBe(false);
    expect(none.get('a', (r) => r)).toBeNull();
    const tiny = new Kv(new MemoryStorage(30));
    expect(tiny.set('a', 'x'.repeat(100))).toBe(false);
    expect(tiny.set('a', 1)).toBe(true);
  });

  it('storage that throws on access is handled', () => {
    const evil = {
      length: 1,
      key: () => {
        throw new Error('denied');
      },
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const kv = new Kv(evil);
    expect(kv.get('a', (r) => r)).toBeNull();
    expect(kv.set('a', 1)).toBe(false);
    expect(kv.keys()).toEqual([]);
  });
});

describe('saved games', () => {
  it('round-trips with full undo/redo history and stays small', () => {
    const s = playedSession();
    s.undo();
    s.undo();
    const kv = new Kv(new MemoryStorage());
    expect(saveGame(kv, s)).toBe(true);
    expect((kv.getRaw(gameKey('klondike')) ?? '').length).toBeLessThan(6000);
    const loaded = loadSavedGame(kv, klondike);
    expect(loaded?.outcome).toBe('replayed');
    const l = loaded!.session;
    expect(statesEqual(l.state, s.state, true)).toBe(true);
    expect(l.seed).toBe(777);
    expect(l.opts).toEqual(o3);
    expect(l.history.undoCount).toBe(s.history.undoCount);
    expect(l.history.redoCount).toBe(2);
    l.redo();
    s.redo();
    expect(statesEqual(l.state, s.state)).toBe(true);
    expect(peekSavedGame(kv, 'klondike')).toMatchObject({ seed: 777, timeMs: 65_000, started: true, won: false });
  });

  it('falls back to the snapshot when the move log cannot be replayed', () => {
    const s = playedSession();
    const saved = JSON.parse(JSON.stringify(encodeSession(s)));
    saved.log[1].m = [{ t: 'move', from: 't0', index: 0, to: 't0' }];
    const loaded = decodeSession(klondike, saved);
    expect(loaded?.outcome).toBe('snapshot');
    expect(statesEqual(loaded!.session.state, s.state, true)).toBe(true);
    expect(loaded!.session.history.undoCount).toBe(0);
  });

  it('falls back to the snapshot after a rules version change', () => {
    const saved = JSON.parse(JSON.stringify(encodeSession(playedSession())));
    saved.rulesVersion = 0;
    expect(decodeSession(klondike, saved)?.outcome).toBe('snapshot');
  });

  it('uses the replay when the snapshot is corrupt', () => {
    const s = playedSession();
    const saved = JSON.parse(JSON.stringify(encodeSession(s)));
    saved.snapshot.piles.t0.push(saved.snapshot.piles.t1[0]); // duplicate card
    const loaded = decodeSession(klondike, saved);
    expect(loaded?.outcome).toBe('replay-only');
    expect(statesEqual(loaded!.session.state, s.state)).toBe(true);
  });

  it.each([
    ['null', null],
    ['wrong game', { v: 1, game: 'freecell' }],
    ['garbage', 'hello'],
    ['missing everything', { v: 1, game: 'klondike', seed: 5 }],
    ['bad seed', { v: 1, game: 'klondike', seed: -1, log: [], redo: [] }],
  ])('rejects %s', (_n, raw) => {
    expect(decodeSession(klondike, raw)).toBeNull();
  });

  it('an unusable slot loads as "no game" and is quarantined', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st);
    st.setItem('solitaire/game/klondike', '{"v":1,"game":"klondike","seed":3,"snapshot":{"piles":{}}}');
    expect(loadSavedGame(kv, klondike)).toBeNull();
    expect(st.getItem('solitaire/game/klondike')).toBeNull();
    expect(st.getItem('solitaire/game/klondike.corrupt')).not.toBeNull();
  });

  it('a state violating Klondike invariants (face-down card on a face-up run) is rejected', () => {
    const s = playedSession(5);
    const saved = JSON.parse(JSON.stringify(encodeSession(s)));
    const t6 = saved.snapshot.piles.t6 as number[];
    const topCard = t6[t6.length - 1] as number;
    saved.snapshot.faceUp = saved.snapshot.faceUp.slice(0, topCard) + '0' + saved.snapshot.faceUp.slice(topCard + 1);
    saved.log = 'nope';
    expect(decodeSession(klondike, saved)).toBeNull();
  });
});

describe('stats', () => {
  it('per game + variant, streaks, records, restarted deals excluded from records', () => {
    const d = emptyStats();
    recordStarted(d, 'klondike', 'draw1');
    expect(recordWin(d, 'klondike', 'draw1', { timeMs: 90_000, moves: 120 })).toEqual({ newBestTime: true, newFewestMoves: true, newBestScore: false });
    recordStarted(d, 'klondike', 'draw1');
    recordWin(d, 'klondike', 'draw1', { timeMs: 10_000, moves: 50, countsForRecords: false });
    recordStarted(d, 'klondike', 'draw3');
    recordAbandoned(d, 'klondike', 'draw3');
    const b = d.games.klondike?.draw1;
    expect(b).toMatchObject({ played: 2, won: 2, streak: 2, bestStreak: 2, bestTimeMs: 90_000, fewestMoves: 120, timedWins: 2 });
    expect(d.games.klondike?.draw3).toMatchObject({ played: 1, won: 0, streak: 0 });
    expect(totals(d, 'klondike')).toMatchObject({ played: 3, won: 2, includesLegacy: false });
  });

  it('validation repairs bad numbers and rejects bad shapes', () => {
    expect(validateStats({ v: 2 })).toBeNull();
    expect(validateStats([])).toBeNull();
    const fixed = validateStats({ v: 1, games: { klondike: { draw1: { played: 'x', won: 3, streak: -1, bestTimeMs: Infinity } }, x: 5 } });
    expect(fixed?.games.klondike?.draw1).toMatchObject({ played: 3, won: 3, streak: 0, bestTimeMs: null });
    const kv = new Kv(new MemoryStorage());
    kv.set('stats', { broken: true });
    expect(loadStats(kv)).toEqual(emptyStats());
    const d = emptyStats();
    recordStarted(d, 'klondike', 'draw1', 5);
    saveStats(kv, d);
    expect(loadStats(kv)).toEqual(d);
  });
});

describe('settings', () => {
  it('fills defaults for unknown/invalid values', () => {
    const kv = new Kv(new MemoryStorage());
    expect(loadSettings(kv)).toEqual(defaultSettings());
    kv.set('settings', { v: 1, global: { autoPlay: 'sometimes', leftHanded: true }, games: { klondike: { draw: 3 } } });
    const s = loadSettings(kv);
    expect(s.global.autoPlay).toBe('safe');
    expect(s.global.leftHanded).toBe(true);
    expect(s.games.klondike).toEqual({ draw: 3 });
    expect(klondike.normalizeOptions(s.games.klondike)).toEqual({ draw: 3, passes: 'unlimited', scoring: 'none' });
    expect(saveSettings(kv, s)).toBe(true);
  });

  it('Phase 1b card and appearance options: defaults for old settings, Phase 1a keys carried over', () => {
    const kv = new Kv(new MemoryStorage());
    // a Phase 1a settings object (no card options; light/dark was stored as `theme`)
    kv.set('settings', { v: 1, global: { autoPlay: 'off', theme: 'light', largeIndices: true }, games: {} });
    const s = loadSettings(kv);
    expect(s.global).toMatchObject({ theme: 'kiefer', scheme: 'light', largePrint: true, cardLabels: 'de', suitColors: 'two', autoPlay: 'off' });
    kv.set('settings', { v: 1, global: { theme: 'neon', scheme: 'dark', cardLabels: 'intl', suitColors: 'tournament', largePrint: false, largeIndices: true }, games: {} });
    expect(loadSettings(kv).global).toMatchObject({ theme: 'kiefer', scheme: 'dark', cardLabels: 'intl', suitColors: 'tournament', largePrint: false });
    kv.set('settings', { v: 1, global: { cardLabels: 'fr', suitColors: 'rainbow', scheme: 'sepia' }, games: {} });
    expect(loadSettings(kv).global).toMatchObject({ scheme: 'system', cardLabels: 'de', suitColors: 'two', largePrint: false });
    expect(defaultSettings().global).toMatchObject({ theme: 'kiefer', scheme: 'system', cardLabels: 'de', largePrint: false, suitColors: 'two' });
  });

  it('writes Großdruck also as the Phase 1a key, so a rollback (and back) keeps it', () => {
    const kv = new Kv(new MemoryStorage());
    const s = defaultSettings();
    s.global.largePrint = true;
    saveSettings(kv, s);
    const raw = JSON.parse(kv.getRaw('settings') ?? '{}') as { global: Record<string, unknown> };
    expect(raw.global.largeIndices).toBe(true);
    // Phase 1a rewrites the object without `largePrint`: 1b still finds Großdruck
    const { largePrint: _drop, ...rest } = raw.global;
    expect(_drop).toBe(true);
    kv.set('settings', { v: 1, global: rest, games: {} });
    expect(loadSettings(kv).global.largePrint).toBe(true);
    expect(loadSettings(kv)).not.toHaveProperty('global.largeIndices');
  });
});

describe('settings: Ton und Vibration (Phase 2)', () => {
  it('defaults: sound off, volume 70 %, vibration Normal; old settings keep "Vibration aus"', () => {
    expect(defaultSettings().global).toMatchObject({ sound: false, volume: 0.7, vibration: 'normal', haptics: true });
    const kv = new Kv(new MemoryStorage());
    kv.set('settings', { v: 1, global: { haptics: false }, games: {} });
    expect(loadSettings(kv).global).toMatchObject({ vibration: 'off', volume: 0.7, sound: false });
    kv.set('settings', { v: 1, global: { haptics: true, vibration: 'loud', volume: 7 }, games: {} });
    expect(loadSettings(kv).global).toMatchObject({ vibration: 'normal', volume: 1 });
    kv.set('settings', { v: 1, global: { vibration: 'light', volume: -1, sound: true }, games: {} });
    expect(loadSettings(kv).global).toMatchObject({ vibration: 'light', volume: 0, sound: true });
    kv.set('settings', { v: 1, global: { volume: 'laut' }, games: {} });
    expect(loadSettings(kv).global.volume).toBe(0.7);
  });

  it('writes the Phase 1a flag `haptics` from the level, so a rollback (and back) keeps "Aus"', () => {
    const kv = new Kv(new MemoryStorage());
    const s = defaultSettings();
    s.global.vibration = 'off';
    s.global.haptics = true; // stale in memory: the save corrects it
    saveSettings(kv, s);
    const raw = JSON.parse(kv.getRaw('settings') ?? '{}') as { global: Record<string, unknown> };
    expect(raw.global.haptics).toBe(false);
    // an older build drops `vibration` (and `volume`) when it rewrites the object
    const { vibration: _v, volume: _vol, ...rest } = raw.global;
    kv.set('settings', { v: 1, global: rest, games: {} });
    expect(loadSettings(kv).global).toMatchObject({ vibration: 'off', volume: 0.7 });
  });

  it('soundAsked: additive flag, default false; kept when stored, a bad value means "not asked"', () => {
    expect(defaultSettings().global.soundAsked).toBe(false);
    const kv = new Kv(new MemoryStorage());
    const s = defaultSettings();
    s.global.soundAsked = true;
    saveSettings(kv, s);
    expect(loadSettings(kv).global.soundAsked).toBe(true);
    // Phase 1 settings (no flag) and garbage: ask once
    kv.set('settings', { v: 1, global: { sound: false }, games: {} });
    expect(loadSettings(kv).global.soundAsked).toBe(false);
    kv.set('settings', { v: 1, global: { soundAsked: 'ja' }, games: {} });
    expect(loadSettings(kv).global.soundAsked).toBe(false);
  });
});

describe('migration runner', () => {
  it('runs pending migrations once, writes meta last, skips when schema is newer', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st);
    const calls: string[] = [];
    const m: Migration = { id: 'test', to: 1, run: () => void calls.push('ran') };
    const r1 = runMigrations(kv, st, [m], 1);
    expect(r1).toMatchObject({ from: 0, to: 1, ran: ['test'] });
    expect(runMigrations(kv, st, [m], 2).ran).toEqual([]);
    expect(calls).toEqual(['ran']);
    kv.set(META_KEY, { schema: CURRENT_SCHEMA + 5, migrated: [] });
    expect(runMigrations(kv, st, [m]).newer).toBe(true);
  });

  it('a failing migration does not throw and is retried next start', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st);
    let fail = true;
    const m: Migration = {
      id: 'flaky',
      to: 1,
      run: () => {
        if (fail) throw new Error('boom');
      },
    };
    expect(runMigrations(kv, st, [m]).failed).toEqual(['flaky']);
    fail = false;
    expect(runMigrations(kv, st, [m]).ran).toEqual(['flaky']);
  });
});
