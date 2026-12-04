import { describe, expect, it } from 'vitest';
import { applyMove, movesEqual, revertEffects, type Move } from '../../src/engine/moves';
import { cloneState, statesEqual } from '../../src/engine/state';
import { DEFAULT_OPTIONS, klondike, type KlondikeOptions } from '../../src/games/klondike';
import { isSafeToFoundation, isStuck, stockExposures } from '../../src/games/klondike/analysis';
import { RECYCLES } from '../../src/games/klondike/rules';
import { SCORE } from '../../src/engine/scoring';
import { board, c } from './helpers';

const o1: KlondikeOptions = { ...DEFAULT_OPTIONS, draw: 1 };
const o3: KlondikeOptions = { ...DEFAULT_OPTIONS, draw: 3 };
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });

describe('Klondike deal', () => {
  it('deals 28 tableau cards (1…7), top face up, 24 in the stock', () => {
    const s = klondike.deal(123, o1);
    for (let i = 0; i < 7; i++) {
      const p = s.piles[`t${i}`] as number[];
      expect(p.length).toBe(i + 1);
      p.forEach((x, j) => expect(s.faceUp[x]).toBe(j === i ? 1 : 0));
    }
    expect(s.piles.stock?.length).toBe(24);
    expect(klondike.validateState?.(s, o1)).toBe(true);
  });
  it('cash scoring starts at −52', () => {
    expect(klondike.deal(1, { ...o1, scoring: 'cash' }).counters[SCORE]).toBe(-52);
    expect(klondike.score?.(klondike.deal(1, o1), o1)).toBeNull();
  });
});

describe('Klondike move rules (table-driven)', () => {
  const s = board({
    t0: ['#2c', 'Ks', 'Qh', 'Jc'],
    t1: ['10h'],
    t2: [],
    t3: ['#5s', '9d'],
    t4: ['Kh'],
    waste: ['3d', '10s'],
    f0: ['As', '2s'],
    f1: [],
    stock: ['4h'],
  });
  it.each([
    ['10h onto Jc (red on black, one lower)', 't1', 0, 't0', true],
    ['9d onto 10h? red on red', 't3', 1, 't1', false],
    ['face-down card cannot move', 't3', 0, 't1', false],
    ['run Ks-Qh-Jc into empty column', 't0', 1, 't2', true],
    ['partial run Qh-Jc onto Kh? red on red', 't0', 2, 't4', false],
    ['Jc alone onto Qh? same column', 't0', 3, 't0', false],
    ['waste 10s onto Jc? black on black', 'waste', 1, 't0', false],
    ['only the waste top can move', 'waste', 0, 't0', false],
    ['buried waste card cannot go to a foundation', 'waste', 0, 'f0', false],
    ['king alone into empty column', 't4', 0, 't2', true],
    ['non-king into empty column', 't1', 0, 't2', false],
    ['run (more than one card) to a foundation', 't0', 2, 'f1', false],
    ['foundation top back to tableau: 2s onto ? (needs red 3)', 'f0', 1, 't1', false],
    ['nothing can be dropped on the stock', 't1', 0, 'stock', false],
    ['nothing can be dropped on the waste', 't1', 0, 'waste', false],
  ] as const)('%s', (_name, from, index, to, ok) => {
    expect(klondike.canDrop(s, from, index, to, o1)).toBe(ok);
    expect(klondike.isLegal(s, mv(from, index, to), o1)).toBe(ok);
  });

  it('foundations: ace to any empty slot, then same suit ascending', () => {
    const t = board({ t0: ['Ah'], t1: ['3s'], t2: ['2h'], f0: ['As', '2s'] });
    expect(klondike.canDrop(t, 't0', 0, 'f1', o1)).toBe(true);
    expect(klondike.canDrop(t, 't0', 0, 'f0', o1)).toBe(false);
    expect(klondike.canDrop(t, 't1', 0, 'f0', o1)).toBe(true);
    expect(klondike.canDrop(t, 't2', 0, 'f1', o1)).toBe(false);
  });

  it('canPickUp', () => {
    expect(klondike.canPickUp(s, 'stock', 0, o1)).toBe(false);
    expect(klondike.canPickUp(s, 'waste', 1, o1)).toBe(true);
    expect(klondike.canPickUp(s, 'waste', 0, o1)).toBe(false);
    expect(klondike.canPickUp(s, 'f0', 1, o1)).toBe(true);
    expect(klondike.canPickUp(s, 'f0', 0, o1)).toBe(false);
    expect(klondike.canPickUp(s, 't0', 0, o1)).toBe(false);
    expect(klondike.canPickUp(s, 't0', 1, o1)).toBe(true);
    expect(klondike.canPickUp(s, 't0', 9, o1)).toBe(false);
  });
});

