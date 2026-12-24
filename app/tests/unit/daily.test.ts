/** "Tagesaufgabe": days and months, the player's day in several time zones, the log, the save slot, the start page's choice. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '../../src/achievements';
import { onNewDay } from '../../src/app/daily/today';
import { t } from '../../src/app/i18n';
import { pickContinue, tileStats } from '../../src/app/shell/launcher-model';
import { addMonths, dayAt, dayIndex, monthOf, monthPage } from '../../src/daily/days';
import { dayInfo, hasChallenge, monthCount, newestOpenDay } from '../../src/daily/model';
import { DailyLog, dailySaveKey, runningDailies, runningDaily, yearKey } from '../../src/daily/store';
import { DEAL_LEVELS, type DealLevel } from '../../src/games/level';
import { GameSession } from '../../src/engine/session';
import { klondike, normalizeOptions } from '../../src/games/klondike';
import { dailyKlondike } from '../../src/games/klondike/daily';
import { GAMES } from '../../src/games/registry';
import { parseRoute, routeHash, sameRoute } from '../../src/app/router';
import { Kv, MemoryStorage } from '../../src/persist/kv';
import { validateSettings } from '../../src/settings/settings';
import { clearSavedGame, gameKey, loadSavedGame, peekSavedGame, saveGame } from '../../src/persist/savegame';
import { emptyStats, recordStarted, recordWin } from '../../src/stats/stats';

const kvOf = (quota?: number): Kv => new Kv(new MemoryStorage(quota));
const daily = (day: string, level: DealLevel = 'easy'): { key: string; day: string } => ({ key: dailySaveKey(level), day });
/** A game of `day` with a few moves. */
function game(day: string, moves = 4, level: DealLevel = 'easy'): GameSession<ReturnType<typeof normalizeOptions>> {
  const s = GameSession.deal(klondike, dailyKlondike.deal(day, level) as number, dailyKlondike.options({}));
  for (let i = 0; i < moves; i++) s.play(s.hint() ?? s.legalMoves()[0]!, 'off');
  return s;
}

describe('months', () => {
  it('pages start on Monday and have the right number of days', () => {
    expect(monthPage('2026-01')).toMatchObject({ lead: 3 }); // 1 January 2026: Thursday
    expect(monthPage('2026-02')).toMatchObject({ lead: 6 }); // Sunday
    expect(monthPage('2026-06')).toMatchObject({ lead: 0 }); // Monday
    expect(monthPage('2026-12').days).toHaveLength(31);
    expect(monthPage('2028-02').days.at(-1)).toBe('2028-02-29');
    expect(monthPage('2027-02').days.at(-1)).toBe('2027-02-28');
    // against Date's own calendar, 25 years; never more than six rows
    for (let m = '2026-01'; m < '2051-01'; m = addMonths(m, 1)) {
      const { lead, days } = monthPage(m);
      expect(lead).toBe((new Date(`${m}-01T00:00:00Z`).getUTCDay() + 6) % 7);
      expect(days.length).toBe(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate());
      expect(days.every((d) => monthOf(d) === m)).toBe(true);
      expect(lead + days.length).toBeLessThanOrEqual(42);
    }
  });

  it('adds months over the years', () => {
    expect([addMonths('2026-12', 1), addMonths('2026-01', -1), addMonths('2026-05', 0), addMonths('2026-01', 25)]).toEqual(['2027-01', '2025-12', '2026-05', '2028-02']);
  });
});

