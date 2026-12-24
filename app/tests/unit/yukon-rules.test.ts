/**
 * Yukon rules (docs/analyse/yukon-erfolge.md §2, §6, §7.3), both variants: mid-pile pickup with
 * the whole stack, opposite colour vs same suit, King only on an empty column, only a column's top
 * card to a foundation, any Ace into any empty slot, take-backs with HOLD, the flip on uncover,
 * `isLegal`, `validateState`, `legalMoves` order and the `whyNot` codes.
 */

import { describe, expect, it } from 'vitest';
import { applyMove, type Move } from '../../src/engine/moves';
import { cloneState } from '../../src/engine/state';
import { yukon } from '../../src/games/yukon';
import { autoMove, legalMoves, whyNot } from '../../src/games/yukon/analysis';
import { DEFAULT_OPTIONS, normalizeOptions, variantKey, variantLabel } from '../../src/games/yukon/options';
import {
  HOLD,
  apply,
  builds,
  canDrop,
  canPickUp,
  firstFaceUp,
  foundationFor,
  heldCard,
  hiddenCount,
  isLegal,
  isWon,
  kingWaiting,
  validateState,
} from '../../src/games/yukon/rules';
import { c } from './helpers';
import { classic, fnd, game, move, russian, yb } from './yukon-helpers';

/** A board for the rules table. */
const B = () =>
  yb({
    t0: ['#5c', '9h', 'Ks', '2d'],
    t1: ['10s'],
    t2: ['#7c', '10c'],
    t3: [],
    t4: ['10h'],
    t5: ['#3s', 'Qd'],
    t6: ['Kh', '8d', 'Ah'],
    f0: ['As', '2s'],
  });

describe('Yukon options and meta', () => {
  it('normalizeOptions: anything but russian is classic; keys and labels', () => {
    expect(normalizeOptions(undefined)).toEqual(DEFAULT_OPTIONS);
    expect(DEFAULT_OPTIONS).toEqual({ variant: 'classic' });
    expect(normalizeOptions({ variant: 'russian' })).toEqual(russian);
    for (const raw of [null, 7, 'russian', {}, { variant: 'Russian' }, { variant: 'alaska' }, { variant: 1 }]) expect(normalizeOptions(raw)).toEqual(classic);
    expect(variantKey(classic)).toBe('classic');
    expect(variantKey(russian)).toBe('russian');
    expect(variantLabel(classic)).toBe('Klassisch');
    expect(variantLabel(russian)).toBe('Russisch');
  });

  it('module contract: id, versions, meta, option spec, piles', () => {
    expect(yukon.id).toBe('yukon');
    expect(yukon.rulesVersion).toBe(1);
    expect(yukon.dealVersion).toBe(1);
    expect(yukon.nCards).toBe(52);
    expect(yukon.meta).toEqual({ title: 'Yukon', description: 'Wie Klondike ohne Stapel: Jede offene Karte nimmt mit, was auf ihr liegt.', decks: 1, category: 'build', difficulty: 3, minutes: 8 });
    expect(yukon.options).toEqual([
      {
        key: 'variant',
        label: 'Spielart',
        choices: [
          { value: 'classic', label: 'Klassisch' },
          { value: 'russian', label: 'Russisch' },
        ],
        note: 'Russisch: Eine Karte passt nur auf die nächsthöhere Karte derselben Farbe, zum Beispiel Herz 9 auf Herz 10. Deutlich schwerer: Mit Zufällig sind nur etwa 7 von 100 Spielen lösbar. Leicht, Mittel und Schwer sind immer lösbar, darum ist hier selbst Schwer oft leichter als Zufällig.',
      },
    ]);
    expect(yukon.pileIds(classic)).toEqual(['f0', 'f1', 'f2', 'f3', 't0', 't1', 't2', 't3', 't4', 't5', 't6']);
    expect(yukon.score).toBeUndefined();
    expect(yukon.followUp).toBeUndefined();
    expect(yukon.faces).toBeUndefined();
    expect(yukon.ownTap).toBeUndefined();
    expect(yukon.isOver).toBeUndefined();
    expect(yukon.knownUnsolvable).toBeUndefined();
  });
});

