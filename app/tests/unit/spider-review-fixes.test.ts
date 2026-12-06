/**
 * Regression tests for the Phase 5 review findings on Spider (docs/analyse/spider.md §20).
 * Each test failed before its fix.
 */

import { describe, expect, it } from 'vitest';
import { bestHint } from '../../src/engine/hints';
import type { Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { deserializeState, type GameState } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { hintPlan, isStuck } from '../../src/games/spider/analysis';
import { lookahead } from '../../src/games/spider/search';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { DEAL127, DEAL6, DEAL8 } from './spider-positions';
import { opts, play, sp } from './spider-helpers';

const O1 = opts(1);

/**
 * R1: 1 suit, four runs done. t0 = K…6 (8 cards), t1 = 7 6 5 4 3 2 A on face-down cards. The
 * only progress: split 5…A off the 7-6 of t1 onto the 6 of t0 (a lateral move between two
 * natural parents) → K…A complete.
 */
function splitBoard(): GameState {
  const s = sp(
    {
      t0: ["Ks'", "Qs'", "Js'", "10s'", "9s'", "8s'", "7s'", "6s'"],
      t1: ["#Qh'", "7h'", "6h'", "5s'", "4s'", "3s'", "2s'", "As'"],
      t2: ["#10h'", "Kh'"],
      t3: ["#8h'", "Kd'"],
      t4: ["#5h'", "Kc'"],
      t5: ["#4h'", "Jh'"],
      t6: ["#3h'", "Jd'"],
      t7: ["#2h'", "Jc'"],
      t8: ["#Ah'", "9d'"],
    },
    { runs: 4, rest: 't9' },
  );
  // t9 = the rest face down, a 9 on top (no other move helps)
  const t9 = s.piles.t9 as number[];
  const nine = t9.find((c) => c % 13 === 8 && c >= 52 + 39) as number;
  t9.splice(t9.indexOf(nine), 1);
  t9.push(nine);
  s.faceUp[nine] = 1;
  return s;
}

describe('R1: isStuck never hides a run that a split move completes', () => {
  it('constructed board: splitting a sub-run off its natural parent completes a run', () => {
    const s = splitBoard();
    expect(spider.validateState?.(s, O1)).toBe(true);
    const completing = bestHint(spider, s, O1);
    expect(completing).toEqual({ t: 'move', from: 't1', index: 3, to: 't0' });
    expect(spider.hintScore?.(s, completing as Move, O1)).toBeGreaterThan(0); // 200 (run) + 45 (join) − 60 (breaks a natural)
    expect(isStuck(s, O1)).toBe(false);
    expect(lookahead(s, O1, 3000).status).toBe('found');
    expect(hintPlan(s, O1)).toEqual([completing]);
  });

  it('deal 6 (1 suit), move 72 of a hint-driven game: not stuck, the completing move is planned', () => {
    const s = deserializeState(DEAL6, {
      nCards: 104,
      pileIds: spider.pileIds(O1),
    }) as GameState;
    expect(s).not.toBeNull();
    play(s, { t: 'move', from: 't7', index: 1, to: 't2' }, O1);
    expect(isStuck(s, O1)).toBe(false);
    const r = lookahead(s, O1, 3000);
    expect(r.status).toBe('found');
    const sim = deserializeState(DEAL6, {
      nCards: 104,
      pileIds: spider.pileIds(O1),
    }) as GameState;
    play(sim, { t: 'move', from: 't7', index: 1, to: 't2' }, O1);
    const runsBefore = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'].filter((f) => (sim.piles[f] as number[]).length).length;
    for (const m of r.status === 'found' ? r.moves : []) play(sim, m, O1);
    const runsAfter = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'].filter((f) => (sim.piles[f] as number[]).length).length;
    expect(runsAfter).toBe(runsBefore + 1);
  });
});

describe('D3: a hint that finds nothing checks thoroughly for "stuck"', () => {
  const O2 = opts(2);
  const load = (x: unknown): GameState =>
    deserializeState(x, {
      nCards: 104,
      pileIds: spider.pileIds(O2),
    }) as GameState;

  it('deal 127 (2 suits), the reported board: a split now leads to a reveal (8-move plan)', () => {
    const s = load(DEAL127);
    const plan = hintPlan(s, O2) as Move[];
    expect(plan.length).toBeGreaterThan(0);
    const down = (): number => s.faceUp.filter((x) => !x).length;
    const before = down();
    for (const m of plan) play(s, m, O2);
    expect(down()).toBe(before - 1);
  });

  it('deal 8 (2 suits): no hint; the per-move check gives up, the thorough one proves nothing is reachable', () => {
    const s = load(DEAL8);
    expect(spider.validateState?.(s, O2)).toBe(true);
    expect(spider.legalMoves(s, O2).length).toBeGreaterThan(0);
    expect(bestHint(spider, s, O2)).toBeNull();
    expect(hintPlan(s, O2)).toBeNull();
    expect(isStuck(s, O2)).toBe(false); // 500 states: budget
    expect(spider.isStuck?.(s, O2, true)).toBe(true);
  });

  it('the session asks the game for a thorough check only when told to', () => {
    const sess = new GameSession(spider, O2, 8, load(DEAL8));
    expect(sess.hint()).toBeNull();
    expect(sess.isStuck()).toBe(false);
    expect(sess.isStuck(true)).toBe(true);
  });

  it('the thorough check is still bounded: false (budget) on an open position', () => {
    const s = deserializeState(DEAL6, {
      nCards: 104,
      pileIds: spider.pileIds(O1),
    }) as GameState;
    const t = performance.now();
    expect(spider.isStuck?.(s, O1, true)).toBe(false);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe('R7: a stored "won" flag never freezes a board that is not won', () => {
  it('replayed and snapshot-only saves recompute won from the board', () => {
    const sess = GameSession.deal(spider, 5, O1);
    sess.play({ t: 'dealRow' });
    const enc = JSON.parse(JSON.stringify(encodeSession(sess, Date.now()))) as Record<string, unknown> & { snapshot: Record<string, unknown> };
    const replayed = decodeSession(spider, { ...enc, snapshot: { ...enc.snapshot, won: true } });
    expect(replayed?.outcome).toBe('replayed');
    expect(replayed?.session.state.won).toBe(false);
    expect(replayed?.session.canUndo).toBe(true);
    const snapOnly = decodeSession(spider, { ...enc, log: 'x', snapshot: { ...enc.snapshot, won: true } });
    expect(snapOnly?.outcome).toBe('snapshot');
    expect(snapOnly?.session.state.won).toBe(false);
    expect(snapOnly?.session.legalMoves().length).toBeGreaterThan(0);
  });

  it('a really won board still loads as won', () => {
    const s = sp({}, { runs: 8 });
    s.won = true;
    const sess = new GameSession(spider, O1, 5, s);
    const enc = JSON.parse(JSON.stringify(encodeSession(sess, Date.now())));
    const r = decodeSession(spider, { ...enc, log: 'x' });
    expect(r?.session.state.won).toBe(true);
  });
});
