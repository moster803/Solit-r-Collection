/** Leicht / Mittel / Schwer for FreeCell: the shipped lists and the short-sighted player they were made with. */

import { describe, expect, it } from 'vitest';
import freecellLevels from '../../scripts/deals/games/freecell';
import { wins } from '../../scripts/deals/line';
import { unpackGaps } from '../../src/engine/deal-list';
import { UNSOLVABLE_4, freecell } from '../../src/games/freecell';
import { DEAL_LEVELS, type DealLevel } from '../../src/games/level';
import { checkLevels } from './level-helpers';
import { testRng } from './helpers';

const { lists, variants } = freecellLevels;
const dealsOf = (key: string, level: DealLevel): number[] => unpackGaps(lists[key]?.[level] ?? '');

describe('FreeCell', () => {
  checkLevels('freecell', lists, { cells4: [1000, 1000, 1000], cells3: [951, 951, 1000], cells2: [780, 780, 1000] }, { cells4: { cells: 4 }, cells3: { cells: 3 }, cells2: { cells: 2 } });

  it('no known unsolvable deal, with 3 and 2 cells either', () => {
    for (const key of Object.keys(lists)) for (const level of DEAL_LEVELS) expect(dealsOf(key, level).filter((n) => UNSOLVABLE_4.includes(n))).toEqual([]);
  });
});

describe('how the lists were made', () => {
  it('solves listed deals again, move by move through the real rules', () => {
    for (const { options: o } of variants)
      for (const level of DEAL_LEVELS)
        for (const n of dealsOf(freecell.variantKey(o), level).slice(200, 205)) {
          const r = freecellLevels.solve(n, o);
          expect(r.status === 'solved' && wins(freecell, n, o, r.moves), `${freecell.variantKey(o)} ${n}`).toBe(true);
        }
  });

  it('the short-sighted player wins more, or gets further, the easier the level', () => {
    for (const v of variants) {
      const key = freecell.variantKey(v.options);
      const ease = DEAL_LEVELS.map((level) => {
        const deals = dealsOf(key, level).slice(0, 40);
        const random = testRng(11).next;
        let sum = 0;
        for (const n of deals) {
          const play = freecellLevels.blind(n, v.options);
          for (let i = 0; i < 10; i++) {
            const { won, left } = play(random);
            sum += Number(won) - left / 52;
          }
        }
        return sum / deals.length / 10;
      }) as [number, number, number];
      expect(ease[0] - ease[1], `${key} ${ease.join(' ')}`).toBeGreaterThan(0.05);
      expect(ease[1] - ease[2], `${key} ${ease.join(' ')}`).toBeGreaterThan(0.05);
    }
  });

  it('he never wins a deal proved unwinnable (2 cells)', () => {
    const o = freecell.normalizeOptions({ cells: 2 });
    const random = testRng(5).next;
    let no = 0;
    for (let n = 1; n <= 30; n++) {
      if (freecellLevels.solve(n, o).status !== 'unsolvable') continue;
      no++;
      const play = freecellLevels.blind(n, o);
      for (let i = 0; i < 30; i++) expect(play(random).won, `deal ${n}`).toBe(false);
    }
    expect(no).toBeGreaterThan(2);
  });
});