describe("the player's day", () => {
  const tz = process.env.TZ;
  afterEach(() => {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  });
  const at = (zone: string, iso: string): string => {
    process.env.TZ = zone;
    return localDay(new Date(iso));
  };

  it('is the date on the device, in every time zone', () => {
    // one moment, three dates' worth of zones
    const now = '2026-12-24T10:30:00Z';
    expect(at('Europe/Berlin', now)).toBe('2026-12-24');
    expect(at('Pacific/Kiritimati', now)).toBe('2026-12-25'); // UTC+14
    expect(at('Pacific/Pago_Pago', now)).toBe('2026-12-23'); // UTC−11
    expect(at('Asia/Kolkata', '2026-12-24T18:29:59Z')).toBe('2026-12-24'); // UTC+5:30
    expect(at('Asia/Kolkata', '2026-12-24T18:30:00Z')).toBe('2026-12-25');
    // midnight in Berlin
    expect(at('Europe/Berlin', '2026-12-24T22:59:59Z')).toBe('2026-12-24');
    expect(at('Europe/Berlin', '2026-12-24T23:00:00Z')).toBe('2026-12-25');
  });

  it('steps once per calendar day through a whole year with clock changes', () => {
    // Berlin: 23 h on 29 March 2026, 25 h on 25 October; São Paulo: none; Santiago changes AT midnight; Lord Howe by 30 minutes
    for (const zone of ['Europe/Berlin', 'America/New_York', 'America/Santiago', 'America/Sao_Paulo', 'Australia/Lord_Howe', 'Asia/Beirut']) {
      process.env.TZ = zone;
      const seen = new Set<string>();
      for (let ms = new Date(2026, 0, 1, 12).getTime(); ms < new Date(2027, 0, 1, 0).getTime(); ms += 15 * 60_000) seen.add(localDay(new Date(ms)));
      expect([...seen], zone).toEqual(Array.from({ length: 365 }, (_, i) => dayAt(i)));
    }
  });

  it('29 February 2028 is a day like any other', () => {
    expect(at('Europe/Berlin', '2028-02-29T12:00:00+01:00')).toBe('2028-02-29');
    expect(dayAt((dayIndex('2028-02-29') as number) + 1)).toBe('2028-03-01');
    expect(dailyKlondike.deal('2028-02-29')).toBeGreaterThan(0);
  });
});

describe('onNewDay', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('tells once per new day: by the clock while the app is open, at once when it comes back', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 23, 59, 0) });
    const doc = new EventTarget();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', doc);
    const cb = vi.fn();
    const stop = onNewDay(cb);
    vi.advanceTimersByTime(59_000);
    expect(cb).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(21_000);
    expect(cb).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_600_000);
    expect(cb).toHaveBeenCalledTimes(1);
    // slept for days (no timers), or the clock was changed, also back
    vi.setSystemTime(new Date(2027, 0, 3, 8));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(cb).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date(2026, 11, 24, 8));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(cb).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(3 * 86_400_000);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(cb).toHaveBeenCalledTimes(3);
  });
});

