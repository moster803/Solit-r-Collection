/** "Tagesaufgabe": which deal belongs to a day. These numbers must NEVER change in a later version. */

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { localDay } from '../../src/achievements';
import { normalizeOptions } from '../../src/games/klondike';
import { DAILY_DAYS, DAILY_START, dailyDeal, dayAt, dayIndex } from '../../src/games/klondike/deals/daily';
import { SOLVABLE, SOLVABLE_FIRST } from '../../src/games/klondike/deals/solvable-list';
import { DEAL_LEVELS, type DealLevel } from '../../src/games/level';
import { blindWinRate } from '../../scripts/klondike-deals/playout';
import { dealOf, textWins } from '../../scripts/klondike-deals/replay';
import { fixture, testRng } from './helpers';

type Solved = { day: string; deal: number; one: string; three: string }[];
const { daily, dailyLevels } = fixture<{ daily: Solved; dailyLevels: { medium: Solved; hard: Solved } }>('klondike-solutions.json');
const days = Array.from({ length: DAILY_DAYS }, (_, i) => dayAt(i));
const sha = (level?: DealLevel): string => createHash('sha256').update(days.map((d) => `${d} ${dailyDeal(d, level)}`).join('\n')).digest('hex');

describe('dailyDeal', () => {
  it('golden: the deal of a day', () => {
    expect(Object.fromEntries(['2026-01-01', '2026-01-02', '2026-12-24', '2027-02-28', '2028-02-29', '2035-12-31', '2045-12-31'].map((d) => [d, dailyDeal(d)]))).toEqual({
      '2026-01-01': 100_004,
      '2026-01-02': 100_005,
      '2026-12-24': 101_826,
      '2027-02-28': 102_176,
      '2028-02-29': 103_843,
      '2035-12-31': 117_125,
      '2045-12-31': 134_248,
    });
  });

  it('golden: all of them (if this fails, players would get another deal for a day they know)', () => {
    // 20 years, 1 January 2026 to 31 December 2045
    expect(DAILY_DAYS).toBe(7305);
    expect([days[0], days.at(-1)]).toEqual([DAILY_START, '2045-12-31']);
    expect(sha()).toBe('bff1d2fa5beb1a143e40c4e772cd9e8ede48e5d7694d3fc37e97d5e2bd7b570a');
  });

  it('golden: Mittel and Schwer; without a level, or with Leicht, a day has the deal it always had', () => {
    const some = (level: DealLevel): unknown => Object.fromEntries(['2026-01-01', '2026-01-02', '2026-12-24', '2027-02-28', '2028-02-29', '2035-12-31', '2045-12-31'].map((d) => [d, dailyDeal(d, level)]));
    expect(some('medium')).toEqual({
      '2026-01-01': 300_017,
      '2026-01-02': 300_022,
      '2026-12-24': 309_365,
      '2027-02-28': 311_384,
      '2028-02-29': 320_909,
      '2035-12-31': 400_358,
      '2045-12-31': 502_590,
    });
    expect(some('hard')).toEqual({
      '2026-01-01': 300_114,
      '2026-01-02': 300_174,
      '2026-12-24': 308_256,
      '2027-02-28': 310_003,
      '2028-02-29': 318_280,
      '2035-12-31': 389_289,
      '2045-12-31': 475_232,
    });
    expect(sha('easy')).toBe(sha());
    expect(sha('medium')).toBe('ede17cb9358c319fabad1d8487abeb2e9288d3ac56931c0195627506932e1098');
    expect(sha('hard')).toBe('58b9abb60dd56bc45539e10024070d101165e353d5d514d4ceb14d4756407b55');
  });

  it('every day has three deals of its own, none of them from the lists of "Nur lösbare Spiele"', () => {
    const deals = DEAL_LEVELS.flatMap((level) => days.map((d) => dailyDeal(d, level) as number));
    expect(deals.every(Number.isInteger)).toBe(true);
    expect(new Set(deals).size).toBe(3 * DAILY_DAYS);
    const last = SOLVABLE_FIRST + Math.max(...Object.values(SOLVABLE).map((x) => x.length * 6));
    expect(Math.min(...deals)).toBeGreaterThan(last);
  });

  it('after the last day the lists start again', () => {
    expect(dayAt(DAILY_DAYS)).toBe('2046-01-01');
    expect(dailyDeal('2046-01-01')).toBe(dailyDeal('2026-01-01'));
    expect(dailyDeal('2046-03-01')).toBe(dailyDeal(dayAt((dayIndex('2046-03-01') as number) - DAILY_DAYS)));
    expect(dailyDeal('2099-12-31')).toBeGreaterThan(0);
    for (const level of ['medium', 'hard'] as const) {
      expect(dailyDeal('2046-01-01', level)).toBe(dailyDeal('2026-01-01', level));
      expect(dailyDeal('2099-12-31', level)).toBeGreaterThan(0);
    }
  });

  it('no deal before 1 January 2026, none for what is not a day', () => {
    for (const d of ['2025-12-31', '1999-01-01', '2026-02-30', '2027-02-29', '2026-13-01', '2026-1-1', '', '2026-01-01T00:00', 'heute']) for (const level of [undefined, ...DEAL_LEVELS]) expect(dailyDeal(d, level), d).toBeNull();
  });

  it('day arithmetic: one step per calendar day, over leap years and clock changes', () => {
    expect(dayIndex('2026-01-01')).toBe(0);
    expect(dayIndex('2025-12-31')).toBe(-1);
    expect(dayIndex('2027-01-01')).toBe(365);
    expect(dayIndex('2029-01-01')).toBe(365 * 3 + 1);
    days.forEach((d, i) => expect(dayIndex(d)).toBe(i));
    // the player's local day decides, also just after midnight and on days with a clock change
    for (const [y, m, d] of [[2026, 2, 29], [2026, 9, 25], [2026, 0, 1]] as const) {
      for (const h of [0, 3, 23]) expect(localDay(new Date(y, m, d, h, 30))).toBe(dayAt(Math.round(Date.UTC(y, m, d) / 86_400_000 - Date.UTC(2026, 0, 1) / 86_400_000)));
    }
  });

  it('sample: the deal is won through the real rules with 1 card and with 3 cards', () => {
    expect([daily.length, dailyLevels.medium.length, dailyLevels.hard.length]).toEqual([25, 15, 15]);
    for (const [level, sample] of [['easy', daily], ['medium', dailyLevels.medium], ['hard', dailyLevels.hard]] as const)
      for (const x of sample) {
        expect(dailyDeal(x.day, level)).toBe(x.deal);
        expect(textWins(x.deal, normalizeOptions({ draw: 1 }), x.one), `${level} ${x.day}, 1 card`).toBe(true);
        expect(textWins(x.deal, normalizeOptions({ draw: 3 }), x.three), `${level} ${x.day}, 3 cards`).toBe(true);
      }
  });

  it('Mittel is harder than Leicht and Schwer harder than Mittel, with 1 card and with 3', () => {
    for (const draw of [1, 3] as const) {
      const o = normalizeOptions({ draw });
      const random = testRng(3).next;
      const [easy, medium, hard] = DEAL_LEVELS.map((level) => {
        const some = days.filter((_, i) => i % 100 === 0);
        return some.reduce((a, d) => a + blindWinRate(dealOf(dailyDeal(d, level) as number, o), o, 30, random), 0) / some.length;
      }) as [number, number, number];
      expect(easy, `${draw}: ${easy} ${medium} ${hard}`).toBeGreaterThan(medium * 1.5);
      expect(medium, `${draw}: ${easy} ${medium} ${hard}`).toBeGreaterThan(hard + 0.05);
    }
  });
});