describe('Yukon rules table', () => {
  it('builds: classic = one rank lower in the other colour; Russisch = one rank lower in the same suit', () => {
    expect(builds(c('10s'), c('9h'), classic)).toBe(true);
    expect(builds(c('10s'), c('9d'), classic)).toBe(true);
    expect(builds(c('10s'), c('9c'), classic)).toBe(false);
    expect(builds(c('10s'), c('8h'), classic)).toBe(false);
    expect(builds(c('10h'), c('9h'), classic)).toBe(false);
    expect(builds(c('10h'), c('9h'), russian)).toBe(true);
    expect(builds(c('10h'), c('9d'), russian)).toBe(false);
    expect(builds(c('10s'), c('9h'), russian)).toBe(false);
    expect(builds(c('As'), c('Kh'), classic)).toBe(false);
  });

  it('canPickUp: any face-up column card (with everything on it), a foundation’s top card, nothing face down', () => {
    const s = B();
    expect(canPickUp(s, 't0', 0)).toBe(false); // face down
    expect(canPickUp(s, 't0', 1)).toBe(true); // 9h with the unordered Ks, 2d on it
    expect(canPickUp(s, 't0', 2)).toBe(true);
    expect(canPickUp(s, 't0', 3)).toBe(true);
    expect(canPickUp(s, 't0', 4)).toBe(false);
    expect(canPickUp(s, 't0', -1)).toBe(false);
    expect(canPickUp(s, 't0', 1.5)).toBe(false);
    expect(canPickUp(s, 't3', 0)).toBe(false);
    expect(canPickUp(s, 'f0', 1)).toBe(true);
    expect(canPickUp(s, 'f0', 0)).toBe(false);
    expect(canPickUp(s, 'stock', 0)).toBe(false);
    for (const o of [classic, russian]) expect(yukon.canPickUp(s, 't6', 0, o)).toBe(true);
  });

  it('classic: a mid-pile card moves with its unordered stack onto the other colour, one rank higher', () => {
    const s = B();
    expect(canDrop(s, 't0', 1, 't1', classic)).toBe(true); // 9h Ks 2d → 10s
    expect(canDrop(s, 't0', 1, 't2', classic)).toBe(true); // → 10c
    expect(canDrop(s, 't0', 1, 't4', classic)).toBe(false); // 10h: same colour
    expect(canDrop(s, 't0', 1, 't0', classic)).toBe(false);
    expect(canDrop(s, 't0', 0, 't1', classic)).toBe(false); // face down
    expect(canDrop(s, 't6', 1, 't1', classic)).toBe(false); // 8d on 10s: rank
    const after = cloneState(s);
    const eff = apply(after, move('t0', 1, 't1'), classic);
    expect(after.piles.t1).toEqual([c('10s'), c('9h'), c('Ks'), c('2d')]);
    expect(after.piles.t0).toEqual([c('5c')]);
    expect(after.faceUp[c('5c')]).toBe(1); // turned over on uncover
    expect(eff.map((e) => e.t)).toEqual(['move', 'flip']);
    expect(validateState(after)).toBe(true);
  });

  it('Russisch: only the same suit, one rank higher', () => {
    const s = B();
    expect(canDrop(s, 't0', 1, 't4', russian)).toBe(true); // 9h → 10h
    expect(canDrop(s, 't0', 1, 't1', russian)).toBe(false);
    expect(canDrop(s, 't0', 1, 't2', russian)).toBe(false);
    const t = yb({ t0: ['Jd', '10d'], t1: ['Jh'], t2: ['Qd'] });
    expect(canDrop(t, 't0', 1, 't1', russian)).toBe(false);
    expect(canDrop(t, 't0', 1, 't1', classic)).toBe(false);
    expect(canDrop(t, 't0', 0, 't2', russian)).toBe(true); // Jd with 10d onto Qd
    expect(canDrop(t, 't0', 0, 't2', classic)).toBe(false);
  });

  it('an empty column takes only a King (with whatever lies on it)', () => {
    const s = B();
    for (const o of [classic, russian]) {
      expect(canDrop(s, 't0', 2, 't3', o)).toBe(true); // Ks 2d
      expect(canDrop(s, 't6', 0, 't3', o)).toBe(true); // Kh 8d Ah (canDrop allows it; legalMoves does not list it)
      expect(canDrop(s, 't0', 1, 't3', o)).toBe(false); // 9h
      expect(canDrop(s, 't5', 1, 't3', o)).toBe(false); // Qd
    }
    // a column whose top is face down never takes anything (not a reachable state, still refused)
    const t = yb({ t0: ['#5c'], t1: ['4h'] });
    expect(canDrop(t, 't1', 0, 't0', classic)).toBe(false);
  });

  it('foundations: only a column’s top card; any empty slot takes any Ace; never foundation → foundation', () => {
    const s = B();
    for (const o of [classic, russian]) {
      expect(canDrop(s, 't6', 2, 'f1', o)).toBe(true); // Ah into the first empty slot
      expect(canDrop(s, 't6', 2, 'f3', o)).toBe(true); // … or any other empty one
      expect(canDrop(s, 't6', 2, 'f0', o)).toBe(false); // ♠ pile
      expect(canDrop(s, 't6', 1, 'f1', o)).toBe(false); // not the top card
      expect(canDrop(s, 't0', 3, 'f1', o)).toBe(false); // 2d: no ♦ Ace up
      expect(canDrop(s, 'f0', 1, 'f1', o)).toBe(false);
    }
    expect(foundationFor(s, c('Ah'))).toBe('f1');
    expect(foundationFor(s, c('3s'))).toBe('f0');
    expect(foundationFor(s, c('4s'))).toBeNull();
    expect(foundationFor(s, c('2d'))).toBeNull();
    const t = yb({ t0: ['3s'], f2: ['As', '2s'] });
    expect(canDrop(t, 't0', 0, 'f2', classic)).toBe(true);
    expect(foundationFor(t, c('3s'))).toBe('f2');
    expect(foundationFor(t, c('Ad'))).toBe('f0');
  });

  it('take-back: a foundation’s top card comes back to a column; HOLD keeps autoplay off it until covered or sent up by hand', () => {
    const s = yb({ t0: ['3h'], t1: ['Kd'], f0: ['As', '2s'], f1: ['Ac'] });
    for (const o of [classic, russian]) expect(canDrop(s, 'f0', 1, 't1', o)).toBe(false); // 2s on Kd
    expect(canDrop(s, 'f0', 1, 't0', classic)).toBe(true); // 2s on 3h
    expect(canDrop(s, 'f0', 0, 't0', classic)).toBe(false); // not the top
    expect(canDrop(s, 'f0', 1, 't0', russian)).toBe(false);
    const a = cloneState(s);
    applyMove(game, a, move('f0', 1, 't0'), classic);
    expect(heldCard(a)).toBe(c('2s'));
    expect(a.counters[HOLD]).toBe(c('2s') + 1);
    expect(autoMove(a, classic, 'always')).toBeNull(); // 2s stays down
    // sent up by hand: HOLD cleared
    const b = cloneState(a);
    applyMove(game, b, move('t0', 1, 'f0'), classic);
    expect(heldCard(b)).toBeNull();
    // covered: HOLD cleared
    const d = yb({ t0: ['3h', '2s'], t1: ['Kd', 'Ad'], f0: ['As'] }, { hold: c('2s') + 1 });
    expect(heldCard(d)).toBe(c('2s'));
    applyMove(game, d, move('t1', 1, 't0'), classic);
    expect(heldCard(d)).toBeNull();
    // a King comes back to the first empty column only through legalMoves; canDrop allows any empty
    const k = yb({ t0: ['5c'], ...fnd({ h: 13 }) });
    expect(canDrop(k, 'f0', 12, 't1', classic)).toBe(true);
    expect(legalMoves(k, classic).filter((m) => m.t === 'move' && m.from === 'f0')).toEqual([move('f0', 12, 't1')]);
    expect(kingWaiting(k)).toBe(true);
  });

  it('flip: a face-down card turns over when it becomes the top, only then', () => {
    const s = yb({ t0: ['#7c', '#8h', '6d', '5s'], t1: ['7s'], t2: ['6h'], f0: [] });
    const a = cloneState(s);
    const e1 = apply(a, move('t0', 3, 't2'), classic); // 5s → 6h: 6d is the top, nothing turns
    expect(e1.map((e) => e.t)).toEqual(['move']);
    const e2 = apply(a, move('t0', 2, 't1'), classic); // 6d → 7s: 8h turns
    expect(e2).toEqual([
      { t: 'move', cards: [c('6d')], from: 't0', fromIndex: 2, to: 't1' },
      { t: 'flip', card: c('8h'), up: true },
    ]);
    expect(firstFaceUp(a, 't0')).toBe(1);
    expect(hiddenCount(a)).toBe(1);
  });

  it('isLegal: only legal pile moves; never draw, recycle, dealRow, remove or custom; nothing after the win', () => {
    const s = B();
    expect(isLegal(s, move('t0', 1, 't1'), classic)).toBe(true);
    expect(isLegal(s, move('t0', 1, 't4'), classic)).toBe(false);
    expect(isLegal(s, move('t0', 1, 'zz'), classic)).toBe(false);
    const others: Move[] = [{ t: 'draw' }, { t: 'recycle' }, { t: 'dealRow' }, { t: 'remove', cards: [c('2d')] }, { t: 'custom', name: 'x' }];
    for (const m of others) {
      expect(isLegal(s, m, classic)).toBe(false);
      expect(() => apply(cloneState(s), m, classic)).toThrow();
    }
    const w = cloneState(s);
    w.won = true;
    expect(isLegal(w, move('t0', 1, 't1'), classic)).toBe(false);
  });

  it('isWon: four full foundations', () => {
    expect(isWon(yb(fnd({ s: 13, h: 13, d: 13, c: 13 })))).toBe(true);
    expect(isWon(yb({ ...fnd({ s: 13, h: 13, d: 13, c: 12 }), t0: ['Kc'] }))).toBe(false);
  });

  it('validateState: unordered face-up stacks are fine; face down over face up, a face-down top, bad foundations or HOLD are not', () => {
    expect(validateState(B())).toBe(true);
    expect(validateState(yb({ t0: ['#5c', '2d', '9h', 'Ks', 'Qs'] }))).toBe(true);
    expect(validateState(yb({ t0: ['5c', '#2d', '9h'] }))).toBe(false);
    expect(validateState(yb({ t0: ['#5c', '#2d'] }))).toBe(false);
    expect(validateState(yb({ f0: ['As', '3s'] }))).toBe(false);
    expect(validateState(yb({ f0: ['As', '2h'] }))).toBe(false);
    expect(validateState(yb({ f0: ['2s'] }))).toBe(false);
    const down = yb({ f0: ['As'] });
    down.faceUp[c('As')] = 0;
    expect(validateState(down)).toBe(false);
    expect(validateState(yb({ t0: ['5c'] }, { hold: -1 }))).toBe(false);
    expect(validateState(yb({ t0: ['5c'] }, { hold: 53 }))).toBe(false);
    expect(validateState(yb({ t0: ['5c'] }, { hold: 1.5 }))).toBe(false);
    expect(validateState(yb({ t0: ['5c'] }, { hold: 52 }))).toBe(true);
  });
});