describe('DailyLog', () => {
  it('remembers begun and solved days, one small value per year', () => {
    const kv = kvOf();
    const log = new DailyLog(kv);
    expect([log.begun('2026-12-24'), log.solved('2026-12-24')]).toEqual([false, null]);
    log.markBegun('2026-12-24');
    log.recordWin('2026-12-23', 'easy', 201_400, 118);
    log.recordWin('2027-01-01', 'easy', 90_000, 99);
    expect([log.begun('2026-12-24'), log.solved('2026-12-24')]).toEqual([true, null]);
    expect(log.solved('2026-12-23')).toEqual({ timeMs: 201_400, moves: 118 });
    // a new start of the app reads the same
    const again = new DailyLog(kv);
    expect(again.solved('2026-12-23')).toEqual({ timeMs: 201_400, moves: 118 });
    expect(again.begun('2026-12-24')).toBe(true);
    expect(JSON.parse(kv.getRaw(yearKey('2026'))!)).toEqual({ v: 1, days: { '1224': 0, '1223': [201_400, 118] } });
    expect(kv.keys().sort()).toEqual(['daily/2026', 'daily/2027']);
  });

  it('keeps the best time and the fewest moves of all wins, each on its own; beginning again changes nothing', () => {
    const log = new DailyLog(kvOf());
    log.recordWin('2026-12-24', 'easy', 200_000, 120);
    log.recordWin('2026-12-24', 'easy', 180_000, 130);
    log.recordWin('2026-12-24', 'easy', 300_000, 110);
    log.markBegun('2026-12-24');
    expect(log.solved('2026-12-24')).toEqual({ timeMs: 180_000, moves: 110 });
  });

  it('ten full years stay below 100 KB', () => {
    const kv = kvOf();
    const log = new DailyLog(kv);
    let bytes = 0;
    for (let i = 0; i < 3652; i++) log.recordWin(dayAt(i), 'easy', 3_599_999, 1234);
    for (const k of kv.keys()) bytes += k.length + kv.getRaw(k)!.length;
    expect(kv.keys()).toHaveLength(10);
    expect(bytes).toBeLessThan(100_000);
    expect(newestOpenDay(dayAt(3651), log)).toBeNull();
    expect(newestOpenDay(dayAt(3652), log)).toBe(dayAt(3652));
  });

  it('damaged entries go one by one, an unusable value is set aside, other years stay', () => {
    const kv = kvOf();
    kv.set(yearKey('2026'), { v: 1, days: { '0101': [1000, 90], '0102': ['x', -5], '0103': 7, '0104': null, '0105': 0, abc: 0, '0106': [2000.6, Infinity] } });
    kv.storage!.setItem(kv.fullKey(yearKey('2027')), '{"v":1,"days":{"0101":[1');
    kv.set(yearKey('2028'), { v: 1, days: [] });
    kv.set(yearKey('2029'), { v: 'x' });
    const log = new DailyLog(kv);
    expect(log.solved('2026-01-01')).toEqual({ timeMs: 1000, moves: 90 });
    // solved, but nobody knows how fast: the tick stays, the numbers are filled in by the next win
    expect(log.solved('2026-01-02')).toEqual({ timeMs: 0, moves: 0 });
    log.recordWin('2026-01-02', 'easy', 5000, 80);
    expect(log.solved('2026-01-02')).toEqual({ timeMs: 5000, moves: 80 });
    expect([log.begun('2026-01-03'), log.begun('2026-01-04'), log.begun('2026-01-05')]).toEqual([false, false, true]);
    expect(log.solved('2026-01-06')).toEqual({ timeMs: 2001, moves: 0 });
    for (const y of ['2027', '2028', '2029']) expect(log.begun(`${y}-01-01`), y).toBe(false);
    expect(kv.has('daily/2027.corrupt')).toBe(true);
    log.recordWin('2027-01-02', 'easy', 1, 1);
    expect(new DailyLog(kv).solved('2027-01-02')).toEqual({ timeMs: 1, moves: 1 });
  });

  it('a value of a newer build is neither read nor overwritten', () => {
    const kv = kvOf();
    kv.set(yearKey('2026'), { v: 2, other: true });
    const raw = kv.getRaw(yearKey('2026'));
    const log = new DailyLog(kv);
    log.recordWin('2026-12-24', 'easy', 1000, 90);
    expect(kv.getRaw(yearKey('2026'))).toBe(raw);
    expect(kv.keys()).toEqual(['daily/2026']);
    // it still counts until the app is closed
    expect(log.solved('2026-12-24')).toEqual({ timeMs: 1000, moves: 90 });
  });

  it('full, missing or read-only storage: nothing throws, the day counts until the app is closed', () => {
    const readOnly = kvOf();
    readOnly.readOnly = true;
    for (const kv of [kvOf(10), new Kv(null), readOnly]) {
      const log = new DailyLog(kv);
      log.markBegun('2026-12-24');
      expect(log.begun('2026-12-24')).toBe(true);
      log.recordWin('2026-12-24', 'easy', 1000, 90);
      log.recordWin('2026-12-23', 'easy', 1000, 90);
      expect(log.solved('2026-12-24')).toEqual({ timeMs: 1000, moves: 90 });
      expect(newestOpenDay('2026-12-24', log)).toBe('2026-12-22');
      expect(runningDaily(kv)).toBeNull();
      expect(new DailyLog(kv).solved('2026-12-24')).toBeNull();
    }
  });

  it('two open windows do not overwrite each other', () => {
    const kv = kvOf();
    const [a, b] = [new DailyLog(kv), new DailyLog(kv)];
    a.recordWin('2026-12-22', 'easy', 1000, 90);
    b.recordWin('2026-12-23', 'easy', 2000, 95);
    a.recordWin('2026-12-24', 'easy', 3000, 99);
    for (const log of [a, b, new DailyLog(kv)]) expect(monthCount('2026-12', log)).toEqual({ done: 3, all: 31 });
  });
});

