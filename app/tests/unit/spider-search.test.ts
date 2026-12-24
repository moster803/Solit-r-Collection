/** Spider lookahead and solve (§9.1, §9.2): shortest plans to progress, budgets, fairness. */

import { describe, expect, it } from 'vitest';
import type { Move } from '../../src/engine/moves';
import { cloneState, type GameState } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { deal } from '../../src/games/spider/deal';
import { SOLVE_MAX_NODES, solve } from '../../src/games/spider/analysis';
import type { SpiderOptions } from '../../src/games/spider/options';
import { FOUNDATIONS, TABLEAU } from '../../src/games/spider/rules';
import { lookahead } from '../../src/games/spider/search';
import { testRng } from './helpers';
import { median, opts, play, sp } from './spider-helpers';

const O4 = opts(4);
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
/** Filler columns for t4…t9: Kings only go to empty columns (there are none); keep Queens off the column tops. */
const FILL = { t4: ['Kc'], t5: ['Kd'], t6: ["Kh'"], t7: ["Kc'"], t8: ["Kd'"], t9: ["Ks'"] };

const faceDown = (s: GameState): number => TABLEAU.reduce((n, t) => n + (s.piles[t] as number[]).filter((c) => !s.faceUp[c]).length, 0);
const runs = (s: GameState): number => FOUNDATIONS.filter((f) => (s.piles[f] as number[]).length).length;

/**
 * Random mid-game positions: random legal moves (deals now and then) with follow-ups, from
 * random deals. Positions with an empty stock are included.
 */
export function randomPositions(o: SpiderOptions, count: number, seed: number): GameState[] {
  const r = testRng(seed);
  const out: GameState[] = [];
  for (let i = 0; i < count; i++) {
    const s = deal(1 + r.int(1_000_000), o);
    const n = 10 + r.int(120);
    for (let k = 0; k < n; k++) {
      const ms = spider.legalMoves(s, o);
      if (!ms.length) break;
      const d = ms.find((m) => m.t === 'dealRow');
      const m = d && r.next() < 0.12 ? d : r.pick(ms);
      play(s, m, o);
      if (spider.isWon(s)) break;
    }
    if (!spider.isWon(s)) out.push(s);
  }
  return out;
}

/**
 * Plays a plan with follow-ups; checks that its last move makes progress and no other one does.
 * `deals`: the last move may be a deal, and a run may be finished before it.
 */
function checkPlan(s: GameState, moves: Move[], o: SpiderOptions, deals = false): void {
  const sim = cloneState(s);
  moves.forEach((m, i) => {
    const down = faceDown(sim);
    const done = runs(sim);
    const last = i === moves.length - 1;
    expect(spider.isLegal(sim, m, o), `step ${i}`).toBe(true);
    if (!deals || !last) expect(m.t).toBe('move');
    play(sim, m, o);
    const turned = faceDown(sim) < down;
    const progress = turned || runs(sim) > done || m.t === 'dealRow';
    if (last) expect(progress, `progress at the end`).toBe(true);
    else expect(deals ? turned : progress, `progress at step ${i} of ${moves.length}`).toBe(false);
  });
}

