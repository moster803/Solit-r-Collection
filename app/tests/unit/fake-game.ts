/**
 * A tiny fake GameModule for generic features only some games use (numbered deals, solver,
 * whyNot, forced follow-ups, face tables). Three cards, piles a / b / home: a card moves from a
 * or b to any other pile; the game is won when every card is on 'home'. Options:
 * { level: 1 | 2 } (default 1). `fakeFollowGame` adds `followUp` and `faces`.
 */

import type { FaceTable } from '../../src/engine/card';
import { moveCards, type Effect, type Move } from '../../src/engine/moves';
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

/** The forced follow-up of `fakeFollowGame`: a full pile 'b' (2 cards) goes home in one move. */
export const COLLECT: Move = { t: 'move', from: 'b', index: 0, to: 'home' };

/** Faces of `fakeFollowGame`: level 1 shows every card as a spade of its rank (Spider-like). */
export const FAKE_FACES: Record<1 | 2, FaceTable> = { 1: [0, 1, 2], 2: [13, 27, 41] };

/**
 * `fakeGame` plus a Spider-like forced follow-up: whenever pile 'b' holds exactly 2 cards, both
 * go to 'home' (`COLLECT`, legal only then; a player can never play it) — and a face table.
 * Deal a [0, 1], b [2]: playing a[1] → b triggers the follow-up.
 */
export function fakeFollowGame(extra: Partial<GameModule<FakeOptions>> = {}): FakeGame {
  const base = fakeGame();
  const full = (s: GameState): boolean => (s.piles.b ?? []).length === 2;
  const isCollect = (m: Move): boolean => m.t === 'move' && m.from === 'b' && m.index === 0 && m.to === 'home';
  return fakeGame({
    isLegal: (s, m, o) => (isCollect(m) && full(s)) || base.isLegal(s, m, o),
    followUp: (s) => (full(s) ? COLLECT : null),
    faces: (o) => FAKE_FACES[o.level],
    ...extra,
  });
}
