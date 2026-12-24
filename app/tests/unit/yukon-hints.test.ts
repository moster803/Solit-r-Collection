/**
 * Yukon hints and search (docs/analyse/yukon-erfolge.md §8, §9): hints never read face-down cards
 * (permuting the hidden ids changes no tap, score, plan, solve or stuck answer), plans replay
 * legally and end in a reveal (or a win when nothing is face down), `solve` never says
 * 'unsolvable', `isStuck` on crafted dead boards and on deal #1, its cost after every move,
 * the open solver on the bot's all-face-up endgames, auto-complete and its memo.
 */

import { describe, expect, it } from 'vitest';
import { planAutoComplete } from '../../src/engine/autoplay';
import { applyMove, type Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, type GameState } from '../../src/engine/state';
import {
  AUTO_COLUMN_MOVES,
  STUCK_NODES,
  STUCK_THOROUGH_NODES,
  autoCompleteStep,
  autoMove,
  canAutoComplete,
  hintPlan,
  hintScore,
  isSafeToFoundation,
  isStuck,
  legalMoves,
  tapAction,
  whyNot,
} from '../../src/games/yukon/analysis';
import { deal } from '../../src/games/yukon/deal';
import type { YukonOptions } from '../../src/games/yukon/options';
import { TABLEAU, hiddenCount, isLegal, isTableau } from '../../src/games/yukon/rules';
import { PLAN_NODES, clearOpenPlanMemo, guided, lookahead, openPlan, openPlanColumnMoves, openSolve, openWin, progress, solve, turned } from '../../src/games/yukon/search';
import { wayBack } from '../../src/games/yukon/way-back';
import { c, testRng } from './helpers';
import { classic, collectPositions, fnd, followHints, game, move, pct, permuteHidden, russian, yb } from './yukon-helpers';

const seeds = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);

/** Everything the player could be told about a board (no wall-clock limits, so it is deterministic). */
function answers(s: GameState, o: YukonOptions): unknown {
  const taps: unknown[] = [];
  const why: unknown[] = [];
  for (const t of TABLEAU) {
    const p = s.piles[t] as number[];
    for (let i = 0; i < p.length; i++) {
      taps.push(tapAction(s, t, i, o));
      why.push(whyNot(s, t, i, null, o));
      for (const to of TABLEAU) why.push(whyNot(s, t, i, to, o));
    }
  }
  const moves = legalMoves(s, o);
  // the way back, with every other column tried already
  const way = (b: GameState) => wayBack.search(o, new Set())(b, new Set(TABLEAU.flatMap((t, i) => (i % 2 ? Array.from({ length: 6 }, (_, k) => turned(t, k)) : []))));
  return {
    taps,
    why,
    moves,
    scores: moves.map((m) => hintScore(s, m, o)),
    auto: [autoMove(s, o, 'safe'), autoMove(s, o, 'always')],
    plan: hintPlan(s, o),
    solve: solve(s, o, { maxNodes: 5000 }),
    stuck: progress(s, o, STUCK_NODES).status,
    near: lookahead(s, o, 2000),
    guided: guided(s, o, 1000),
    back: way(s),
  };
}

/** Plays `moves` on a copy; every move must be legal. */
function replay(s: GameState, o: YukonOptions, moves: readonly Move[]): { end: GameState; hiddenBefore: number[] } {
  const t = cloneState(s);
  const hiddenBefore: number[] = [];
  for (const m of moves) {
    expect(isLegal(t, m, o), JSON.stringify(m)).toBe(true);
    hiddenBefore.push(hiddenCount(t));
    applyMove(game, t, m, o);
  }
  return { end: t, hiddenBefore };
}

const classicPos = collectPositions(classic, seeds(1, 24), 4);
const russianPos = collectPositions(russian, seeds(1, 24), 2);

