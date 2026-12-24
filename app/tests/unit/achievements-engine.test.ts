/** "Erfolge" evaluation (docs/analyse/yukon-erfolge.md §14): every rule, retro grant, win days, idempotence. */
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
  progressOf,
  retroGrant,
  type AchievementDef,
  type AchievementStore,
  type EvalContext,
} from '../../src/achievements';
import { PASS } from '../../src/games/pyramid/rules';
import { emptyStats, type StatsData } from '../../src/stats/stats';
import { FIVE, SEVEN, SIX, ev, stats } from './ach-helpers';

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
    expect(holds('first-win', stats({ yukon: { classic: { won: 3 } } }), SEVEN)).toBe(true);
    expect(holds('first-win', stats({ pyramid: { p3: { won: 3 } } }), FIVE)).toBe(false);
    const five = stats({ klondike: { draw1: { won: 1 } }, freecell: { cells4: { won: 1 } }, spider: { suits1: { won: 1 } }, tripeaks: { wrap: { won: 1 } }, golf: { x: { won: 1 } } });
    expect(holds('all-games', five)).toBe(false);
    expect(holds('all-games', stats({ klondike: { draw1: { won: 1 } }, freecell: { cells4: { won: 1 } }, spider: { suits1: { won: 1 } }, tripeaks: { wrap: { won: 1 } }, golf: { x: { won: 1 } }, pyramid: { p3: { won: 1 } } }))).toBe(true);
    // the registered games decide: without Pyramide five games are all
    expect(holds('all-games', five, FIVE)).toBe(true);
    expect(progressOf(def('all-games'), { stats: five, games: SIX, store: emptyAchievements() })).toEqual({ have: 5, need: 6 });
    expect(progressOf(def('all-games'), { stats: five, games: SEVEN, store: emptyAchievements() })).toEqual({ have: 5, need: 7 });
  });

  it('Yukon: any win, ten wins over both kinds, a win in "Russisch"', () => {
    const y = (id: string, v: Parameters<typeof stats>[0][string]): boolean => holds(id, stats({ yukon: v }), SEVEN);
    expect(y('yukon-win', { classic: { played: 5, won: 0 } })).toBe(false);
    expect(y('yukon-win', { classic: { won: 1 } })).toBe(true);
    expect(y('yukon-win', { russian: { won: 1 } })).toBe(true);
    expect(y('yukon-10', { classic: { won: 9 } })).toBe(false);
    expect(y('yukon-10', { classic: { won: 8 }, russian: { won: 2 } })).toBe(true);
    expect(y('yukon-russian', { classic: { won: 30 }, russian: { played: 9, won: 0 } })).toBe(false);
    expect(y('yukon-russian', { russian: { won: 1 } })).toBe(true);
    const x: EvalContext = { stats: stats({ yukon: { classic: { won: 3 }, russian: { won: 1 } } }), games: SEVEN, store: emptyAchievements() };
    expect(progressOf(def('yukon-10'), x)).toEqual({ have: 4, need: 10 });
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

  it('FreeCell and Spider buckets', () => {
    expect(holds('freecell-win', stats({ freecell: { cells3: { won: 1 } } }))).toBe(true);
    expect(holds('freecell-10', stats({ freecell: { cells4: { won: 9 } } }))).toBe(false);
    expect(holds('freecell-10', stats({ freecell: { cells4: { won: 7 }, cells2: { won: 3 } } }))).toBe(true);
    expect(holds('freecell-2cells', stats({ freecell: { cells3: { won: 5 } } }))).toBe(false);
    expect(holds('freecell-2cells', stats({ freecell: { cells2: { won: 1 } } }))).toBe(true);
    expect(holds('spider-2', stats({ spider: { suits1: { won: 5 }, suits4: { won: 1 } } }))).toBe(false);
    expect(holds('spider-4', stats({ spider: { suits4: { won: 1 } } }))).toBe(true);
    expect(holds('spider-2', stats({ spider: { suits2: { won: 1 } } }))).toBe(true);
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
    expect(on('no-help', ev({ assisted: false, game: 'freecell' }))).toBe(true);
    // a game that is not registered is no Klassiker
    expect(on('no-help', ev({ assisted: false, game: 'yukon' }))).toBe(false);
    // Yukon is one (group 'classic')
    const seven: EvalContext = { stats: emptyStats(), games: SEVEN, store: emptyAchievements() };
    expect(def('no-help').event?.(ev({ assisted: false, game: 'yukon' }), seven)).toBe(true);
    expect(def('no-help').event?.(ev({ assisted: true, game: 'yukon' }), seven)).toBe(false);
    expect(def('no-help').event?.(ev({ assisted: false, game: 'yukon', restarted: true }), seven)).toBe(false);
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
    // a restarted deal (the stock is known) is no feat
    expect(on('pyramid-pass1', ev({ game: 'pyramid', restarted: true, counters: { [PASS]: 1 } }))).toBe(false);
  });

  it('days-10: a win on the 10th distinct day', () => {
    const st = (count: number): AchievementStore => ({ ...emptyAchievements(), days: { last: '2026-12-07', count } });
    expect(on('days-10', ev(), st(9))).toBe(false);
    expect(on('days-10', ev(), st(10))).toBe(true);
    expect(on('days-10', ev({ outcome: 'over' }), st(10))).toBe(false);
  });
});