describe('Yukon legalMoves', () => {
  it('canonical order: foundations, column → column by target, Kings to the first empty column, take-backs', () => {
    const s = yb({
      t0: ['#5c', '9h', 'Ks', '2d'],
      t1: ['10s'],
      t2: ['#7c', '10c', 'Kd', '3h'],
      t3: [],
      t4: ['4s', '3c'],
      t5: ['#3s', 'Qd'],
      t6: ['Kh', '8d', 'Ah'],
      f0: ['As', '2s'],
    });
    expect(legalMoves(s, classic)).toEqual([
      move('t6', 2, 'f1'), // Ah up (the first empty slot)
      move('t0', 1, 't1'), // 9h (with Ks 2d) → 10s
      move('t0', 3, 't4'), // 2d → 3c
      move('t0', 2, 't3'), // Ks (with 2d) → the first empty column
      move('t2', 2, 't3'), // Kd (with 3h) → the first empty column; Kh at index 0 stays
      move('f0', 1, 't2'), // 2s back onto 3h
    ]);
    // Russisch: same suit only
    expect(legalMoves(s, russian)).toEqual([move('t6', 2, 'f1'), move('t0', 2, 't3'), move('t2', 2, 't3')]);
  });

  it('every listed move is legal; every legal move is listed unless it is a King at index 0 or targets a later empty column', () => {
    const s = yb({ t0: ['Kc', '#5c', 'Qh'], t1: [], t2: ['Kh', 'Qs', 'Jh'], t3: [], t4: ['Js', '10h'], t5: ['Qc', 'Jd', '9s'], t6: ['10s'] }, { rest: 't6' });
    s.faceUp[c('5c')] = 1; // (a face-up card under a face-up card: unordered stack)
    for (const o of [classic, russian]) {
      const listed = legalMoves(s, o);
      for (const m of listed) expect(isLegal(s, m, o), JSON.stringify(m)).toBe(true);
      const key = (m: unknown) => JSON.stringify(m);
      const set = new Set(listed.map(key));
      expect(set.size).toBe(listed.length);
      for (const from of yukon.pileIds(o)) {
        for (let i = 0; i < (s.piles[from] as number[]).length; i++) {
          for (const to of yukon.pileIds(o)) {
            const m = move(from, i, to);
            if (!isLegal(s, m, o) || set.has(key(m))) continue;
            const toEmpty = !(s.piles[to] as number[]).length;
            // a King at index 0 or a later empty column; an Ace into a later empty foundation slot
            expect(toEmpty && (to[0] === 'f' || to !== 't1' || i === 0), key(m)).toBe(true);
          }
        }
      }
    }
  });
});