describe('the levels of a day', () => {
  const [day, other] = ['2026-12-24', '2026-12-23'];

  it('Leicht is what the live build knows; Mittel and Schwer have names of their own', () => {
    const kv = kvOf();
    // written by the build before the levels
    kv.set('daily/2026', { v: 1, days: { '1223': [201_400, 118], '1222': 0 } });
    const before = kv.getRaw('daily/2026');
    const log = new DailyLog(kv);
    expect(log.solvedLevels(other)).toEqual(['easy']);
    expect(log.solved(other)).toEqual({ timeMs: 201_400, moves: 118 });
    expect(DEAL_LEVELS.map((l) => log.begun('2026-12-22', l))).toEqual([true, false, false]);
    log.recordWin(day, 'medium', 90_000, 100);
    log.markBegun(day, 'hard');
    log.recordWin(other, 'hard', 80_000, 99);
    // the live build's own value is not touched: after a rollback it reads what it wrote
    expect(kv.getRaw('daily/2026')).toBe(before);
    expect(JSON.parse(kv.getRaw('daily/2026-medium')!)).toEqual({ v: 1, days: { '1224': [90_000, 100] } });
    expect(JSON.parse(kv.getRaw('daily/2026-hard')!)).toEqual({ v: 1, days: { '1224': 0, '1223': [80_000, 99] } });
    // … and what it writes meanwhile is there again afterwards
    kv.set('daily/2026', { v: 1, days: { '1223': [201_400, 118], '1222': 0, '1224': [70_000, 98] } });
    expect(new DailyLog(kv).solvedLevels(day)).toEqual(['easy', 'medium']);
    expect(DEAL_LEVELS.map((l) => dailySaveKey(l))).toEqual(['daily/game', 'daily/game-medium', 'daily/game-hard']);
  });

  it('one solved level is a solved day; best time and moves per level; the month counts days', () => {
    const log = new DailyLog(kvOf());
    log.recordWin(day, 'hard', 90_000, 100);
    expect(dayInfo(day, day, null, log)).toEqual({ day, state: 'solved', levels: ['hard'], level: 'hard', done: { timeMs: 90_000, moves: 100 } });
    expect(newestOpenDay(day, log)).toBe(other);
    expect(monthCount('2026-12', log)).toEqual({ done: 1, all: 31 });
    log.recordWin(day, 'easy', 60_000, 120);
    log.recordWin(day, 'hard', 95_000, 95);
    expect([log.solved(day), log.solved(day, 'medium'), log.solved(day, 'hard')]).toEqual([{ timeMs: 60_000, moves: 120 }, null, { timeMs: 90_000, moves: 95 }]);
    expect(monthCount('2026-12', log)).toEqual({ done: 1, all: 31 });
    // a repetition is one per level: every level has other cards
    expect(DEAL_LEVELS.map((l) => log.begun(day, l))).toEqual([true, false, true]);
  });

  it('the level that stands for a day: the running one, else the last one played, but a solved one on a solved day', () => {
    const log = new DailyLog(kvOf());
    log.recordWin(other, 'medium', 1000, 90);
    expect(dayInfo(day, day, null, log).level).toBe('easy');
    expect(dayInfo(day, day, null, log, 'hard')).toMatchObject({ level: 'hard', state: 'open', levels: [] });
    expect(dayInfo(day, day, { day, level: 'medium' }, log, 'hard')).toMatchObject({ level: 'medium', state: 'running', done: null });
    expect(dayInfo(other, day, null, log, 'hard')).toMatchObject({ level: 'medium', state: 'solved' });
    expect(dayInfo(other, day, null, log, 'medium').level).toBe('medium');
  });

  it('a running game in Mittel or Schwer is not in the slot the live build reads', () => {
    const kv = kvOf();
    saveGame(kv, game(day, 4, 'hard'), 200, daily(day, 'hard'));
    expect(kv.keys()).toEqual(['daily/game-hard']);
    expect(runningDaily(kv)).toMatchObject({ day, level: 'hard', seed: dailyKlondike.deal(day, 'hard') });
    // the live build begins today's Leicht after a rollback; both are still there, the later one counts
    saveGame(kv, game(day), 300, daily(day));
    expect(runningDailies(kv).map((x) => x.level)).toEqual(['easy', 'hard']);
    expect(runningDaily(kv)?.level).toBe('easy');
    clearSavedGame(kv, 'klondike', dailySaveKey('easy'));
    expect(runningDaily(kv)?.level).toBe('hard');
  });

  it('the solved levels are listed like in a sentence', () => {
    expect([['Mittel'], ['Leicht', 'Schwer'], ['Leicht', 'Mittel', 'Schwer']].map(t.daily.solvedIn)).toEqual(['Geschafft in Mittel', 'Geschafft in Leicht und Schwer', 'Geschafft in Leicht, Mittel und Schwer']);
  });

  it('every day of ten years has three different deals', () => {
    for (let i = 0; i < 3652; i++) expect(new Set(DEAL_LEVELS.map((l) => dailyKlondike.deal(dayAt(i), l))).size, dayAt(i)).toBe(3);
  });

  it('the level played last is remembered; anything else is Leicht', () => {
    const settings = (dailyLevel: unknown) => validateSettings({ v: 1, global: { dailyLevel }, games: {} })?.global.dailyLevel;
    expect([settings('hard'), settings('medium'), settings(undefined), settings('schwer')]).toEqual(['hard', 'medium', 'easy', 'easy']);
  });
});

