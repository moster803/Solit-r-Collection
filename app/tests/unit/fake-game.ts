/**
 * A tiny fake GameModule for generic features only some games use (numbered deals, solver,
 * whyNot). Three cards, piles a / b / home: a card moves from a or b to any other pile;
 * the game is won when every card is on 'home'. Options: { level: 1 | 2 } (default 1).
 */

import { moveCards, type Effect } from '../../src/engine/moves';
import { createState, type GameState } from '../../src/engine/state';
import type { GameModule, SolveBudget, SolveResult } from '../../src/games/types';

export interface FakeOptions {
  level: 1 | 2;
}

export const FAKE_PILES = ['a', 'b', 'home'];

export type FakeGame = GameModule<FakeOptions> & { solveCalls: { budget: SolveBudget }[] };

export function fakeGame(extra: Partial<GameModule<FakeOptions>> = {}): FakeGame {
  const solveCalls: { budget: SolveBudget }[] = [];
  const g: FakeGame = {
    id: 'fake',
    rulesVersion: 1,
    dealVersion: 1,
    meta: { title: 'Fake', description: 'Test', decks: 1, category: 'freecell', difficulty: 1, minutes: 1 },
    options: [],
    defaultOptions: { level: 1 },
    normalizeOptions: (raw) => ({ level: (raw as FakeOptions | undefined)?.level === 2 ? 2 : 1 }),
    variantKey: (o) => `level${o.level}`,
    variantLabel: (o) => `Stufe ${o.level}`,
    nCards: 3,
    pileIds: () => FAKE_PILES,
    layout: () => ({ orientation: 'portrait', cols: 3, rows: 1, cardAspect: 1.4, piles: [] }),
    deal: (seed) => {
      const s = createState(3, FAKE_PILES);
      (s.piles.a as number[]).push(0, 1);
      (s.piles.b as number[]).push(2);
      s.faceUp.fill(1);
      s.counters.seed = seed;
      return s;
    },
    canPickUp: (s, pile, index) => pile !== 'home' && index === (s.piles[pile] ?? []).length - 1,
    canDrop: (s, from, index, to) => from !== to && g.canPickUp(s, from, index, { level: 1 }),
    isLegal: (s, m) => m.t === 'move' && g.canDrop(s, m.from, m.index, m.to, { level: 1 }),
    apply: (s, m): Effect[] => (m.t === 'move' ? [moveCards(s, m.from, m.index, m.to)] : []),
    legalMoves: (s) =>
      ['a', 'b'].flatMap((from) => {
        const n = (s.piles[from] ?? []).length;
        return n ? FAKE_PILES.filter((to) => to !== from).map((to) => ({ t: 'move' as const, from, index: n - 1, to })) : [];
      }),
    isWon: (s: GameState) => (s.piles.home ?? []).length === 3,
    solve: (s, _o, budget): SolveResult => {
      solveCalls.push({ budget });
      const moves = ['a', 'b'].flatMap((from) => (s.piles[from] ?? []).map((_, i, arr) => ({ t: 'move' as const, from, index: arr.length - 1 - i, to: 'home' })));
      return { status: 'solved', moves, nodes: moves.length };
    },
    solveCalls,
    ...extra,
  };
  return g;
}