describe('Yukon hints are fair (never read a face-down card)', () => {
  for (const [o, pos] of [
    [classic, classicPos],
    [russian, russianPos],
  ] as const) {
    it(`${o.variant}: permuting the face-down ids changes no answer (${pos.boards.length} boards × 2 permutations)`, () => {
      const r = testRng(o.variant === 'classic' ? 21 : 22);
      let hidden = 0;
      for (const s of pos.boards) {
        if (!hiddenCount(s)) continue;
        hidden++;
        const a = answers(s, o);
        for (let k = 0; k < 2; k++) {
          const p = permuteHidden(s, r.next);
          expect(JSON.stringify(answers(p, o))).toBe(JSON.stringify(a));
        }
      }
      expect(hidden).toBeGreaterThan(40);
    });
  }

  it('the thorough stuck check is fair too (deal #1 and stuck ends of the bot)', () => {
    const r = testRng(23);
    const boards = [deal(1, classic), ...classicPos.ends.filter((s) => hiddenCount(s) > 0).slice(0, 6)];
    for (const s of boards) {
      const a = progress(s, classic, STUCK_THOROUGH_NODES).status;
      expect(progress(permuteHidden(s, r.next), classic, STUCK_THOROUGH_NODES).status).toBe(a);
    }
  });
});

describe('Yukon plans', () => {
  it('lookahead plans replay legally and turn a card only with their last move; open plans win', () => {
    let reveals = 0;
    let wins = 0;
    for (const [o, pos] of [
      [classic, classicPos],
      [russian, russianPos],
    ] as const) {
      for (const s of [...pos.boards, ...pos.ends]) {
        const r = solve(s, o, { maxNodes: 20_000 });
        expect(r.status).not.toBe('unsolvable');
        if (r.status !== 'solved') continue;
        expect(r.moves.length).toBeGreaterThan(0);
        const { end, hiddenBefore } = replay(s, o, r.moves);
        if (hiddenCount(s) > 0) {
          // no card turns before the last move, the last move turns one
          expect(hiddenBefore.every((h) => h === hiddenCount(s))).toBe(true);
          expect(hiddenCount(end)).toBe(hiddenCount(s) - 1);
          reveals++;
        } else {
          expect(game.isWon(end)).toBe(true);
          wins++;
        }
        // hintPlan: the same kind of plan with the small budget
        const hp = hintPlan(s, o);
        if (hp) {
          const h = replay(s, o, hp);
          if (hiddenCount(s) > 0) expect(hiddenCount(h.end)).toBe(hiddenCount(s) - 1);
          else expect(game.isWon(h.end)).toBe(true);
        }
      }
    }
    expect(reveals).toBeGreaterThan(50);
    expect(wins).toBeGreaterThan(5);
  });

  it('solve never says unsolvable, not even on dead boards; a won board is unknown', () => {
    for (const o of [classic, russian]) expect(solve(deadHidden(), o, { maxNodes: 50_000 }).status).toBe('unknown');
    expect(solve(deadOpen(), russian, { maxNodes: 50_000 }).status).toBe('unknown');
    expect(openSolve(deadOpen(), russian, 50_000).status).toBe('none');
    expect(solve(yb(fnd({ s: 13, h: 13, d: 13, c: 13 })), classic, { maxNodes: 100 }).status).toBe('unknown');
  });

  it('the best terminal of the shallowest depth: most face-down cards left in the source, a foundation move counts', () => {
    // two reveals at depth 1: 5s from t0 (1 card below) or 5c from t1 (3 below) → t1 wins
    const s = yb({ t0: ['#2h', '5s'], t1: ['#3h', '#4h', '#9d', '5c'], t2: ['6h'], t3: ['6d'], t4: ['Ks'], t5: ['Kc'], t6: ['Qs'] }, { rest: 't4' });
    const r = lookahead(s, classic, 1000);
    expect(r.status).toBe('found');
    if (r.status === 'found') expect(r.moves).toEqual([move('t1', 3, 't2')]);
    // a reveal to a foundation scores 10 more than the same reveal to a column: 2d (on 1 hidden) up
    // beats 8c onto 9h (on 1 hidden)
    const f = yb({ t0: ['10s', '9h'], t1: ['#2h', '8c'], t2: ['#3c', '2d'], t3: ['Kd'], t4: ['Kh'], t5: ['Ks'], t6: ['Kc'], f0: ['Ad'] }, { rest: 't3' });
    const r3 = lookahead(f, classic, 1000);
    expect(r3.status).toBe('found');
    if (r3.status === 'found') expect(r3.moves).toEqual([move('t2', 1, 'f0')]);
  });

  it('pruning: a card is not moved off a face-up parent it already builds on, unless that parent can go up', () => {
    // 9h lies on 10s already; moving it to 10c gains nothing: no plan (pruned 'none'), and the search
    // with every move finds no reveal either
    // (Kings at index 0 never move; the face-down cards lie under 10s)
    const cols = { t0: ['10s', '9h'], t1: ['Kd', '10c'], t2: ['Kh'], t3: ['Ks'], t4: ['Kc'], t5: ['Qd'], t6: ['Qh'] };
    const s = yb(cols, { rest: 't0' });
    expect(lookahead(s, classic, 1000).status).toBe('none');
    expect(guided(s, classic, 1000).status).toBe('none');
    expect(isStuck(s, classic)).toBe(true);
    // the parent fits a foundation: the move is expanded, 10s goes up, 2d turns
    const t = yb({ ...cols, ...fnd({ s: 9 }) }, { rest: 't0' });
    const n = (t.piles.t0 as number[]).length;
    const r = lookahead(t, classic, 1000);
    expect(r.status).toBe('found');
    if (r.status === 'found') expect(r.moves).toEqual([move('t0', n - 1, 't1'), move('t0', n - 2, 'f0')]);
  });

  it('take-backs: a card comes back from a foundation when that leads to a reveal', () => {
    // 4c (on top of a face-down card) needs a red 5; 5h is on the foundation
    const s = yb({ t0: ['4c'], t1: ['Kd', '6s'], t2: ['Kc'], t3: ['Ks'], t4: ['Kh'], t5: ['Qd'], t6: ['Qh'], ...fnd({ h: 5 }) }, { rest: 't0' });
    const n = (s.piles.t0 as number[]).length;
    const r = lookahead(s, classic, 1000);
    expect(r.status).toBe('found');
    if (r.status === 'found') expect(r.moves).toEqual([move('f0', 4, 't1'), move('t0', n - 1, 't1')]);
  });
});

