/** "Erfolge" evaluation (docs/analyse/yukon-erfolge.md §14): every rule, retro grant, days, idempotence. */
import { describe, expect, it } from 'vitest';
import {
  CATALOGUE_VERSION,
  achievementCount,
  applyEnd,
  bootAchievements,
  emptyAchievements,
  evaluateEnd,
  findAchievement,
  localDay,
  prevDay,
  progressOf,
  retroGrant,
  type AchievementDef,
  type AchievementStore,
  type EvalContext,
} from '../../src/achievements';
import { PASS } from '../../src/games/pyramid/rules';
import { emptyStats, type StatsData } from '../../src/stats/stats';
import { SEVEN, SIX, ev, stats } from './ach-helpers';

const def = (id: string): AchievementDef => findAchievement(id) as AchievementDef;
const holds = (id: string, s: StatsData, games = SIX, store = emptyAchievements()): boolean => !!def(id).stats?.({ stats: s, games, store });

describe('stats rules', () => {
  it('wins in total (legacy bucket included), all games', () => {
    expect(holds('first-win', emptyStats())).toBe(false);
    expect(holds('first-win', stats({ klondike: { legacy: { played: 3, won: 1 } } }))).toBe(true);
    const s24 = stats({ klondike: { legacy: { won: 10 }, draw1: { won: 4 } }, golf: { 'k-ace': { won: 10 } } });
    expect(holds('wins-25', s24)).toBe(false);
    const s25 = stats({ klondike: { legacy: { won: 11 }, draw1: { won: 4 } }, golf: { x: { won: 10 } } });
    expect(holds('wins-25', s25)).toBe(true);
    expect(holds('wins-100', s25)).toBe(false);
    expect(holds('wins-100', stats({ spider: { suits1: { won: 100 } } }))).toBe(true);
    // a game that is not registered does not count
    expect(holds('first-win', stats({ yukon: { classic: { won: 3 } } }))).toBe(false);
    const five = stats({ klondike: { draw1: { won: 1 } }, freecell: { cells4: { won: 1 } }, spider: { suits1: { won: 1 } }, tripeaks: { wrap: { won: 1 } }, golf: { x: { won: 1 } } });
    expect(holds('all-games', five)).toBe(false);
    expect(holds('all-games', stats({ klondike: { draw1: { won: 1 } }, freecell: { cells4: { won: 1 } }, spider: { suits1: { won: 1 } }, tripeaks: { wrap: { won: 1 } }, golf: { x: { won: 1 } }, pyramid: { p3: { won: 1 } } }))).toBe(true);
    // with Yukon registered it needs a Yukon win too
    expect(holds('all-games', stats({ klondike: { draw1: { won: 1 } }, freecell: { cells4: { won: 1 } }, spider: { suits1: { won: 1 } }, tripeaks: { wrap: { won: 1 } }, golf: { x: { won: 1 } }, pyramid: { p3: { won: 1 } } }), SEVEN)).toBe(false);
    expect(progressOf(def('all-games'), { stats: five, games: SIX, store: emptyAchievements() })).toEqual({ have: 5, need: 6 });
  });

  it('Klondike: legacy counts for klondike-win, not for draw3; fast = best time under 3 minutes', () => {
    expect(holds('klondike-win', stats({ klondike: { legacy: { played: 5, won: 2 } } }))).toBe(true);
    expect(holds('klondike-draw3', stats({ klondike: { legacy: { won: 5 } } }))).toBe(false);
    expect(holds('klondike-draw3', stats({ klondike: { draw3: { played: 4, won: 0 } } }))).toBe(false);
    expect(holds('klondike-draw3', stats({ klondike: { 'draw3-p3': { won: 1 } } }))).toBe(true);
    expect(holds('klondike-draw3', stats({ klondike: { draw3: { won: 1 } } }))).toBe(true);
    expect(holds('klondike-draw3', stats({ klondike: { 'draw1-p3': { won: 9 } } }))).toBe(false);
    expect(holds('klondike-fast', stats({ klondike: { draw1: { won: 1, bestTimeMs: 180_000 } } }))).toBe(false);
    expect(holds('klondike-fast', stats({ klondike: { draw1: { won: 1, bestTimeMs: 179_999 } } }))).toBe(true);
    expect(holds('klondike-fast', stats({ klondike: { draw1: { won: 1 } } }))).toBe(false);
    const x: EvalContext = { stats: stats({ klondike: { draw1: { won: 1, bestTimeMs: 245_000 } } }), games: SIX, store: emptyAchievements() };
    expect(progressOf(def('klondike-fast'), x)).toEqual({ have: 245_000, need: 180_000 });
    expect(def('klondike-fast').progressKind).toBe('time');
  });

  it('FreeCell, Spider, Yukon buckets', () => {
    expect(holds('freecell-win', stats({ freecell: { cells3: { won: 1 } } }))).toBe(true);
    expect(holds('freecell-10', stats({ freecell: { cells4: { won: 9 } } }))).toBe(false);
    expect(holds('freecell-10', stats({ freecell: { cells4: { won: 7 }, cells2: { won: 3 } } }))).toBe(true);
    expect(holds('freecell-2cells', stats({ freecell: { cells3: { won: 5 } } }))).toBe(false);
    expect(holds('freecell-2cells', stats({ freecell: { cells2: { won: 1 } } }))).toBe(true);
    expect(holds('spider-2', stats({ spider: { suits1: { won: 5 }, suits4: { won: 1 } } }))).toBe(false);
    expect(holds('spider-4', stats({ spider: { suits4: { won: 1 } } }))).toBe(true);
    expect(holds('spider-2', stats({ spider: { suits2: { won: 1 } } }))).toBe(true);
    expect(holds('yukon-russian', stats({ yukon: { classic: { won: 4 } } }), SEVEN)).toBe(false);
    expect(holds('yukon-russian', stats({ yukon: { russian: { won: 1 } } }), SEVEN)).toBe(true);
    expect(holds('yukon-10', stats({ yukon: { russian: { won: 1 }, classic: { won: 9 } } }), SEVEN)).toBe(true);
  });

  it('Golf: best result ≤ −3 (lowest of all variants), a finished round; quick wins', () => {
    expect(holds('golf-under', stats({ golf: { x: { won: 1, results: 1, resultSum: -2, bestResult: -2 } } }))).toBe(false);
    expect(holds('golf-under', stats({ golf: { x: { won: 1, results: 2, resultSum: 1, bestResult: 4 }, y: { won: 1, results: 1, resultSum: -3, bestResult: -3 } } }))).toBe(true);
    expect(holds('golf-round', stats({ golf: { x: { played: 9 } } }))).toBe(false);
    expect(holds('golf-round', stats({ golf: { x: { played: 9, rounds: 1, bestRound: 12 } } }))).toBe(true);
    expect(holds('tripeaks-win', stats({ tripeaks: { wrap: { played: 3, won: 1 } } }))).toBe(true);
    expect(holds('pyramid-win', stats({ pyramid: { p3: { played: 3, won: 0 } } }))).toBe(false);
  });
});