describe('the state of a day', () => {
  const log = new DailyLog(kvOf());
  log.recordWin('2026-12-23', 'easy', 1000, 90);
  log.markBegun('2026-12-22');
  log.recordWin('2026-12-26', 'easy', 1000, 90); // the clock was ahead once
  const run = (day: string): { day: string; level: DealLevel } => ({ day, level: 'easy' });
  const state = (day: string, running: string | null = null): string => dayInfo(day, '2026-12-24', running ? run(running) : null, log).state;

  it('open, running, solved, future', () => {
    expect([state('2026-12-24'), state('2026-12-23'), state('2026-12-22'), state('2026-01-01'), state('2026-12-25'), state('2027-01-01')]).toEqual(['open', 'solved', 'open', 'open', 'future', 'future']);
    expect(state('2026-12-24', '2026-12-24')).toBe('running');
    // a solved day that is played again: running, and its best is still known
    expect(dayInfo('2026-12-23', '2026-12-24', run('2026-12-23'), log)).toEqual({ day: '2026-12-23', state: 'running', levels: ['easy'], level: 'easy', done: { timeMs: 1000, moves: 90 } });
    // the clock was set back: what was begun or solved can still be played
    expect([state('2026-12-25', '2026-12-25'), state('2026-12-26')]).toEqual(['running', 'solved']);
  });

  it('the most recent open day: today first, never a future one, null when there is none', () => {
    expect(newestOpenDay('2026-12-24', log)).toBe('2026-12-24');
    expect(newestOpenDay('2026-12-23', log)).toBe('2026-12-22');
    expect(newestOpenDay('2025-12-31', log)).toBeNull();
    // "Andere Tagesaufgabe": not the one on the table
    expect(newestOpenDay('2026-12-24', log, '2026-12-24')).toBe('2026-12-22');
    expect(newestOpenDay('2026-12-24', log, '2026-12-22')).toBe('2026-12-24');
    expect(newestOpenDay('2026-01-01', log, '2026-01-01')).toBeNull();
    expect([hasChallenge('2025-12-31'), hasChallenge('2026-01-01')]).toEqual([false, true]);
  });
});

describe('the save slot', () => {
  it('is its own: the normal Klondike game and the challenge never touch each other', () => {
    const kv = kvOf();
    const own = GameSession.deal(klondike, 4711, normalizeOptions({ draw: 3 }));
    own.play(own.legalMoves()[0]!, 'off');
    saveGame(kv, own, 100);
    const ownRaw = kv.getRaw(gameKey('klondike'));
    const s = game('2026-12-24');
    saveGame(kv, s, 200, daily('2026-12-24'));
    expect(kv.getRaw(gameKey('klondike'))).toBe(ownRaw);
    expect(loadSavedGame(kv, klondike, dailySaveKey('easy'))).toMatchObject({ day: '2026-12-24', outcome: 'replayed', session: { seed: s.seed } });
    expect(loadSavedGame(kv, klondike)!.day).toBeUndefined();
    expect(peekSavedGame(kv, 'klondike')).not.toHaveProperty('day');
    clearSavedGame(kv, 'klondike', dailySaveKey('easy'));
    expect(kv.getRaw(gameKey('klondike'))).toBe(ownRaw);
    expect(runningDaily(kv)).toBeNull();
  });

  it('runningDaily: only a game with a move and a real day', () => {
    const kv = kvOf();
    saveGame(kv, game('2026-12-24', 0), 1, daily('2026-12-24'));
    expect(runningDaily(kv)).toBeNull();
    saveGame(kv, game('2026-12-24'), 1, daily('2026-12-24'));
    expect(runningDaily(kv)).toMatchObject({ day: '2026-12-24', game: 'klondike', started: true });
    for (const day of ['2025-12-31', '2026-02-30', 'heute']) {
      saveGame(kv, game('2026-12-24'), 1, daily(day));
      expect(runningDaily(kv), day).toBeNull();
    }
    kv.storage!.setItem(kv.fullKey(dailySaveKey('easy')), '{"v":2,"game":"klon');
    expect(runningDaily(kv)).toBeNull();
  });

  it("plays by the player's draw mode and scoring, always with unlimited passes, and never swaps the deal", () => {
    expect(dailyKlondike.options({ draw: 3, passes: 1, scoring: 'cash', solvable: true })).toEqual({ draw: 3, passes: 'unlimited', scoring: 'cash' });
    expect(dailyKlondike.options(undefined)).toEqual({ draw: 1, passes: 'unlimited', scoring: 'none' });
  });
});

