/**
 * Natural first hints (docs/analyse/freecell.md §20): `solveNatural` (the module's `solve`)
 * re-chooses the first plan moves the way a person would (a card home, a card from a cell onto a
 * column, a whole run onto a column, an empty column, a free cell last), but only moves that keep
 * the board solvable. Plus "Zurück bis lösbar"'s session part (`undoMany`) and its E2E position.
 * The sweep over deals 1…30 is a scratch measurement (numbers in freecell.md §20).
 */

import { describe, expect, it } from 'vitest';
import { applyMove, type Move } from '../../src/engine/moves';
import { GameSession, planKey } from '../../src/engine/session';
import { cloneState, type GameState } from '../../src/engine/state';
import { freecell, type FreeCellOptions } from '../../src/games/freecell';
import { deal } from '../../src/games/freecell/deal';
import { NATURAL_NODES, solve, solveNatural } from '../../src/games/freecell/solver';
import { opts } from './freecell-helpers';

const BUDGET = { maxNodes: 200_000 };

/** The first move of a plan that is not a card going home (root autoplay moves are listed first). */
const firstPlay = (moves: Move[]): Move | undefined => moves.find((m) => m.t === 'move' && !m.to.startsWith('f'));
const toCell = (m: Move | undefined): boolean => m?.t === 'move' && m.to.startsWith('c');

/** Replays a plan with autoplay off: every step legal, no board twice, ends won. */
function replays(s: GameState, o: FreeCellOptions, moves: Move[]): { won: boolean; repeats: boolean } {
  const sim = cloneState(s);
  const seen = new Set([planKey(sim)]);
  let repeats = false;
  for (const m of moves) {
    if (!freecell.isLegal(sim, m, o)) return { won: false, repeats };
    applyMove(freecell, sim, m, o);
    const k = planKey(sim);
    if (seen.has(k)) repeats = true;
    seen.add(k);
  }
  return { won: freecell.isWon(sim), repeats };
}

/** Occupied free cells after each of the first `n` hint-followed moves (autoplay "safe"), summed. */
function cellsUsed(seed: number, solver: typeof solve, n = 10): number {
  const o = opts(4);
  const ss = new GameSession(freecell, o, seed, freecell.deal(seed, o));
  let sum = 0;
  for (let i = 0; i < n; i++) {
    let m = ss.planHint();
    if (!m) {
      const r = solver(ss.state, o, BUDGET);
      if (r.status !== 'solved') break;
      m = ss.adoptPlan(r.moves);
    }
    if (!m || !ss.play(m, 'safe')) break;
    sum += ['c0', 'c1', 'c2', 'c3'].filter((c) => (ss.state.piles[c] ?? []).length).length;
  }
  return sum;
}

