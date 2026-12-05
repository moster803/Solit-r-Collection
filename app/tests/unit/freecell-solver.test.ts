/**
 * FreeCell solver (§9.1): solves deals, proves the known unsolvable ones, respects budgets,
 * and every plan replays from the given state to a win with autoplay off.
 * A sweep over deals 1…1000 (with timing stats) runs only with FC_SLOW=1.
 */

import { describe, expect, it } from 'vitest';
import { applyMove, type Move } from '../../src/engine/moves';
import { cloneState, type GameState } from '../../src/engine/state';
import { freecell, type FreeCellOptions } from '../../src/games/freecell';
import { deal } from '../../src/games/freecell/deal';
import { solve } from '../../src/games/freecell/solver';
import { testRng } from './helpers';
import { fc, opts } from './freecell-helpers';

const BUDGET = { maxNodes: 200_000 };

/** Replays a plan with applyMove (autoplay off); true if every step is legal and it ends won. */
function replays(s: GameState, o: FreeCellOptions, moves: Move[]): boolean {
  const sim = cloneState(s);
  for (const m of moves) {
    if (!freecell.isLegal(sim, m, o)) return false;
    applyMove(freecell, sim, m, o);
  }
  return freecell.isWon(sim);
}

describe('FreeCell solver', () => {
  it('solves deals 1…100 (4 cells) within 200k nodes each; every plan replays to a win', () => {
    const o = opts(4);
    let total = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const s = deal(seed, o);
      const r = solve(s, o, BUDGET);
      expect(r.status, `deal ${seed}`).toBe('solved');
      if (r.status !== 'solved') continue;
      expect(r.nodes).toBeLessThanOrEqual(BUDGET.maxNodes);
      expect(replays(s, o, r.moves), `deal ${seed} replays`).toBe(true);
      // autoplay moves are explicit: exactly 52 foundation moves
      expect(r.moves.filter((m) => m.t === 'move' && m.to.startsWith('f')).length).toBe(52);
      total += r.nodes;
    }
    expect(total / 100).toBeLessThan(5_000);
  });

  it('proves 11982 and 146692 unsolvable within 200k', () => {
    for (const seed of [11982, 146692]) {
      const r = solve(deal(seed, opts(4)), opts(4), BUDGET);
      expect(r.status, `deal ${seed}`).toBe('unsolvable');
      expect(r.nodes).toBeLessThan(70_000);
    }
  });

  it("a tiny budget gives 'unknown' (nodes, time, never a wrong answer)", () => {
    const s = deal(11982, opts(4));
    const small = solve(s, opts(4), { maxNodes: 10 });
    expect(small.status).toBe('unknown'); // stopped by nodes or by the 4 · maxNodes memory cap
    expect(small.nodes).toBeLessThanOrEqual(10);
    expect(solve(s, opts(4), { maxNodes: 0 })).toEqual({ status: 'unknown', nodes: 0 });
    const timed = solve(s, opts(4), { maxNodes: 200_000, maxMs: 0 });
    expect(timed.status).toBe('unknown');
    expect(timed.nodes).toBeLessThanOrEqual(1024);
  });

  it('solves mid-game positions (after 20 random sensible moves) or proves them lost', () => {
    const o = opts(4);
    let solved = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const rnd = testRng(seed);
      const s = deal(seed, o);
      for (let i = 0; i < 20; i++) {
        const ms = freecell.legalMoves(s, o);
        if (!ms.length) break;
        const good = ms.filter((m) => (freecell.hintScore?.(s, m, o) ?? 0) > 0);
        applyMove(freecell, s, rnd.pick(good.length ? good : ms), o);
        for (let a = freecell.autoMove?.(s, o, 'safe'); a; a = freecell.autoMove?.(s, o, 'safe')) applyMove(freecell, s, a, o);
      }
      const r = solve(s, o, BUDGET);
      expect(r.status).not.toBe('unknown');
      if (r.status === 'solved') {
        solved++;
        expect(replays(s, o, r.moves)).toBe(true);
      }
    }
    expect(solved).toBeGreaterThan(6);
  });

  it('an unsolvable verdict is consistent: every successor of a proved deal is unsolvable too', () => {
    const o = opts(4);
    const s = deal(146692, o);
    const moves = freecell.legalMoves(s, o);
    expect(moves.length).toBeGreaterThan(5);
    for (const m of moves) {
      const t = cloneState(s);
      applyMove(freecell, t, m, o);
      expect(solve(t, o, BUDGET).status).toBe('unsolvable');
    }
  });

  it('3 cells, deals 1…20: no wrong result (every solved plan replays)', () => {
    const o = opts(3);
    let solved = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = deal(seed, o);
      const r = solve(s, o, BUDGET);
      if (r.status === 'solved') {
        solved++;
        expect(replays(s, o, r.moves), `deal ${seed}`).toBe(true);
      }
    }
    expect(solved).toBeGreaterThanOrEqual(17);
  });

  it('2 cells: plans replay too', () => {
    const o = opts(2);
    for (const seed of [2, 3, 4]) {
      const s = deal(seed, o);
      const r = solve(s, o, BUDGET);
      expect(r.status).toBe('solved');
      if (r.status === 'solved') expect(replays(s, o, r.moves)).toBe(true);
    }
  });

  it('starts with the pending safe cards; a won or nearly won board needs no search', () => {
    const o = opts(4);
    const won = fc({}, { home: { s: 13, h: 13, d: 13, c: 13 } });
    expect(solve(won, o, BUDGET)).toEqual({ status: 'solved', moves: [], nodes: 0 });
    const near = fc({ t0: ['Ks', 'Qs'], t1: ['Kh'], c2: ['Qh'] }, { home: { s: 11, h: 11, d: 13, c: 13 } });
    const r = solve(near, o, BUDGET);
    expect(r).toEqual({
      status: 'solved',
      nodes: 0,
      moves: [
        { t: 'move', from: 'c2', index: 0, to: 'f1' },
        { t: 'move', from: 't0', index: 1, to: 'f0' },
        { t: 'move', from: 't0', index: 0, to: 'f0' },
        { t: 'move', from: 't1', index: 0, to: 'f1' },
      ],
    });
    // a card that is not safe yet still gets solved through search
    const s = fc({ t0: ['5h', '3s'], t1: ['4s'] }, { home: { s: 2, h: 4, d: 13, c: 13 }, rest: 't2' });
    const r2 = solve(s, o, BUDGET);
    expect(r2.status).toBe('solved');
    if (r2.status === 'solved') expect(replays(s, o, r2.moves)).toBe(true);
  });

  it('does not modify the given state', () => {
    const s = deal(7, opts(4));
    const copy = cloneState(s);
    solve(s, opts(4), BUDGET);
    expect(s).toEqual(copy);
  });
});

