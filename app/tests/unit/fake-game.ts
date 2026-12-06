/**
 * A tiny fake GameModule for generic features only some games use (numbered deals, solver,
 * whyNot, forced follow-ups, face tables). Three cards, piles a / b / home: a card moves from a
 * or b to any other pile; the game is won when every card is on 'home'. Options:
 * { level: 1 | 2 } (default 1). `fakeFollowGame` adds `followUp` and `faces`.
 */

import type { FaceTable } from '../../src/engine/card';
import { flipCard, moveCards, setCounter, type Effect, type Move } from '../../src/engine/moves';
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

/* ------------------------------------------------------------------ quick-game fake */

export interface QuickFakeOptions {
  /** 2 = rounds of 3 holes (`holes`). */
  level: 1 | 2;
}

/** Piles of `fakeQuickGame`: four single-card positions (p0 covered by p1), stock, waste. */
export const QUICK_PILES = ['p0', 'p1', 'p2', 'p3', 'stock', 'waste'];

const isPos = (p: string): boolean => p === 'p0' || p === 'p1' || p === 'p2' || p === 'p3';
const top = (s: GameState, p: string): number | undefined => (s.piles[p] ?? []).at(-1);

/**
 * A tiny TriPeaks/Pyramide-like game for the generic quick-game hooks (`ownTap`, `'select'`,
 * `isOver`, `result`, `chain`, `holes`, `whyNot` 'covered' / 'stockEmpty'). Cards 0…5.
 * Deal: p0 [1], p1 [3] (covers p0), p2 [5], p3 [0], waste [2], stock [4].
 * - a free position card (p0 only when p1 is empty) goes onto the waste when its id differs from
 *   the waste top by one; chain + 1, score + 10 · chain;
 * - p2's card never plays to the waste: it pairs with a free p0/p1/p3 card (both go onto the
 *   waste, the partner on top) — `tapAction` answers 'select' for it while two or more partners
 *   are free, the pair when only one is;
 * - draw: stock top onto the waste, chain 0; won when p0…p2 are empty; over when not won, the
 *   stock is empty and nothing plays.
 */
