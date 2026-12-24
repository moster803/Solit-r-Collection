/** Klondike for the level generator (../frame.ts): the solver and the blind player of ../../klondike-deals/. */

import { LEVELS } from '../../../src/games/klondike/deals/levels-list';
import { SOLVABLE, SOLVABLE_FIRST } from '../../../src/games/klondike/deals/solvable-list';
import { solvableDeals } from '../../../src/games/klondike/deals/solvable';
import { DAILY_BEFORE } from '../../../src/games/klondike/deals/daily-list';
import { DAILY_DAYS, dailyDeal, dayAt } from '../../../src/games/klondike/deals/daily';
import { klondike, normalizeOptions, type KlondikeOptions } from '../../../src/games/klondike';
import { FOUNDATIONS, piles } from '../../../src/games/klondike/rules';
import { playBlind } from '../../klondike-deals/playout';
import { winningLine } from '../../klondike-deals/prove';
import { dealOf } from '../../klondike-deals/replay';
import type { LevelGame, LevelVariant } from '../frame';

const DAILY_LAST = dailyDeal(dayAt(DAILY_DAYS - 1)) as number;

/**
 * The lists of "Nur lösbare Spiele" already say which of their deals can be won: the others are left
 * out unseen (the listed ones are proved again all the same). The deals of the "Tagesaufgabe" are no
 * deals of a level.
 */
function variant(options: Partial<KlondikeOptions>, deals: number): LevelVariant<KlondikeOptions> {
  const o = normalizeOptions(options);
  const key = klondike.variantKey(o);
  const known = SOLVABLE_FIRST + (SOLVABLE[key] as string).length * 6;
  return {
    options: o,
    deals,
    candidate: (n) => (n < known ? solvableDeals(key)?.has(n) === true : n <= DAILY_BEFORE || n > DAILY_LAST),
  };
}

const plug: LevelGame<KlondikeOptions> = {
  version: 1,
  game: klondike,
  lists: LEVELS,
  variants: [
    variant({ draw: 1 }, 6_000),
    variant({ draw: 1, passes: 3 }, 6_500),
    variant({ draw: 1, passes: 1 }, 22_000),
    variant({ draw: 3 }, 8_000),
    variant({ draw: 3, passes: 3 }, 12_500),
    variant({ draw: 3, passes: 1 }, 190_000),
  ],
  solve: winningLine,
  blind: (seed, o) => {
    const deal = dealOf(seed, o);
    return (random) => {
      const left = playBlind(deal, o, random);
      return { won: !left, left };
    };
  },
  left: (s) => 52 - FOUNDATIONS.reduce((a, f) => a + piles(s, f).length, 0),
};
export default plug;
