/**
 * Golf property tests (docs/analyse/schnelle-spiele.md §9, §15): random and hint-driven playouts
 * for all three King rules (invariants, exact undo / redo, save → load), the blind hint planner
 * (legal plans, budget, BLINDNESS: permuting the stock never changes the plan, tie-breaks), and a
 * blind hint player whose wins replay to a won board.
 */

import { describe, expect, it } from 'vitest';
import type { CardId } from '../../src/engine/card';
import { applyMove } from '../../src/engine/moves';
import { cloneState, type GameState, type PileId } from '../../src/engine/state';
import { golf, type GolfOptions } from '../../src/games/golf';
import { HINT_NODES, hintPlan, lastHintStats } from '../../src/games/golf/analysis';
import { deal, isOver, isWon, pileIds, score, tableauCount } from '../../src/games/golf/rules';
import { asGame, build, hintGame, permuteHidden, quantiles, quickPlayout, randomPosition } from './tripeaks-golf-pyramid-helpers';

const OPTS: GolfOptions[] = [
  { kings: 'wrap', round: false },
  { kings: 'queen', round: false },
  { kings: 'stop', round: true },
];
const g = asGame<GolfOptions>(golf);
const stockSlots = (s: GameState): { pile: PileId; index: number }[] => (s.piles.stock as CardId[]).map((_, index) => ({ pile: 'stock', index }));

describe('Golf playouts', () => {
  for (const o of OPTS) {
    it(`${golf.variantKey(o)}: 40 deals of mixed hint / random play keep every invariant`, () => {
      let wins = 0;
      for (let k = 1; k <= 40; k++) {
        const r = quickPlayout(golf, k * 6131, o, {
          randomShare: 0.3,
          maxSteps: 200,
          overCheck: (s, legal) => !isWon(s) && legal.length === 0,
          check: (s) => {
            const left = tableauCount(s);
            expect(score(s)).toBe(left ? left : -(s.piles.stock as CardId[]).length);
          },
        });
        expect(r.won || r.over).toBe(true);
        if (r.won) wins++;
      }
      console.log(`[golf] playout ${golf.variantKey(o)}: 40 deals, ${wins} won`);
    });
  }
});

