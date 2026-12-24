/** Spider hints (§9.3, §9.4), "stuck" (§9.5) and a hint-following bot. */

import { describe, expect, it } from 'vitest';
import { bestHint } from '../../src/engine/hints';
import { movesEqual, type Move } from '../../src/engine/moves';
import { cloneState, type GameState } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { fillMove, hintPlan, hintScore, isStuck, solve } from '../../src/games/spider/analysis';
import { deal } from '../../src/games/spider/deal';
import { faces, type SpiderOptions } from '../../src/games/spider/options';
import { FOUNDATIONS, TABLEAU, validateState } from '../../src/games/spider/rules';
import { lookahead } from '../../src/games/spider/search';
import { testRng } from './helpers';
import { median, opts, play, sp } from './spider-helpers';

const O4 = opts(4);
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
const FILL = { t4: ['Kc'], t5: ['Kd'], t6: ["Kh'"], t7: ["Kc'"], t8: ["Kd'"], t9: ["Ks'"] };
const stock10 = ["Ac'", "2c'", "3c'", "4c'", "5c'", "6c'", "7c'", "8c'", "9c'", "10c'"];

/** (finished runs, revealed cards, natural links, empty columns): the hint potential of §9.3. */
function potential(s: GameState, o: SpiderOptions): number[] {
  const f = faces(o);
  let down = 0;
  let nat = 0;
  let empty = 0;
  for (const t of TABLEAU) {
    const p = s.piles[t] as number[];
    if (!p.length) empty++;
    p.forEach((c, i) => {
      if (!s.faceUp[c]) down++;
      const a = p[i - 1];
      if (a !== undefined && s.faceUp[a] && s.faceUp[c] && c % 13 === (a % 13) - 1 && Math.floor((f[a] as number) / 13) === Math.floor((f[c] as number) / 13)) nat++;
    });
  }
  return [FOUNDATIONS.filter((x) => (s.piles[x] as number[]).length).length, -down, nat, empty];
}
const greater = (a: number[], b: number[]): boolean => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return (a[i] as number) > (b[i] as number);
  return false;
};

describe('Spider hintScore', () => {
  it('scores the §9.3 table (1 suit); with 2 and 4 suits only a finished run (the plan judges the rest)', () => {
    const s = sp({
      t0: ['Ks', 'Qs', 'Js', '10s', '9s', '8s', '7s', '6s', '5s', '4s', '3s', '2s'],
      t1: ['#3c', 'Kh', 'As'], // A completes t0 (+200), joins (+41)
      t2: ['#4c', '9h'], // 9 → 10 reveals (+100), joins (+41)
      t3: ['10d'],
      t4: ['8h'], // 8 → 9 empties t4 (+60) and joins (+41)
      t5: ['#5c', '10h', '9c', '8c'], // 9 8 → 10 (t3): joins (+42), breaks 10 9 (−60)
      t6: ['#6c', "10h'", "9h'", "8d'"], // 8 → 9 (t2): joins (+41), breaks 9 8 (−60)
      t7: ['#7c', '2d', '8d'], // 8 → 9 (t2): joins (+41)
      t8: ['Jh'],
      t9: ['Jc'],
    });
    const O1 = opts(1);
    expect(hintScore(s, mv('t1', 2, 't0'), O1)).toBe(200 + 40 + 1);
    expect(hintScore(s, mv('t2', 1, 't3'), O1)).toBe(100 + 40 + 1);
    expect(hintScore(s, mv('t4', 0, 't2'), O1)).toBe(60 + 40 + 1);
    expect(hintScore(s, mv('t5', 2, 't3'), O1)).toBe(40 + 2 - 60);
    expect(hintScore(s, mv('t6', 3, 't2'), O1)).toBe(40 + 1 - 60);
    expect(hintScore(s, mv('t7', 2, 't2'), O1)).toBe(40 + 1);
    expect(hintScore(s, mv('t3', 0, 't8'), O1)).toBe(60 + 40 + 1); // 10 → J empties t3
    expect(hintScore(s, { t: 'dealRow' }, O1)).toBe(0);
    expect(hintScore(s, mv('t0', 0, 'f0'), O1)).toBe(0);
    expect(hintScore(s, mv('t0', 0, 't9'), O1)).toBe(0); // illegal
    for (const o of [opts(2), O4]) {
      expect(spider.legalMoves(s, o).filter((m) => hintScore(s, m, o) > 0)).toEqual([mv('t1', 2, 't0')]);
      expect(hintScore(s, mv('t1', 2, 't0'), o)).toBe(200 + 40 + 1);
    }
  });

  it('a move to an empty column scores only when it reveals', () => {
    const s = sp({ t0: ['#2c', '9s'], t1: ['Kh', '5d'], t2: [], ...FILL });
    expect(hintScore(s, mv('t0', 1, 't2'), opts(1))).toBe(100);
    expect(hintScore(s, mv('t1', 1, 't2'), opts(1))).toBe(0);
  });

  it('positive scores strictly raise the potential (runs, reveals, naturals, empties) on random positions', () => {
    for (const o of [opts(1), opts(2), opts(4)]) {
      const r = testRng(o.suits * 13);
      for (let g = 0; g < 15; g++) {
        const s = deal(1 + r.int(1_000_000), o);
        for (let k = 0; k < 80; k++) {
          const ms = spider.legalMoves(s, o);
          for (const m of ms) {
            const sc = hintScore(s, m, o);
            if (sc <= 0) continue;
            const t = cloneState(s);
            play(t, m, o);
            expect(greater(potential(t, o), potential(s, o)), JSON.stringify(m)).toBe(true);
          }
          const m = r.pick(ms);
          if (!m) break;
          play(s, m, o);
          if (spider.isWon(s)) break;
        }
      }
    }
  });

  it('following only positive single hints never loops (200 steps, random deals)', () => {
    for (const o of [opts(1), opts(2), opts(4)]) {
      for (let seed = 1; seed <= 12; seed++) {
        const s = deal(seed * 7919, o);
        const seen = new Set<string>();
        for (let k = 0; k < 200; k++) {
          // the face-up flags belong to the key: a run moved back onto its revealed parent is progress
          const key = JSON.stringify(s.piles) + s.faceUp.join('');
          expect(seen.has(key)).toBe(false);
          seen.add(key);
          // a positive hint if there is one, else a deal (keeps the game going)
          const m = bestHint(spider, s, o) ?? (spider.isLegal(s, { t: 'dealRow' }, o) ? ({ t: 'dealRow' } as Move) : null);
          if (!m) break;
          play(s, m, o);
          if (spider.isWon(s)) break;
        }
      }
    }
  });
});

