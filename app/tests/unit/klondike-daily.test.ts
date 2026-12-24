/** "Tagesaufgabe": which deal belongs to a day. These numbers must NEVER change in a later version. */

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { localDay } from '../../src/achievements';
import { normalizeOptions } from '../../src/games/klondike';
import { DAILY_DAYS, DAILY_START, dailyDeal, dayAt, dayIndex } from '../../src/games/klondike/deals/daily';
import { SOLVABLE, SOLVABLE_FIRST } from '../../src/games/klondike/deals/solvable-list';
import { textWins } from '../../scripts/klondike-deals/replay';
import { fixture } from './helpers';

const { daily } = fixture<{ daily: { day: string; deal: number; one: string; three: string }[] }>('klondike-solutions.json');
const days = Array.from({ length: DAILY_DAYS }, (_, i) => dayAt(i));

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
    const text = days.map((d) => `${d} ${dailyDeal(d)}`).join('\n');
    expect(createHash('sha256').update(text).digest('hex')).toBe('bff1d2fa5beb1a143e40c4e772cd9e8ede48e5d7694d3fc37e97d5e2bd7b570a');
  });

  it('every day has its own deal, none of them from the lists of "Nur lösbare Spiele"', () => {
    const deals = days.map((d) => dailyDeal(d) as number);
    expect(new Set(deals).size).toBe(DAILY_DAYS);
    const last = SOLVABLE_FIRST + Math.max(...Object.values(SOLVABLE).map((x) => x.length * 6));
    expect(Math.min(...deals)).toBeGreaterThan(last);
  });

  it('after the last day the list starts again', () => {
    expect(dayAt(DAILY_DAYS)).toBe('2046-01-01');
    expect(dailyDeal('2046-01-01')).toBe(dailyDeal('2026-01-01'));
    expect(dailyDeal('2046-03-01')).toBe(dailyDeal(dayAt((dayIndex('2046-03-01') as number) - DAILY_DAYS)));
    expect(dailyDeal('2099-12-31')).toBeGreaterThan(0);
  });

  it('no deal before 1 January 2026, none for what is not a day', () => {
    for (const d of ['2025-12-31', '1999-01-01', '2026-02-30', '2027-02-29', '2026-13-01', '2026-1-1', '', '2026-01-01T00:00', 'heute']) expect(dailyDeal(d), d).toBeNull();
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
    expect(daily.length).toBeGreaterThanOrEqual(25);
    for (const x of daily) {
      expect(dailyDeal(x.day)).toBe(x.deal);
      expect(textWins(x.deal, normalizeOptions({ draw: 1 }), x.one), `${x.day}, 1 card`).toBe(true);
      expect(textWins(x.deal, normalizeOptions({ draw: 3 }), x.three), `${x.day}, 3 cards`).toBe(true);
    }
  });
});