describe('Golf hints (§9)', () => {
  it('plans are legal plays of column tops (all visible), draw only when nothing plays; null exactly when over', () => {
    for (const o of OPTS) {
      for (let k = 0; k < 300; k++) {
        const s = randomPosition(golf, 2000 + k, o, k % 30);
        const plan = hintPlan(s, o);
        if (isWon(s)) {
          expect(plan).toBeNull();
          continue;
        }
        expect(plan === null).toBe(isOver(s, o));
        if (!plan) continue;
        const t = cloneState(s);
        for (const m of plan) {
          expect(g.isLegal(t, m, o), JSON.stringify(m)).toBe(true);
          applyMove(g, t, m, o);
        }
        const plays = g.legalMoves(s, o).filter((m) => m.t === 'move');
        if (plan[0]?.t === 'draw') expect(plays).toEqual([]);
        else {
          expect(plan.every((m) => m.t === 'move')).toBe(true);
          // after the plan nothing else plays from the columns (it is maximal)
          expect(g.legalMoves(t, o).filter((m) => m.t === 'move')).toEqual([]);
        }
      }
    }
  });

  it('takes the longest run; ties → the taller column, then the next card with more links', () => {
    const o = OPTS[0] as GolfOptions;
    // waste 5H: 6S (t0, 2 cards) or 6C (t1, 3 cards) — equal value 1 → the taller t1
    const s = build(pileIds(), { t0: ['KD', '6S'], t1: ['KS', 'KC', '6C'], waste: ['5H'] }, { rest: 'waste' });
    for (const c of s.piles.waste as CardId[]) s.faceUp[c] = 1;
    expect(hintPlan(s, o)?.[0]).toEqual({ t: 'move', from: 't1', index: 2, to: 'waste' });
    // the longer run wins over the taller column: 6S (t0, short) → 7D → 8S → 9C beats 6C alone
    const t = build(pileIds(), { t0: ['KD', '6S'], t1: ['KS', 'KC', 'QC', '9C'], t2: ['8S', '7D'], t3: ['6C'], waste: ['5H'] }, { rest: 'waste' });
    for (const c of t.piles.waste as CardId[]) t.faceUp[c] = 1;
    expect(hintPlan(t, o)).toEqual([
      { t: 'move', from: 't0', index: 1, to: 'waste' },
      { t: 'move', from: 't2', index: 1, to: 'waste' },
      { t: 'move', from: 't2', index: 0, to: 'waste' },
      { t: 'move', from: 't1', index: 3, to: 'waste' },
    ]);
  });

  it('BLINDNESS: permuting the stock never changes the plan (200 positions per option)', () => {
    for (const o of OPTS) {
      for (let k = 0; k < 200; k++) {
        const s = randomPosition(golf, 7000 + k, o, k % 20);
        if (isWon(s)) continue;
        const plan = hintPlan(s, o);
        for (let v = 0; v < 2; v++) expect(hintPlan(permuteHidden(s, stockSlots(s), k * 31 + v), o)).toEqual(plan);
      }
    }
  });

  it(`budget: at most ${HINT_NODES} nodes; fast`, () => {
    const times: number[] = [];
    let maxNodes = 0;
    for (let k = 0; k < 300; k++) {
      const o = OPTS[k % 3] as GolfOptions;
      const s = randomPosition(golf, 11_000 + k, o, k % 10);
      const t0 = performance.now();
      hintPlan(s, o);
      times.push(performance.now() - t0);
      maxNodes = Math.max(maxNodes, lastHintStats.nodes);
    }
    const q = quantiles(times);
    console.log(`[golf] hintPlan over 300 positions: median ${q.median.toFixed(3)} ms, p95 ${q.p95.toFixed(3)} ms, max ${q.max.toFixed(2)} ms, max nodes ${maxNodes}`);
    expect(maxNodes).toBeLessThanOrEqual(HINT_NODES);
    expect(q.p95).toBeLessThan(10);
    const p = hintPlan(deal(1), OPTS[0] as GolfOptions, 2);
    expect(p?.length).toBeGreaterThan(0);
  });

  it('a blind hint player: wins replay from the deal to a won board; every game ends won or over', () => {
    for (const o of OPTS) {
      let wins = 0;
      let left = 0;
      const n = 60;
      for (let seed = 1; seed <= n; seed++) {
        const r = hintGame(golf, seed, o);
        expect(r.won || r.over).toBe(true);
        const s = deal(seed, o);
        for (const m of r.moves) applyMove(g, s, m, o);
        expect(isWon(s)).toBe(r.won);
        left += score(s);
        if (r.won) wins++;
      }
      console.log(`[golf] blind hint player ${golf.variantKey(o)}: ${wins}/${n} won, avg result ${(left / n).toFixed(1)}`);
    }
  });

  it.runIf(process.env.QUICK_MEASURE)('MEASURE: 1000 deals per option, blind hint player, hint time per call', () => {
    for (const o of OPTS) {
      const times: number[] = [];
      let wins = 0;
      let left = 0;
      for (let seed = 1; seed <= 1000; seed++) {
        const r = hintGame(golf, seed, o, times);
        const s = deal(seed, o);
        for (const m of r.moves) applyMove(g, s, m, o);
        left += score(s);
        if (r.won) wins++;
      }
      const q = quantiles(times);
      console.log(
        `[golf MEASURE] ${golf.variantKey(o)}: blind wins ${wins}/1000, avg result ${(left / 1000).toFixed(2)}, hint calls ${times.length}, median ${q.median.toFixed(4)} ms, p95 ${q.p95.toFixed(4)} ms, max ${q.max.toFixed(3)} ms`,
      );
    }
  }, 600_000);
});