describe('Spider hintPlan', () => {
  it('1. the lookahead plan', () => {
    const s = sp({ t0: ['#2c', '8s'], t1: ['9h'], t2: ['Ah'], t3: ['Ad'], ...FILL, stock: stock10 });
    expect(hintPlan(s, O4)).toEqual([mv('t0', 1, 't1')]);
  });

  it('2. else deal a row', () => {
    const s = sp({ t0: ['#2c', '5h'], t1: ['Ah'], t2: ['Ad'], t3: ['Ac'], ...FILL, stock: stock10 });
    expect(lookahead(s, O4, 3000).status).toBe('none');
    expect(hintPlan(s, O4)).toEqual([{ t: 'dealRow' }]);
  });

  it('3. else fill the empty column and deal in one plan', () => {
    // t3 is empty; the deal is blocked; no card to turn over, no run to finish
    const s = sp({ t0: ['5h', '9c', '8d'], t1: ['Ah', 'Ks', 'Qs'], t2: ['Ad', '7c', '6c', '5c'], ...FILL, t3: [], stock: stock10 });
    for (const o of [opts(2), O4]) {
      const p = hintPlan(s, o) as Move[];
      expect(p.at(-1)).toEqual({ t: 'dealRow' });
      const sim = cloneState(s);
      for (const m of p) {
        expect(spider.isLegal(sim, m, o)).toBe(true);
        play(sim, m, o);
      }
      expect((sim.piles.stock as number[]).length).toBe(0);
    }
  });

  it('3. only one long run left: a split fills the empty column (the last resort)', () => {
    const s = sp({ t0: ['10s', '9s', '8s'], t1: [], t2: ['Ad'], t3: ['Ac'], ...FILL, stock: stock10 });
    expect(hintPlan(s, O4)).toEqual([mv('t0', 1, 't1'), { t: 'dealRow' }]);
  });

  it('fillMove: a King-headed run first, then longer runs, then the leftmost', () => {
    const s = sp({ t0: ['5h', '9c', '8d'], t1: ['Ah', 'Ks', 'Qs'], t2: ['Ad', '7c', '6c', '5c'], ...FILL, t3: [], stock: stock10 });
    expect(fillMove(s, O4)).toEqual(mv('t1', 1, 't3'));
    // without the King run: the longer run (♣7♣6♣5), then the leftmost
    const t = sp({ t0: ['5h', '9c', '8c'], t1: ['Ah', 'Jd', 'Qd'], t2: ['Ad', '7c', '6c', '5c'], ...FILL, t3: [], stock: stock10 });
    expect(fillMove(t, O4)).toEqual(mv('t2', 1, 't3'));
    const u = sp({ t0: ['5h', '9c', '8c'], t1: ['Ah', 'Jd', 'Qd'], t2: ['Ad', '7c', '6h'], ...FILL, t3: [], stock: stock10 });
    expect(fillMove(u, O4)).toEqual(mv('t0', 1, 't3'));
  });

  it('3. several empty columns: one fill per empty column, then the deal (the plan replays)', () => {
    const s = sp({ t0: ['5h', '9c', '8d'], t1: ['Ah', 'Ks', 'Qs'], t2: ['Ad', '7c', '6c', '5c', '3h'], t4: ['Kc'], t5: ['Kd'], t6: ["Kh'"], stock: stock10 });
    const p = hintPlan(s, O4);
    expect(p).not.toBeNull();
    expect(p?.at(-1)).toEqual({ t: 'dealRow' });
    expect(p?.length).toBe(1 + 4); // t3, t7, t8, t9
    const sim = cloneState(s);
    for (const m of p ?? []) {
      expect(spider.isLegal(sim, m, O4)).toBe(true);
      play(sim, m, O4);
    }
  });

  it('4. else null (empty stock, nothing reachable)', () => {
    const s = sp({ t0: ['#2c', '5h'], t1: ['Ah'], t2: ['Ad'], t3: ['Ac'], ...FILL });
    expect(hintPlan(s, O4)).toBeNull();
    const won = sp({}, { runs: 8 });
    won.won = true;
    expect(hintPlan(won, O4)).toBeNull();
  });
});

