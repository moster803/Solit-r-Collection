/**
 * Spider hints (docs/analyse/spider.md §20 for 1 suit, §21 for 2 and 4 suits): tidy before dealing,
 * never ping-pong, and an honest answer when nothing helps any more.
 */

import { describe, expect, it } from 'vitest';
import { bestHint } from '../../src/engine/hints';
import type { Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, deserializeState, type GameState } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { hintPlan, hintScore, solve } from '../../src/games/spider/analysis';
import { faces, type SpiderOptions } from '../../src/games/spider/options';
import { TABLEAU, finishedRuns } from '../../src/games/spider/rules';
import { lookahead, tidy } from '../../src/games/spider/search';
import { DEAL66_4SUITS, DEAL8_4SUITS } from './spider-positions';
import { boardKey, opts, play, sp } from './spider-helpers';

const O4 = opts(4);
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
const FILL = { t4: ['Kc'], t5: ['Kd'], t6: ["Kh'"], t7: ["Kc'"], t8: ["Kd'"], t9: ["Ks'"] };
const stock10 = ["Ac'", "2c'", "3c'", "4c'", "5c'", "6c'", "7c'", "8c'", "9c'", "10c'"];

/** Natural links (same face suit, rank − 1, both face up) on the whole tableau. */
function naturals(s: GameState, o: SpiderOptions): number {
  const f = faces(o);
  let n = 0;
  for (const t of TABLEAU) {
    const p = s.piles[t] as number[];
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1] as number;
      const b = p[i] as number;
      if (s.faceUp[a] && s.faceUp[b] && (f[b] as number) === (f[a] as number) - 1 && (f[a] as number) % 13 !== 0) n++;
    }
  }
  return n;
}

/**
 * ♠8 waits on ♥9 (t0) and ♥8 on ♠9 (t1), t3 is empty, ten cards in the stock. No reveal is in
 * reach (the jacks under the nines have no queen to go to), so the old hint filled t3 and dealt
 * at once. A sensible player swaps the eights through the empty column first: ♥8 on ♥9, ♠8 on ♠9.
 */
const swapBoard = (): GameState => sp({ t0: ['#2c', 'Jd', '9h', '8s'], t1: ['#4c', 'Jc', '9s', '8h'], t2: ['Ad'], t3: [], ...FILL, stock: stock10 });

