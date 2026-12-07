/**
 * Migration of real legacy saves. tests/fixtures/legacy-saves.json was captured by
 * playing the legacy klondike/index.html in Chromium (Playwright) and reading its
 * localStorage, so the formats are exactly what users have on their phones.
 */

import { describe, expect, it } from 'vitest';
import { applyMove } from '../../src/engine/moves';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { BETA_PREFIX, DEFAULT_PREFIX, Kv, MemoryStorage } from '../../src/persist/kv';
import {
  LEGACY_GAME_KEY,
  LEGACY_PREF_KEY,
  LEGACY_STATS_KEY,
  convertLegacyGame,
  legacyBoardToState,
} from '../../src/persist/migrations/001-legacy-klondike';
import { loadSavedGame, saveGame } from '../../src/persist/savegame';
import { runMigrations } from '../../src/persist/schema';
import { loadSettings } from '../../src/settings/settings';
import { LEGACY_VARIANT, loadStats, totals } from '../../src/stats/stats';
import { fixture } from './helpers';

type Scenario = Record<string, string | null>;
const { scenarios } = fixture<{ scenarios: Record<string, Scenario> }>('legacy-saves.json');

interface LegacyGame {
  S: Record<string, unknown> & { seed: number; draw: 1 | 3; time: number; counted: boolean; moves: number };
  hist: string[];
}

function storageWith(sc: Scenario): MemoryStorage {
  const st = new MemoryStorage();
  for (const [k, v] of Object.entries(sc)) if (v !== null) st.setItem(k, v);
  return st;
}
const legacyGame = (sc: Scenario): LegacyGame => JSON.parse(sc[LEGACY_GAME_KEY] as string) as LegacyGame;
const histStates = (g: LegacyGame): GameState[] => g.hist.map((h) => legacyBoardToState(JSON.parse(h)) as GameState);

describe('legacy fixtures are consistent with the new rules', () => {
  it.each(Object.keys(scenarios))('%s: every legacy step is one legal move of the new engine', (name) => {
    const g = legacyGame(scenarios[name] as Scenario);
    const opts: KlondikeOptions = { draw: g.S.draw, passes: 'unlimited', scoring: 'none' };
    const chain = [...histStates(g), legacyBoardToState(g.S) as GameState];
    chain.forEach((s) => expect(s).not.toBeNull());
    for (let i = 0; i + 1 < chain.length; i++) {
      const from = chain[i] as GameState;
      const to = chain[i + 1] as GameState;
      const ok = klondike.legalMoves(from, opts).some((m) => {
        const probe = cloneState(from);
        applyMove(klondike, probe, m, opts);
        probe.counters = { ...to.counters }; // the legacy app did not count passes
        return statesEqual(probe, to);
      });
      expect(ok, `legacy step ${i} → ${i + 1}`).toBe(true);
    }
  });

  it('the first legacy undo snapshot is exactly the deal of the saved seed', () => {
    const g = legacyGame(scenarios['draw1-midgame'] as Scenario);
    expect(g.hist.length).toBe(g.S.moves); // complete history from the deal
    const first = histStates(g)[0] as GameState;
    expect(statesEqual(klondike.deal(g.S.seed, klondike.defaultOptions), first)).toBe(true);
  });
});