describe('Klondike apply', () => {
  it('moving the last face-up card flips the hidden one, and undo flips it back', () => {
    const s = board({ t0: ['#5s', '9d'], t1: ['10c'] });
    const before = cloneState(s);
    const step = applyMove(klondike, s, mv('t0', 1, 't1'), o1);
    expect(s.piles.t1).toEqual([c('10c'), c('9d')]);
    expect(s.faceUp[c('5s')]).toBe(1);
    expect(step.effects.map((e) => e.t)).toEqual(['move', 'flip', 'moves']);
    revertEffects(s, step.effects);
    expect(statesEqual(s, before)).toBe(true);
  });

  it('draw 1 / draw 3 take from the top of the stock like the legacy app', () => {
    const s = board({ stock: ['2c', '3c', '4c', '5c'] });
    applyMove(klondike, s, { t: 'draw' }, o3);
    expect(s.piles.waste).toEqual([c('5c'), c('4c'), c('3c')]);
    expect(s.piles.stock).toEqual([c('2c')]);
    expect(s.faceUp[c('3c')]).toBe(1);
    applyMove(klondike, s, { t: 'draw' }, o3);
    expect(s.piles.waste).toEqual([c('5c'), c('4c'), c('3c'), c('2c')]);
    expect(klondike.isLegal(s, { t: 'draw' }, o3)).toBe(false);
  });

  it('recycle turns the waste over (first drawn card on top) and counts passes', () => {
    const s = board({ waste: ['5c', '4c', '3c', '2c'] });
    applyMove(klondike, s, { t: 'recycle' }, o1);
    expect(s.piles.stock).toEqual([c('2c'), c('3c'), c('4c'), c('5c')]);
    expect(s.piles.waste).toEqual([]);
    expect(s.faceUp[c('5c')]).toBe(0);
    expect(s.counters[RECYCLES]).toBe(1);
  });

  it('limited passes forbid recycling', () => {
    const s = board({ waste: ['5c'] });
    expect(klondike.isLegal(s, { t: 'recycle' }, { ...o1, passes: 1 })).toBe(false);
    expect(klondike.isLegal(s, { t: 'recycle' }, { ...o1, passes: 3 })).toBe(true);
    s.counters[RECYCLES] = 2;
    expect(klondike.isLegal(s, { t: 'recycle' }, { ...o1, passes: 3 })).toBe(false);
    expect(klondike.isLegal(s, { t: 'recycle' }, o1)).toBe(true);
  });

  it('standard scoring: +10 foundation, +5 waste→tableau, +5 reveal, −15 back, never below 0', () => {
    const o: KlondikeOptions = { ...o1, scoring: 'standard' };
    const s = board({ t0: ['#5s', 'Ah'], t1: ['10c'], waste: ['9h'] });
    s.counters[SCORE] = 0;
    applyMove(klondike, s, mv('t0', 1, 'f0'), o);
    expect(s.counters[SCORE]).toBe(15);
    applyMove(klondike, s, mv('waste', 0, 't1'), o);
    expect(s.counters[SCORE]).toBe(20);
    const t = board({ f0: ['Ah', '2h'], t0: ['3s'] });
    t.counters[SCORE] = 5;
    applyMove(klondike, t, mv('f0', 1, 't0'), o);
    expect(t.counters[SCORE]).toBe(0);
  });

  it('cash scoring: +5 per card on a foundation, −5 back', () => {
    const o: KlondikeOptions = { ...o1, scoring: 'cash' };
    const s = board({ t0: ['Ah'], t1: ['3s'] });
    s.counters[SCORE] = -52;
    applyMove(klondike, s, mv('t0', 0, 'f0'), o);
    expect(s.counters[SCORE]).toBe(-47);
  });
});