/** Random positions with an EMPTY stock (all five rows dealt), where isStuck really searches. */
function endgamePositions(o: SpiderOptions, count: number, seed: number): GameState[] {
  const r = testRng(seed);
  const out: GameState[] = [];
  for (let g = 0; out.length < count && g < count * 10; g++) {
    const s = deal(1 + r.int(1_000_000), o);
    for (let k = 0; k < 400 && !spider.isWon(s); k++) {
      const ms = spider.legalMoves(s, o);
      if (!ms.length) break;
      const d = ms.find((m) => m.t === 'dealRow');
      play(s, d && r.next() < 0.25 ? d : r.pick(ms), o);
      if (!(s.piles.stock as number[]).length && r.next() < 0.1) break;
    }
    if (!(s.piles.stock as number[]).length && !spider.isWon(s)) out.push(s);
  }
  return out;
}

describe('Spider isStuck', () => {
  it('false while the stock has cards (even with no move at all)', () => {
    expect(isStuck(deal(1, O4), O4)).toBe(false);
    const s = sp({ t0: ['#2c', '5h'], t1: ['Ah'], t2: ['Ad'], t3: ['Ac'], ...FILL, stock: stock10 });
    expect(isStuck(s, O4)).toBe(false);
    const blocked = sp({ t0: ['5h', '9c'], t1: ['Ah'], t2: ['Ad'], ...FILL, stock: stock10 });
    expect(isStuck(blocked, O4)).toBe(false);
  });

  it('true on a dead endgame: no move, or moves that never make progress', () => {
    expect(isStuck(sp({ t0: ['#2c', '5h'], t1: ['Ah'], t2: ['Ad'], t3: ['Ac'], ...FILL }), O4)).toBe(true);
    expect(isStuck(sp({ t0: ['#2c', '9h', '5d'], t1: ['Kh', '6s'], t2: ['Qc', "6s'"], t3: ['Ac'], ...FILL }), O4)).toBe(true);
    expect(spider.isStuck?.(sp({ t0: ['#2c', '9h', '5d'], t1: ['Kh', '6s'], t2: ['Qc', "6s'"], t3: ['Ac'], ...FILL }), O4)).toBe(true);
  });

  it('false when progress is reachable or the budget runs out; never once won', () => {
    expect(isStuck(sp({ t0: ['#2c', '8s'], t1: ['9h'], t2: ['Ah'], t3: ['Ad'], ...FILL }), O4)).toBe(false);
    const b = sp({ t0: ['#2c', '9h', '5d'], t1: ['Kh', '6s'], t2: ['Qc', "6s'"], t3: ['Ac'], ...FILL });
    expect(isStuck(b, O4, 1)).toBe(false); // budget
    const won = sp({}, { runs: 8 });
    won.won = true;
    expect(isStuck(won, O4)).toBe(false);
  });

  it('is fast: median < 5 ms over 200 random endgame positions (logged)', () => {
    const states = [opts(1), opts(2), opts(4)].flatMap((o) => endgamePositions(o, 67, 500 + o.suits).map((s) => [s, o] as const));
    expect(states.length).toBeGreaterThanOrEqual(200);
    const ms: number[] = [];
    let stuck = 0;
    for (const [s, o] of states) {
      const t = performance.now();
      if (isStuck(s, o)) stuck++;
      ms.push(performance.now() - t);
    }
    console.log(`[spider] isStuck: ${states.length} endgame positions, ${stuck} stuck, median ${median(ms).toFixed(3)} ms, max ${Math.max(...ms).toFixed(2)} ms`);
    expect(median(ms)).toBeLessThan(5);
  });

  it('legalMoves and hints are cheap (logged)', () => {
    const r = testRng(3);
    const t0 = performance.now();
    let n = 0;
    const hintMs: number[] = [];
    for (const o of [opts(1), opts(2), opts(4)]) {
      for (let g = 0; g < 10; g++) {
        const s = deal(1 + r.int(1_000_000), o);
        for (let k = 0; k < 60 && !spider.isWon(s); k++) {
          const ms = spider.legalMoves(s, o);
          n++;
          const t = performance.now();
          if (!bestHint(spider, s, o)) hintPlan(s, o);
          hintMs.push(performance.now() - t);
          const m = r.pick(ms);
          if (!m) break;
          play(s, m, o);
        }
      }
    }
    const per = (performance.now() - t0) / n;
    console.log(`[spider] per position: legalMoves + hint + move ${per.toFixed(3)} ms; hint median ${median(hintMs).toFixed(3)} ms, max ${Math.max(...hintMs).toFixed(1)} ms`);
    expect(median(hintMs)).toBeLessThan(5);
  });
});

