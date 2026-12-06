/** Spider tap priorities (§7.2) and refusal reasons (§7.3). */

import { describe, expect, it } from 'vitest';
import type { Move } from '../../src/engine/moves';
import { spider } from '../../src/games/spider';
import { deal } from '../../src/games/spider/deal';
import { TABLEAU } from '../../src/games/spider/rules';
import { opts, sp } from './spider-helpers';

const O4 = opts(4);
const O1 = opts(1);
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
const tap = (s: ReturnType<typeof sp>, pile: string, index: number, o = O4): Move | null => spider.tapAction?.(s, pile, index, o) ?? null;
const stock10 = ['As', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s'];

describe('Spider tapAction', () => {
  it('the stock deals a row when legal, else null', () => {
    const s = deal(3, O4);
    expect(tap(s, 'stock', 49)).toEqual({ t: 'dealRow' });
    const blocked = sp({ t0: ['5c', '6c'], t1: ['7c', '8c'], t2: ['9c', '10c'], t3: ['Jc', 'Qc'], t4: ['Kc', '5d'], stock: stock10 });
    expect(tap(blocked, 'stock', 9)).toBeNull();
    expect(tap(sp({ t0: ['5c'] }), 'stock', 0)).toBeNull(); // empty stock
  });

  it('foundations, face-down and unpickable cards: null', () => {
    const s = sp({ t0: ['#5c', "9s'", '8h'], t1: ['10d'], t2: ['9d'] }, { runs: 1 });
    expect(tap(s, 'f0', 12)).toBeNull();
    expect(tap(s, 't0', 0)).toBeNull(); // face down
    expect(tap(s, 't0', 1)).toBeNull(); // ♠9♥8 is no natural run
    expect(tap(s, 't0', 2)).toEqual(mv('t0', 2, 't2')); // ♥8 → ♦9
  });

  it('(1) same face suit first: the longest natural run ending at the target top, then the leftmost', () => {
    // ♠7 can go on ♥8 (t1), ♠8 (t2, run 1), ♠8 (t3, run ♠10♠9♠8 = 3), ♣8 (t4)
    const s = sp({ t0: ['#2c', '7s'], t1: ['8h'], t2: ['#3c', '8s'], t3: ['#4c', '10s', '9s', "8s'"], t4: ['8c'] });
    expect(tap(s, 't0', 1)).toEqual(mv('t0', 1, 't3'));
    // equal natural runs → leftmost
    const t = sp({ t0: ['#2c', '7s'], t1: ['8h'], t2: ['#3c', '8s'], t3: ['#4c', "8s'"] });
    expect(tap(t, 't0', 1)).toEqual(mv('t0', 1, 't2'));
  });

  it('(1) uses faces: with 1 suit every target has the same suit', () => {
    // with 1 suit: t2 (♦9♣8 is a natural ♠ run of 2) beats t1 (run 1)
    const s = sp({ t0: ['#2c', '7s'], t1: ['8h'], t2: ['#3c', '9d', '8c'] });
    expect(tap(s, 't0', 1, O1)).toEqual(mv('t0', 1, 't2'));
    // with 4 suits: no same-suit target; t2 has the longer descending sequence (2) → t2 as well
    expect(tap(s, 't0', 1, O4)).toEqual(mv('t0', 1, 't2'));
    const u = sp({ t0: ['#2c', '7s'], t1: ['8h'], t2: ['#3c', '10d', '8c'] });
    expect(tap(u, 't0', 1, O4)).toEqual(mv('t0', 1, 't1')); // equal (1) → leftmost
  });

  it('(2) other targets: the longest descending face-up sequence under the target top, then the leftmost', () => {
    // ♠6: t1 ♥7 (seq 1), t2 ♦9♣8♥7 (seq 3), t3 #♥8 ♦7 (seq 1: the ♥8 is face down)
    const s = sp({ t0: ['#2c', '6s'], t1: ['7h'], t2: ['#3c', '9d', '8c', "7h'"], t3: ['#8h', '7d'] });
    expect(tap(s, 't0', 1)).toEqual(mv('t0', 1, 't2'));
    // a same-suit target wins over a longer mixed sequence
    const t = sp({ t0: ['#2c', '6s'], t1: ['7s'], t2: ['#3c', '9d', '8c', "7h'"] });
    expect(tap(t, 't0', 1)).toEqual(mv('t0', 1, 't1'));
  });

  it('(3) the first empty column, unless the run is the whole column', () => {
    const s = sp({ t0: ['#2c', '9s', '8s'], t1: [], t2: ['Kd'], t3: [] });
    expect(tap(s, 't0', 1)).toEqual(mv('t0', 1, 't1'));
    expect(tap(s, 't0', 2)).toEqual(mv('t0', 2, 't1'));
    expect(tap(s, 't2', 0)).toBeNull(); // whole column
    const kings = ['Kh', 'Kc', "Ks'", "Kh'", "Kd'", "Kc'", 'Qh', 'Qc'];
    const full = sp({ t0: ['#2c', '9s', '8s'], t1: ['Kd'], ...Object.fromEntries(TABLEAU.slice(2).map((t, i) => [t, [kings[i] as string]])) });
    expect(tap(full, 't0', 1)).toBeNull(); // nowhere
    // a non-empty target beats an empty column
    const both = sp({ t0: ['#2c', '9s', '8s'], t1: [], t2: ['10h'] });
    expect(tap(both, 't0', 1)).toEqual(mv('t0', 1, 't2'));
  });

  it('is always legal on random positions', () => {
    for (const o of [opts(1), opts(2), opts(4)]) {
      const s = deal(21, o);
      for (let k = 0; k < 30; k++) {
        for (const t of TABLEAU) {
          const n = (s.piles[t] as number[]).length;
          for (let i = 0; i < n; i++) {
            const m = spider.tapAction?.(s, t, i, o);
            if (m) expect(spider.isLegal(s, m, o)).toBe(true);
          }
        }
        const ms = spider.legalMoves(s, o);
        const m = ms[(k * 7) % ms.length];
        if (!m) break;
        spider.apply(s, m, o);
      }
    }
  });

  it('nothing once won', () => {
    const s = sp({ t0: ['9s'], t1: ['10h'] });
    s.won = true;
    expect(tap(s, 't0', 0)).toBeNull();
  });
});

describe('Spider whyNot', () => {
  const cols9 = Object.fromEntries(TABLEAU.slice(0, 9).map((t, i) => [t, [`${['A', '2', '3', '4', '5', '6', '7', '8', '9'][i]}c`]]));

  it('dealBlocked: a stock tap while a column is empty and the tableau holds ≥ 10 cards', () => {
    const blocked = sp({ ...cols9, t0: ['Ac', 'Ah'], stock: stock10 });
    expect(spider.whyNot?.(blocked, 'stock', 9, null, O4)).toEqual({ code: 'dealBlocked' });
    expect(spider.whyNot?.(blocked, 'stock', 9, 't9', O4)).toBeNull(); // not a tap
  });

  it('no dealBlocked in the endgame exception, with an empty stock or no empty column', () => {
    expect(spider.whyNot?.(sp({ ...cols9, stock: stock10 }), 'stock', 9, null, O4)).toBeNull(); // 9 cards: deal legal (§16.5)
    expect(spider.isLegal(sp({ ...cols9, stock: stock10 }), { t: 'dealRow' }, O4)).toBe(true);
    expect(spider.whyNot?.(sp({ ...cols9, t0: ['Ac', 'Ah'] }), 'stock', 0, null, O4)).toBeNull(); // empty stock (§16.6)
    expect(spider.whyNot?.(deal(1, O4), 'stock', 49, null, O4)).toBeNull();
  });

  it('mixedRun: a face-up descending run of more than one face suit (taps and drops)', () => {
    const s = sp({ t0: ['#2c', '9s', '8h', '7h'], t1: ['10d'], t2: ['#3c', '9h', '7d'] });
    expect(spider.whyNot?.(s, 't0', 1, null, O4)).toEqual({ code: 'mixedRun' });
    expect(spider.whyNot?.(s, 't0', 1, 't1', O4)).toEqual({ code: 'mixedRun' });
    expect(spider.whyNot?.(s, 't0', 2, null, O4)).toBeNull(); // ♥8♥7 is natural
    expect(spider.whyNot?.(s, 't0', 3, null, O4)).toBeNull();
    expect(spider.whyNot?.(s, 't0', 0, null, O4)).toBeNull(); // face down
    expect(spider.whyNot?.(s, 't2', 1, null, O4)).toBeNull(); // ♥9♦7 is not descending
    expect(spider.whyNot?.(s, 't0', 1, null, O1)).toBeNull(); // one face suit: a natural run
    expect(spider.whyNot?.(s, 'f0', 0, null, O4)).toBeNull();
    expect(spider.whyNot?.(s, 't0', 9, null, O4)).toBeNull();
  });

  it('a natural run dropped on the wrong rank: null (shake only, §16.8)', () => {
    const s = sp({ t0: ['#2c', '9s', '8s'], t1: ['Jd'] });
    expect(spider.whyNot?.(s, 't0', 1, 't1', O4)).toBeNull();
  });
});
