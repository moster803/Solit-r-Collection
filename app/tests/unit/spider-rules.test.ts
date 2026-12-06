/** Spider rules (§2, §6): pick-up, drops, legality, apply, canonical moves, follow-ups, win, score, validateState. */

import { describe, expect, it } from 'vitest';
import { revertEffects, type Effect, type Move } from '../../src/engine/moves';
import { cloneState, statesEqual } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { drainFollowUps } from '../../src/engine/autoplay';
import { deal } from '../../src/games/spider/deal';
import { FOUNDATIONS, TABLEAU, validateState } from '../../src/games/spider/rules';
import { opts, play, playedEffects, sc, sp } from './spider-helpers';

const O4 = opts(4);
const O1 = opts(1);
const O2 = opts(2);
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
/** ♠K…♠A of deck `d` (d = '' or "'"), King first. */
const spadeRun = (d = '', from = 13, to = 1): string[] => {
  const names = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const out: string[] = [];
  for (let r = from; r >= to; r--) out.push(`${names[r]}s${d}`);
  return out;
};
const heartRun = (d = '', from = 13, to = 1): string[] => spadeRun(d, from, to).map((x) => x.replace('s', 'h'));

describe('Spider canPickUp', () => {
  it('only face-up natural runs (by face suit) up to the top of a column', () => {
    const s = sp({ t0: ['#2c', '9s', '8s', '7s'], t1: ['#3c', '9h', "8s'", "7s'"], t2: ['10d'], t3: ['#4c'] });
    expect([0, 1, 2, 3].map((i) => spider.canPickUp(s, 't0', i, O4))).toEqual([false, true, true, true]);
    expect([0, 1, 2, 3].map((i) => spider.canPickUp(s, 't1', i, O4))).toEqual([false, false, true, true]);
    expect(spider.canPickUp(s, 't2', 0, O4)).toBe(true);
    expect(spider.canPickUp(s, 't3', 0, O4)).toBe(false); // face down
    expect(spider.canPickUp(s, 't0', 4, O4)).toBe(false);
    expect(spider.canPickUp(s, 't0', -1, O4)).toBe(false);
  });

  it('uses faces: 1 suit picks any descending run, 2 suits pair ♠/♦ and ♥/♣', () => {
    // 2 suits: ♠ and ♦ show ♠, ♥ and ♣ show ♥ (floor(id / 13) % 2); 1 suit: all ♠
    const s = sp({ t0: ['9h', '8d', '7c'], t1: ['9d', '8s', "7d'"], t2: ["9h'", "8c'", '7h'] });
    expect(spider.canPickUp(s, 't0', 0, O1)).toBe(true);
    expect(spider.canPickUp(s, 't0', 0, O2)).toBe(false);
    expect(spider.canPickUp(s, 't0', 0, O4)).toBe(false);
    expect(spider.canPickUp(s, 't1', 0, O2)).toBe(true);
    expect(spider.canPickUp(s, 't1', 0, O4)).toBe(false);
    // ♣ → ♥ with 2 suits
    expect(spider.canPickUp(s, 't2', 0, O2)).toBe(true);
    expect(spider.canPickUp(s, 't2', 1, O4)).toBe(false);
  });

  it('never from a foundation or the stock', () => {
    const s = sp({ stock: ['Ah'], t0: ['5d'] }, { runs: 1 });
    expect(spider.canPickUp(s, 'f0', 12, O4)).toBe(false);
    expect(spider.canPickUp(s, 'f0', 0, O4)).toBe(false);
    expect(spider.canPickUp(s, 'stock', 0, O4)).toBe(false);
    expect(spider.canPickUp(s, 'nope', 0, O4)).toBe(false);
  });
});

describe('Spider canDrop', () => {
  const s = sp({ t0: ['#2c', '9s', '8s'], t1: ['#3c', '9h'], t2: ['9d'], t3: [], t4: ['#4c', '10c'], t5: ['8h'] });

  it('any suit one rank higher, or an empty column', () => {
    expect(spider.canDrop(s, 't0', 2, 't1', O4)).toBe(true); // ♠8 on ♥9
    expect(spider.canDrop(s, 't0', 2, 't2', O4)).toBe(true); // ♠8 on ♦9
    expect(spider.canDrop(s, 't0', 1, 't4', O4)).toBe(true); // ♠9♠8 on ♣10
    expect(spider.canDrop(s, 't0', 1, 't3', O4)).toBe(true); // empty
    expect(spider.canDrop(s, 't0', 0, 't3', O4)).toBe(false); // face down
    expect(spider.canDrop(s, 't0', 2, 't5', O4)).toBe(false); // ♠8 on ♥8
    expect(spider.canDrop(s, 't0', 1, 't1', O4)).toBe(false); // ♠9 on ♥9
    expect(spider.canDrop(s, 't0', 2, 't0', O4)).toBe(false); // same column
  });

  it('never to a foundation or the stock', () => {
    for (const to of [...FOUNDATIONS, 'stock']) expect(spider.canDrop(s, 't5', 0, to, O4)).toBe(false);
    const full = sp({ t0: spadeRun() });
    expect(spider.canDrop(full, 't0', 0, 'f0', O4)).toBe(false);
  });
});