describe('tidy before dealing', () => {
  it('(a) a same-suit consolidation through the empty column comes before the deal (one plan)', () => {
    const s = swapBoard();
    expect(lookahead(s, O4, 3000).status).toBe('none');
    expect(bestHint(spider, s, O4)).toBeNull();
    // the eights change places, ♥9♥8 fills the empty column as one piece, then the deal
    const plan = hintPlan(s, O4) as Move[];
    expect(plan.slice(0, 3)).toEqual([mv('t0', 3, 't3'), mv('t1', 3, 't0'), mv('t3', 0, 't1')]);
    expect(plan.at(-1)).toEqual({ t: 'dealRow' });
    const before = naturals(s, O4);
    for (const m of plan.slice(0, -1)) play(s, m, O4);
    expect(naturals(s, O4)).toBe(before + 2);
    // 1 suit: each gain is a plan of its own
    const one = sp({ t0: ['#5h', '9d', '8c'], t1: ['#6h', 'Ad', '7c', '6c', '5c'], t2: ['Ac'], t3: ['Ah'], ...FILL, stock: stock10 });
    expect(tidy(one, opts(1), 3000)).toMatchObject({ status: 'found', moves: [mv('t1', 2, 't0')] });
  });

  it('(a) a run joins its same-suit parent before the deal', () => {
    // ♣7♣6♣5 rests on ♦A; ♣8 tops t0: join, then deal
    const s = sp({ t0: ['#5h', '9d', '8c'], t1: ['#6h', 'Ad', '7c', '6c', '5c'], t2: ['Ac'], t3: ['Ah'], ...FILL, stock: stock10 });
    for (const o of [opts(2), O4]) expect(hintPlan(s, o)).toEqual([mv('t1', 2, 't0'), { t: 'dealRow' }]);
  });

  it('the session knows that a deal is ahead (the "fill first" toast), and forgets it when the player leaves the plan', () => {
    const fill = new GameSession(spider, O4, 1, sp({ t0: ['5h', '9c', '8d'], t1: ['Ah', 'Ks', 'Qs'], t2: ['Ad', '7c', '6c', '5c'], ...FILL, t3: [], stock: stock10 }));
    expect(fill.hint()).toMatchObject({ t: 'move', to: 't3' });
    expect(fill.planAhead().at(-1)).toEqual({ t: 'dealRow' });
    fill.play(mv('t2', 3, 't3'), 'safe');
    expect(fill.planAhead()).toEqual([]);
  });

  it('(b) no ping-pong: a join that empties a column only a split could refill is not hinted', () => {
    // ♠8 alone in t1 joins ♠10♠9 (t0), but every other column is a single card: the deal would
    // need a split of ♠10♠9♠8 into t1, which takes the join back. So: deal at once.
    const s = sp({ t0: ['10s', '9s'], t1: ['8s'], t2: ['Ad'], t3: ['Ac'], ...FILL, stock: stock10 });
    for (const o of [opts(1), opts(2), O4]) {
      expect(hintScore(s, mv('t1', 0, 't0'), o)).toBe(0);
      expect(hintPlan(s, o)).toEqual([{ t: 'dealRow' }]);
      expect(solve(s, o, { maxNodes: 200_000 }).status).toBe(o.suits === 1 ? 'unknown' : 'solved');
    }
    expect(tidy(s, opts(1), 3000).status).toBe('none');
    // with the stock used up there is no refill: 1 suit, the join empties a column and is worth a hint
    const e = sp({ t0: ['10s', '9s'], t1: ['8s'], t2: ['Ad'], t3: ['Ac'], ...FILL });
    expect(hintScore(e, mv('t1', 0, 't0'), opts(1))).toBeGreaterThan(0);
  });

  it('(b) following the hints on constructed boards never repeats a board and ends with a deal', () => {
    for (const s of [swapBoard(), sp({ t0: ['10s', '9s'], t1: ['8s'], t2: ['Ad'], t3: ['Ac'], ...FILL, stock: stock10 })]) {
      const sess = new GameSession(spider, O4, 1, s);
      const seen = new Set<string>();
      let dealt = false;
      for (let k = 0; k < 20 && !dealt; k++) {
        expect(seen.has(boardKey(sess.state))).toBe(false);
        seen.add(boardKey(sess.state));
        const m = sess.hint();
        expect(m).not.toBeNull();
        if (m?.t === 'dealRow') dealt = true;
        expect(sess.play(m as Move, 'safe')).toBeTruthy();
      }
      expect(dealt).toBe(true);
    }
  });

  it('a finished run still beats a reveal at the same depth (its links are not lost)', () => {
    const s = sp({
      t0: ['Ks', 'Qs', 'Js', '10s', '9s', '8s', '7s', '6s', '5s', '4s', '3s', '2s'],
      t1: ['#3c', 'Kh', 'As'],
      t2: ['#4c', '9h'],
      t3: ['10d'],
      ...FILL,
    });
    for (const o of [opts(2), O4]) expect(hintPlan(s, o)?.[0]).toEqual(mv('t1', 2, 't0'));
  });

  it('2 and 4 suits: the hint keeps an empty column when another plan reveals as well', () => {
    // ♦5 reveals t0 by going to the empty t3 (one move), or in two: ♣4 onto ♥5, then ♦5 onto ♠6
    const s = sp({ t0: ['#2c', '5d'], t1: ['5h'], t2: ['#3c', '9c', '6s', '4c'], t3: [], ...FILL, stock: stock10 });
    const plain = lookahead(s, O4, 3000);
    expect(plain).toMatchObject({ status: 'found', moves: [mv('t0', 1, 't3')] });
    const hint = solve(s, O4, { maxNodes: 200_000 });
    expect(hint.status).toBe('solved');
    if (hint.status === 'solved') expect(hint.moves).toEqual([mv('t2', 3, 't1'), mv('t0', 1, 't2')]);
  });
});

describe('(c) dead-looking boards with an empty stock (4 suits)', () => {
  const load = (x: unknown): GameState => deserializeState(x, { nCards: 104, pileIds: spider.pileIds(O4) }) as GameState;

  it('deal 8, move 85: the hint finds a way on that the lookahead cannot (long plan, all legal)', () => {
    const s = load(DEAL8_4SUITS);
    expect(spider.validateState?.(s, O4)).toBe(true);
    expect(lookahead(s, O4, 20_000).status).toBe('budget');
    const r = solve(s, O4, { maxNodes: 200_000 });
    expect(r.status).toBe('solved');
    const progress = (): number => s.faceUp.reduce((n, x) => n + x, 0) + finishedRuns(s);
    const before = progress();
    for (const m of r.status === 'solved' ? r.moves : []) {
      expect(spider.isLegal(s, m, O4)).toBe(true);
      play(s, m, O4);
    }
    expect(progress()).toBe(before + 1);
  });

  it('deal 66, move 94: no hint, no proof: the app answers with "no way forward" + undo, never "Kein Tipp" or the stuck sheet', () => {
    const s = load(DEAL66_4SUITS);
    expect(spider.validateState?.(s, O4)).toBe(true);
    expect((s.piles.stock as number[]).length).toBe(0);
    for (const m of [null, mv('t1', 11, 't2')]) {
      if (m) play(s, m, O4);
      expect(solve(s, O4, { maxNodes: 200_000 }).status).toBe('unknown');
      const sess = new GameSession(spider, O4, 66, cloneState(s));
      expect(sess.hint()).toBeNull();
      // nothing is proved within the budget: no stuck sheet
      expect(sess.isStuck()).toBe(false);
      expect(sess.isStuck(true)).toBe(false);
    }
  });
});
