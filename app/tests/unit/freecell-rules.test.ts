import { describe, expect, it } from 'vitest';
import type { Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import type { CardId } from '../../src/engine/card';
import { freecell, normalizeOptions, variantKey, variantLabel } from '../../src/games/freecell';
import { autoMove, canDrop, canPickUp, columnsDescending, hintScore, isSafeToFoundation, isStuck, legalMoves, tapAction, whyNot } from '../../src/games/freecell/analysis';
import { deal } from '../../src/games/freecell/deal';
import { FOUNDATION_SUIT, capacity, foundationOf, pileIds, runLength, runStart } from '../../src/games/freecell/rules';
import { foundationReachable } from '../../src/games/freecell/solver';
import { c, fc, opts } from './freecell-helpers';

const O4 = opts(4);
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });

/* ------------------------------------------------------------------ capacity */

/** t0 holds a 10-card run; t1 holds a target for the sub-run of length k; F free cells, E empty columns. */
const RUN = ['Jh', '10s', '9h', '8s', '7h', '6s', '5h', '4s', '3h', '2s'];
const FILLERS = ['Ac', 'Ad', '2c', '2d', 'Kc', 'Kd'];
const CELL_CARDS = ['Qh', 'Qs', 'Kh', 'Ks'];

function targetFor(k: number): string {
  const card = RUN[RUN.length - k] as string;
  const rank = Number(/^(\d+|[AJQK])/.exec(card)?.[1] === 'J' ? 11 : /^\d+/.exec(card)?.[0]);
  const red = card.endsWith('h');
  const next = rank + 1 === 11 ? 'J' : rank + 1 === 12 ? 'Q' : String(rank + 1);
  return next + (red ? 'c' : 'd');
}

function capBoard(cells: 2 | 3 | 4, F: number, E: number, k: number) {
  const spec: Record<string, string[]> = { t0: RUN, t1: [targetFor(k)] };
  for (let i = 2; i < 8 - E; i++) spec[`t${i}`] = [FILLERS[i - 2] as string];
  for (let j = 0; j < cells - F; j++) spec[`c${j}`] = [CELL_CARDS[j] as string];
  return fc(spec, { cells });
}

describe('supermove capacity (F + 1) · 2^E', () => {
  for (const cells of [4, 3, 2] as const) {
    for (let F = 0; F <= cells; F++) {
      for (let E = 0; E <= 3; E++) {
        it(`${cells} cells, ${F} free, ${E} empty columns`, () => {
          const o = opts(cells);
          const capN = (F + 1) * 2 ** E;
          const capE = (F + 1) * 2 ** Math.max(0, E - 1);
          expect(capacity(capBoard(cells, F, E, 1), o, false)).toBe(capN);
          if (E > 0) expect(capacity(capBoard(cells, F, E, 1), o, true)).toBe(capE);
          for (let k = 1; k <= 10; k++) {
            const s = capBoard(cells, F, E, k);
            expect(canDrop(s, 't0', 10 - k, 't1', o), `k=${k} → non-empty`).toBe(k <= capN);
            expect(freecell.isLegal(s, mv('t0', 10 - k, 't1'), o)).toBe(k <= capN);
            if (E > 0) {
              // to an empty column the target does not count: half the capacity (whole column included)
              expect(canDrop(s, 't0', 10 - k, `t${8 - E}`, o), `k=${k} → empty`).toBe(k <= capE);
            }
          }
        });
      }
    }
  }

  it('the source column never counts as empty, and cell → empty column always fits', () => {
    // t0 = the run's only column, 1 other empty column; moving the whole run: E excludes the target
    const s = fc({ t0: ['9h', '8s', '7h'], t1: ['Ac'], t2: ['Ad'], t3: ['2c'], t4: ['2d'], t5: ['Kc'], t6: ['Kd'], c0: ['Qh'], c1: ['Qs'], c2: ['Kh'], c3: ['Ks'] });
    expect(capacity(s, O4, true)).toBe(1);
    expect(canDrop(s, 't0', 2, 't7', O4)).toBe(true);
    expect(canDrop(s, 't0', 1, 't7', O4)).toBe(false);
    expect(canDrop(s, 'c0', 0, 't7', O4)).toBe(true);
  });
});