describe('Spider isLegal', () => {
  it('tableau moves as canDrop; nothing once won', () => {
    const s = sp({ t0: ['9s'], t1: ['8h'] });
    expect(spider.isLegal(s, mv('t1', 0, 't0'), O4)).toBe(true);
    expect(spider.isLegal(s, mv('t0', 0, 't1'), O4)).toBe(false);
    expect(spider.isLegal(s, { t: 'draw' }, O4)).toBe(false);
    expect(spider.isLegal(s, { t: 'recycle' }, O4)).toBe(false);
    expect(spider.isLegal(s, { t: 'remove', cards: [0] }, O4)).toBe(false);
    s.won = true;
    expect(spider.isLegal(s, mv('t1', 0, 't0'), O4)).toBe(false);
  });

  it('foundation move: only a complete run at len − 13 to the first empty foundation', () => {
    const s = sp({ t0: ['#5c', '3d', ...spadeRun("'")], t1: heartRun("'", 13, 2) }, { runs: 2 });
    expect(spider.isLegal(s, mv('t0', 2, 'f2'), O4)).toBe(true);
    expect(spider.isLegal(s, mv('t0', 2, 'f3'), O4)).toBe(false); // not the first empty
    expect(spider.isLegal(s, mv('t0', 2, 'f1'), O4)).toBe(false); // full
    expect(spider.isLegal(s, mv('t0', 3, 'f2'), O4)).toBe(false); // not len − 13
    expect(spider.isLegal(s, mv('t0', 1, 'f2'), O4)).toBe(false);
    expect(spider.isLegal(s, mv('t1', 0, 'f2'), O4)).toBe(false); // K…2 only
    expect(spider.isLegal(s, mv('stock', 0, 'f2'), O4)).toBe(false);
    // a mixed-suit K…A is not a run with 4 suits, but is with 1 suit
    const m = sp({ t0: [...spadeRun('', 13, 2), 'Ah'] });
    expect(spider.isLegal(m, mv('t0', 0, 'f0'), O4)).toBe(false);
    expect(spider.isLegal(m, mv('t0', 0, 'f0'), O1)).toBe(true);
    // a face-down card inside the run
    const d = sp({ t0: ['#Ks', ...spadeRun('', 12, 1)] });
    expect(spider.isLegal(d, mv('t0', 0, 'f0'), O4)).toBe(false);
  });

  it('dealRow: stock not empty and no empty column, or fewer than 10 cards in the tableau (D2)', () => {
    const cols = (n: number): Record<string, string[]> => Object.fromEntries(TABLEAU.slice(0, n).map((t, i) => [t, [`${['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'][i]}c`]]));
    const stock = ['As', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s'];
    expect(spider.isLegal(sp({ ...cols(10), stock }), { t: 'dealRow' }, O4)).toBe(true);
    expect(spider.isLegal(sp({ ...cols(10) }), { t: 'dealRow' }, O4)).toBe(false); // empty stock
    // one empty column, 9 cards: endgame exception
    expect(spider.isLegal(sp({ ...cols(9), stock }), { t: 'dealRow' }, O4)).toBe(true);
    // one empty column, ≥ 10 cards: blocked
    const blocked = sp({ ...cols(9), t0: ['Ac', 'Ah'], stock });
    expect(spider.isLegal(blocked, { t: 'dealRow' }, O4)).toBe(false);
    // an empty tableau with stock left
    expect(spider.isLegal(sp({ stock }), { t: 'dealRow' }, O4)).toBe(true);
  });
});

describe('Spider apply', () => {
  it('tableau move: moveCards, then the flip of the new source top', () => {
    const s = sp({ t0: ['#2c', '#3c', '9s', '8s'], t1: ['9h'] });
    const before = cloneState(s);
    const eff = spider.apply(s, mv('t0', 2, 't1'), O4);
    expect(eff).toEqual([
      { t: 'move', cards: [sc('9s'), sc('8s')], from: 't0', fromIndex: 2, to: 't1' },
      { t: 'flip', card: sc('3c'), up: true },
    ]);
    expect(s.piles.t1).toEqual([sc('9h'), sc('9s'), sc('8s')]);
    expect(s.moves).toBe(0); // apply never counts
    revertEffects(s, eff);
    expect(statesEqual(s, before, true)).toBe(true);
  });

  it('no flip when the new top is face up or the column is empty', () => {
    const s = sp({ t0: ['10d', '9s'], t1: ['10h'], t2: ['8d'] });
    expect(spider.apply(s, mv('t0', 1, 't1'), O4)).toHaveLength(1);
    expect(spider.apply(s, mv('t2', 0, 't1'), O4)).toHaveLength(1);
  });

  it('foundation move: reversed (the King ends on top), then the flip', () => {
    const s = sp({ t0: ['#5c', ...spadeRun()] });
    const eff = spider.apply(s, mv('t0', 1, 'f0'), O4);
    expect(eff[0]).toMatchObject({ t: 'move', from: 't0', fromIndex: 1, to: 'f0', reversed: true });
    expect(eff[1]).toEqual({ t: 'flip', card: sc('5c'), up: true });
    expect(s.piles.f0).toEqual(spadeRun().reverse().map(sc));
    expect((s.piles.f0 as number[]).at(-1)).toBe(sc('Ks'));
  });

  it('dealRow: last stock card to t0, flip, next to t1, flip …', () => {
    const s = deal(42, O4);
    const stock = (s.piles.stock as number[]).slice();
    const eff = spider.apply(s, { t: 'dealRow' }, O4);
    expect(eff).toHaveLength(20);
    eff.forEach((e: Effect, i: number) => {
      const card = stock[stock.length - 1 - Math.floor(i / 2)] as number;
      if (i % 2 === 0) expect(e).toEqual({ t: 'move', cards: [card], from: 'stock', fromIndex: stock.length - 1 - i / 2, to: TABLEAU[i / 2] });
      else expect(e).toEqual({ t: 'flip', card, up: true });
    });
    expect((s.piles.stock as number[]).length).toBe(40);
    expect(validateState(s, O4)).toBe(true);
  });

  it('rejects other move kinds', () => {
    expect(() => spider.apply(sp({}), { t: 'draw' }, O4)).toThrow();
  });
});

describe('Spider legalMoves', () => {
  it('canonical: sources t0…t9, index from the top down, targets t0…t9, first empty column only, no whole column to empty, dealRow last', () => {
    // 10 cards in 8 columns: the deal is blocked
    const s = sp({ t0: ['#2c', '9h', '8h'], t1: ['10s'], t2: [], t3: ['9d'], t4: [], t5: ['7c'], t6: ['#3c', '#4c', '#5c', 'Kd'], stock: ['As'] });
    expect(spider.legalMoves(s, O4)).toEqual([
      mv('t0', 2, 't2'), // ♥8 → the first empty column only (not t4)
      mv('t0', 2, 't3'), // ♥8 → ♦9
      mv('t0', 1, 't1'), // ♥9♥8 → ♠10
      mv('t0', 1, 't2'),
      mv('t3', 0, 't1'), // ♦9 → ♠10 (not to the empty column: whole column)
      mv('t5', 0, 't0'), // ♣7 → ♥8
      mv('t6', 3, 't2'), // ♦K → empty column
    ]);
  });

  it('lists dealRow last when legal, never a foundation move, nothing once won', () => {
    const s = deal(5, O4);
    const ms = spider.legalMoves(s, O4);
    expect(ms.at(-1)).toEqual({ t: 'dealRow' });
    expect(ms.filter((m) => m.t === 'dealRow')).toHaveLength(1);
    const full = sp({ t0: ['#3c', ...spadeRun()], t1: ['2c'] });
    expect(spider.legalMoves(full, O4).some((m) => m.t === 'move' && m.to.startsWith('f'))).toBe(false);
    s.won = true;
    expect(spider.legalMoves(s, O4)).toEqual([]);
  });

  it('every listed move is legal and every legal drop appears in its canonical form', () => {
    for (const seed of [3, 8, 13]) {
      for (const o of [O1, O2, O4]) {
        const s = deal(seed, o);
        for (let k = 0; k < 40; k++) {
          const ms = spider.legalMoves(s, o);
          for (const m of ms) expect(spider.isLegal(s, m, o)).toBe(true);
          const keys = new Set(ms.map((m) => JSON.stringify(m)));
          const firstEmpty = TABLEAU.find((t) => !(s.piles[t] as number[]).length);
          for (const from of TABLEAU) {
            const n = (s.piles[from] as number[]).length;
            for (let i = 0; i < n; i++) {
              for (const to of TABLEAU) {
                if (!spider.canDrop(s, from, i, to, o)) continue;
                const empty = !(s.piles[to] as number[]).length;
                if (empty && i === 0) continue;
                expect(keys.has(JSON.stringify(mv(from, i, empty ? (firstEmpty as string) : to)))).toBe(true);
              }
            }
          }
          const m = ms[(seed * 7 + k * 13) % ms.length];
          if (!m) break;
          play(s, m, o);
        }
      }
    }
  });
});

describe('Spider follow-ups', () => {
  it('a move that completes a run: the run leaves for the first empty foundation, the source flips', () => {
    const s = sp({ t0: ['#5c', ...spadeRun("'", 13, 2)], t1: ['#4d', '#6d', "As'"] }, { runs: 1 });
    const p = play(s, mv('t1', 2, 't0'), O4);
    expect(p.effects.find((e) => e.t === 'flip')).toEqual({ t: 'flip', card: sc('6d'), up: true }); // part of the move
    expect(p.follow.map((f) => f.move)).toEqual([mv('t0', 1, 'f1')]);
    expect(p.follow[0]?.effects).toEqual([
      { t: 'move', cards: spadeRun("'").map(sc), from: 't0', fromIndex: 1, to: 'f1', reversed: true },
      { t: 'flip', card: sc('5c'), up: true },
    ]);
    expect(s.piles.t0).toEqual([sc('5c')]);
    expect(s.moves).toBe(1); // follow-ups are not counted
    expect(validateState(s, O4)).toBe(true);
  });

  it('a run finishing on other face-up cards flips nothing (§16.3)', () => {
    const s = sp({ t0: ['#5c', '9d', ...spadeRun('', 13, 2)], t1: ['As'] });
    const p = play(s, mv('t1', 0, 't0'), O4);
    expect(p.follow).toHaveLength(1);
    expect(p.follow[0]?.effects).toHaveLength(1);
    expect(s.piles.t0).toEqual([sc('5c'), sc('9d')]);
  });

  it('a deal that completes runs in several columns: they leave t0 … t9 in order', () => {
    const s = sp({
      t0: ['5c'],
      t1: spadeRun('', 13, 2),
      t2: ['6c'],
      t3: heartRun('', 13, 2),
      t4: ['7c'],
      t5: ['8c'],
      t6: ['9c'],
      t7: spadeRun("'", 13, 2),
      t8: ['10c'],
      t9: ['Jc'],
      // the next row (t0 gets the LAST stock card): …, ♠A' (t7), ♥A (t3), ♠A (t1), x (t0)
      stock: ['2d', '3d', "As'", '4d', '5d', '6d', 'Ah', '7d', 'As', '8d'],
    });
    const p = play(s, { t: 'dealRow' }, O4);
    expect(p.follow.map((f) => f.move)).toEqual([mv('t1', 0, 'f0'), mv('t3', 0, 'f1'), mv('t7', 0, 'f2')]);
    expect(drainFollowUps(spider, s, O4)).toEqual([]); // drained
    expect(s.moves).toBe(1);
    expect(['t1', 't3', 't7'].map((t) => (s.piles[t] as number[]).length)).toEqual([0, 0, 0]);
    expect(validateState(s, O4)).toBe(true);
  });

  it('followUp is null without a complete run; drainFollowUps applies it uncounted', () => {
    expect(spider.followUp?.(deal(1, O4), O4)).toBeNull();
    const s = sp({ t0: spadeRun('', 13, 2), t1: ['As'] });
    spider.apply(s, mv('t1', 0, 't0'), O4);
    const a = cloneState(s);
    expect(spider.followUp?.(s, O4)).toEqual(mv('t0', 0, 'f0'));
    const steps = drainFollowUps(spider, s, O4);
    expect(steps.map((st) => st.move)).toEqual([mv('t0', 0, 'f0')]);
    expect(steps.every((st) => st.follow === true && !st.effects.some((e) => e.t === 'moves'))).toBe(true);
    expect(s.moves).toBe(a.moves);
    expect(s.piles.f0).toHaveLength(13);
  });

  it('the 8th run wins on a follow-up; undo of the move restores the run', () => {
    // runs 0…3 = deck 0 ♠ ♥ ♦ ♣, runs 4…6 = deck 1 ♠ ♥ ♦: the last run is ♣ of deck 1
    const clubs = spadeRun("'", 13, 2).map((x) => x.replace('s', 'c'));
    const s = sp({ t0: clubs, t2: ["Ac'"] }, { runs: 7 });
    expect(spider.isWon(s)).toBe(false);
    const before = cloneState(s);
    const p = play(s, mv('t2', 0, 't0'), O4);
    expect(p.follow).toHaveLength(1);
    expect(spider.isWon(s)).toBe(true);
    revertEffects(s, playedEffects(p));
    expect(statesEqual(s, before, true)).toBe(true);
  });
});

describe('Spider isWon and score', () => {
  it('isWon: all 8 foundations hold 13 cards', () => {
    expect(spider.isWon(sp({}, { runs: 8 }))).toBe(true);
    expect(spider.isWon(sp({}, { runs: 7 }))).toBe(false);
    expect(spider.isWon(deal(1, O4))).toBe(false);
  });

  it('score: null when off; else max(0, 500 − moves + 100 · runs)', () => {
    const s = sp({}, { runs: 3 });
    expect(spider.score?.(s, opts(4, 'none'))).toBeNull();
    s.moves = 0;
    expect(spider.score?.(s, opts(4, 'standard'))).toBe(800);
    s.moves = 123;
    expect(spider.score?.(s, opts(1, 'standard'))).toBe(677);
    s.moves = 5000;
    expect(spider.score?.(s, opts(2, 'standard'))).toBe(0);
    expect(spider.score?.(deal(1, O4), opts(4, 'standard'))).toBe(500);
  });
});

describe('Spider validateState', () => {
  const ok = (): ReturnType<typeof sp> => deal(7, O4);

  it('accepts deals, played positions and foundation runs of any face suit', () => {
    expect(validateState(ok(), O4)).toBe(true);
    const s = sp({ t0: ['#2c', '3c'] }, { runs: 3, rest: 't9' });
    // rest is face down at the bottom of t9 under nothing face up → give t9 a face-up top
    s.faceUp[(s.piles.t9 as number[]).at(-1) as number] = 1;
    expect(validateState(s, O4)).toBe(true);
  });

  it('rejects a bad stock (face up, not a multiple of 10, more than 50)', () => {
    const a = ok();
    a.faceUp[(a.piles.stock as number[])[0] as number] = 1;
    expect(validateState(a, O4)).toBe(false);
    const b = ok();
    (b.piles.t0 as number[]).unshift(...(b.piles.stock as number[]).splice(0, 5));
    expect(validateState(b, O4)).toBe(false);
    const c = ok();
    (c.piles.stock as number[]).push(...(c.piles.t9 as number[]).splice(0, 4).concat((c.piles.t8 as number[]).splice(0, 4), (c.piles.t7 as number[]).splice(0, 2)));
    expect((c.piles.stock as number[]).length).toBe(60);
    expect(validateState(c, O4)).toBe(false);
  });

  it('rejects bad foundations (partial, wrong order, mixed suits, face down, gaps)', () => {
    const partial = sp({ f0: ['As'] });
    expect(validateState(partial, O4)).toBe(false);
    const order = sp({ f0: spadeRun() }); // K first = wrong order (A must be at the bottom)
    expect(validateState(order, O4)).toBe(false);
    const mixed = sp({ f0: [...spadeRun('', 1, 1), ...heartRun('', 13, 2).reverse()] });
    expect(validateState(mixed, O4)).toBe(false);
    expect(validateState(mixed, O1)).toBe(true); // all ♠ faces with 1 suit
    const down = sp({}, { runs: 1 });
    down.faceUp[(down.piles.f0 as number[])[4] as number] = 0;
    expect(validateState(down, O4)).toBe(false);
    const gap = sp({}, { runs: 2 });
    gap.piles.f2 = gap.piles.f1 as number[];
    gap.piles.f1 = [];
    expect(validateState(gap, O4)).toBe(false);
  });

  it('rejects bad columns (face down over face up, face-down top, a finished run)', () => {
    const a = sp({ t0: ['#2c', '3c', '#4c', '5c'] });
    expect(validateState(a, O4)).toBe(false);
    const b = sp({ t0: ['2c', '#3c'] });
    expect(validateState(b, O4)).toBe(false);
    const c = sp({ t0: ['#2c', ...spadeRun()] });
    expect(validateState(c, O4)).toBe(false);
    const d = sp({ t0: ['#2c', ...spadeRun('', 13, 2), 'Ah'] }); // mixed K…A: fine with 4 suits, a run with 1
    expect(validateState(d, O4)).toBe(true);
    expect(validateState(d, O1)).toBe(false);
  });

  it('rejects wrong piles', () => {
    const s = ok();
    delete s.piles.t9;
    expect(validateState(s, O4)).toBe(false);
    const t = ok();
    t.piles.waste = [];
    expect(validateState(t, O4)).toBe(false);
  });
});
