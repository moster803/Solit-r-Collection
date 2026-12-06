/**
 * Pyramide property tests (docs/analyse/schnelle-spiele.md §9, §15): random and hint-driven
 * playouts for 1 / 3 / unlimited passes (invariants, exact undo / redo, save → load, isOver against
 * a brute-force talon simulation), the blind hint planner (legal plans, budget, BLINDNESS:
 * permuting the stock never changes the plan), and a blind hint player whose wins replay.
 */

import { describe, expect, it } from 'vitest';
import type { CardId } from '../../src/engine/card';
import { applyMove, type Move } from '../../src/engine/moves';
import { cloneState, type GameState, type PileId } from '../../src/engine/state';
import { pyramid, type PyramidOptions } from '../../src/games/pyramid';
import { HINT_NODES, hintPlan, lastHintStats } from '../../src/games/pyramid/analysis';
import { N_POS, deal, isOver, isWon, legalMoves, pileIds, pyramidCount, score } from '../../src/games/pyramid/rules';
import { asGame, build, hintGame, permuteHidden, quantiles, quickPlayout, randomPosition } from './tripeaks-golf-pyramid-helpers';

const OPTS: PyramidOptions[] = [{ passes: 1 }, { passes: 3 }, { passes: 0 }];
const g = asGame<PyramidOptions>(pyramid);
const stockSlots = (s: GameState): { pile: PileId; index: number }[] => (s.piles.stock as CardId[]).map((_, index) => ({ pile: 'stock', index }));

/** Brute force: only draws / recycles from here (bounded), any removal → not over. */
function bruteOver(s0: GameState, o: PyramidOptions): boolean {
  if (isWon(s0)) return false;
  const s = cloneState(s0);
  for (let k = 0; k < 120; k++) {
    const ms = legalMoves(s, o);
    if (ms.some((m) => m.t === 'move')) return false;
    const next = ms.find((m) => m.t === 'draw' || m.t === 'recycle');
    if (!next) return true;
    pyramid.apply(s, next, o);
  }
  return true;
}

describe('Pyramide playouts', () => {
  for (const o of OPTS) {
    it(`${pyramid.variantKey(o)}: 40 deals of mixed hint / random play keep every invariant; isOver = brute force`, () => {
      let wins = 0;
      for (let k = 1; k <= 40; k++) {
        const r = quickPlayout(pyramid, k * 4241, o, {
          randomShare: 0.25,
          maxSteps: 300,
          overCheck: (s) => bruteOver(s, o),
          check: (s) => {
            expect(score(s)).toBeGreaterThanOrEqual(0);
            expect((s.piles.out as CardId[]).length + pyramidCount(s) + (s.piles.stock as CardId[]).length + (s.piles.open as CardId[]).length + (s.piles.waste as CardId[]).length).toBe(52);
          },
        });
        if (r.won) wins++;
      }
      console.log(`[pyramid] playout ${pyramid.variantKey(o)}: 40 deals, ${wins} won`);
    });
  }
});

