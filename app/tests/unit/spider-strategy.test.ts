/** The Spider hint with 2 and 4 suits (strategy.ts, docs/analyse/spider.md §21). */

import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/engine/session';
import { cloneState, type GameState } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { HINT_BEAM, SOLVE_BEAM, hintPlan, solve } from '../../src/games/spider/analysis';
import type { SpiderOptions } from '../../src/games/spider/options';
import { TABLEAU, finishedRuns } from '../../src/games/spider/rules';
import { strategy } from '../../src/games/spider/strategy';
import { testRng } from './helpers';
import { followHints, opts, play, sp } from './spider-helpers';

/** Boards of real games: a deal played by the hints, every `every`-th board. */
function playedPositions(seed: number, o: SpiderOptions, every: number): GameState[] {
  const sess = GameSession.deal(spider, seed, o);
  const out: GameState[] = [];
  for (let k = 0; k < 250 && !sess.state.won; k++) {
    if (k % every === 0) out.push(cloneState(sess.state));
    const m = sess.hint();
    if (!m || !sess.play(m, 'safe')) break;
  }
  return out;
}

/** The same visible board with the face-down cards (columns and stock) shuffled among themselves. */
function shuffleHidden(s: GameState, int: (n: number) => number): GameState {
  const t = cloneState(s);
  const slots: [string, number][] = [];
  for (const id of ['stock', ...TABLEAU]) (t.piles[id] as number[]).forEach((c, i) => !t.faceUp[c] && slots.push([id, i]));
  const ids = slots.map(([id, i]) => (t.piles[id] as number[])[i] as number);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [ids[i], ids[j]] = [ids[j] as number, ids[i] as number];
  }
  slots.forEach(([id, i], n) => ((t.piles[id] as number[])[i] = ids[n] as number));
  return t;
}

describe('strategy: one plan', () => {
  it('never depends on hidden cards: shuffling them changes neither the hint nor the plan (boards of real games)', () => {
    const r = testRng(21);
    let boards = 0;
    for (const o of [opts(2), opts(4)]) {
      for (const seed of [3, 14, 15]) {
        for (const s of playedPositions(seed, o, 12)) {
          const plan = solve(s, o, { maxNodes: 200_000 });
          const hint = hintPlan(s, o);
          const t = shuffleHidden(s, r.int);
          expect(solve(t, o, { maxNodes: 200_000 })).toEqual(plan);
          expect(hintPlan(t, o)).toEqual(hint);
          boards++;
        }
      }
    }
    expect(boards).toBeGreaterThan(30);
  });

  it('ends with something final: a card turned over, a finished run or the deal; nothing after a card turned over', () => {
    for (const o of [opts(2), opts(4)]) {
      for (const seed of [4, 8, 23]) {
        for (const s of playedPositions(seed, o, 7)) {
          const plan = hintPlan(s, o);
          if (!plan) continue;
          const sim = cloneState(s);
          const down = (): number => TABLEAU.reduce((n, t) => n + (sim.piles[t] as number[]).filter((c) => !sim.faceUp[c]).length, 0);
          plan.forEach((m, i) => {
            const [d, r] = [down(), finishedRuns(sim)];
            expect(spider.isLegal(sim, m, o)).toBe(true);
            play(sim, m, o);
            const turned = down() < d;
            if (i < plan.length - 1) expect(turned || m.t === 'dealRow').toBe(false);
            else expect(turned || m.t === 'dealRow' || finishedRuns(sim) > r).toBe(true);
          });
        }
      }
    }
  });

  it('a card turned over while filling the empty columns ends the plan before the deal', () => {
    // t9 is empty; the only runs that can fill it lie on face-down cards
    const s = sp({ t0: ['#5h', '9s'], t1: ['Ah'], t2: ['Ad'], t3: ['Ac'], t4: ['Kc'], t5: ['Kd'], t6: ["Kh'"], t7: ["Kc'"], t8: ["Kd'"], t9: [], stock: ["2c'", "3c'", "4c'", "5c'", "6c'", "7c'", "8c'", "9c'", "10c'", "Jc'"] });
    for (const o of [opts(2), opts(4)]) expect(hintPlan(s, o)).toEqual([{ t: 'move', from: 't0', index: 1, to: 't9' }]);
  });

  it('takes no detour that leads back to a board on the way', () => {
    for (const s of [...playedPositions(5, opts(4), 5), ...playedPositions(6, opts(2), 5)]) {
      const o = opts(4);
      const plan = hintPlan(s, o) ?? [];
      const sim = cloneState(s);
      const seen = new Set([JSON.stringify(sim.piles)]);
      for (const m of plan) {
        play(sim, m, o);
        const k = JSON.stringify(sim.piles);
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
  });

  it('respects the budgets: boards expanded, and the clock', () => {
    const o = opts(4);
    const s = playedPositions(9, o, 20)[2] as GameState;
    for (const n of [1, 50, 500]) expect(strategy(s, o, SOLVE_BEAM, n).nodes).toBeLessThanOrEqual(n);
    expect(strategy(s, o, SOLVE_BEAM, 1_000_000, -1).nodes).toBeLessThanOrEqual(64);
    expect(HINT_BEAM.nodes).toBeLessThan(SOLVE_BEAM.nodes);
  });

  it('an empty stock and nothing to reach: no plan (tidying up alone would only keep the player busy)', () => {
    // ♥8 could join ♥9, but no card can ever be turned over and no run finished
    const s = sp({ t0: ['#2c', 'Kh', '9h'], t1: ['#3c', 'Kd', '8h'], t2: ['Ah'], t3: ['Ad'], t4: ['Kc'], t5: ["Kd'"], t6: ["Kh'"], t7: ["Kc'"], t8: ['Ks'], t9: ["Ks'"] });
    for (const o of [opts(2), opts(4)]) {
      expect(strategy(s, o, SOLVE_BEAM, 40_000).moves).toBeNull();
      expect(hintPlan(s, o)).toBeNull();
      expect(spider.isStuck?.(s, o)).toBe(true);
    }
  });
});

describe('strategy: whole games by the hints', () => {
  const guard = (suits: 2 | 4, seeds: number[], minWins: number, minRuns: number): void => {
    const t0 = performance.now();
    const games = seeds.map((seed) => followHints(seed, opts(suits)));
    const wins = games.filter((g) => g.won).length;
    const runs = games.reduce((n, g) => n + g.runs, 0);
    console.log(`[spider] hint follower, ${suits} suits, deals ${seeds[0]}–${seeds.at(-1)}: ${wins}/${seeds.length} won, ${(runs / seeds.length).toFixed(2)} runs per deal, ${(performance.now() - t0).toFixed(0)} ms`);
    // never the same board twice, never a move and its reverse
    expect(games.map((g) => g.repeats + g.reversals)).toEqual(seeds.map(() => 0));
    expect(wins).toBeGreaterThanOrEqual(minWins);
    expect(runs).toBeGreaterThanOrEqual(minRuns);
  };
  const seeds = Array.from({ length: 12 }, (_, i) => i + 1);

  // before (lookahead + tidy): 4 of 12 with 40 runs
  it('2 suits', () => guard(2, seeds, 6, 55));
  // before: 0 of 12 with 1 run
  it('4 suits', () => guard(4, seeds, 2, 20));
});
