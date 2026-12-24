/** Leicht / Mittel / Schwer for the quick games: the shipped lists, the solvers and the blind players they were made with. */

import { describe, expect, it } from 'vitest';
import type { LevelGame } from '../../scripts/deals/frame';
import golfLevels from '../../scripts/deals/games/golf';
import pyramidLevels from '../../scripts/deals/games/pyramid';
import tripeaksLevels from '../../scripts/deals/games/tripeaks';
import { wins } from '../../scripts/deals/line';
import { unpackGaps } from '../../src/engine/deal-list';
import { mulberry32 } from '../../src/engine/rng';
import { DEAL_LEVELS } from '../../src/games/level';
import { checkLevels } from './level-helpers';

describe('TriPeaks', () => {
  checkLevels('tripeaks', tripeaksLevels.lists, { wrap: [1000, 1000, 1000], nowrap: [1000, 1000, 1000] }, { wrap: { wrap: true }, nowrap: { wrap: false } });
});

describe('Golf', () => {
  checkLevels(
    'golf',
    golfLevels.lists,
    { wrap: [1000, 1000, 1000], queen: [1000, 1000, 1000], stop: [1000, 1000, 1000] },
    { wrap: { kings: 'wrap' }, queen: { kings: 'queen' }, stop: { kings: 'stop' } },
  );
});

describe('Pyramide', () => {
  checkLevels('pyramid', pyramidLevels.lists, { p1: [985, 984, 1000], p3: [1000, 1000, 1000], pu: [1000, 1000, 1000] }, { p1: { passes: 1 }, p3: { passes: 3 }, pu: { passes: 0 } });
});

describe('how the lists were made', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const games: LevelGame<any>[] = [tripeaksLevels, golfLevels, pyramidLevels];

  it('solves listed deals again, move by move through the real rules', () => {
    for (const g of games)
      for (const { options: o } of g.variants)
        for (const level of DEAL_LEVELS)
          for (const n of unpackGaps(g.lists[g.game.variantKey(o)]?.[level] ?? '').slice(100, 103)) {
            const r = g.solve(n, o);
            expect(r.status === 'solved' && wins(g.game, n, o, r.moves), `${g.game.id} ${g.game.variantKey(o)} ${n}`).toBe(true);
          }
  });

  it('a deal the blind player wins is never called unwinnable', () => {
    let no = 0;
    for (const g of games)
      for (const { options: o } of g.variants)
        for (let n = 1; n <= 10; n++) {
          if (g.solve(n, o).status === 'solved') continue;
          no++;
          const play = g.blind(n, o);
          const random = mulberry32(n);
          for (let i = 0; i < 100; i++) expect(play(random).won, `${g.game.id} ${g.game.variantKey(o)} ${n}`).toBe(false);
        }
    expect(no).toBeGreaterThan(15);
  });

  it('the blind player gets further the easier the level', () => {
    for (const g of games)
      for (const { options: o } of g.variants) {
        const left = DEAL_LEVELS.map((level) => {
          let sum = 0;
          for (const n of unpackGaps(g.lists[g.game.variantKey(o)]?.[level] ?? '').slice(0, 40)) {
            const play = g.blind(n, o);
            const random = mulberry32(n);
            for (let i = 0; i < 25; i++) sum += play(random).left / 1000;
          }
          return sum;
        }) as [number, number, number];
        // cards left on average: at least one more from level to level
        expect(left[1] - left[0], `${g.game.id} ${g.game.variantKey(o)} ${left.join(' ')}`).toBeGreaterThan(0.8);
        expect(left[2] - left[1], `${g.game.id} ${g.game.variantKey(o)} ${left.join(' ')}`).toBeGreaterThan(0.8);
      }
  });
});