export function fakeQuickGame(extra: Partial<GameModule<QuickFakeOptions>> = {}): GameModule<QuickFakeOptions> {
  const free = (s: GameState, p: string): boolean => isPos(p) && top(s, p) !== undefined && (p !== 'p0' || top(s, 'p1') === undefined);
  const toWaste = (s: GameState, p: string): boolean => {
    const c = top(s, p);
    const w = top(s, 'waste');
    return p !== 'p2' && free(s, p) && c !== undefined && w !== undefined && Math.abs(c - w) === 1;
  };
  const partners = (s: GameState, p: string): string[] => (p === 'p2' && free(s, 'p2') ? ['p0', 'p1', 'p3'].filter((q) => free(s, q)) : []);
  const legal = (s: GameState, m: Move): boolean => {
    if (s.won) return false;
    if (m.t === 'draw') return (s.piles.stock ?? []).length > 0;
    if (m.t !== 'move') return false;
    if (m.to === 'waste') return toWaste(s, m.from) && m.index === 0;
    return m.from === 'p2' && m.index === 0 && partners(s, 'p2').includes(m.to);
  };
  const g: GameModule<QuickFakeOptions> = {
    id: 'quickfake',
    rulesVersion: 1,
    dealVersion: 1,
    meta: { title: 'Kette', description: 'Test', decks: 1, category: 'chain', difficulty: 1, minutes: 1 },
    options: [],
    defaultOptions: { level: 1 },
    normalizeOptions: (raw) => ({ level: (raw as QuickFakeOptions | undefined)?.level === 2 ? 2 : 1 }),
    variantKey: () => 'std',
    variantLabel: () => 'Standard',
    nCards: 6,
    pileIds: () => QUICK_PILES,
    layout: (_o, orientation) => ({
      orientation,
      cols: 4,
      rows: 2.4,
      cardAspect: 1.4,
      overlapping: true,
      chainAt: { col: 0.5, row: 2 },
      slack: { bottom: ['stock', 'waste'] },
      piles: [
        { id: 'p0', kind: 'tableau', fan: 'none', at: { col: 0.5, row: 0 }, label: 'Reihe 1, Karte 1', noSlot: true },
        { id: 'p1', kind: 'tableau', fan: 'none', at: { col: 0, row: 0.5 }, label: 'Reihe 2, Karte 1', noSlot: true },
        { id: 'p2', kind: 'tableau', fan: 'none', at: { col: 1.5, row: 0.5 }, label: 'Reihe 2, Karte 2', noSlot: true },
        { id: 'p3', kind: 'tableau', fan: 'none', at: { col: 2.6, row: 0.5 }, label: 'Reihe 2, Karte 3', noSlot: true },
        { id: 'stock', kind: 'stock', fan: 'none', at: { col: 3, row: 1.4 }, label: 'Stapel' },
        { id: 'waste', kind: 'waste', fan: 'none', at: { col: 2, row: 1.4 }, label: 'Abwurfstapel', land: 'chain' },
      ],
    }),
    deal: () => {
      const s = createState(6, QUICK_PILES);
      (s.piles.p0 as number[]).push(1);
      (s.piles.p1 as number[]).push(3);
      (s.piles.p2 as number[]).push(5);
      (s.piles.p3 as number[]).push(0);
      (s.piles.waste as number[]).push(2);
      (s.piles.stock as number[]).push(4);
      for (const c of [1, 3, 5, 0, 2]) s.faceUp[c] = 1;
      return s;
    },
    canPickUp: (s, pile, index) => index === 0 && free(s, pile),
    canDrop: (s, from, index, to) => legal(s, { t: 'move', from, index, to }),
    isLegal: (s, m) => legal(s, m),
    apply: (s, m): Effect[] => {
      const out: Effect[] = [];
      const push = (e: Effect | null): void => void (e && out.push(e));
      if (m.t === 'draw') {
        push(moveCards(s, 'stock', (s.piles.stock ?? []).length - 1, 'waste'));
        push(flipCard(s, top(s, 'waste') as number, true));
        push(setCounter(s, 'chain', 0));
        return out;
      }
      if (m.t !== 'move') return out;
      if (m.to === 'waste') push(moveCards(s, m.from, 0, 'waste'));
      else {
        push(moveCards(s, m.from, 0, 'waste'));
        push(moveCards(s, m.to, 0, 'waste'));
      }
      const chain = (s.counters.chain ?? 0) + 1;
      push(setCounter(s, 'chain', chain));
      push(setCounter(s, 'score', (s.counters.score ?? 0) + 10 * chain));
      return out;
    },
    legalMoves: (s) => [
      ...['p0', 'p1', 'p3'].filter((p) => toWaste(s, p)).map((from) => ({ t: 'move' as const, from, index: 0, to: 'waste' })),
      ...partners(s, 'p2').map((to) => ({ t: 'move' as const, from: 'p2', index: 0, to })),
      ...((s.piles.stock ?? []).length ? [{ t: 'draw' as const }] : []),
    ],
    isWon: (s) => QUICK_PILES.filter(isPos).every((p) => !(s.piles[p] ?? []).length),
    ownTap: true,
    result: 'points',
    tapAction: (s, pile, index) => {
      if (pile === 'stock') return (s.piles.stock ?? []).length ? { t: 'draw' } : null;
      if (!free(s, pile) || index !== 0) return null;
      if (pile === 'p2') {
        const ps = partners(s, 'p2');
        return ps.length > 1 ? 'select' : ps[0] ? { t: 'move', from: 'p2', index: 0, to: ps[0] } : null;
      }
      return toWaste(s, pile) ? { t: 'move', from: pile, index: 0, to: 'waste' } : null;
    },
    whyNot: (s, from, index, to) => {
      if (from === 'stock') return to === null && !(s.piles.stock ?? []).length ? { code: 'stockEmpty' } : null;
      if (isPos(from) && index === 0 && top(s, from) !== undefined && !free(s, from)) return { code: 'covered' };
      return null;
    },
    isOver: (s) => !g.isWon(s) && !(s.piles.stock ?? []).length && !g.legalMoves(s, { level: 1 }).length,
    chain: (s) => s.counters.chain ?? 0,
    score: (s) => s.counters.score ?? 0,
    holes: (o) => (o.level === 2 ? 3 : 0),
    ...extra,
  };
  return g;
}