describe('applyEnd: win days and chains', () => {
  const won = (day: string) => ev({ day });
  const run = (days: string[], store = emptyAchievements()): AchievementStore => days.reduce((s, d) => applyEnd(s, won(d)), store);

  it('a day counts once; days off cost nothing', () => {
    let s = run(['2026-12-01']);
    expect(s.days).toEqual({ last: '2026-12-01', count: 1 });
    s = run(['2026-12-01', '2026-12-01', '2026-12-02', '2026-12-03']);
    expect(s.days).toEqual({ last: '2026-12-03', count: 3 });
    // a gap of weeks: just one more day
    s = run(['2027-01-20'], s);
    expect(s.days).toEqual({ last: '2027-01-20', count: 4 });
    // games that were not won do not touch the days
    expect(applyEnd(s, ev({ outcome: 'over', day: '2027-01-21' })).days).toEqual(s.days);
  });

  it('a day that goes back (time zone, clock, an older tab) never counts a day twice', () => {
    const s = run(['2026-12-09', '2026-12-08', '2026-12-09']);
    expect(s.days).toEqual({ last: '2026-12-09', count: 1 });
    expect(run(['2026-12-10'], s).days).toEqual({ last: '2026-12-10', count: 2 });
  });

  it('localDay: the local calendar day (also just after midnight and on DST days)', () => {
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

  it('days-10 progress: distinct win days', () => {
    const store: AchievementStore = { ...emptyAchievements(), days: { last: '2026-12-06', count: 4 } };
    expect(progressOf(def('days-10'), { stats: emptyStats(), games: SIX, store })).toEqual({ have: 4, need: 10 });
  });
});

describe('evaluateEnd', () => {
  it('unlocks stats and event defs at e.at in catalogue order, then never again', () => {
    const s = stats({ klondike: { draw3: { won: 1, bestTimeMs: 150_000 } } });
    const e = ev({ variant: 'draw3', assisted: false, timeMs: 150_000 });
    const r = evaluateEnd(emptyAchievements(), e, s, SIX);
    expect(r.unlocked).toEqual(['first-win', 'no-help', 'klondike-win', 'klondike-draw3', 'klondike-fast']);
    for (const id of r.unlocked) expect(r.store.unlocked[id]).toBe(e.at);
    expect(r.store.days).toEqual({ last: '2026-12-07', count: 1 });
    // idempotent: the same or a later event unlocks nothing new and keeps the times
    const again = evaluateEnd(r.store, { ...e, at: e.at + 60_000 }, s, SIX);
    expect(again.unlocked).toEqual([]);
    for (const id of r.unlocked) expect(again.store.unlocked[id]).toBe(e.at);
    expect(again.store.days.count).toBe(1);
  });

  it('ten distinct win days unlock days-10 on the tenth, with gaps in between', () => {
    const s = stats({ klondike: { draw1: { won: 12 } } });
    let store = emptyAchievements();
    const ids: string[][] = [];
    for (let i = 0; i < 10; i++) {
      const r = evaluateEnd(store, ev({ day: `2026-11-${String(1 + 2 * i).padStart(2, '0')}`, at: 1000 + i }), s, SIX);
      store = r.store;
      ids.push(r.unlocked);
    }
    expect(ids[8]).not.toContain('days-10');
    expect(ids[9]).toContain('days-10');
    expect(store.unlocked['days-10']).toBe(1009);
  });

  it('a game that is over (not won) unlocks only what the stats or the event prove', () => {
    const r = evaluateEnd(emptyAchievements(), ev({ game: 'tripeaks', variant: 'wrap', outcome: 'over', maxChain: 11 }), stats({ tripeaks: { wrap: { played: 1 } } }), SIX);
    expect(r.unlocked).toEqual(['tripeaks-chain']);
    expect(r.store.days.count).toBe(0);
  });

  it('hidden defs (unregistered game) never unlock; unknown ids in the store are kept', () => {
    const s = stats({ pyramid: { p1: { won: 1 } } });
    const store = { ...emptyAchievements(), unlocked: { 'from-the-future': 5 } };
    const r = evaluateEnd(store, ev({ game: 'pyramid', variant: 'p1', counters: { [PASS]: 1 } }), s, FIVE);
    expect(r.unlocked).toEqual([]);
    expect(r.store.unlocked['from-the-future']).toBe(5);
    const r6 = evaluateEnd(store, ev({ game: 'pyramid', variant: 'p1', counters: { [PASS]: 1 } }), s, SIX);
    expect(r6.unlocked).toEqual(['first-win', 'pyramid-win', 'pyramid-pass1']);
    expect(r6.store.unlocked['from-the-future']).toBe(5);
  });

  it('counts: n visible, a unlocked', () => {
    const r = evaluateEnd(emptyAchievements(), ev(), stats({ klondike: { draw1: { won: 1 } } }), SIX);
    expect(achievementCount(r.store, SIX)).toEqual({ have: 2, total: 22 });
    // ids the catalogue does not know (a newer build) are kept but not counted, nor those of a hidden game
    expect(achievementCount({ ...r.store, unlocked: { ...r.store.unlocked, 'from-the-future': 1, 'yukon-win': 1 } }, SIX)).toEqual({ have: 2, total: 22 });
    expect(achievementCount({ ...r.store, unlocked: { ...r.store.unlocked, 'from-the-future': 1, 'yukon-win': 1 } }, SEVEN)).toEqual({ have: 3, total: 25 });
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

describe('the update that brings Yukon', () => {
  const six = { klondike: { draw1: { won: 20 } }, freecell: { cells4: { won: 1 } }, spider: { suits1: { won: 1 } }, tripeaks: { wrap: { won: 1 } }, golf: { x: { won: 1 } }, pyramid: { p3: { won: 1 } } };

  it('"Rundreise" stays with its time for whoever had won all six; nothing is granted, no card, no unlock at the next win', () => {
    const s = stats(six);
    const old: AchievementStore = { ...bootAchievements(emptyAchievements(), true, s, SIX).store, pending: [] };
    old.unlocked['all-games'] = 1234;
    const up = bootAchievements(old, false, s, SEVEN);
    expect(up).toEqual({ store: old, granted: [], changed: false });
    const r = evaluateEnd(up.store, ev(), stats({ ...six, klondike: { draw1: { won: 21 } } }), SEVEN);
    expect(r.unlocked).toEqual([]);
    expect(r.store.unlocked['all-games']).toBe(1234);
    expect(achievementCount(up.store, SEVEN).total).toBe(25);
  });

  it('without it: the way there is one game longer, and the first Yukon win completes it', () => {
    const five = stats({ ...six, pyramid: { p3: { played: 4, won: 0 } } });
    const store = bootAchievements(emptyAchievements(), true, five, SIX).store;
    expect(store.unlocked['all-games']).toBeUndefined();
    // the sixth game is won: six of seven
    const sixth = evaluateEnd(store, ev({ game: 'pyramid', variant: 'p3', counters: { [PASS]: 3 } }), stats(six), SEVEN);
    expect(sixth.unlocked).toEqual(['wins-25', 'pyramid-win']);
    expect(progressOf(def('all-games'), { stats: stats(six), games: SEVEN, store })).toEqual({ have: 6, need: 7 });
    const all = evaluateEnd(sixth.store, ev({ game: 'yukon', variant: 'classic' }), stats({ ...six, yukon: { classic: { won: 1 } } }), SEVEN);
    expect(all.unlocked).toEqual(['all-games', 'yukon-win']);
  });
});