describe('FreeCell natural first hints', () => {
  it('deals 4, 5, 9 and 13: the plain solver starts with a free cell, the hint with a move a person would make', () => {
    const o = opts(4);
    for (const seed of [4, 5, 9, 13]) {
      const s = deal(seed, o);
      const plain = solve(s, o, BUDGET);
      const natural = solveNatural(s, o, BUDGET);
      if (plain.status !== 'solved' || natural.status !== 'solved') throw new Error(`deal ${seed} not solved`);
      expect(toCell(firstPlay(plain.moves)), `deal ${seed}: plain`).toBe(true);
      const first = firstPlay(natural.moves);
      expect(toCell(first), `deal ${seed}: natural ${JSON.stringify(first)}`).toBe(false);
      // the chosen move keeps the board solvable: the plan wins, and a fresh solve after it agrees
      expect(replays(s, o, natural.moves), `deal ${seed}`).toEqual({ won: true, repeats: false });
      const after = cloneState(s);
      for (const m of natural.moves) {
        applyMove(freecell, after, m, o);
        if (m === first) break;
      }
      expect(solve(after, o, BUDGET).status, `deal ${seed} after ${JSON.stringify(first)}`).toBe('solved');
      // cheap: NATURAL_NODES in all (a hard deal's plain search alone may need more; then no checks)
      expect(natural.nodes).toBeLessThanOrEqual(Math.max(plain.nodes, NATURAL_NODES));
    }
  });

  it('deals 1…8: fewer free cells in use over the first 10 hinted moves; every plan wins and never repeats a board', () => {
    const o = opts(4);
    let plain = 0;
    let natural = 0;
    for (let seed = 1; seed <= 8; seed++) {
      plain += cellsUsed(seed, solve);
      natural += cellsUsed(seed, solveNatural);
      const r = solveNatural(deal(seed, o), o, BUDGET);
      expect(r.status).toBe('solved');
      if (r.status === 'solved') expect(replays(deal(seed, o), o, r.moves), `deal ${seed}`).toEqual({ won: true, repeats: false });
    }
    expect(natural).toBeLessThan(plain * 0.75);
  });

  it('proofs and unknowns stay those of solve; a budget without room searches nothing more; 2 cells', () => {
    expect(solveNatural(deal(11982, opts(4)), opts(4), BUDGET).status).toBe('unsolvable');
    expect(solveNatural(deal(11982, opts(4)), opts(4), { maxNodes: 0 })).toEqual({ status: 'unknown', nodes: 0 });
    expect(solveNatural(deal(57, opts(2)), opts(2), BUDGET).status).toBe('unsolvable');
    // a budget with no room for checks: no search beyond the plain one (only free reordering), still a complete plan
    const s = deal(4, opts(4));
    const plain = solve(s, opts(4), BUDGET);
    const tight = solveNatural(s, opts(4), { maxNodes: plain.nodes });
    expect(tight.status).toBe('solved');
    expect(tight.nodes).toBe(plain.nodes);
    if (tight.status === 'solved' && plain.status === 'solved') {
      expect(tight.moves).toHaveLength(plain.moves.length);
      expect(replays(s, opts(4), tight.moves)).toEqual({ won: true, repeats: false });
    }
    for (const seed of [2, 3]) {
      const r = solveNatural(deal(seed, opts(2)), opts(2), BUDGET);
      expect(r.status).toBe('solved');
      if (r.status === 'solved') expect(replays(deal(seed, opts(2)), opts(2), r.moves).won).toBe(true);
    }
  });

  it('the module hint solver is the natural one', () => {
    expect(freecell.solve).toBe(solveNatural);
  });
});

describe('"Zurück bis lösbar": session and the E2E position', () => {
  /** Deal #1: solvable through move 6, lost after moves 7 and 8, never "stuck" (tests/e2e/freecell.spec.ts). */
  const LOSE: [string, number, string][] = [
    ['t3', 6, 'c0'],
    ['t6', 5, 'c1'],
    ['t4', 5, 'c2'],
    ['t7', 5, 'c3'],
    ['c2', 0, 't7'],
    ['t6', 4, 't3'],
    ['t0', 6, 'c2'],
    ['t4', 4, 't1'],
  ];

  it('the E2E position: solvable through move 6, proved lost after 7 and 8 within the pre-solve budget, not stuck', () => {
    const o = opts(4);
    const s = deal(1, o);
    const status: string[] = [];
    for (const [from, index, to] of LOSE) {
      applyMove(freecell, s, { t: 'move', from, index, to }, o);
      status.push(solveNatural(s, o, { maxNodes: 50_000 }).status);
      expect(freecell.isStuck?.(s, o)).toBe(false);
    }
    expect(status).toEqual(['solved', 'solved', 'solved', 'solved', 'solved', 'solved', 'unsolvable', 'unsolvable']);
  });

  it('undoMany takes entries back one by one: the move count follows, "Vor" replays each', () => {
    const o = opts(4);
    const ss = GameSession.deal(freecell, 1, o);
    for (const [from, index, to] of LOSE) expect(ss.play({ t: 'move', from, index, to }, 'off')).not.toBeNull();
    const lost = cloneState(ss.state);
    const taken = ss.undoMany(2);
    expect(taken).toHaveLength(2);
    expect(ss.state.moves).toBe(6);
    expect(ss.history.undoCount).toBe(6);
    expect(ss.history.redoCount).toBe(2);
    ss.redo();
    ss.redo();
    expect(ss.state).toEqual(lost);
    // more than there is: stops at the start
    expect(ss.undoMany(20)).toHaveLength(8);
    expect(ss.state.moves).toBe(0);
    expect(ss.history.canUndo).toBe(false);
  });
});