describe('start page', () => {
  it('"Weiterspielen" is the game saved last, the challenge included', () => {
    const kv = kvOf();
    const own = GameSession.deal(klondike, 4711, normalizeOptions({}));
    own.play(own.legalMoves()[0]!, 'off');
    saveGame(kv, own, 100);
    saveGame(kv, game('2026-12-24'), 200, daily('2026-12-24'));
    const pick = () => pickContinue(GAMES, (id) => peekSavedGame(kv, id), runningDaily(kv));
    expect(pick()).toMatchObject({ day: '2026-12-24', level: 'easy', variant: '1 Karte · Leicht', entry: { id: 'klondike' }, save: { savedAt: 200 } });
    saveGame(kv, own, 300);
    expect(pick()!.day).toBeUndefined();
    clearSavedGame(kv, 'klondike');
    expect(pick()).toMatchObject({ day: '2026-12-24' });
  });

  it('two running Klondike games are not "not won" yet', () => {
    const d = emptyStats();
    for (let i = 0; i < 3; i++) recordStarted(d, 'klondike', 'draw1');
    recordWin(d, 'klondike', 'draw1', { timeMs: 1000, moves: 90 });
    expect(tileStats(d, 'klondike', 2)).toMatchObject({ played: 1, ratePct: 100 });
    expect(tileStats(d, 'klondike', true)).toMatchObject({ played: 2 });
  });
});

describe('address and texts', () => {
  it('#/daily/<day>[/<level>]; anything else is the start page', () => {
    const route = (day: string, level: DealLevel = 'easy') => ({ name: 'daily', day, level }) as const;
    // an old bookmark is Leicht, and Leicht keeps the old address
    for (const [hash, level] of [['#/daily/2026-12-24', 'easy'], ['#/daily/2026-12-24/medium', 'medium'], ['#/daily/2026-12-24/hard', 'hard']] as const) {
      expect(parseRoute(hash)).toEqual(route('2026-12-24', level));
      expect(routeHash(route('2026-12-24', level))).toBe(hash);
    }
    for (const h of ['#/daily', '#/daily/heute', '#/daily/2026-1-1', '#/daily/<b>', '#/daily/2026-12-24/extrem']) expect(parseRoute(h), h).toEqual({ name: 'launcher' });
    expect(sameRoute(route('2026-12-24'), route('2026-12-23'))).toBe(false);
    expect(sameRoute(route('2026-12-24'), route('2026-12-24', 'hard'))).toBe(false);
    expect(sameRoute(route('2026-12-24'), route('2026-12-24'))).toBe(true);
  });

  it('German dates', () => {
    const D = t.daily;
    const plain = (s: string): string => s.replace(/\u00a0/g, ' ');
    expect(plain(D.fmtWeekday('2026-12-24', '2026-12-24'))).toBe('Donnerstag, 24. Dezember');
    expect(plain(D.fmtWeekday('2026-12-24', '2027-01-02'))).toBe('Donnerstag, 24. Dezember 2026');
    expect(plain(D.fmtShort('2027-03-07'))).toBe('So, 7. März');
    expect(D.fmtMonth('2028-02')).toBe('Februar 2028');
    expect(D.tag('2026-09-05')).toBe('5. Sept.');
    expect(D.weekdays.map(([a]) => a).join(' ')).toBe('Mo Di Mi Do Fr Sa So');
    expect(D.count(12, 31)).toBe('12 von 31 geschafft');
    // the same names Intl knows
    for (let i = 0; i < 400; i++) {
      const date = new Date(`${dayAt(i)}T12:00:00Z`);
      expect(plain(D.fmtWeekday(dayAt(i), dayAt(i)))).toBe(date.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }));
    }
  });
});