describe('event rules', () => {
  const x = (store = emptyAchievements()): EvalContext => ({ stats: emptyStats(), games: SIX, store });
  const on = (id: string, e = ev(), store = emptyAchievements()): boolean => !!def(id).event?.(e, x(store));

  it('no-help: a classic win without undo or hint, not restarted', () => {
    expect(on('no-help', ev({ assisted: false }))).toBe(true);
    expect(on('no-help', ev({ assisted: true }))).toBe(false);
    expect(on('no-help', ev({ assisted: false, restarted: true }))).toBe(false);
    expect(on('no-help', ev({ assisted: false, game: 'tripeaks' }))).toBe(false);
    expect(on('no-help', ev({ assisted: false, game: 'spider' }))).toBe(true);
    expect(on('no-help', ev({ assisted: false, outcome: 'over' }))).toBe(false);
    // Yukon is a Klassiker once registered
    expect(!!def('no-help').event?.(ev({ assisted: false, game: 'yukon' }), { stats: emptyStats(), games: SEVEN, store: emptyAchievements() })).toBe(true);
  });

  it('TriPeaks chain ≥ 10, won or over, never a restarted deal', () => {
    expect(on('tripeaks-chain', ev({ game: 'tripeaks', outcome: 'over', maxChain: 10 }))).toBe(true);
    expect(on('tripeaks-chain', ev({ game: 'tripeaks', outcome: 'won', maxChain: 9 }))).toBe(false);
    expect(on('tripeaks-chain', ev({ game: 'tripeaks', maxChain: 12, restarted: true }))).toBe(false);
    expect(on('tripeaks-chain', ev({ game: 'golf', maxChain: 12 }))).toBe(false);
  });

  it("Pyramide won on the first pass (the module's PASS counter)", () => {
    expect(on('pyramid-pass1', ev({ game: 'pyramid', counters: { [PASS]: 1 } }))).toBe(true);
    expect(on('pyramid-pass1', ev({ game: 'pyramid', counters: { [PASS]: 2 } }))).toBe(false);
    expect(on('pyramid-pass1', ev({ game: 'pyramid', counters: {} }))).toBe(true);
    expect(on('pyramid-pass1', ev({ game: 'pyramid', outcome: 'over', counters: { [PASS]: 1 } }))).toBe(false);
  });

  it('days: run ≥ 3 / 7 after this win, 10 distinct days', () => {
    const st = (run: number, count: number): AchievementStore => ({ ...emptyAchievements(), days: { last: '2026-12-07', run, best: run, count } });
    expect(on('days-3', ev(), st(2, 5))).toBe(false);
    expect(on('days-3', ev(), st(3, 5))).toBe(true);
    expect(on('days-3', ev({ outcome: 'over' }), st(3, 5))).toBe(false);
    expect(on('days-7', ev(), st(6, 9))).toBe(false);
    expect(on('days-7', ev(), st(7, 9))).toBe(true);
    expect(on('days-10', ev(), st(1, 9))).toBe(false);
    expect(on('days-10', ev(), st(1, 10))).toBe(true);
  });
});