/* ------------------------------------------------------------------ legality table */

describe('pick-up and drop rules', () => {
  const s = fc(
    {
      t0: ['Kd', '9c', '8h', '7s'],
      t1: ['9d'],
      t2: ['As'],
      t3: ['2h', '5c'],
      t4: ['Ah'],
      t5: ['8c'],
      c0: ['Ac'],
      c1: ['6h'],
    },
    { home: { d: 1 } },
  );
  const cases: [string, string, number, string, boolean][] = [
    ['run onto alternating colour, one rank higher', 't0', 2, 't1', false], // 8h on 9d: same colour
    ['run 9c-8h-7s onto empty column t6', 't0', 1, 't6', true],
    ['single 7s onto 8h? (same column)', 't0', 3, 't0', false],
    ['8h-7s onto 9c? no: 9c is in the same column', 't0', 2, 't5', false],
    ['7s onto 8h-like red 8? t5 is 8c (black)', 't0', 3, 't5', false],
    ['not a run (Kd under 9c)', 't0', 0, 't6', false],
    ['column top → empty cell', 't0', 3, 'c2', true],
    ['column top → occupied cell', 't0', 3, 'c1', false],
    ['two cards → cell', 't0', 2, 'c2', false],
    ['cell → cell is never offered', 'c1', 0, 'c2', false],
    ['cell 6h onto 7s', 'c1', 0, 't0', true],
    ['cell → empty column', 'c1', 0, 't6', true],
    ['As → its own foundation f0', 't2', 0, 'f0', true],
    ['As → the ♥ foundation', 't2', 0, 'f1', false],
    ['Ah → f1', 't4', 0, 'f1', true],
    ['Ac (cell) → f2 (♣)', 'c0', 0, 'f2', true],
    ['Ac → f3 (♦ slot)', 'c0', 0, 'f3', false],
    ['2h → f1 without its ace', 't3', 0, 'f1', false],
    ['foundation cards never leave', 'f3', 0, 't6', false],
    ['foundation → cell', 'f3', 0, 'c2', false],
    ['index out of range', 't0', 4, 't6', false],
  ];
  for (const [name, from, index, to, ok] of cases) {
    it(`${name}: ${ok}`, () => {
      expect(canDrop(s, from, index, to, O4)).toBe(ok);
      expect(freecell.isLegal(s, mv(from, index, to), O4)).toBe(ok);
    });
  }

  it('canPickUp: any valid run, a cell card, never a foundation or a missing pile', () => {
    const t = fc({ t0: ['Kd', '9c', '8h', '7s', '6d', '5c', '4h', '3s', '2d'], c0: ['Qs'] }, { home: { s: 1 }, cells: 3 });
    expect(canPickUp(t, 't0', 1, opts(3))).toBe(true); // 8 cards, longer than any capacity: still liftable
    expect(canPickUp(t, 't0', 0, opts(3))).toBe(false);
    expect(canPickUp(t, 't0', 9, opts(3))).toBe(false);
    expect(canPickUp(t, 'c0', 0, opts(3))).toBe(true);
    expect(canPickUp(t, 'c1', 0, opts(3))).toBe(false);
    expect(canPickUp(t, 'f0', 0, opts(3))).toBe(false);
    expect(canPickUp(t, 'c3', 0, opts(3))).toBe(false);
    expect(canDrop(t, 't0', 8, 'c3', opts(3))).toBe(false); // no 4th cell with 3 cells
    expect(runStart(t.piles.t0 as CardId[])).toBe(1);
    expect(runLength(t.piles.t0 as CardId[])).toBe(8);
    expect(runLength([])).toBe(0);
  });

  it('only pile moves are legal; a won game allows nothing', () => {
    const d = deal(1, O4);
    for (const m of [{ t: 'draw' }, { t: 'recycle' }, { t: 'dealRow' }, { t: 'custom', name: 'x' }, { t: 'remove', cards: [1] }] as Move[]) {
      expect(freecell.isLegal(d, m, O4)).toBe(false);
    }
    const first = freecell.legalMoves(d, O4)[0] as Move;
    expect(freecell.isLegal(d, first, O4)).toBe(true);
    expect(freecell.isLegal({ ...d, won: true }, first, O4)).toBe(false);
  });

  it('apply: one effect, a supermove moves the whole block at once', () => {
    const t = fc({ t0: ['Kd', '9c', '8h', '7s'], t1: ['10h'], t2: ['Ac'] });
    const effects = freecell.apply(t, mv('t0', 1, 't1'), O4);
    expect(effects).toEqual([{ t: 'move', cards: [c('9c'), c('8h'), c('7s')], from: 't0', fromIndex: 1, to: 't1' }]);
    expect(t.piles.t1).toEqual([c('10h'), c('9c'), c('8h'), c('7s')]);
    expect(t.counters).toEqual({});
  });

  it('foundations have fixed suits ♠ ♥ ♣ ♦', () => {
    expect(FOUNDATION_SUIT).toEqual([0, 1, 3, 2]);
    expect(['As', 'Ah', 'Ac', 'Ad'].map((x) => foundationOf(c(x)))).toEqual(['f0', 'f1', 'f2', 'f3']);
    expect(foundationOf(c('Kd'))).toBe('f3');
  });
});