/**
 * The hint the app gives (§9.2): the worker's solve → its plan; else the
 * session's hint: a positive single move, else hintPlan. Plans are followed while legal.
 */
export function playByHints(seed: number, o: SpiderOptions, maxSteps = 3000): { won: boolean; runs: number; moves: number } {
  const s = deal(seed, o);
  let plan: Move[] = [];
  for (let k = 0; k < maxSteps && !spider.isWon(s); k++) {
    let m = plan.shift();
    if (m && !spider.isLegal(s, m, o)) {
      plan = [];
      m = undefined;
    }
    if (!m) {
      const r = solve(s, o, { maxNodes: 200_000 });
      if (r.status === 'solved') plan = r.moves.slice();
      else {
        const single = bestHint(spider, s, o);
        plan = single ? [single] : (hintPlan(s, o) ?? []);
      }
      m = plan.shift();
    }
    if (!m) break;
    expect(spider.isLegal(s, m, o)).toBe(true);
    play(s, m, o);
    expect(validateState(s, o)).toBe(true);
  }
  return { won: spider.isWon(s), runs: FOUNDATIONS.filter((f) => (s.piles[f] as number[]).length).length, moves: s.moves };
}

describe('Spider hint-following bot', () => {
  it('wins most 1-suit deals by following the hints (logged)', () => {
    let wins = 0;
    let runs = 0;
    const N = 12;
    for (let seed = 1; seed <= N; seed++) {
      const r = playByHints(seed, opts(1));
      if (r.won) wins++;
      runs += r.runs;
    }
    console.log(`[spider] hint bot, 1 suit: ${wins}/${N} won, ${(runs / N).toFixed(2)} runs per deal`);
    expect(wins).toBeGreaterThanOrEqual(N / 2);
  });

  it('hints never suggest the same move twice in a row without progress (plan moves are distinct)', () => {
    for (const o of [opts(2), opts(4)]) {
      const s = deal(4711, o);
      let last: Move | null = null;
      let repeats = 0;
      for (let k = 0; k < 300 && !spider.isWon(s); k++) {
        const r = solve(s, o, { maxNodes: 200_000 });
        const m = r.status === 'solved' ? r.moves[0] : (bestHint(spider, s, o) ?? hintPlan(s, o)?.[0]);
        if (!m) break;
        if (last && movesEqual(last, m) && m.t !== 'dealRow') repeats++;
        last = m;
        play(s, m, o);
      }
      expect(repeats).toBeLessThan(5);
    }
  });
});