describe('applyEnd: win days and chains', () => {
  const won = (day: string) => ev({ day });
  const run = (days: string[], store = emptyAchievements()): AchievementStore => days.reduce((s, d) => applyEnd(s, won(d)), store);

  it('same day → nothing; next day → run + 1; a gap → 1; count and best', () => {
    let s = run(['2026-12-01']);
    expect(s.days).toEqual({ last: '2026-12-01', run: 1, best: 1, count: 1 });
    s = run(['2026-12-01', '2026-12-01', '2026-12-02', '2026-12-03']);
    expect(s.days).toEqual({ last: '2026-12-03', run: 3, best: 3, count: 3 });
    s = run(['2026-12-05'], s);
    expect(s.days).toEqual({ last: '2026-12-05', run: 1, best: 3, count: 4 });
    // games that were not won do not touch the days
    expect(applyEnd(s, ev({ outcome: 'over', day: '2026-12-06' })).days).toEqual(s.days);
  });

  it('across month and year ends, leap days and DST (local calendar days)', () => {
    expect(run(['2026-01-31', '2026-02-01']).days.run).toBe(2);
    expect(run(['2026-12-31', '2027-01-01', '2027-01-02']).days.run).toBe(3);
    expect(run(['2028-02-28', '2028-02-29', '2028-03-01']).days.run).toBe(3);
    expect(run(['2027-02-28', '2027-03-01']).days.run).toBe(2);
    expect(run(['2026-02-28', '2026-03-02']).days.run).toBe(1);
    // European DST change days (23 h / 25 h) are ordinary days
    expect(run(['2026-03-28', '2026-03-29', '2026-03-30']).days.run).toBe(3);
    expect(run(['2026-10-24', '2026-10-25', '2026-10-26']).days.run).toBe(3);
    expect(prevDay('2026-03-01')).toBe('2026-02-28');
    expect(prevDay('2024-03-01')).toBe('2024-02-29');
    expect(prevDay('2027-01-01')).toBe('2026-12-31');
    // localDay is the local date, also for times just after midnight
    expect(localDay(new Date(2026, 2, 29, 0, 30))).toBe('2026-03-29');
    expect(localDay(new Date(2026, 9, 25, 23, 59))).toBe('2026-10-25');
    expect(localDay(new Date(2026, 0, 5, 9))).toBe('2026-01-05');
  });

  it('longest chain per game, restarted deals excluded', () => {
    let s = applyEnd(emptyAchievements(), ev({ game: 'tripeaks', outcome: 'over', maxChain: 6 }));
    expect(s.bestChain).toEqual({ tripeaks: 6 });
    s = applyEnd(s, ev({ game: 'tripeaks', outcome: 'over', maxChain: 4 }));
    s = applyEnd(s, ev({ game: 'tripeaks', outcome: 'over', maxChain: 9, restarted: true }));
    expect(s.bestChain).toEqual({ tripeaks: 6 });
    const x: EvalContext = { stats: emptyStats(), games: SIX, store: s };
    expect(progressOf(def('tripeaks-chain'), x)).toEqual({ have: 6, need: 10 });
    expect(progressOf(def('tripeaks-chain'), { ...x, store: emptyAchievements() })).toBeNull();
  });

  it('never mutates its input', () => {
    const s0 = emptyAchievements();
    const copy = JSON.stringify(s0);
    applyEnd(s0, ev({ maxChain: 3 }));
    evaluateEnd(s0, ev(), stats({ klondike: { draw1: { won: 1 } } }), SIX);
    retroGrant(s0, stats({ klondike: { draw1: { won: 1 } } }), SIX);
    expect(JSON.stringify(s0)).toBe(copy);
  });

  it('day-run progress: live only while the last win day is today or yesterday', () => {
    const store: AchievementStore = { ...emptyAchievements(), days: { last: '2026-12-06', run: 2, best: 2, count: 4 } };
    const x = (today: string): EvalContext => ({ stats: emptyStats(), games: SIX, store, today });
    expect(progressOf(def('days-3'), x('2026-12-06'))).toEqual({ have: 2, need: 3 });
    expect(progressOf(def('days-3'), x('2026-12-07'))).toEqual({ have: 2, need: 3 });
    expect(progressOf(def('days-3'), x('2026-12-08'))).toBeNull();
    expect(progressOf(def('days-10'), x('2026-12-08'))).toEqual({ have: 4, need: 10 });
  });
});

