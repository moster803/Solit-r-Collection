/**
 * Spider property-style playouts (§18): hint-driven and random legal play over 50 deals × 3
 * variants with follow-ups. After every move: all 104 cards once, validateState, the moves
 * counter (follow-ups uncounted) and the score formula; undo/redo round trips restore the
 * exact earlier board.
 */

import { describe, expect, it } from 'vitest';
import { bestHint } from '../../src/engine/hints';
import { applyEffects, revertEffects, type Move } from '../../src/engine/moves';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { hintPlan } from '../../src/games/spider/analysis';
import { drainFollowUps } from '../../src/engine/autoplay';
import { GameSession } from '../../src/engine/session';
import { deal } from '../../src/games/spider/deal';
import type { SpiderOptions } from '../../src/games/spider/options';
import { FOUNDATIONS, STOCK, TABLEAU, validateState } from '../../src/games/spider/rules';
import { cardsConserved, testRng } from './helpers';
import { opts, play, playedEffects, type Played } from './spider-helpers';

function checkInvariants(s: GameState, o: SpiderOptions, playerMoves: number): void {
  expect(cardsConserved(s, 104)).toBe(true);
  expect(validateState(s, o)).toBe(true);
  expect(spider.followUp?.(s, o)).toBeNull();
  expect(s.moves).toBe(playerMoves);
  const runs = FOUNDATIONS.filter((f) => (s.piles[f] as number[]).length).length;
  expect(spider.score?.(s, { ...o, scoring: 'standard' })).toBe(Math.max(0, 500 - playerMoves + 100 * runs));
  expect(spider.score?.(s, { ...o, scoring: 'none' })).toBeNull();
  // face-down cards: only in the stock and at the bottom of columns (validateState) and nowhere else
  for (const f of FOUNDATIONS) for (const c of s.piles[f] as number[]) expect(s.faceUp[c]).toBe(1);
  for (const c of s.piles[STOCK] as number[]) expect(s.faceUp[c]).toBe(0);
  expect(spider.isWon(s)).toBe(FOUNDATIONS.every((f) => (s.piles[f] as number[]).length === 13));
}

/** Hint-driven (as the app's heuristic hint: a positive single move, else hintPlan), with some random moves mixed in. */
function playout(seed: number, o: SpiderOptions, randomShare: number, maxSteps: number): { won: boolean; moves: number } {
  const r = testRng(seed * 31 + o.suits);
  const s = deal(seed, o);
  const history: { before: GameState; played: Played }[] = [];
  let plan: Move[] = [];
  let n = 0;
  checkInvariants(s, o, 0);
  for (let k = 0; k < maxSteps && !spider.isWon(s); k++) {
    let m: Move | null | undefined = plan.shift();
    if (m && !spider.isLegal(s, m, o)) {
      plan = [];
      m = undefined;
    }
    if (!m && r.next() < randomShare) m = r.pick(spider.legalMoves(s, o));
    if (!m) {
      m = bestHint(spider, s, o);
      if (!m) {
        plan = hintPlan(s, o) ?? [];
        m = plan.shift();
      }
    }
    if (!m) break;
    expect(spider.isLegal(s, m, o), JSON.stringify(m)).toBe(true);
    const before = cloneState(s);
    const played = play(s, m, o);
    n++;
    history.push({ before, played });
    // drainFollowUps on a copy agrees with what play() applied, and never counts a move
    if (played.follow.length) {
      const t = cloneState(before);
      spider.apply(t, m, o);
      const movesBefore = t.moves;
      expect(drainFollowUps(spider, t, o).map((f) => f.move)).toEqual(played.follow.map((f) => f.move));
      expect(t.moves).toBe(movesBefore);
    }
    checkInvariants(s, o, n);
    // now and then: undo a few entries, check the boards, redo them
    if (r.next() < 0.05) {
      const back = 1 + r.int(Math.min(5, history.length));
      const after = cloneState(s);
      const undone = history.slice(-back);
      for (let i = undone.length - 1; i >= 0; i--) {
        const h = undone[i] as (typeof undone)[number];
        revertEffects(s, playedEffects(h.played));
        expect(statesEqual(s, h.before)).toBe(true);
      }
      for (const h of undone) applyEffects(s, playedEffects(h.played));
      expect(statesEqual(s, after)).toBe(true);
    }
  }
  const won = spider.isWon(s);
  // the whole game back to the deal
  for (let i = history.length - 1; i >= 0; i--) revertEffects(s, playedEffects((history[i] as (typeof history)[number]).played));
  expect(statesEqual(s, deal(seed, o))).toBe(true);
  return { won, moves: n };
}