describe('Klondike tap, hints, autoplay, stuck', () => {
  it('tap: single card prefers foundation, then non-empty column, never king to another empty column', () => {
    const s = board({ t0: ['Ks'], t1: [], t2: ['8c', '7h'], t3: ['8s'], t4: ['Ah'], waste: ['Qh'] });
    expect(klondike.tapAction?.(s, 't4', 0, o1)).toEqual(mv('t4', 0, 'f0'));
    expect(klondike.tapAction?.(s, 't2', 1, o1)).toEqual(mv('t2', 1, 't3'));
    expect(klondike.tapAction?.(s, 't0', 0, o1)).toBeNull();
    expect(klondike.tapAction?.(s, 'waste', 0, o1)).toEqual(mv('waste', 0, 't0'));
    expect(klondike.tapAction?.(s, 'stock', 0, o1)).toEqual({ t: 'recycle' });
  });

  it('legalMoves are all legal and canonical (one empty column only)', () => {
    const s = board({ t0: [], t1: [], t2: ['#3c', 'Kh', 'Qc'], t3: ['Ks'], waste: ['Kd'] }, { fill: true });
    const ms = klondike.legalMoves(s, o1);
    for (const m of ms) expect(klondike.isLegal(s, m, o1)).toBe(true);
    expect(ms.filter((m) => m.t === 'move' && m.to === 't1')).toEqual([]);
    expect(ms.some((m) => movesEqual(m, mv('t2', 1, 't0')))).toBe(true);
    expect(ms.some((m) => movesEqual(m, { t: 'draw' }))).toBe(true);
  });

  it('hint prefers revealing a hidden card over a neutral move', () => {
    const s = board({ t0: ['#2c', '7h'], t1: ['8s'], t2: ['8c'], t3: ['Ks', 'Qh'], waste: [] }, { fill: false });
    const ranked = klondike.legalMoves(s, o1).map((m) => [m, klondike.hintScore?.(s, m, o1) ?? 0] as const);
    const best = ranked.sort((a, b) => b[1] - a[1])[0];
    expect(best?.[0]).toEqual(mv('t0', 1, 't1'));
    // moving the king run from one empty-bottom column to nowhere useful scores 0
    expect(klondike.hintScore?.(s, mv('t3', 0, 't4'), o1)).toBe(0);
  });

  it('safe autoplay: twos always, higher cards only when the opposite colour is up', () => {
    const s = board({ f0: ['Ah'], f1: ['As'], f2: ['Ad'] });
    expect(isSafeToFoundation(s, c('2h'))).toBe(true);
    expect(isSafeToFoundation(s, c('3h'))).toBe(false); // needs 2♠ and 2♣
    const t = board({ f0: ['Ah', '2h'], f1: ['As', '2s'], f2: ['Ac', '2c'] });
    expect(isSafeToFoundation(t, c('3h'))).toBe(true);
    expect(isSafeToFoundation(t, c('3s'))).toBe(false); // 2♦ missing
  });

  it('stock exposures respect draw 3 and pass limits', () => {
    const s = board({ stock: ['2c', '3c', '4c', '5c', '6c', '7c'] });
    expect(stockExposures(s, o3)).toEqual([c('5c'), c('2c'), c('5c'), c('2c')]);
    expect(stockExposures(s, { ...o3, passes: 1 })).toEqual([c('5c'), c('2c')]);
    expect(stockExposures(s, o1).length).toBe(12);
  });

  it('isStuck: nothing productive and the stock exposes nothing playable', () => {
    // 5♠/5♣ cannot move, the stock only holds 9s that fit nowhere: drawing is pointless.
    const stuck = board({ t0: ['#Kd', '5s'], t1: ['#Qd', '5c'], stock: ['9h', '9d'], f0: ['Ah'], f1: ['Ad'] });
    expect(isStuck(stuck, o1)).toBe(true);
    // A 4♥ somewhere in the stock can go on 5♠: not stuck.
    const notStuck = board({ t0: ['#Kd', '5s'], t1: ['#Qd', '5c'], stock: ['9h', '4h', '9d'] });
    expect(isStuck(notStuck, o1)).toBe(false);
    // Draw 3: 4♥ buried in the middle of a 3-card group is never exposed.
    const buried = board({ t0: ['#Kd', '5s'], t1: ['#Qd', '5c'], stock: ['9h', '4h', '9d'] });
    expect(isStuck(buried, o3)).toBe(true);
  });

  it('isWon only with four full foundations', () => {
    const s = board({});
    expect(klondike.isWon(s)).toBe(false);
  });
});