describe('evaluateEnd', () => {
  it('unlocks stats and event defs at e.at in catalogue order, then never again', () => {
    const s = stats({ klondike: { draw3: { won: 1, bestTimeMs: 150_000 } } });
    const e = ev({ variant: 'draw3', assisted: false, timeMs: 150_000 });
    const r = evaluateEnd(emptyAchievements(), e, s, SIX);
    expect(r.unlocked).toEqual(['first-win', 'no-help', 'klondike-win', 'klondike-draw3', 'klondike-fast']);
    for (const id of r.unlocked) expect(r.store.unlocked[id]).toBe(e.at);
    expect(r.store.days).toEqual({ last: '2026-12-07', run: 1, best: 1, count: 1 });
    // idempotent: the same or a later event unlocks nothing new and keeps the times
    const again = evaluateEnd(r.store, { ...e, at: e.at + 60_000 }, s, SIX);
    expect(again.unlocked).toEqual([]);
    for (const id of r.unlocked) expect(again.store.unlocked[id]).toBe(e.at);
    expect(again.store.days.count).toBe(1);
  });

  it('three days in a row unlock days-3 on the third win', () => {
    const s = stats({ klondike: { draw1: { won: 3 } } });
    let store = emptyAchievements();
    const ids: string[][] = [];
    for (const [i, day] of ['2026-12-05', '2026-12-06', '2026-12-07'].entries()) {
      const r = evaluateEnd(store, ev({ day, at: 1000 + i }), s, SIX);
      store = r.store;
      ids.push(r.unlocked);
    }
    expect(ids[2]).toContain('days-3');
    expect(ids[0]).not.toContain('days-3');
    expect(store.unlocked['days-3']).toBe(1002);
  });

  it('hidden defs (unregistered game) never unlock; unknown ids in the store are kept', () => {
    const s = stats({ yukon: { russian: { won: 1 } } });
    const store = { ...emptyAchievements(), unlocked: { 'from-the-future': 5 } };
    const r = evaluateEnd(store, ev({ game: 'yukon', variant: 'russian' }), s, SIX);
    expect(r.unlocked).toEqual([]);
    expect(r.store.unlocked['from-the-future']).toBe(5);
    const r7 = evaluateEnd(store, ev({ game: 'yukon', variant: 'russian', assisted: false }), s, SEVEN);
    expect(r7.unlocked).toEqual(['first-win', 'no-help', 'yukon-win', 'yukon-russian']);
  });

  it('counts: n visible, a unlocked', () => {
    const r = evaluateEnd(emptyAchievements(), ev(), stats({ klondike: { draw1: { won: 1 } } }), SIX);
    expect(achievementCount(r.store, SIX)).toEqual({ have: 2, total: 24 });
    expect(achievementCount({ ...r.store, unlocked: { ...r.store.unlocked, 'yukon-win': 1 } }, SIX)).toEqual({ have: 2, total: 24 });
  });
});