/** Classic: every face-up card black, no Ace up, no empty column, cards face down under 6s. */
function deadHidden(): GameState {
  return yb({ t0: ['10h'], t1: ['9s'], t2: ['9c'], t3: ['Jc'], t4: ['3c'], t5: ['8s'], t6: ['4c', '6s'] }, { rest: 't6' });
}

/** Russisch, nothing face down: As 2h / Ah 2s block each other, Kings at the bottom. */
function deadOpen(): GameState {
  const rest = (suit: string) => ['K', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q'].map((r) => r + suit);
  return yb({ t0: ['As', '2h'], t1: ['Ah', '2s'], t2: rest('s'), t3: rest('h'), ...fnd({ d: 13, c: 13 }) });
}

describe('Yukon isStuck', () => {
  it('true on crafted dead boards (with and without face-down cards); false on deal #1', () => {
    const h = deadHidden();
    expect(hiddenCount(h)).toBeGreaterThan(0);
    for (const o of [classic, russian]) {
      expect(isStuck(h, o)).toBe(true);
      expect(isStuck(h, o, true)).toBe(true);
    }
    // a move is possible (10h → Jc, 9s… ), but none ever turns a card
    expect(legalMoves(h, classic).length).toBeGreaterThan(0);
    const d = deadOpen();
    expect(hiddenCount(d)).toBe(0);
    expect(isStuck(d, russian)).toBe(true);
    expect(isStuck(d, russian, true)).toBe(true);
    expect(legalMoves(d, russian).length).toBeGreaterThan(0);
    expect(canAutoComplete(d, russian)).toBe(false);
    for (const o of [classic, russian]) {
      expect(isStuck(deal(1, o), o)).toBe(false);
      expect(isStuck(deal(1, o), o, true)).toBe(false);
    }
    const w = yb(fnd({ s: 13, h: 13, d: 13, c: 13 }));
    expect(isStuck(w, classic)).toBe(false);
  });

  it('after every move: p95 < 5 ms over 300 boards from the hint follower (both variants)', () => {
    const boards: [GameState, YukonOptions][] = [];
    for (const s of classicPos.boards) boards.push([s, classic]);
    for (const s of russianPos.boards) boards.push([s, russian]);
    const sample = boards.filter((_, i) => i % Math.max(1, Math.floor(boards.length / 300)) === 0).slice(0, 300);
    expect(sample.length).toBeGreaterThanOrEqual(200);
    const ms: number[] = [];
    for (const [s, o] of sample) {
      const t0 = performance.now();
      isStuck(s, o);
      ms.push(performance.now() - t0);
    }
    const p50 = pct(ms, 0.5);
    const p95 = pct(ms, 0.95);
    console.log(`[yukon] isStuck over ${ms.length} boards: median ${p50.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, max ${Math.max(...ms).toFixed(2)} ms`);
    expect(p95).toBeLessThan(5);
  });

  it('a hint (hintPlan) costs little: median and p95 over the same boards', () => {
    const ms: number[] = [];
    for (const s of [...classicPos.boards, ...russianPos.boards].slice(0, 300)) {
      const o = classicPos.boards.includes(s) ? classic : russian;
      const t0 = performance.now();
      hintPlan(s, o);
      ms.push(performance.now() - t0);
    }
    console.log(`[yukon] hintPlan over ${ms.length} boards: median ${pct(ms, 0.5).toFixed(3)} ms, p95 ${pct(ms, 0.95).toFixed(2)} ms, max ${Math.max(...ms).toFixed(1)} ms`);
    expect(pct(ms, 0.5)).toBeLessThan(5);
  });
});

describe('Yukon autoplay and auto-complete', () => {
  it('safe rule: classic = Klondike’s; Russisch = always', () => {
    const s = yb({ t0: ['5h'], t1: ['3s'], ...fnd({ h: 4, s: 2, c: 3, d: 1 }) });
    expect(isSafeToFoundation(s, c('5h'), classic)).toBe(false); // ♣ at 3 < 4
    expect(isSafeToFoundation(s, c('3s'), classic)).toBe(false); // ♦ at 1 < 2
    expect(isSafeToFoundation(s, c('2d'), classic)).toBe(true);
    expect(isSafeToFoundation(s, c('5h'), russian)).toBe(true);
    expect(autoMove(s, classic, 'safe')).toBeNull();
    expect(autoMove(s, classic, 'always')).toEqual(move('t1', 0, 'f0')); // lowest rank first (3s)
    expect(autoMove(s, russian, 'safe')).toEqual(move('t1', 0, 'f0'));
    const t = yb({ t0: ['5h'], t1: ['3s'], ...fnd({ h: 4, s: 2, c: 4, d: 4 }) });
    expect(autoMove(t, classic, 'safe')).toEqual(move('t1', 0, 'f0'));
    // HOLD: the card just taken back stays down, and as long as it does, "Immer" sends up only what no
    // other card can need: not the 5h (♠ at 2: a black 4 may need it), but the 2c
    expect(autoMove(yb({ t0: ['5h'], t1: ['3s'], ...fnd({ h: 4, s: 2, c: 4, d: 4 }) }), classic, 'always')).toEqual(move('t1', 0, 'f0'));
    const h = yb({ t0: ['5h'], t1: ['3s'], ...fnd({ h: 4, s: 2, c: 4, d: 4 }) }, { hold: c('3s') + 1 });
    expect(autoMove(h, classic, 'always')).toBeNull();
    expect(autoMove(h, classic, 'safe')).toBeNull();
    const f = yb({ t0: ['5h'], t1: ['3s'], t2: ['2c'], ...fnd({ h: 4, s: 2, c: 1, d: 4 }) }, { hold: c('3s') + 1 });
    expect(autoMove(f, classic, 'always')).toEqual(move('t2', 0, 'f3'));
  });

  it('canAutoComplete is false while any card is face down (cheap: no search), whatever the board', () => {
    for (const s of [...classicPos.boards, ...classicPos.ends]) {
      if (hiddenCount(s) === 0) continue;
      expect(canAutoComplete(s, classic)).toBe(false);
      expect(autoCompleteStep(s, classic)).toBeNull();
      expect(openPlan(s, classic)).toBeNull();
    }
  });

  it('the open solver wins every all-face-up board the bot reached; auto-complete plays the memoised solver plan', () => {
    const open: [GameState, YukonOptions][] = [];
    for (const [o, pos] of [
      [classic, classicPos],
      [russian, russianPos],
    ] as const) {
      for (const s of pos.boards) if (hiddenCount(s) === 0) open.push([s, o]);
    }
    expect(open.length).toBeGreaterThan(20);
    let solved = 0;
    let offered = 0;
    for (const [s, o] of open) {
      const full = openSolve(s, o, 200_000);
      expect(full.status).toBe('solved');
      clearOpenPlanMemo();
      const r = openWin(s, o, PLAN_NODES);
      clearOpenPlanMemo();
      const can = canAutoComplete(s, o);
      if (r.status !== 'solved') expect(can).toBe(false);
      if (r.status !== 'solved') continue;
      expect(can).toBe(r.moves.filter((m) => m.t === 'move' && isTableau(m.to)).length <= AUTO_COLUMN_MOVES);
      solved++;
      if (can) offered++;
      // the engine's runner follows the memo: exactly the solver's plan, and it wins
      const plan = planAutoComplete(game, s, o);
      expect(plan).toEqual(r.moves);
      const { end } = replay(s, o, plan ?? []);
      expect(game.isWon(end)).toBe(true);
    }
    expect(solved / open.length).toBeGreaterThan(0.9);
    expect(offered).toBeGreaterThan(5);
    expect(solved - offered).toBeGreaterThan(5);
  });

  it('is offered when nothing is left to decide: shortly before the end of a won game, and then it stays', () => {
    let won = 0;
    let offered = 0;
    let early = 0;
    const left: number[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const ses = GameSession.deal(game, seed, classic);
      let at = -1;
      let k = 0;
      let gone = false;
      const end = followHints(ses, 'safe', () => {
        k++;
        if (ses.state.won) return;
        const can = ses.canAutoComplete();
        if (can && at < 0) at = k;
        if (!can && at >= 0) gone = true;
        // the old rule: any open board with a plan
        if (!can && openPlan(ses.state, classic) !== null) early++;
      });
      if (end !== 'won') continue;
      won++;
      if (at < 0) continue;
      offered++;
      left.push(k - at);
      expect(gone, `deal ${seed}`).toBe(false);
    }
    console.log(`[yukon] auto-complete offered in ${offered} of ${won} won games, ${pct(left, 0.5)} moves (median; p90 ${pct(left, 0.9)}) before the end`);
    expect(offered / won).toBeGreaterThan(0.85);
    expect(pct(left, 0.5)).toBeLessThanOrEqual(8);
    expect(early).toBeGreaterThan(100);
  });

  it('deal 11: not on the first board without a face-down card (ten moves between jumbled columns to go), only at the end', () => {
    const ses = GameSession.deal(game, 11, classic);
    const seen: [number, boolean][] = [];
    followHints(ses, 'safe', () => {
      const s = ses.state;
      if (s.won || hiddenCount(s)) return;
      expect(openPlan(s, classic)).not.toBeNull();
      seen.push([openPlanColumnMoves(s, classic) as number, ses.canAutoComplete()]);
    });
    expect(ses.state.won).toBe(true);
    expect(seen).toEqual([[10, false], [9, false], [8, false], [7, false], [6, false], [5, false], [4, false], [3, true], [2, true], [1, true], [0, true]]);
  });

  it('memo: a second check of the same board and every board along the plan answer without a search', () => {
    const [s, o] = (() => {
      for (const b of classicPos.boards) if (hiddenCount(b) === 0 && openSolve(b, classic, PLAN_NODES).status === 'solved') return [b, classic] as const;
      throw new Error('no open board');
    })();
    clearOpenPlanMemo();
    const first = openPlan(s, o);
    expect(first).not.toBeNull();
    const t0 = performance.now();
    let steps = 0;
    const sim = cloneState(s);
    while (!game.isWon(sim)) {
      const m = autoCompleteStep(sim, o);
      expect(m).not.toBeNull();
      applyMove(game, sim, m as Move, o);
      steps++;
    }
    const ms = performance.now() - t0;
    console.log(`[yukon] auto-complete runner from the memo: ${steps} steps in ${ms.toFixed(2)} ms`);
    expect(ms).toBeLessThan(steps * 2 + 20);
  });
});