describe.runIf(process.env.FC_SLOW === '1')('FreeCell solver sweep (FC_SLOW=1)', () => {
  it('deals 1…1000, 4 cells', () => {
    const o = opts(4);
    const nodes: number[] = [];
    const ms: number[] = [];
    const notSolved: number[] = [];
    for (let seed = 1; seed <= 1000; seed++) {
      const s = deal(seed, o);
      const t = performance.now();
      const r = solve(s, o, BUDGET);
      ms.push(performance.now() - t);
      nodes.push(r.nodes);
      if (r.status !== 'solved') notSolved.push(seed);
      else expect(replays(s, o, r.moves)).toBe(true);
    }
    const q = (a: number[], p: number): number => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))] as number;
    const sumN = nodes.reduce((a, b) => a + b, 0);
    const sumMs = ms.reduce((a, b) => a + b, 0);
    process.stderr.write(
      `FreeCell 1…1000: not solved ${JSON.stringify(notSolved)}; nodes median ${q(nodes, 0.5)}, p95 ${q(nodes, 0.95)}, max ${Math.max(...nodes)}; ` +
        `ms median ${q(ms, 0.5).toFixed(2)}, p95 ${q(ms, 0.95).toFixed(1)}, max ${Math.max(...ms).toFixed(0)}; total ${(sumMs / 1000).toFixed(1)} s; ${Math.round(sumN / (sumMs / 1000))} nodes/s\n`,
    );
    expect(notSolved.length).toBeLessThanOrEqual(1);
  }, 120_000);
});
