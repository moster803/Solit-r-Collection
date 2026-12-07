/**
 * Yukon tap (docs/analyse/yukon-erfolge.md §7.2): the top card to its foundation first; then the
 * non-empty column whose top ends the longest built run (ties leftmost); then a King with cards
 * below it to the first empty column; never a King from index 0 to another empty column; null on
 * face-down cards, foundation cards and after the win. Every tap answer is a legal move.
 */

import { describe, expect, it } from 'vitest';
import { cloneState } from '../../src/engine/state';
import { yukon } from '../../src/games/yukon';
import { builtRunAtTop, tapAction } from '../../src/games/yukon/analysis';
import { deal } from '../../src/games/yukon/deal';
import { TABLEAU, isLegal } from '../../src/games/yukon/rules';
import { testRng } from './helpers';
import { classic, game, move, russian, yb } from './yukon-helpers';

describe('Yukon tapAction', () => {
  it('a top card goes to its foundation before any column', () => {
    const s = yb({ t0: ['5c', '2h'], t1: ['3s'], f0: ['Ah'] });
    expect(tapAction(s, 't0', 1, classic)).toEqual(move('t0', 1, 'f0'));
    // an Ace: the first empty slot
    const a = yb({ t0: ['5c', 'Ad'], t1: ['2s'], f0: ['Ah'] });
    expect(tapAction(a, 't0', 1, classic)).toEqual(move('t0', 1, 'f1'));
    // the same card in mid-pile does not go up
    const m = yb({ t0: ['2h', '9c'], t1: ['3s'], f0: ['Ah'] });
    expect(tapAction(m, 't0', 0, classic)).toEqual(move('t0', 0, 't1'));
  });

  it('the target whose top ends the longest built run wins, ties go to the leftmost column', () => {
    const s = yb({ t0: ['5c', '9h', 'Ks'], t1: ['10s'], t2: ['Qs', 'Jh', '10c'], t3: ['4d', 'Jd'] });
    expect(builtRunAtTop(s, 't1', classic)).toBe(1);
    expect(builtRunAtTop(s, 't2', classic)).toBe(3);
    expect(tapAction(s, 't0', 1, classic)).toEqual(move('t0', 1, 't2'));
    const tie = yb({ t0: ['5c', '9h'], t1: ['4d', '10s'], t2: ['10c'] });
    expect(tapAction(tie, 't0', 1, classic)).toEqual(move('t0', 1, 't1'));
    // an unordered card below the top does not count; neither does a face-down one
    const u = yb({ t0: ['5c', '9h'], t1: ['Jh', '3d', '10s'], t2: ['#Jd', '10c'] });
    expect(builtRunAtTop(u, 't1', classic)).toBe(1);
    expect(builtRunAtTop(u, 't2', classic)).toBe(1);
    expect(tapAction(u, 't0', 1, classic)).toEqual(move('t0', 1, 't1'));
    // Russisch: same suit
    const r = yb({ t0: ['5c', '9h'], t1: ['10s'], t2: ['Jh', '10h'] });
    expect(builtRunAtTop(r, 't2', russian)).toBe(2);
    expect(tapAction(r, 't0', 1, russian)).toEqual(move('t0', 1, 't2'));
    expect(tapAction(r, 't0', 1, classic)).toEqual(move('t0', 1, 't1'));
  });

  it('a King with cards below it goes to the first empty column; a King at index 0 never moves to another one', () => {
    const s = yb({ t0: ['5c', 'Kh', '2c'], t1: ['8d'], t3: ['Ks', 'Qd'] });
    expect(tapAction(s, 't0', 1, classic)).toEqual(move('t0', 1, 't2'));
    expect(tapAction(s, 't3', 0, classic)).toBeNull();
    expect(tapAction(s, 't3', 0, russian)).toBeNull();
    const k = yb({ t0: ['#5c', 'Kh'] });
    expect(tapAction(k, 't0', 1, classic)).toEqual(move('t0', 1, 't1'));
    // no empty column: nothing
    const full = yb({ t0: ['5c', 'Kh'], t1: ['2c'], t2: ['2d'], t3: ['2h'], t4: ['2s'], t5: ['3c'], t6: ['3d'] });
    expect(tapAction(full, 't0', 1, classic)).toBeNull();
  });

  it('null on a face-down card, a foundation card, a card without a target, an empty pile and after the win', () => {
    const s = yb({ t0: ['#5c', '9h'], t1: ['Qs'], f0: ['As', '2s'] });
    expect(tapAction(s, 't0', 0, classic)).toBeNull();
    expect(tapAction(s, 'f0', 1, classic)).toBeNull();
    expect(tapAction(s, 't0', 1, classic)).toBeNull();
    expect(tapAction(s, 't2', 0, classic)).toBeNull();
    expect(tapAction(s, 't0', 7, classic)).toBeNull();
    const w = cloneState(s);
    w.won = true;
    expect(tapAction(w, 't1', 0, classic)).toBeNull();
    expect(yukon.tapAction(s, 't1', 0, classic)).toBeNull();
  });

  it('random positions: every tap answer is legal, never from index 0 to an empty column, never on a face-down card', () => {
    const r = testRng(11);
    let taps = 0;
    for (const o of [classic, russian]) {
      for (let g = 0; g < 30; g++) {
        const s = deal(1 + r.int(1_000_000), o);
        for (let k = 0; k < 80 && !game.isWon(s); k++) {
          for (const t of TABLEAU) {
            const p = s.piles[t] as number[];
            for (let i = 0; i < p.length; i++) {
              const m = tapAction(s, t, i, o);
              if (!m) continue;
              taps++;
              expect(s.faceUp[p[i] as number]).toBe(1);
              expect(isLegal(s, m, o), JSON.stringify(m)).toBe(true);
              if (m.t === 'move' && !(s.piles[m.to] as number[]).length && m.to[0] === 't') expect(m.index).toBeGreaterThan(0);
            }
          }
          const ms = game.legalMoves(s, o);
          if (!ms.length) break;
          game.apply(s, r.pick(ms), o);
        }
      }
    }
    expect(taps).toBeGreaterThan(1000);
  });
});