describe('retroactive grant and the one-time card', () => {
  const old = stats({
    klondike: { legacy: { played: 40, won: 20, bestTimeMs: 200_000 }, draw1: { won: 6 } },
    freecell: { cells4: { won: 10 } },
    golf: { x: { played: 9, won: 2, results: 9, resultSum: 20, bestResult: -4, rounds: 1, bestRound: 20 } },
  });

  it('grants exactly the stats defs that hold, time 0, sets retro', () => {
    const r = retroGrant(emptyAchievements(), old, SIX);
    expect(r.granted).toEqual(['first-win', 'wins-25', 'klondike-win', 'freecell-win', 'freecell-10', 'golf-win', 'golf-under', 'golf-round']);
    for (const id of r.granted) expect(r.store.unlocked[id]).toBe(0);
    expect(r.store.retro).toBe(CATALOGUE_VERSION);
    // event defs are never granted from stats; legacy wins are no draw-3 wins
    expect(r.store.unlocked['no-help']).toBeUndefined();
    expect(r.store.unlocked['klondike-draw3']).toBeUndefined();
    expect(r.store.pending).toEqual([]);
  });

  it('first creation: the grants wait for the card; an existing store or a new player: silent', () => {
    const first = bootAchievements(emptyAchievements(), true, old, SIX);
    expect(first.changed).toBe(true);
    expect(first.store.pending).toEqual(first.granted);
    expect(first.granted.length).toBe(8);
    // a later boot: nothing again
    const later = bootAchievements(first.store, false, old, SIX);
    expect(later).toEqual({ store: first.store, granted: [], changed: false });
    // a brand-new player: nothing granted, no card, but the store is created
    const fresh = bootAchievements(emptyAchievements(), true, emptyStats(), SIX);
    expect(fresh.store.pending).toEqual([]);
    expect(fresh.store.retro).toBe(CATALOGUE_VERSION);
    expect(fresh.changed).toBe(true);
    // a store that exists from an older catalogue (retro 0) is granted silently
    const silent = bootAchievements({ ...emptyAchievements(), unlocked: { 'first-win': 77 } }, false, old, SIX);
    expect(silent.store.pending).toEqual([]);
    expect(silent.store.unlocked['first-win']).toBe(77);
    expect(silent.granted).not.toContain('first-win');
  });
});