describe('Spider lookahead', () => {
  it('finds a 1-move reveal', () => {
    const s = sp({ t0: ['#2c', '8s'], t1: ['9h'], t2: ['Ah'], t3: ['Ad'], ...FILL });
    const r = lookahead(s, O4, 500);
    expect(r).toMatchObject({ status: 'found', moves: [mv('t0', 1, 't1')] });
  });

  it('finds a 3-move reveal (and nothing shorter exists)', () => {
    // ♦5 → ♦6, then ♣6♣5 → ♠7, then ♦7 → ♥8 reveals t0
    const s = sp({ t0: ['#2c', '7d'], t1: ['8h', '6c', '5c'], t2: ['Kh', '7s', '5d'], t3: ['Ks', '6d'], ...FILL });
    const r = lookahead(s, O4, 500);
    expect(r.status).toBe('found');
    if (r.status !== 'found') return;
    expect(r.moves).toHaveLength(3);
    expect(r.moves.at(-1)).toEqual(mv('t0', 1, 't1'));
    checkPlan(s, r.moves, O4);
  });

  it('finds a run completion and prefers it to a reveal at the same depth', () => {
    const s = sp({
      t0: ['Ks', 'Qs', 'Js', '10s', '9s', '8s', '7s', '6s', '5s', '4s', '3s', '2s'],
      t1: ['#3c', 'Kh', 'As'],
      t2: ['#4c', '9h'],
      t3: ['10d'],
      ...FILL,
    });
    const r = lookahead(s, O4, 500);
    expect(r).toMatchObject({ status: 'found', moves: [mv('t1', 2, 't0')] });
  });

  it('finds a run completion that needs a consolidation first', () => {
    // ♠K…♠6 in t0, ♠5♠4 on ♥6 in t1, ♠3♠2♠A on ♦4 in t2: two moves complete the run
    const s = sp({
      t0: ['Ks', 'Qs', 'Js', '10s', '9s', '8s', '7s', '6s'],
      t1: ['Kh', '6h', '5s', '4s'],
      t2: ['Qd', '4d', '3s', '2s', 'As'],
      t3: ['Ah'],
      ...FILL,
    });
    const r = lookahead(s, O4, 500);
    expect(r).toMatchObject({ status: 'found', moves: [mv('t1', 2, 't0'), mv('t2', 2, 't0')] });
    checkPlan(s, r.status === 'found' ? r.moves : [], O4);
  });

  it("returns 'none' on a dead visible board", () => {
    // no move at all
    const a = sp({ t0: ['#2c', '5h'], t1: ['Ah'], t2: ['Ad'], t3: ['Ac'], ...FILL });
    expect(lookahead(a, O4, 500)).toEqual({ status: 'none', nodes: 1 });
    // moves, but none ever reveals or completes (♦5 between the two ♠6)
    const b = sp({ t0: ['#2c', '9h', '5d'], t1: ['Kh', '6s'], t2: ['Qc', "6s'"], t3: ['Ac'], ...FILL });
    const r = lookahead(b, O4, 500);
    expect(r.status).toBe('none');
    expect(r.nodes).toBeGreaterThan(1);
    // breaking a natural run is pruned: ♠8 could go on ♥9 but would leave ♠9
    const c = sp({ t0: ['#2c', '9s', '8s'], t1: ['Kh', '9h'], t2: ['Ad'], t3: ['Ac'], ...FILL });
    expect(lookahead(c, O4, 500).status).toBe('none');
    expect(spider.legalMoves(c, O4)).toContainEqual(mv('t0', 2, 't1'));
  });

  it('respects the node and time budgets', () => {
    const states = randomPositions(O4, 60, 11);
    const big = states.find((s) => lookahead(s, O4, 20_000).nodes > 300);
    expect(big).toBeDefined();
    if (!big) return;
    for (const n of [1, 10, 100]) {
      const r = lookahead(big, O4, n);
      expect(r.nodes).toBeLessThanOrEqual(n);
    }
    expect(lookahead(big, O4, 1)).toEqual({ status: 'budget', nodes: 1 });
    // a time budget that is already over stops at the first check (every 128 nodes)
    expect(lookahead(big, O4, 20_000, -1).nodes).toBe(128);
    for (const s of states) expect(lookahead(s, O4, 50).nodes).toBeLessThanOrEqual(50);
  });

  it('never reads face-down ids: permuting them changes nothing (§9.1 fairness)', () => {
    for (const o of [opts(4), opts(2)]) {
      const r = testRng(77);
      for (const s of randomPositions(o, 40, o.suits)) {
        const a = lookahead(s, o, 3000);
        const hintA = spider.hintPlan?.(s, o);
        const solveA = solve(s, o, { maxNodes: 200_000 });
        const stuckA = spider.isStuck?.(s, o);
        const scoresA = spider.legalMoves(s, o).map((m) => spider.hintScore?.(s, m, o));
        for (let k = 0; k < 3; k++) {
          // collect all face-down positions (columns and stock), shuffle their ids among them
          const t = cloneState(s);
          const slots: [string, number][] = [];
          for (const id of ['stock', ...TABLEAU]) (t.piles[id] as number[]).forEach((c, i) => !t.faceUp[c] && slots.push([id, i]));
          const ids = slots.map(([id, i]) => (t.piles[id] as number[])[i] as number);
          for (let i = ids.length - 1; i > 0; i--) {
            const j = r.int(i + 1);
            [ids[i], ids[j]] = [ids[j] as number, ids[i] as number];
          }
          slots.forEach(([id, i], n) => ((t.piles[id] as number[])[i] = ids[n] as number));
          expect(lookahead(t, o, 3000)).toEqual(a);
          expect(spider.hintPlan?.(t, o)).toEqual(hintA);
          if (k === 0) expect(solve(t, o, { maxNodes: 200_000 })).toEqual(solveA);
          expect(spider.isStuck?.(t, o)).toBe(stuckA);
          expect(spider.legalMoves(t, o).map((m) => spider.hintScore?.(t, m, o))).toEqual(scoresA);
        }
      }
    }
  });

  it('every found plan is legal and makes progress only on its last move', () => {
    for (const o of [opts(1), opts(2), opts(4)]) {
      for (const s of randomPositions(o, 40, 100 + o.suits)) {
        const r = lookahead(s, o, 3000);
        if (r.status === 'found') checkPlan(s, r.moves, o);
      }
    }
  });
});

