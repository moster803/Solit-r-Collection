/**
 * Yukon deals (docs/analyse/yukon-erfolge.md §3): the golden deals #1, #617 and #1 000 000, 52
 * unique cards, the face pattern, determinism, the first 28 cards = Klondike's deal, the options
 * do not change the deal, numbered-deal range and random seeds.
 */

import { describe, expect, it } from 'vitest';
import { deal as klondikeDeal } from '../../src/games/klondike';
import { DEFAULT_OPTIONS as KLONDIKE_DEFAULTS } from '../../src/games/klondike/options';
import { yukon } from '../../src/games/yukon';
import { DEAL_MAX, DEAL_MIN, deal, randomDeal } from '../../src/games/yukon/deal';
import { FOUNDATIONS, HOLD, TABLEAU, hiddenCount, validateState } from '../../src/games/yukon/rules';
import { cardsConserved, testRng } from './helpers';
import { classic, russian } from './yukon-helpers';

const GOLDEN: Record<number, number[][]> = {
  1: [[32], [0, 51, 38, 33, 22, 31], [26, 18, 15, 45, 49, 35, 43], [48, 42, 9, 47, 27, 3, 29, 10], [46, 19, 39, 25, 1, 4, 11, 6, 23], [13, 20, 17, 37, 12, 21, 14, 34, 41, 44], [28, 5, 2, 36, 16, 7, 30, 8, 40, 50, 24]],
  617: [[1], [32, 13, 34, 37, 20, 49], [50, 21, 15, 24, 48, 41, 47], [14, 23, 7, 36, 38, 42, 18, 51], [0, 40, 28, 8, 22, 10, 25, 39, 29], [26, 44, 12, 33, 43, 17, 30, 4, 2, 11], [6, 46, 9, 27, 35, 31, 16, 19, 5, 45, 3]],
  1000000: [[14], [42, 29, 50, 12, 40, 6], [8, 47, 16, 41, 22, 20, 18], [35, 19, 46, 7, 37, 44, 30, 1], [25, 51, 28, 3, 33, 21, 9, 36, 10], [32, 11, 43, 34, 0, 26, 5, 45, 27, 31], [38, 49, 15, 24, 2, 17, 4, 48, 23, 39, 13]],
};

describe('Yukon deal', () => {
  for (const [n, cols] of Object.entries(GOLDEN)) {
    it(`golden deal #${n}: exact columns, the first j cards of column j face down`, () => {
      const s = deal(Number(n), classic);
      TABLEAU.forEach((t, j) => {
        expect(s.piles[t]).toEqual(cols[j]);
        const p = s.piles[t] as number[];
        p.forEach((c, i) => expect(s.faceUp[c], `${t}[${i}]`).toBe(i < j ? 0 : 1));
      });
      for (const f of FOUNDATIONS) expect(s.piles[f]).toEqual([]);
      expect(Object.keys(s.piles).sort()).toEqual([...FOUNDATIONS, ...TABLEAU].sort());
      expect(s.counters[HOLD]).toBe(0);
      expect(s.moves).toBe(0);
      expect(s.started).toBe(false);
      expect(s.won).toBe(false);
    });
  }

  it('52 unique cards, 21 face down, 31 face up, columns of 1, 6, 7 … 11 cards, valid', () => {
    const r = testRng(52);
    for (let k = 0; k < 200; k++) {
      const seed = DEAL_MIN + r.int(DEAL_MAX);
      const s = deal(seed, classic);
      expect(cardsConserved(s, 52)).toBe(true);
      expect(TABLEAU.map((t) => (s.piles[t] as number[]).length)).toEqual([1, 6, 7, 8, 9, 10, 11]);
      expect(hiddenCount(s)).toBe(21);
      expect([...s.faceUp].filter((x) => x === 1)).toHaveLength(31);
      expect(validateState(s)).toBe(true);
    }
  });

  it('deterministic; the options do not change the deal; the first 28 cards equal Klondike’s deal', () => {
    for (const seed of [1, 2, 617, 4711, 11982, 999_999, 1_000_000]) {
      const a = deal(seed, classic);
      expect(deal(seed, classic)).toEqual(a);
      expect(deal(seed, russian)).toEqual(a);
      expect(yukon.deal(seed, russian)).toEqual(a);
      const k = klondikeDeal(seed, KLONDIKE_DEFAULTS);
      TABLEAU.forEach((t, j) => {
        const kp = k.piles[t] as number[];
        expect((a.piles[t] as number[]).slice(0, j + 1)).toEqual(kp);
        kp.forEach((c) => expect(a.faceUp[c]).toBe(k.faceUp[c]));
      });
    }
    expect(deal(1, classic)).not.toEqual(deal(2, classic));
  });

  it('numbered deals 1 … 1 000 000; random seeds stay in range', () => {
    expect(yukon.dealRange).toEqual({ min: 1, max: 1_000_000 });
    expect(randomDeal(classic, () => 0)).toBe(1);
    expect(randomDeal(classic, () => 0.999_999_999)).toBe(1_000_000);
    expect(randomDeal(classic, () => 0.5)).toBe(500_001);
    expect(randomDeal(classic, () => Number.NaN)).toBe(1);
    const r = testRng(7);
    for (let k = 0; k < 1000; k++) {
      const n = yukon.randomSeed?.(classic, r.next) ?? 0;
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(1_000_000);
    }
  });
});