describe('Spider playouts', () => {
  for (const suits of [1, 2, 4] as const) {
    it(`50 deals, ${suits} suit(s): hint-driven play keeps every invariant`, () => {
      const o = opts(suits);
      let moves = 0;
      let wins = 0;
      for (let seed = 1; seed <= 50; seed++) {
        const r = playout(((seed * 104_729) % 1_000_000) + 1, o, 0.1, 400);
        moves += r.moves;
        if (r.won) wins++;
      }
      console.log(`[spider] playout ${suits} suit(s): 50 deals, ${moves} moves, ${wins} won (10 % random moves, ≤ 400 moves)`);
      expect(moves).toBeGreaterThan(50 * 30);
    });
  }

  it('GameSession.play: follow-ups are uncounted steps, score = max(0, 500 − moves + 100·runs), one undo per move', () => {
    for (const suits of [1, 2, 4] as const) {
      const o = opts(suits, 'standard');
      let follows = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const ses = GameSession.deal(spider, seed * 7919, o);
        let players = 0;
        for (let k = 0; k < 300 && !ses.state.won; k++) {
          const m = ses.hint();
          if (!m) break;
          const before = cloneState(ses.state);
          const r = ses.play(m);
          expect(r, JSON.stringify(m)).not.toBeNull();
          players++;
          const steps = (r as NonNullable<typeof r>).entry.steps;
          expect(steps[0]?.follow).toBeUndefined();
          for (const st of steps.slice(1)) {
            expect(st.follow).toBe(true);
            expect(st.effects.some((e) => e.t === 'moves')).toBe(false);
          }
          follows += steps.length - 1;
          expect(ses.state.moves).toBe(players);
          const runs = FOUNDATIONS.filter((f) => (ses.state.piles[f] as number[]).length).length;
          expect(spider.score?.(ses.state, o)).toBe(Math.max(0, 500 - players + 100 * runs));
          if (steps.length > 1 && !ses.state.won) {
            // one undo takes back the move and its follow-ups; redo brings them back
            const after = cloneState(ses.state);
            ses.undo();
            expect(statesEqual(ses.state, before)).toBe(true);
            ses.redo();
            expect(statesEqual(ses.state, after)).toBe(true);
          }
        }
      }
      // 1 suit: the hint flow finishes runs, so the follow-up path really ran
      if (suits === 1) expect(follows).toBeGreaterThan(0);
    }
  });

  it('random legal play: 104 unique cards, valid face-down structure, exact undo (property test)', () => {
    for (const o of [opts(1), opts(2), opts(4)]) {
      const r = testRng(o.suits);
      for (let g = 0; g < 20; g++) {
        const seed = 1 + r.int(1_000_000);
        const s = deal(seed, o);
        const log: Played[] = [];
        for (let k = 0; k < 150 && !spider.isWon(s); k++) {
          const ms = spider.legalMoves(s, o);
          if (!ms.length) break;
          log.push(play(s, r.pick(ms), o));
          checkInvariants(s, o, log.length);
          // a column: face down first, then face up, top face up
          for (const t of TABLEAU) {
            const p = s.piles[t] as number[];
            const firstUp = p.findIndex((c) => s.faceUp[c] === 1);
            if (p.length) expect(p.slice(firstUp).every((c) => s.faceUp[c] === 1)).toBe(true);
          }
        }
        for (let i = log.length - 1; i >= 0; i--) revertEffects(s, playedEffects(log[i] as Played));
        expect(statesEqual(s, deal(seed, o))).toBe(true);
      }
    }
  });
});