describe('Spider solve', () => {
  it("never returns 'unsolvable'; 'solved' = a plan to progress (2 and 4 suits: or to a deal), within its budget", () => {
    const seen = new Set<string>();
    for (const o of [opts(1), opts(2), opts(4)]) {
      for (const s of randomPositions(o, 50, 200 + o.suits)) {
        for (const maxNodes of [1, 200, 1_000_000]) {
          const r = solve(s, o, { maxNodes });
          seen.add(r.status);
          expect(['solved', 'unknown']).toContain(r.status);
          expect(r.nodes).toBeLessThanOrEqual(Math.min(maxNodes, SOLVE_MAX_NODES));
          if (r.status === 'solved') checkPlan(s, r.moves, o, o.suits !== 1);
        }
      }
    }
    expect([...seen].sort()).toEqual(['solved', 'unknown']);
    // a dead board and a won board: still only 'unknown'
    expect(solve(sp({ t0: ['#2c', '5h'], t1: ['Ah'], t2: ['Ad'], t3: ['Ac'], ...FILL }), O4, { maxNodes: 1000 }).status).toBe('unknown');
    const won = sp({}, { runs: 8 });
    won.won = true;
    expect(solve(won, O4, { maxNodes: 1000 }).status).toBe('unknown');
    expect(spider.solve).toBe(solve);
  });

  it('is fast (logged): lookahead 3000 / 20 000 on random mid-game positions', () => {
    const states = [opts(1), opts(2), opts(4)].flatMap((o) => randomPositions(o, 60, 300 + o.suits).map((s) => [s, o] as const));
    for (const budget of [500, 3000, 20_000]) {
      const ms: number[] = [];
      let nodes = 0;
      for (const [s, o] of states) {
        const t = performance.now();
        nodes += lookahead(s, o, budget).nodes;
        ms.push(performance.now() - t);
      }
      const total = ms.reduce((a, b) => a + b, 0);
      console.log(
        `[spider] lookahead ${budget}: ${states.length} positions, median ${median(ms).toFixed(3)} ms, mean ${(total / ms.length).toFixed(2)} ms, max ${Math.max(...ms).toFixed(1)} ms, ${((total * 1000) / Math.max(1, nodes)).toFixed(1)} µs/node`,
      );
      expect(median(ms)).toBeLessThan(budget === 20_000 ? 50 : 10);
    }
  });
});