/* ------------------------------------------------------------------ canonical moves */

describe('legalMoves (canonical order, §6)', () => {
  it('lists foundation moves first, then col→col, cell→col, →first empty column, →first free cell', () => {
    const s = fc({ t0: ['Kd', '9c', '8h', '7s'], t1: ['10h'], t2: ['As'], t3: ['8d'], c1: ['6h'], c3: ['Ah'] });
    const got = legalMoves(s, O4);
    expect(got).toEqual([
      // 1. to foundation: cells, then columns
      mv('c3', 0, 'f1'),
      mv('t2', 0, 'f0'),
      // 2. column → non-empty column (cap (2 + 1) · 2^4 = 48)
      mv('t0', 1, 't1'), // 9c-8h-7s onto 10h
      mv('t0', 3, 't3'), // 7s onto 8d
      // 3. cell → non-empty column
      mv('c1', 0, 't0'), // 6h onto 7s
      // 4. column → first empty column, k = 3, 2, 1; single-card columns would move whole: skipped
      mv('t0', 1, 't4'),
      mv('t0', 2, 't4'),
      mv('t0', 3, 't4'),
      // 5. cell → first empty column
      mv('c1', 0, 't4'),
      mv('c3', 0, 't4'),
      // 6. column top → first free cell
      mv('t0', 3, 'c0'),
      mv('t1', 0, 'c0'),
      mv('t2', 0, 'c0'),
      mv('t3', 0, 'c0'),
    ]);
  });

  it('every listed move is legal and no two are equal', () => {
    for (const seed of [1, 2, 617, 11982]) {
      const s = deal(seed, O4);
      const ms = legalMoves(s, O4);
      expect(new Set(ms.map((m) => JSON.stringify(m))).size).toBe(ms.length);
      for (const m of ms) expect(freecell.isLegal(s, m, O4)).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ tap */

describe('tapAction priorities (§7.2)', () => {
  it('1. a single card that fits home goes home first', () => {
    const s = fc({ t0: ['9c', 'Ah'], t1: ['2s'] });
    expect(tapAction(s, 't0', 1, O4)).toEqual(mv('t0', 1, 'f1'));
  });

  it('2. best non-empty column: longer target run, then fewer cards, then leftmost', () => {
    const base = { t0: ['Qc', '5h'], t3: ['As'], t4: ['Ah'], t5: ['Ad'], t6: ['Ac'], t7: ['2d'] };
    expect(tapAction(fc({ ...base, t1: ['6s'], t2: ['9h', '8c', '7d', '6c'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't2'));
    expect(tapAction(fc({ ...base, t1: ['Kd', '6s'], t2: ['Qd', 'Jd', '6c'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't1'));
    expect(tapAction(fc({ ...base, t1: ['Qd', 'Jd', '6s'], t2: ['Kd', '6c'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't2'));
    expect(tapAction(fc({ ...base, t1: ['6s'], t2: ['6c'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't1'));
    // a run that fits within the capacity
    expect(tapAction(fc({ ...base, t0: ['Qc', '7h', '6s', '5h'], t1: ['8c'], t2: ['8s'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't1'));
  });

  const filled = { t1: ['As'], t2: ['Ah'], t3: ['Ad'], t4: ['Ac'], t5: ['2s'], t6: ['2h'] };

  it('3. a King (not a whole column) prefers an empty column, else a free cell', () => {
    expect(tapAction(fc({ ...filled, t0: ['3c', 'Kh'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't7'));
    expect(tapAction(fc({ ...filled, t0: ['3c', 'Kh'], t7: ['2d'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 'c0'));
    expect(tapAction(fc({ ...filled, t0: ['3c', 'Kh'], t7: ['2d'], c0: ['Qs'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 'c1'));
  });

  it('3. any other card prefers a free cell, else an empty column (never a whole column)', () => {
    expect(tapAction(fc({ ...filled, t0: ['3c', '9h'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 'c0'));
    const full = { c0: ['Qs'], c1: ['Qh'], c2: ['Qd'], c3: ['Qc'] };
    expect(tapAction(fc({ ...filled, ...full, t0: ['3c', '9h'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't7'));
    expect(tapAction(fc({ ...filled, ...full, t0: ['9h'] }), 't0', 0, O4)).toBeNull();
    // a lone King at the bottom of its column stays (a free cell or another empty column gains nothing)
    expect(tapAction(fc({ ...filled, t0: ['Kh'] }), 't0', 0, O4)).toBeNull();
    expect(tapAction(fc({ ...filled, t0: ['Kh'], t7: ['2d'] }), 't0', 0, O4)).toBeNull();
    expect(tapAction(fc({ ...filled, ...full, t0: ['Kh'] }), 't0', 0, O4)).toBeNull();
  });

  it('a cell card never moves into another cell', () => {
    expect(tapAction(fc({ ...filled, t0: ['3c'], c2: ['9h'] }), 'c2', 0, O4)).toEqual(mv('c2', 0, 't7'));
    expect(tapAction(fc({ ...filled, t0: ['3c'], t7: ['2d'], c2: ['9h'] }), 'c2', 0, O4)).toBeNull();
    expect(tapAction(fc({ ...filled, t0: ['3c'], c2: ['Kh'] }), 'c2', 0, O4)).toEqual(mv('c2', 0, 't7'));
    expect(tapAction(fc({ ...filled, t0: ['10s'], c2: ['9h'] }), 'c2', 0, O4)).toEqual(mv('c2', 0, 't0'));
  });

  it('4. a run goes to the first empty column if it fits there; 5. else nothing', () => {
    expect(tapAction(fc({ ...filled, t0: ['3c', '9h', '8s'] }), 't0', 1, O4)).toEqual(mv('t0', 1, 't7'));
    expect(tapAction(fc({ ...filled, t0: ['9h', '8s'] }), 't0', 0, O4)).toBeNull(); // whole column
    const full = { c0: ['Qs'], c1: ['Qh'], c2: ['Qd'], c3: ['Qc'] };
    const s = fc({ ...filled, ...full, t0: ['3c', '9h', '8s'] });
    expect(tapAction(s, 't0', 1, O4)).toBeNull(); // capacity to an empty column is 1
    expect(whyNot(s, 't0', 1, null, O4)).toEqual({ code: 'capacity', max: 1, toEmpty: true });
  });

  it('taps on foundations, empty piles, non-runs and won games do nothing', () => {
    const s = fc({ t0: ['Kd', '9c', '8h'], t1: ['As'] }, { home: { h: 1 } });
    expect(tapAction(s, 'f1', 0, O4)).toBeNull();
    expect(tapAction(s, 't5', 0, O4)).toBeNull();
    expect(tapAction(s, 't0', 0, O4)).toBeNull();
    expect(tapAction({ ...s, won: true }, 't1', 0, O4)).toBeNull();
  });
});

/* ------------------------------------------------------------------ whyNot */

describe('whyNot (§7.3)', () => {
  const full = { c0: ['Qs'], c1: ['Qh'], c2: ['Qd'], c3: ['Qc'] };
  // 4-card run 9c-8h-7s-6d, cells full, one other empty column (t7): capN = 2, capE = 1
  const s = fc({ ...full, t0: ['3h', '9c', '8h', '7s', '6d'], t1: ['10h'], t2: ['10s'], t3: ['As'], t4: ['Ah'], t5: ['Ad'], t6: ['Ac'] });

  it('drop on a fitting column with too many cards → capacity, not toEmpty', () => {
    expect(capacity(s, O4, false)).toBe(2);
    expect(whyNot(s, 't0', 1, 't1', O4)).toEqual({ code: 'capacity', max: 2, toEmpty: false });
    expect(whyNot(s, 't0', 3, 't1', O4)).toBeNull(); // fits within capacity (would be legal by capacity)
  });

  it('drop on an empty column with too many cards → capacity, toEmpty', () => {
    expect(whyNot(s, 't0', 1, 't7', O4)).toEqual({ code: 'capacity', max: 1, toEmpty: true });
    expect(whyNot(s, 't0', 4, 't7', O4)).toBeNull();
  });

  it('wrong colour/rank, cells, foundations, cell sources, non-runs → null', () => {
    expect(whyNot(s, 't0', 1, 't2', O4)).toBeNull(); // 9c on 10s: same colour
    expect(whyNot(s, 't0', 1, 'c0', O4)).toBeNull();
    expect(whyNot(s, 't0', 1, 'f2', O4)).toBeNull();
    expect(whyNot(s, 't0', 0, 't1', O4)).toBeNull();
    expect(whyNot(s, 'c0', 0, 't1', O4)).toBeNull();
    expect(whyNot(s, 't0', 1, 't0', O4)).toBeNull();
  });

  it('tap: the largest refused capacity, toEmpty only when an empty column is the only target', () => {
    expect(tapAction(s, 't0', 1, O4)).toBeNull();
    expect(whyNot(s, 't0', 1, null, O4)).toEqual({ code: 'capacity', max: 2, toEmpty: false });
    const noFit = fc({ ...full, t0: ['3h', '9c', '8h', '7s', '6d'], t1: ['10s'], t2: ['2c'], t3: ['As'], t4: ['Ah'], t5: ['Ad'], t6: ['Ac'] });
    expect(whyNot(noFit, 't0', 1, null, O4)).toEqual({ code: 'capacity', max: 1, toEmpty: true });
    const nothing = fc({ ...full, t0: ['3h', '9c', '8h', '7s', '6d'], t1: ['10s'], t2: ['2c'], t3: ['As'], t4: ['Ah'], t5: ['Ad'], t6: ['Ac'], t7: ['2d'] });
    expect(whyNot(nothing, 't0', 1, null, O4)).toBeNull();
    expect(whyNot(s, 't0', 3, null, O4)).toEqual({ code: 'capacity', max: 1, toEmpty: true }); // 7s-6d: only the empty column
    const reach = fc({ ...full, t0: ['3h', '9c', '8h', '7s', '6d'], t1: ['10h'], t2: ['8d'], t3: ['As'], t4: ['Ah'], t5: ['Ad'], t6: ['Ac'] });
    expect(whyNot(reach, 't0', 3, null, O4)).toBeNull(); // 7s-6d fits on 8d within capacity: nothing to explain
    expect(whyNot(s, 't0', 4, null, O4)).toBeNull(); // single cards never exceed the capacity
  });

  it('tap or drag of column cards that are not one run → notRun (not for a drop, a cell or a single card)', () => {
    expect(whyNot(s, 't0', 0, null, O4)).toEqual({ code: 'notRun' }); // 3h under 9c-8h-7s-6d
    expect(whyNot(s, 't0', 0, 't1', O4)).toBeNull();
    expect(whyNot(s, 'c0', 0, null, O4)).toBeNull();
    expect(whyNot(s, 't1', 0, null, O4)).toBeNull();
    expect(whyNot({ ...s, won: true }, 't0', 0, null, O4)).toBeNull();
  });
});

/* ------------------------------------------------------------------ autoplay */

describe('safe rule and autoMove (§8.1)', () => {
  const safe = (card: string, home: Partial<Record<'s' | 'h' | 'd' | 'c', number>>): boolean => isSafeToFoundation(fc({ t0: [card] }, { home }), c(card));

  it('aces and twos are always safe', () => {
    expect(safe('Ad', {})).toBe(true);
    expect(safe('2c', { c: 1 })).toBe(true);
  });

  it('both opposite-colour foundations ≥ r − 1', () => {
    expect(safe('5h', { h: 4, s: 4, c: 4 })).toBe(true);
    expect(safe('5h', { h: 4, s: 4, c: 2, d: 4 })).toBe(false);
    expect(safe('3s', { s: 2, h: 2, d: 2 })).toBe(true);
    expect(safe('3s', { s: 2, h: 2, c: 13 })).toBe(false); // ♦ empty: r − 2 not reached
  });

  it('extended clause: opposite ≥ r − 2 and the other same-colour foundation ≥ r − 3', () => {
    expect(safe('5h', { h: 4, s: 3, c: 3, d: 2 })).toBe(true);
    expect(safe('5h', { h: 4, s: 3, c: 3, d: 1 })).toBe(false);
    expect(safe('5s', { s: 4, h: 3, d: 3, c: 2 })).toBe(true);
    expect(safe('5s', { s: 4, h: 3, d: 3, c: 1 })).toBe(false);
    expect(safe('9d', { d: 8, s: 7, c: 7, h: 6 })).toBe(true);
    expect(safe('9d', { d: 8, s: 7, c: 6, h: 13 })).toBe(false);
  });

  it('autoMove: lowest rank first, cells before columns, then left to right', () => {
    const home = { s: 2, h: 2, d: 2, c: 2 } as const;
    expect(autoMove(fc({ t0: ['3s'], t2: ['3h'], c1: ['3d'] }, { home }), O4, 'safe')).toEqual(mv('c1', 0, 'f3'));
    expect(autoMove(fc({ t0: ['3s'], t2: ['3h'] }, { home }), O4, 'safe')).toEqual(mv('t0', 0, 'f0'));
    expect(autoMove(fc({ t0: ['4s'], t5: ['3h'] }, { home: { ...home, s: 3 } }), O4, 'safe')).toEqual(mv('t5', 0, 'f1'));
  });

  it("'safe' and 'always' skip unsafe cards (nothing comes back from a foundation); auto-complete plays them", () => {
    const s = fc({ t3: ['5h'] }, { home: { h: 4, s: 3, c: 1, d: 3 } });
    expect(autoMove(s, O4, 'safe')).toBeNull();
    expect(autoMove(s, O4, 'always')).toBeNull();
    expect(freecell.autoCompleteStep?.(s, O4)).toEqual(mv('t3', 0, 'f1'));
  });
});

/* ------------------------------------------------------------------ auto-complete, won, validate */

describe('auto-complete, isWon, validateState', () => {
  const near = (): ReturnType<typeof fc> =>
    fc({ t0: ['Ks', 'Qs', 'Js'], t1: ['Kh', 'Qh', 'Jh'], t2: ['Kd', 'Qd'], t3: ['Kc', 'Qc', 'Jc'], c0: ['Jd'] }, { home: { s: 10, h: 10, d: 10, c: 10 } });

  it('offered when every column is non-increasing and the runner wins; plays as one undo step', () => {
    const s = near();
    expect(columnsDescending(s)).toBe(true);
    expect(freecell.canAutoComplete?.(s, O4)).toBe(true);
    const session = new GameSession(freecell, O4, 1, s);
    const r = session.autoComplete();
    expect(r?.wonNow).toBe(true);
    expect(session.history.undoCount).toBe(1);
    expect(r?.entry.steps.length).toBe(12);
  });

  it('not offered while a column still rises', () => {
    const s = fc({ t0: ['Js', 'Qs', 'Ks'], t1: ['Kh', 'Qh', 'Jh'], t2: ['Kd', 'Qd', 'Jd'], t3: ['Kc', 'Qc', 'Jc'] }, { home: { s: 10, h: 10, d: 10, c: 10 } });
    expect(columnsDescending(s)).toBe(false);
    expect(freecell.canAutoComplete?.(s, O4)).toBe(false);
    expect(freecell.canAutoComplete?.(deal(1, O4), O4)).toBe(false);
  });

  it('isWon iff all 52 cards are home', () => {
    expect(freecell.isWon(fc({}, { home: { s: 13, h: 13, d: 13, c: 13 } }))).toBe(true);
    expect(freecell.isWon(near())).toBe(false);
  });

  it('validateState', () => {
    const o = O4;
    expect(freecell.validateState?.(near(), o)).toBe(true);
    const down = near();
    down.faceUp[c('Ks')] = 0;
    expect(freecell.validateState?.(down, o)).toBe(false);
    expect(freecell.validateState?.(fc({ c0: ['Ks', 'Kh'] }), o)).toBe(false);
    expect(freecell.validateState?.(fc({ f0: ['Ah'] }), o)).toBe(false); // wrong suit
    expect(freecell.validateState?.(fc({ f0: ['As', '3s'] }), o)).toBe(false); // gap
    expect(freecell.validateState?.(fc({ f2: ['Ac', '2c'] }), o)).toBe(true);
    expect(freecell.validateState?.(deal(5, opts(3)), o)).toBe(false); // pile set of 3 cells
    expect(freecell.validateState?.(deal(5, opts(3)), opts(3))).toBe(true);
  });
});

/* ------------------------------------------------------------------ hints */

describe('hintScore (§9.5)', () => {
  it('ranks the move kinds', () => {
    const s = fc(
      { t0: ['Kd', '9c', '8h'], t1: ['10h'], t2: ['As'], t3: ['5c', '2h', '9s'], t4: ['3s'], t5: ['Qd', '7c'], t6: ['8d'], c0: ['6h'], c1: ['Qc'] },
      { home: { h: 1 } },
    );
    expect(hintScore(s, mv('t2', 0, 'f0'), O4)).toBe(113);
    expect(hintScore(s, mv('t3', 2, 'c2'), O4)).toBe(80); // exposes 2h, which can go home
    expect(hintScore(s, mv('c0', 0, 't5'), O4)).toBe(60);
    expect(hintScore(s, mv('t0', 1, 't1'), O4)).toBe(32); // other column → column move (k = 2)
    expect(hintScore(s, mv('t5', 1, 't6'), O4)).toBe(30 + 1);
    expect(hintScore(s, mv('t5', 1, 't7'), O4)).toBe(0); // exposes Qd: fits nowhere
    expect(hintScore(s, mv('t5', 1, 'c2'), O4)).toBe(0);
    expect(hintScore(s, mv('c1', 0, 't7'), O4)).toBe(0); // cell → empty column
    expect(hintScore(s, { t: 'draw' }, O4)).toBe(0);
    expect(hintScore(s, mv('t0', 0, 't7'), O4)).toBe(0); // illegal
  });

  it('emptying the source column scores 70; exposing a card that builds scores 20 / 15', () => {
    const s = fc({ t0: ['7c'], t1: ['8d'], t2: ['Kd', '6s', 'Qh'], t3: ['7h'], t4: ['As'], t5: ['Ah'], t6: ['Ad'] });
    expect(hintScore(s, mv('t0', 0, 't1'), O4)).toBe(70);
    expect(hintScore(s, mv('t2', 2, 't7'), O4)).toBe(20); // exposes 6s, which fits on 7h
    expect(hintScore(s, mv('t2', 2, 'c0'), O4)).toBe(15);
  });
});

/* ------------------------------------------------------------------ stuck */

/** All cells hold Kings, every column shows two red cards on top: no legal move at all. */
function deadBoard(oneFreeCell = false) {
  const tops = ['3h', '4h', '5h', '6h', '3d', '4d', '5d', '6d'];
  const under = ['7h', '8h', '9h', '10h', '7d', '8d', '9d', '10d'];
  const cells = oneFreeCell ? ['Ks', 'Kh', 'Kd'] : ['Ks', 'Kh', 'Kd', 'Kc'];
  const used = new Set([...tops, ...under, ...cells].map(c));
  const rest: number[] = [];
  for (let i = 0; i < 52; i++) if (!used.has(i)) rest.push(i);
  const s = fc(Object.fromEntries(cells.map((x, j) => [`c${j}`, [x]])));
  const per = rest.length / 8;
  for (let i = 0; i < 8; i++) (s.piles[`t${i}`] as number[]).push(...rest.slice(i * per, (i + 1) * per), c(under[i] as string), c(tops[i] as string));
  return s;
}

describe('isStuck (§9.4)', () => {
  it('no legal move at all → stuck', () => {
    const s = deadBoard();
    expect(legalMoves(s, O4)).toEqual([]);
    expect(isStuck(s, O4)).toBe(true);
    expect(freecell.isStuck?.(s, O4)).toBe(true);
    expect(freecell.validateState?.(s, O4)).toBe(true);
  });

  it('moves left, but no foundation move reachable → stuck; a tiny budget answers false', () => {
    const s = deadBoard(true);
    expect(legalMoves(s, O4).length).toBe(8);
    expect(foundationReachable(s, O4)).toBe('no');
    expect(isStuck(s, O4)).toBe(true);
    expect(isStuck(s, O4, 3)).toBe(false); // budget exceeded → not stuck
  });

  it('a reachable foundation move → not stuck', () => {
    const d = deal(1, O4);
    expect(legalMoves(d, O4).some((m) => m.t === 'move' && m.to.startsWith('f'))).toBe(false);
    expect(foundationReachable(d, O4)).toBe('yes');
    expect(isStuck(d, O4)).toBe(false);
    expect(isStuck(fc({}, { home: { s: 13, h: 13, d: 13, c: 13 } }), O4)).toBe(false); // won
  });

  it('stays cheap on the deals', () => {
    const t = performance.now();
    for (let seed = 1; seed <= 200; seed++) isStuck(deal(seed, O4), O4);
    expect((performance.now() - t) / 200).toBeLessThan(5);
  });
});

/* ------------------------------------------------------------------ options and module */

describe('options and module constants', () => {
  it('normalizeOptions / variantKey / variantLabel', () => {
    expect(normalizeOptions(undefined)).toEqual({ cells: 4 });
    expect(normalizeOptions({ cells: 3 })).toEqual({ cells: 3 });
    expect(normalizeOptions({ cells: 2, junk: 1 })).toEqual({ cells: 2 });
    expect(normalizeOptions({ cells: 5 })).toEqual({ cells: 4 });
    expect(normalizeOptions({ cells: '3' })).toEqual({ cells: 4 });
    expect([4, 3, 2].map((n) => variantKey(opts(n as 2 | 3 | 4)))).toEqual(['cells4', 'cells3', 'cells2']);
    expect(variantLabel(opts(3))).toBe('3 Zellen');
    expect(freecell.options).toEqual([
      {
        key: 'cells',
        label: 'Freie Zellen',
        choices: [
          { value: 4, label: '4 (klassisch)' },
          { value: 3, label: '3' },
          { value: 2, label: '2' },
        ],
        note: 'Weniger Zellen sind schwerer. Auch mit Zufällig ist bei 4 Zellen jedes neue Spiel lösbar, bei 3 Zellen fast jedes, bei 2 Zellen etwa 4 von 5.',
      },
    ]);
    // every option choice normalizes to itself
    for (const ch of freecell.options[0]?.choices ?? []) expect(normalizeOptions({ cells: ch.value }).cells).toBe(ch.value);
  });

  it('module constants and hooks', () => {
    expect(freecell).toMatchObject({ id: 'freecell', rulesVersion: 1, dealVersion: 1, nCards: 52, defaultOptions: { cells: 4 } });
    expect(freecell.meta).toEqual({
      title: 'FreeCell',
      description: 'Alle Karten offen, vier freie Zellen: Fast jede Partie ist lösbar.',
      decks: 1,
      category: 'freecell',
      difficulty: 2,
      minutes: 7,
    });
    expect(freecell.score).toBeUndefined();
    expect(freecell.hintPlan).toBeUndefined();
    expect(typeof freecell.solve).toBe('function');
    expect(typeof freecell.whyNot).toBe('function');
    expect(freecell.pileIds(O4)).toEqual(pileIds(O4));
  });
});
