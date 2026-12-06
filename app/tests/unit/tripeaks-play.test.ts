/**
 * TriPeaks property tests (docs/analyse/schnelle-spiele.md §9, §15): random and hint-driven
 * playouts (invariants, exact undo / redo, save → load), the blind hint planner (legal plans that
 * end after the first reveal, budget, BLINDNESS: permuting the face-down cards and the stock never
 * changes the plan), and a blind hint player whose wins replay to a won board.
 */

import { describe, expect, it } from 'vitest';
import type { CardId } from '../../src/engine/card';
import { applyMove, type Move } from '../../src/engine/moves';
import { cloneState, type GameState, type PileId } from '../../src/engine/state';
import { tripeaks, type TriPeaksOptions } from '../../src/games/tripeaks';
import { HINT_NODES, hintPlan, lastHintStats } from '../../src/games/tripeaks/analysis';
import { N_POS, POSITIONS, deal, isFree, isOver, isWon, score } from '../../src/games/tripeaks/rules';
import { asGame, golden, hintGame, permuteHidden, quantiles, quickPlayout, randomPosition } from './tripeaks-golf-pyramid-helpers';

const OPTS: TriPeaksOptions[] = [{ wrap: true }, { wrap: false }];
const g = asGame<TriPeaksOptions>(tripeaks);

/** Face-down position cards and all stock cards: what the player cannot see. */
function hiddenSlots(s: GameState): { pile: PileId; index: number }[] {
  const out: { pile: PileId; index: number }[] = [];
  for (const p of POSITIONS) {
    const c = (s.piles[p] as CardId[])[0];
    if (c !== undefined && s.faceUp[c] !== 1) out.push({ pile: p, index: 0 });
  }
  (s.piles.stock as CardId[]).forEach((_, index) => out.push({ pile: 'stock', index }));
  return out;
}

describe('TriPeaks playouts', () => {
  for (const o of OPTS) {
    it(`${tripeaks.variantKey(o)}: 40 deals of mixed hint / random play keep every invariant`, () => {
      let wins = 0;
      let overs = 0;
      for (let k = 1; k <= 40; k++) {
        const r = quickPlayout(tripeaks, k * 7919, o, {
          randomShare: 0.3,
          maxSteps: 200,
          overCheck: (s, legal) => !isWon(s) && legal.length === 0,
          check: (s) => {
            for (let i = 0; i < N_POS; i++) {
              const c = (s.piles[`p${i}`] as CardId[])[0];
              if (c !== undefined) expect(s.faceUp[c] === 1).toBe(isFree(s, i));
            }
            expect(score(s)).toBeGreaterThanOrEqual(0);
          },
        });
        if (r.won) wins++;
        if (r.over) overs++;
        expect(r.won || r.over).toBe(true);
      }
      console.log(`[tripeaks] playout ${tripeaks.variantKey(o)}: 40 deals, ${wins} won, ${overs} over`);
    });
  }
});

