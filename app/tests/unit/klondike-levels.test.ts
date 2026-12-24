/** Leicht / Mittel / Schwer for Klondike: the shipped lists, the solver and the blind player they were made with. */

import { describe, expect, it } from 'vitest';
import klondikeLevels from '../../scripts/deals/games/klondike';
import { wins } from '../../scripts/deals/line';
import { playBlind } from '../../scripts/klondike-deals/playout';
import { winningLine } from '../../scripts/klondike-deals/prove';
import { dealOf } from '../../scripts/klondike-deals/replay';
import { unpackGaps } from '../../src/engine/deal-list';
import { klondike, normalizeOptions } from '../../src/games/klondike';
import { dailyDeal, DAILY_DAYS, dayAt } from '../../src/games/klondike/deals/daily';
import { solvableDeals } from '../../src/games/klondike/deals/solvable';
import { SOLVABLE } from '../../src/games/klondike/deals/solvable-list';
import { DEAL_LEVELS, type DealLevel } from '../../src/games/level';
import { checkLevels } from './level-helpers';
import { testRng } from './helpers';

const { lists, variants } = klondikeLevels;
const dealsOf = (key: string, level: DealLevel): number[] => unpackGaps(lists[key]?.[level] ?? '');

describe('Klondike', () => {
  checkLevels(
    'klondike',
    lists,
    {
      draw1: [1000, 1000, 1000],
      'draw1-p3': [1000, 1000, 1000],
      'draw1-p1': [506, 506, 795],
      draw3: [1000, 1000, 1000],
      'draw3-p3': [1000, 1000, 1000],
      'draw3-p1': [613, 613, 818],
    },
    Object.fromEntries(variants.map(({ options: o }) => [klondike.variantKey(o), o])),
  );

  it('fits "Nur lösbare Spiele": a deal of a level that this list knows is solvable there too', () => {
    for (const key of Object.keys(lists)) {
      const known = (SOLVABLE[key] as string).length * 6;
      for (const level of DEAL_LEVELS) for (const n of dealsOf(key, level)) if (n <= known) expect(solvableDeals(key)?.has(n), `${key} ${n}`).toBe(true);
    }
  });

  it('no deal of a level is the "Tagesaufgabe" of a day', () => {
    const daily = new Set(DEAL_LEVELS.flatMap((level) => Array.from({ length: DAILY_DAYS }, (_, i) => dailyDeal(dayAt(i), level))));
    for (const key of Object.keys(lists)) for (const level of DEAL_LEVELS) expect(dealsOf(key, level).filter((n) => daily.has(n))).toEqual([]);
  });
});

describe('how the lists were made', () => {
  it('solves listed deals again, move by move through the real rules', () => {
    for (const { options: o } of variants)
      for (const level of DEAL_LEVELS) {
        const n = dealsOf(klondike.variantKey(o), level)[100] as number;
        const r = winningLine(n, o);
        expect(r.status === 'solved' && wins(klondike, n, o, r.moves), `${klondike.variantKey(o)} ${n}`).toBe(true);
      }
  });

  it('the blind player wins more, or gets further, the easier the level', () => {
    for (const v of variants) {
      const key = klondike.variantKey(v.options);
      const ease = DEAL_LEVELS.map((level) => {
        const deals = dealsOf(key, level).slice(0, 60);
        const random = testRng(11).next;
        let sum = 0;
        for (const n of deals) {
          const play = klondikeLevels.blind(n, v.options);
          for (let i = 0; i < 20; i++) {
            const { won, left } = play(random);
            sum += Number(won) - left / 52;
          }
        }
        return sum / deals.length / 20;
      }) as [number, number, number];
      expect(ease[0] - ease[1], `${key} ${ease.join(' ')}`).toBeGreaterThan(0.08);
      expect(ease[1] - ease[2], `${key} ${ease.join(' ')}`).toBeGreaterThan(0.08);
    }
  });

  it('the blind player keeps to the passes, and never wins a deal proved unwinnable', () => {
    const random = testRng(5).next;
    const share = (passes: 1 | 3 | 'unlimited'): number => {
      let won = 0;
      for (let n = 1; n <= 60; n++) for (let i = 0; i < 20; i++) if (!playBlind(dealOf(n, normalizeOptions({})), normalizeOptions({ draw: 1, passes }), random)) won++;
      return won;
    };
    expect(share(1)).toBeLessThan(share(3) / 2);
    expect(share(3)).toBeLessThanOrEqual(share('unlimited') * 1.15);
    const strict = normalizeOptions({ draw: 3, passes: 1 });
    let no = 0;
    for (let n = 1; n <= 40; n++) {
      if (winningLine(n, strict).status !== 'unsolvable') continue;
      no++;
      for (let i = 0; i < 50; i++) expect(playBlind(dealOf(n, strict), strict, random), `deal ${n}`).toBeGreaterThan(0);
    }
    expect(no).toBeGreaterThan(20);
  });
});