describe('Pyramide hints (§9)', () => {
  it('plans are legal removals (or one draw / recycle when none exists); null exactly when over', () => {
    for (const o of OPTS) {
      for (let k = 0; k < 300; k++) {
        const s = randomPosition(pyramid, 3000 + k, o, k % 50);
        const plan = hintPlan(s, o);
        if (isWon(s)) {
          expect(plan).toBeNull();
          continue;
        }
        expect(plan === null).toBe(isOver(s, o));
        if (!plan) continue;
        const removals = legalMoves(s, o).filter((m) => m.t === 'move');
        if (plan[0]?.t !== 'move') {
          expect(plan).toHaveLength(1);
          expect(removals).toEqual([]);
        } else {
          expect(plan.every((m) => m.t === 'move')).toBe(true);
        }
        const t = cloneState(s);
        for (const m of plan) {
          expect(g.isLegal(t, m, o), JSON.stringify(m)).toBe(true);
          applyMove(g, t, m, o);
        }
      }
    }
  });

  it('a plan that clears the pyramid ends there; pyramid cards are worth more than talon cards', () => {
    const o = OPTS[1] as PyramidOptions;
    // apex QH, open AH; waste 8C over 5D
    const s = build(pileIds(), { p0: ['QH'], open: ['AH'], waste: ['5D', '8C'] }, { rest: 'out', counters: { pass: 1 } });
    expect(hintPlan(s, o)).toEqual([{ t: 'move', from: 'p0', index: 0, to: 'open' }]);
    // base pair 6S + 7H vs talon pair 6C + 7D: the pyramid pair first
    const t = build(pileIds(), { p0: ['2D'], p1: ['3D'], p2: ['4D'], p3: ['6S'], p4: ['7H'], p5: ['9D'], open: ['6C'], waste: ['7D'] }, { rest: 'out' });
    const plan = hintPlan(t, o) as Move[];
    expect(plan[0]).toEqual({ t: 'move', from: 'p3', index: 0, to: 'p4' });
  });

  it('BLINDNESS: permuting the stock never changes the plan (200 positions per option)', () => {
    let checked = 0;
    for (const o of OPTS) {
      for (let k = 0; k < 200; k++) {
        const s = randomPosition(pyramid, 8000 + k, o, k % 40);
        // the exact end test (isOver) knows the talon by design: an over board is finished, no hint is asked
        if (isWon(s) || isOver(s, o)) continue;
        const plan = hintPlan(s, o);
        for (let v = 0; v < 2; v++) {
          const t = permuteHidden(s, stockSlots(s), k * 17 + v);
          if (isOver(t, o)) continue;
          expect(hintPlan(t, o)).toEqual(plan);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(800);
  });

  it(`budget: at most ${HINT_NODES} nodes; fast`, () => {
    const times: number[] = [];
    let maxNodes = 0;
    for (let k = 0; k < 300; k++) {
      const o = OPTS[k % 3] as PyramidOptions;
      const s = randomPosition(pyramid, 12_000 + k, o, k % 30);
      const t0 = performance.now();
      hintPlan(s, o);
      times.push(performance.now() - t0);
      maxNodes = Math.max(maxNodes, lastHintStats.nodes);
    }
    const q = quantiles(times);
    console.log(`[pyramid] hintPlan over 300 positions: median ${q.median.toFixed(3)} ms, p95 ${q.p95.toFixed(3)} ms, max ${q.max.toFixed(2)} ms, max nodes ${maxNodes}`);
    expect(maxNodes).toBeLessThanOrEqual(HINT_NODES);
    expect(q.p95).toBeLessThan(10);
    const p = hintPlan(deal(1), OPTS[1] as PyramidOptions, 2);
    expect(p?.length).toBeGreaterThan(0);
  });

  it('isOver is cheap (< 1 ms per call)', () => {
    const times: number[] = [];
    for (let k = 0; k < 300; k++) {
      const o = OPTS[k % 3] as PyramidOptions;
      const s = randomPosition(pyramid, 13_000 + k, o, k % 60);
      const t0 = performance.now();
      isOver(s, o);
      times.push(performance.now() - t0);
    }
    expect(quantiles(times).p95).toBeLessThan(1);
  });

  it('a blind hint player: wins replay from the deal to a won board; every game ends won or over', () => {
    for (const o of OPTS) {
      let wins = 0;
      const n = 40;
      for (let seed = 1; seed <= n; seed++) {
        const r = hintGame(pyramid, seed, o);
        expect(r.won || r.over).toBe(true);
        const s = deal(seed, o);
        for (const m of r.moves) applyMove(g, s, m, o);
        expect(isWon(s)).toBe(r.won);
        if (r.won) wins++;
      }
      console.log(`[pyramid] blind hint player ${pyramid.variantKey(o)}: ${wins}/${n} won`);
    }
  });

  it.runIf(process.env.QUICK_MEASURE)('MEASURE: 1000 deals per option, blind hint player, hint time per call', () => {
    for (const o of OPTS) {
      const times: number[] = [];
      let wins = 0;
      let points = 0;
      let cleared = 0;
      for (let seed = 1; seed <= 1000; seed++) {
        const r = hintGame(pyramid, seed, o, times);
        const s = deal(seed, o);
        for (const m of r.moves) applyMove(g, s, m, o);
        points += score(s);
        cleared += N_POS - pyramidCount(s);
        if (r.won) wins++;
      }
      const q = quantiles(times);
      console.log(
        `[pyramid MEASURE] ${pyramid.variantKey(o)}: blind wins ${wins}/1000, avg points ${(points / 1000).toFixed(0)}, avg cleared ${(cleared / 1000).toFixed(1)}/28, hint calls ${times.length}, median ${q.median.toFixed(4)} ms, p95 ${q.p95.toFixed(4)} ms, max ${q.max.toFixed(3)} ms`,
      );
    }
  }, 600_000);
});