describe('TriPeaks hints (§9)', () => {
  it('plans are legal, reveal only at their last move, and draw only when nothing plays; null exactly when over', () => {
    for (const o of OPTS) {
      for (let k = 0; k < 300; k++) {
        const s = randomPosition(tripeaks, 1000 + k, o, k % 40);
        const plan = hintPlan(s, o);
        if (isWon(s)) {
          expect(plan).toBeNull();
          continue;
        }
        expect(plan === null).toBe(isOver(s, o));
        if (!plan) continue;
        const t = cloneState(s);
        plan.forEach((m, i) => {
          expect(g.isLegal(t, m, o), JSON.stringify(m)).toBe(true);
          const { effects } = applyMove(g, t, m, o);
          const flips = effects.filter((e) => e.t === 'flip' && e.up).length;
          if (i < plan.length - 1) expect(flips, 'only the last step may reveal').toBe(0);
        });
        const plays = g.legalMoves(s, o).filter((m) => m.t === 'move');
        if (plan[0]?.t === 'draw') expect(plays).toEqual([]);
        else expect(plays.length).toBeGreaterThan(0);
      }
    }
  });

  it('the plan takes the longest visible run, then the lower position (a hand-made case)', () => {
    // deal #1 (base row 9S 2H 5S 2D 7C KD 5D 8S 9H 4H) with 3C on the waste instead of KS
    const s = deal(1);
    const ks = golden('KS');
    const c3 = golden('3C');
    (s.piles.waste as CardId[])[0] = c3;
    (s.piles.p7 as CardId[])[0] = ks;
    s.faceUp[c3] = 1;
    s.faceUp[ks] = 0;
    // 3 → 2H / 2D (dead ends) or 3 → 4H → 5S / 5D: two cards, the lower position (5S, p20) on a tie
    expect(hintPlan(s, { wrap: true })).toEqual([
      { t: 'move', from: 'p27', index: 0, to: 'waste' },
      { t: 'move', from: 'p20', index: 0, to: 'waste' },
    ]);
    // the deal itself: nothing plays on KS → draw
    expect(hintPlan(deal(1), { wrap: true })).toEqual([{ t: 'draw' }]);
  });

  it('BLINDNESS: permuting the face-down cards and the stock never changes the plan (200 positions per option)', () => {
    let checked = 0;
    for (const o of OPTS) {
      for (let k = 0; k < 200; k++) {
        const s = randomPosition(tripeaks, 5000 + k, o, k % 30);
        if (isWon(s)) continue;
        const slots = hiddenSlots(s);
        const plan = hintPlan(s, o);
        for (let v = 0; v < 2; v++) {
          const t = permuteHidden(s, slots, k * 13 + v);
          expect(hintPlan(t, o)).toEqual(plan);
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(350);
  });

  it(`budget: at most ${HINT_NODES} nodes; fast`, () => {
    const times: number[] = [];
    let maxNodes = 0;
    for (let k = 0; k < 400; k++) {
      const o = OPTS[k % 2] as TriPeaksOptions;
      const s = randomPosition(tripeaks, 9000 + k, o, k % 25);
      const t0 = performance.now();
      hintPlan(s, o);
      times.push(performance.now() - t0);
      maxNodes = Math.max(maxNodes, lastHintStats.nodes);
    }
    const q = quantiles(times);
    console.log(`[tripeaks] hintPlan over 400 positions: median ${q.median.toFixed(3)} ms, p95 ${q.p95.toFixed(3)} ms, max ${q.max.toFixed(2)} ms, max nodes ${maxNodes}`);
    expect(maxNodes).toBeLessThanOrEqual(HINT_NODES);
    expect(q.p95).toBeLessThan(5);
    // a tiny budget still answers with a legal plan
    const s = deal(1);
    const p = hintPlan(s, { wrap: true }, 3);
    expect(p?.length).toBeGreaterThan(0);
    expect(g.isLegal(s, (p as Move[])[0] as Move, { wrap: true })).toBe(true);
  });

  it('a blind hint player: wins replay from the deal to a won board; every game ends won or over', () => {
    for (const o of OPTS) {
      let wins = 0;
      const n = 60;
      for (let seed = 1; seed <= n; seed++) {
        const r = hintGame(tripeaks, seed, o);
        expect(r.won || r.over).toBe(true);
        if (!r.won) continue;
        wins++;
        const s = deal(seed, o);
        for (const m of r.moves) applyMove(g, s, m, o);
        expect(isWon(s)).toBe(true);
        expect(s.moves).toBe(r.moves.length);
      }
      console.log(`[tripeaks] blind hint player ${tripeaks.variantKey(o)}: ${wins}/${n} won`);
      expect(wins).toBeGreaterThan(o.wrap ? 15 : 3);
    }
  });

  it.runIf(process.env.QUICK_MEASURE)('MEASURE: 1000 deals per option, blind hint player, hint time per call', () => {
    for (const o of OPTS) {
      const times: number[] = [];
      let wins = 0;
      let points = 0;
      for (let seed = 1; seed <= 1000; seed++) {
        const r = hintGame(tripeaks, seed, o, times);
        const s = deal(seed, o);
        for (const m of r.moves) applyMove(g, s, m, o);
        points += score(s);
        if (r.won) wins++;
      }
      const q = quantiles(times);
      console.log(
        `[tripeaks MEASURE] ${tripeaks.variantKey(o)}: blind wins ${wins}/1000, avg points ${(points / 1000).toFixed(0)}, hint calls ${times.length}, median ${q.median.toFixed(4)} ms, p95 ${q.p95.toFixed(4)} ms, max ${q.max.toFixed(3)} ms`,
      );
    }
  }, 600_000);
});