describe('Yukon whyNot', () => {
  it('drop: kingOnly on an empty column; Russisch sameSuit on the right rank of another suit; else null', () => {
    const s = B();
    expect(whyNot(s, 't0', 1, 't3', classic)).toEqual({ code: 'kingOnly' });
    expect(whyNot(s, 't5', 1, 't3', russian)).toEqual({ code: 'kingOnly' });
    expect(whyNot(s, 't0', 2, 't3', classic)).toBeNull(); // a King fits
    expect(whyNot(s, 't0', 1, 't1', russian)).toEqual({ code: 'sameSuit' }); // 9h on 10s
    expect(whyNot(s, 't0', 1, 't4', classic)).toBeNull(); // 9h on 10h in classic: just a shake
    expect(whyNot(s, 't6', 1, 't1', russian)).toBeNull(); // 8d on 10s: wrong rank
    expect(whyNot(s, 't0', 0, 't3', classic)).toBeNull(); // face down: nothing read
    expect(whyNot(s, 'f0', 1, 't3', classic)).toEqual({ code: 'kingOnly' }); // a take-back onto an empty column
    expect(whyNot(s, 't0', 1, 'f1', classic)).toBeNull();
    expect(yukon.whyNot?.(s, 't0', 1, 't3', classic)).toEqual({ code: 'kingOnly' });
  });

  it('notFree: the next card of a foundation with others on it, dropped there or tapped; before the other reasons', () => {
    // ♠3 is next (♠2 is up), ♥A is next for an empty slot; t5, t6 are empty
    const s = yb({ t0: ['3s', '9c'], t1: ['#4d', 'Ah', '7s', '2c'], t2: ['4h'], t3: ['6s', 'Kd'], t4: ['3d'], f0: ['As', '2s'] });
    for (const o of [classic, russian]) {
      expect(whyNot(s, 't0', 0, 'f0', o)).toEqual({ code: 'notFree' });
      expect(whyNot(s, 't0', 0, 'f2', o)).toEqual({ code: 'notFree' }); // whatever slot it is dropped on
      expect(whyNot(s, 't1', 1, 'f1', o)).toEqual({ code: 'notFree' });
      expect(whyNot(s, 't1', 1, null, o)).toEqual({ code: 'notFree' }); // was kingOnly
      expect(whyNot(s, 't1', 1, 't5', o)).toEqual({ code: 'kingOnly' }); // dropped on a column: that is what it is about
      expect(whyNot(s, 't1', 2, 'f0', o)).toBeNull(); // ♠7 is not next
      expect(whyNot(s, 't1', 3, 'f0', o)).toBeNull(); // the last card of its column: free
      expect(whyNot(s, 't1', 0, 'f0', o)).toBeNull(); // face down
      expect(whyNot(s, 'f0', 0, 'f1', o)).toBeNull(); // not from a foundation
    }
    // Russisch, tap: ♠3 has a ♥4 above it in rank, but the player means the Ablage
    expect(whyNot(s, 't0', 0, null, russian)).toEqual({ code: 'notFree' });
  });

  it('tap: Russisch sameSuit when a column top has the rank above in another suit; else kingOnly with an empty column', () => {
    const s = B();
    expect(whyNot(s, 't5', 1, null, russian)).toEqual({ code: 'kingOnly' }); // Qd: no K top, an empty column
    expect(whyNot(s, 't0', 3, null, russian)).toEqual({ code: 'kingOnly' }); // 2d: no 3 on top
    expect(whyNot(s, 't6', 1, null, russian)).toEqual({ code: 'kingOnly' });
    const r = yb({ t0: ['9h'], t1: ['10s'], t2: ['5c'] });
    expect(whyNot(r, 't0', 0, null, russian)).toEqual({ code: 'sameSuit' });
    expect(whyNot(r, 't0', 0, null, classic)).toEqual({ code: 'kingOnly' }); // empty columns t3…t6
    const noEmpty = yb({ t0: ['9h'], t1: ['10h', '5c'], t2: ['4d'], t3: ['3s'], t4: ['2s'], t5: ['7c'], t6: ['8c'] });
    expect(whyNot(noEmpty, 't0', 0, null, classic)).toBeNull();
    expect(whyNot(noEmpty, 't0', 0, null, russian)).toBeNull();
    expect(whyNot(s, 't0', 0, null, classic)).toBeNull(); // face down
    const w = cloneState(s);
    w.won = true;
    expect(whyNot(w, 't0', 1, 't3', classic)).toBeNull();
  });
});