describe('migration 001 (legacy Klondike)', () => {
  it.each(Object.keys(scenarios))('%s: imports game, stats and pref; legacy keys untouched', (name) => {
    const sc = scenarios[name] as Scenario;
    const st = storageWith(sc);
    const kv = new Kv(st, DEFAULT_PREFIX);
    const report = runMigrations(kv, st, undefined, 1_000);
    expect(report.ran).toEqual(['001-legacy-klondike', '002-beta-import']);
    expect(report.failed).toEqual([]);
    for (const [k, v] of Object.entries(sc)) expect(st.getItem(k)).toBe(v);

    const g = legacyGame(sc);
    const loaded = loadSavedGame(kv, klondike);
    expect(loaded).not.toBeNull();
    const s = loaded!.session;
    expect(loaded!.outcome).toBe('replayed');
    expect(s.seed).toBe(g.S.seed);
    expect(s.opts).toEqual({ draw: g.S.draw, passes: 'unlimited', scoring: 'none' });
    expect(statesEqual(s.state, legacyBoardToState(g.S) as GameState)).toBe(true);
    expect(s.state.timeMs).toBe(g.S.time * 1000);
    expect(s.state.moves).toBe(g.S.moves);
    expect(s.flags.counted).toBe(g.S.counted);

    // Undo walks back through the legacy snapshots, redo comes back.
    const hs = histStates(g);
    expect(s.history.undoCount).toBe(hs.length);
    for (let i = hs.length - 1; i >= 0; i--) {
      s.undo();
      expect(statesEqual(s.state, hs[i] as GameState)).toBe(true);
    }
    expect(s.state.timeMs).toBe(g.S.time * 1000); // undo never rewinds the clock
    for (let i = 0; i < hs.length; i++) s.redo();
    expect(statesEqual(s.state, legacyBoardToState(g.S) as GameState)).toBe(true);

    // Stats: legacy bucket; the running counted game moves into its draw bucket.
    const legacyStats = JSON.parse(sc[LEGACY_STATS_KEY] as string) as { played: number; won: number };
    const stats = loadStats(kv);
    const t = totals(stats, 'klondike');
    expect(t.played).toBe(legacyStats.played);
    expect(t.won).toBe(legacyStats.won);
    expect(stats.games.klondike?.[LEGACY_VARIANT]).toBeDefined();

    // Pref → settings (only scenarios that saved a pref).
    const pref = sc[LEGACY_PREF_KEY];
    expect(loadSettings(kv).games.klondike?.draw).toBe(pref ? (JSON.parse(pref) as { draw: number }).draw : undefined);
  });

  it('a migrated game keeps working: play, save, reload, undo into legacy history', () => {
    const st = storageWith(scenarios['draw3-recycled'] as Scenario);
    const kv = new Kv(st);
    runMigrations(kv, st);
    const s = loadSavedGame(kv, klondike)!.session;
    const legacyUndo = s.history.undoCount;
    // Undo two legacy steps, then play a new move on top of a legacy state.
    s.undo();
    s.undo();
    const m = s.legalMoves()[0];
    expect(m).toBeDefined();
    s.play(m!);
    saveGame(kv, s);
    const again = loadSavedGame(kv, klondike);
    expect(again?.outcome).toBe('replayed');
    const r = again!.session;
    expect(statesEqual(r.state, s.state)).toBe(true);
    expect(r.history.undoCount).toBe(legacyUndo - 1);
    while (r.undo());
    const first = histStates(legacyGame(scenarios['draw3-recycled'] as Scenario))[0] as GameState;
    expect(statesEqual(r.state, first)).toBe(true);
  });

  it('is idempotent and never overwrites new data', () => {
    const st = storageWith(scenarios['draw1-midgame'] as Scenario);
    const kv = new Kv(st);
    kv.set('stats', { v: 1, games: { klondike: { [LEGACY_VARIANT]: { played: 99, won: 1 } } } });
    runMigrations(kv, st);
    expect(loadStats(kv).games.klondike?.[LEGACY_VARIANT]?.played).toBe(99);
    const snapshot = new Map(kv.keys().map((k) => [k, kv.getRaw(k)]));
    // Even forcing the migration to run again changes nothing.
    kv.remove('meta');
    runMigrations(kv, st);
    for (const [k, v] of snapshot) if (k !== 'meta') expect(kv.getRaw(k)).toBe(v);
  });

  it('writes only into its own namespace (beta prefix stays separate)', () => {
    const st = storageWith(scenarios['draw1-midgame'] as Scenario);
    const beta = new Kv(st, BETA_PREFIX);
    runMigrations(beta, st);
    expect(beta.keys().sort()).toEqual(['game/klondike', 'meta', 'stats']);
    expect(new Kv(st, DEFAULT_PREFIX).keys()).toEqual([]);
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i) as string;
      expect(k.startsWith(BETA_PREFIX) || k.startsWith('klondike.')).toBe(true);
    }
  });

  it('skips finished, corrupt or foreign legacy games without failing', () => {
    const base = legacyGame(scenarios['draw1-midgame'] as Scenario);
    const variants: [string, unknown][] = [
      ['won', { ...base, S: { ...base.S, won: true } }],
      ['bad draw', { ...base, S: { ...base.S, draw: 2 } }],
      ['missing seed', { ...base, S: { ...base.S, seed: undefined } }],
      ['duplicate card', { ...base, S: { ...base.S, waste: [...(base.S.waste as number[]), (base.S.stock as number[])[0]] } }],
      ['short up[]', { ...base, S: { ...base.S, up: [] } }],
      ['face-down card on top of a column', { ...base, S: { ...base.S, up: (base.S.up as boolean[]).map(() => false) } }],
      ['no S', { hist: [] }],
    ];
    for (const [name, raw] of variants) {
      expect(convertLegacyGame(raw, 0), name).toBeNull();
      const st = new MemoryStorage();
      st.setItem(LEGACY_GAME_KEY, JSON.stringify(raw));
      st.setItem(LEGACY_STATS_KEY, '{"played":3,"won":1,"best":200,"streak":1,"bestStreak":1}');
      const kv = new Kv(st);
      const rep = runMigrations(kv, st);
      expect(rep.failed, name).toEqual([]);
      expect(kv.has('game/klondike'), name).toBe(false);
      expect(loadStats(kv).games.klondike?.[LEGACY_VARIANT]).toMatchObject({ played: 3, won: 1, bestTimeMs: 200_000 });
    }
    const st = new MemoryStorage();
    st.setItem(LEGACY_GAME_KEY, '{oops');
    st.setItem(LEGACY_STATS_KEY, '"nonsense"');
    st.setItem(LEGACY_PREF_KEY, '{"draw":7}');
    const kv = new Kv(st);
    expect(runMigrations(kv, st).failed).toEqual([]);
    expect(kv.keys()).toEqual(['meta']);
  });

  it('keeps only the newest valid run of legacy undo snapshots', () => {
    const g = legacyGame(scenarios['draw1-midgame'] as Scenario);
    const hist = g.hist.slice();
    hist[5] = '{"broken":true}';
    const conv = convertLegacyGame({ ...g, hist }, 0);
    expect(conv?.undoKept).toBe(hist.length - 6);
  });

  it('accepts a Phase-0 save with a schema field (v:1)', () => {
    const g = legacyGame(scenarios['draw1-midgame'] as Scenario);
    expect(convertLegacyGame({ ...g, v: 1 }, 0)).not.toBeNull();
  });
});
