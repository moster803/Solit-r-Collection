/** Leicht / Mittel / Schwer for Spider and Yukon: the shipped lists, the solvers and the blind players they were made with. */

import { describe, expect, it } from 'vitest';
import type { LevelGame } from '../../scripts/deals/frame';
import spiderLevels from '../../scripts/deals/games/spider';
import yukonLevels from '../../scripts/deals/games/yukon';
import { wins } from '../../scripts/deals/line';
import { unpackGaps } from '../../src/engine/deal-list';
import { mulberry32 } from '../../src/engine/rng';
import { DEAL_LEVELS, type DealLevel } from '../../src/games/level';
import { normalizeOptions } from '../../src/games/yukon';
import { checkLevels } from './level-helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const games: LevelGame<any>[] = [spiderLevels, yukonLevels];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dealsOf = (g: LevelGame<any>, o: object, level: DealLevel): number[] => unpackGaps(g.lists[g.game.variantKey(o)]?.[level] ?? '');

describe('Spider', () => {
  checkLevels('spider', spiderLevels.lists, { suits1: [1000, 1000, 1000], suits2: [1000, 999, 999], suits4: [985, 985, 985] }, { suits1: { suits: 1 }, suits2: { suits: 2 }, suits4: { suits: 4 } });
});

describe('Yukon', () => {
  checkLevels('yukon', yukonLevels.lists, { classic: [952, 952, 952], russian: [1000, 1000, 1000] }, { classic: { variant: 'classic' }, russian: { variant: 'russian' } });
});

describe('how the lists were made', () => {
  it('solves listed deals again, move by move through the real rules', () => {
    for (const g of games)
      for (const { options: o } of g.variants)
        for (const level of DEAL_LEVELS)
          for (const n of dealsOf(g, o, level).slice(100, 102)) {
            const r = g.solve(n, o);
            expect(r.status === 'solved' && wins(g.game, n, o, r.moves), `${g.game.id} ${g.game.variantKey(o)} ${n}`).toBe(true);
          }
  });

  it('a deal of Russisch proved unwinnable is never won by the blind player', () => {
    const o = normalizeOptions({ variant: 'russian' });
    let no = 0;
    for (let n = 1; n <= 80; n++) {
      if (yukonLevels.solve(n, o).status !== 'unsolvable') continue;
      no++;
      const play = yukonLevels.blind(n, o);
      const random = mulberry32(n);
      for (let i = 0; i < 100; i++) expect(play(random).won, `deal ${n}`).toBe(false);
    }
    expect(no).toBeGreaterThan(60);
  });

  it('the blind player wins more, or sees more cards, the easier the level', () => {
    for (const g of games)
      for (const { options: o } of g.variants) {
        const ease = DEAL_LEVELS.map((level) => {
          const deals = dealsOf(g, o, level).slice(0, 12);
          let sum = 0;
          for (const n of deals) {
            const play = g.blind(n, o);
            const random = mulberry32(n);
            for (let i = 0; i < 5; i++) {
              const { won, left } = play(random);
              sum += g.ease?.({ won: Number(won), left }) ?? 0;
            }
          }
          return sum / deals.length / 5;
        }) as [number, number, number];
        expect(ease[0] - ease[1], `${g.game.id} ${g.game.variantKey(o)} ${ease.join(' ')}`).toBeGreaterThan(0.15);
        expect(ease[1] - ease[2], `${g.game.id} ${g.game.variantKey(o)} ${ease.join(' ')}`).toBeGreaterThan(0.15);
      }
  });
});
