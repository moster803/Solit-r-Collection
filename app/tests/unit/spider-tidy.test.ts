/**
 * Spider "Feinschliff" (docs/analyse/spider.md §20): hints tidy before dealing, never ping-pong,
 * and a dead-looking board with an empty stock is answered honestly.
 */

import { describe, expect, it } from 'vitest';
import { bestHint } from '../../src/engine/hints';
import type { Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { deserializeState, type GameState } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { hintPlan, hintScore } from '../../src/games/spider/analysis';
import { faces, type SpiderOptions } from '../../src/games/spider/options';
import { FOUNDATIONS, TABLEAU } from '../../src/games/spider/rules';
import { hintLookahead, lookahead, solve, tidy } from '../../src/games/spider/search';
import { DEAL8_4SUITS } from './spider-positions';
import { opts, play, sp } from './spider-helpers';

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

/** Board key with the face-up flags (a run moved back onto its revealed parent is progress). */
const key = (s: GameState): string => JSON.stringify(s.piles) + s.faceUp.join('');

/**
 * ♠8 waits on ♥9 (t0) and ♥8 on ♠9 (t1), t3 is empty, ten cards in the stock. No reveal is in
 * reach (the jacks under the nines have no queen to go to), so the old hint filled t3 and dealt
 * at once. A sensible player swaps the eights through the empty column first: ♥8 on ♥9, ♠8 on ♠9.
 */
const swapBoard = (): GameState => sp({ t0: ['#2c', 'Jd', '9h', '8s'], t1: ['#4c', 'Jc', '9s', '8h'], t2: ['Ad'], t3: [], ...FILL, stock: stock10 });

describe('tidy before dealing', () => {
  it('(a) a same-suit consolidation through the empty column is hinted before the deal', () => {
    const s = swapBoard();
    expect(lookahead(s, O4, 3000).status).toBe('none');
    expect(bestHint(spider, s, O4)).toBeNull();
    const plan = hintPlan(s, O4) as Move[];
    expect(plan).toEqual([mv('t0', 3, 't3'), mv('t1', 3, 't0')]);
    const before = naturals(s, O4);
    for (const m of plan) play(s, m, O4);
    expect(naturals(s, O4)).toBe(before + 1);
    // the ♠8 waiting in t3 now joins ♠9 as a single hint, then the deal (nothing left to tidy)
    expect(bestHint(spider, s, O4)).toEqual(mv('t3', 0, 't1'));
    play(s, mv('t3', 0, 't1'), O4);
    expect(naturals(s, O4)).toBe(before + 2);
    expect(bestHint(spider, s, O4)).toBeNull();
    // nothing left to tidy: fill the empty column (♥9♥8 stays together) and deal
    expect(hintPlan(s, O4)).toEqual([mv('t0', 2, 't3'), { t: 'dealRow' }]);
  });

  it('(a) a run joins its same-suit parent before the deal; tidy plans are blind like the lookahead', () => {
    // ♣7♣6♣5 rests on ♦A; ♣8 tops t0: join, then deal
    const s = sp({ t0: ['#5h', '9d', '8c'], t1: ['#6h', 'Ad', '7c', '6c', '5c'], t2: ['Ac'], t3: ['Ah'], ...FILL, stock: stock10 });
    expect(hintPlan(s, O4)).toEqual([mv('t1', 2, 't0')]);
    // the face-down ids never matter: swap two hidden cards, same answer
    const t = sp({ t0: ['#6h', '9d', '8c'], t1: ['#5h', 'Ad', '7c', '6c', '5c'], t2: ['Ac'], t3: ['Ah'], ...FILL, stock: stock10 });
    expect(tidy(t, O4, 3000)).toEqual(tidy(s, O4, 3000));
  });

  it('the session knows what is ahead: a tidy plan does not deal, a fill plan does (the "fill first" toast)', () => {
    const sess = new GameSession(spider, O4, 1, swapBoard());
    expect(sess.hint()).toEqual(mv('t0', 3, 't3'));
    expect(sess.planAhead()).toEqual([mv('t0', 3, 't3'), mv('t1', 3, 't0')]);
    const fill = new GameSession(spider, O4, 1, sp({ t0: ['5h', '9c', '8d'], t1: ['Ah', 'Ks', 'Qs'], t2: ['Ad', '7c', '6c', '5c'], ...FILL, t3: [], stock: stock10 }));
    expect(fill.hint()).toEqual(mv('t1', 1, 't3'));
    expect(fill.planAhead().at(-1)).toEqual({ t: 'dealRow' });
    fill.play(mv('t2', 3, 't3'), 'safe');
    expect(fill.planAhead()).toEqual([]);
  });

  it('(b) no ping-pong: a join that empties a column only a split could refill is not hinted', () => {
    // ♠8 alone in t1 joins ♠10♠9 (t0), but every other column is a single card: the deal would
    // need a split of ♠10♠9♠8 into t1, which takes the join back. So: deal at once.
    const s = sp({ t0: ['10s', '9s'], t1: ['8s'], t2: ['Ad'], t3: ['Ac'], ...FILL, stock: stock10 });
    expect(hintScore(s, mv('t1', 0, 't0'), O4)).toBe(0);
    expect(tidy(s, O4, 3000).status).toBe('none');
    expect(hintPlan(s, O4)).toEqual([{ t: 'dealRow' }]);
    // with the stock used up there is no refill: the join empties a column and is worth a hint
    const e = sp({ t0: ['10s', '9s'], t1: ['8s'], t2: ['Ad'], t3: ['Ac'], ...FILL });
    expect(hintScore(e, mv('t1', 0, 't0'), O4)).toBeGreaterThan(0);
  });

  it('(b) following the hints on constructed boards never repeats a board and ends with a deal', () => {
    for (const s of [swapBoard(), sp({ t0: ['10s', '9s'], t1: ['8s'], t2: ['Ad'], t3: ['Ac'], ...FILL, stock: stock10 })]) {
      const sess = new GameSession(spider, O4, 1, s);
      const seen = new Set<string>();
      let dealt = false;
      for (let k = 0; k < 20 && !dealt; k++) {
        expect(seen.has(key(sess.state))).toBe(false);
        seen.add(key(sess.state));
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
    for (const o of [opts(2), O4]) expect(hintLookahead(s, o, 3000)).toMatchObject({ status: 'found', moves: [mv('t1', 2, 't0')] });
  });

  it('2 and 4 suits: the hint keeps an empty column when another plan reveals as well', () => {
    // ♦5 reveals t0 by going to the empty t3 (one move), or in two: ♣4 onto ♥5, then ♦5 onto ♠6
    const s = sp({ t0: ['#2c', '5d'], t1: ['5h'], t2: ['#3c', '9c', '6s', '4c'], t3: [], ...FILL, stock: stock10 });
    const plain = lookahead(s, O4, 3000);
    expect(plain).toMatchObject({ status: 'found', moves: [mv('t0', 1, 't3')] });
    const hint = solve(s, O4, { maxNodes: 20_000 });
    expect(hint.status).toBe('solved');
    if (hint.status === 'solved') {
      expect(hint.moves).toEqual([mv('t2', 3, 't1'), mv('t0', 1, 't2')]);
      expect(hint.nodes).toBeLessThanOrEqual(20_000);
    }
    // one suit keeps the plain lookahead (measured: the 2-suit preferences cost 1-suit wins)
    expect(hintLookahead(s, opts(1), 3000)).toEqual(lookahead(s, opts(1), 3000));
  });
});

describe('(c) dead-looking board with an empty stock (4 suits, deal 8, move 85)', () => {
  const load = (): GameState => deserializeState(DEAL8_4SUITS, { nCards: 104, pileIds: spider.pileIds(O4) }) as GameState;

  it('no hint, no proof: the app answers with "no way forward" + undo, never "Kein Tipp" or the stuck sheet', () => {
    const s = load();
    expect(spider.validateState?.(s, O4)).toBe(true);
    expect((s.piles.stock as number[]).length).toBe(0);
    expect(solve(s, O4, { maxNodes: 20_000 }).status).toBe('unknown');
    const sess = new GameSession(spider, O4, 8, s);
    expect(sess.hint()).toBeNull();
    // not dead (a 13-move plan to a reveal exists, far beyond any budget): no stuck sheet
    expect(sess.isStuck()).toBe(false);
    expect(sess.isStuck(true)).toBe(false);
  });
});

describe('hint-follow smoke test (2 suits)', () => {
  /** Plays a deal the way the app does: plan, else the solver, else the heuristics. */
  function follow(seed: number, o: SpiderOptions, maxSteps: number): { won: boolean; runs: number; repeats: number; deals: number } {
    const sess = GameSession.deal(spider, seed, o);
    const seen = new Set<string>();
    let repeats = 0;
    let deals = 0;
    for (let k = 0; k < maxSteps && !sess.state.won && !sess.isStuck(); k++) {
      let m = sess.planHint();
      if (!m) {
        const r = solve(sess.state, o, { maxNodes: 20_000 });
        if (r.status === 'solved') m = sess.adoptPlan(r.moves);
      }
      m ??= sess.hint();
      if (!m) break;
      if (m.t === 'dealRow') deals++;
      expect(sess.play(m, 'safe')).toBeTruthy();
      const kk = key(sess.state);
      if (seen.has(kk)) repeats++;
      seen.add(kk);
    }
    const runs = FOUNDATIONS.filter((f) => (sess.state.piles[f] as number[]).length).length;
    return { won: sess.state.won, runs, repeats, deals };
  }

  it('deal 8 (2 suits) is won by following the hints (before: "stuck" after 67 moves), no board twice', () => {
    const t0 = performance.now();
    const r = follow(8, opts(2), 400);
    console.log(`[spider] hint follower, 2 suits, deal 8: ${r.won ? 'won' : 'not won'}, ${r.runs} runs, ${r.deals} deals, ${(performance.now() - t0).toFixed(0)} ms`);
    expect(r.repeats).toBe(0);
    expect(r.won).toBe(true);
  });

  it('deals 1 and 2 (2 suits): no board twice, every deal of the stock used before the end', () => {
    for (const seed of [1, 2]) {
      const r = follow(seed, opts(2), 400);
      expect(r.repeats).toBe(0);
      expect(r.deals).toBe(5);
    }
  });
});
