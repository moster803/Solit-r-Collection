/**
 * Pyramide rules (docs/analyse/schnelle-spiele.md §5, §6, §7): golden deals, coverage, pairs in
 * both directions (pyramid, open, waste top), Kings, draw and recycle with the passes, scoring,
 * the exact end (incl. a pair that appears only after two draws and the unlimited-pass proof),
 * tap ('select' only with several partners) / whyNot codes, options and the module surface.
 */

import { describe, expect, it } from 'vitest';
import type { CardId } from '../../src/engine/card';
import { applyMove, revertEffects, type Move } from '../../src/engine/moves';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import { pyramid, type PyramidOptions } from '../../src/games/pyramid';
import { hintScore, partners, tapAction, whyNot } from '../../src/games/pyramid/analysis';
import { DEFAULT_OPTIONS, OPTIONS, normalizeOptions, variantKey, variantLabel } from '../../src/games/pyramid/options';
import {
  COVERED_BY,
  N_POS,
  canDrop,
  canPickUp,
  canRecycle,
  deal,
  isFreePos,
  isLegal,
  isOver,
  isWon,
  legalMoves,
  pileIds,
  positionPoints,
  rowOf,
  score,
  validateState,
} from '../../src/games/pyramid/rules';
import { pyramidShelf } from '../../src/games/pyramid/shelf';
import { asGame, build, golden, names } from './tripeaks-golf-pyramid-helpers';

const P = (passes: PyramidOptions['passes'] = 3): PyramidOptions => ({ passes });
const g = asGame<PyramidOptions>(pyramid);
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
/** A board: the listed piles (golden names); every other card goes to `rest` ('out' by default, so it never plays). */
const pb = (spec: Partial<Record<string, string[]>>, rest = 'out', pass = 1): GameState => build(pileIds(), spec, { rest, counters: { pass } });

const pyramidRows = (s: GameState): string => {
  const out: string[] = [];
  for (let r = 0; r < 7; r++) {
    const row: string[] = [];
    for (let i = 0; i <= r; i++) row.push(names(s, `p${(r * (r + 1)) / 2 + i}`)[0] ?? '--');
    out.push(row.join(' '));
  }
  return out.join(' / ');
};

describe('Pyramide deal (§6 golden data)', () => {
  it('#1 and #1000000: pyramid, open card, stock; all pyramid cards face up; pass 1; valid; same for every option', () => {
    for (const o of [P(1), P(3), P(0)]) {
      const s = pyramid.deal(1, o);
      expect(pyramidRows(s)).toBe('QH / 6C JH / JS 5C 6D / QC 3C 7S 4D / TD TH 2C 9D QS / 4S JC 8D 9S 2H 5S / 2D 7C KD 5D 8S 9H 4H');
      expect(names(s, 'open')).toEqual(['7D']);
      const st = names(s, 'stock');
      expect(st).toHaveLength(23);
      expect([st[22], st[0]]).toEqual(['AS', 'KS']);
      expect(names(s, 'waste')).toEqual([]);
      expect(names(s, 'out')).toEqual([]);
      for (let p = 0; p < N_POS; p++) expect(s.faceUp[(s.piles[`p${p}`] as CardId[])[0] as CardId]).toBe(1);
      expect(s.faceUp[golden('7D')]).toBe(1);
      for (const c of s.piles.stock as CardId[]) expect(s.faceUp[c]).toBe(0);
      expect(s.counters.pass).toBe(1);
      expect(Object.keys(s.piles)).toEqual(pileIds());
      expect(validateState(s)).toBe(true);
      expect(score(s)).toBe(0);
    }
    const t = deal(1_000_000);
    expect(pyramidRows(t)).toBe('AH / 6D JS / 2S 6H 7S / AC 2D JD 5D / 8H 2C JH 7C TS / 6C TH KS TC 6S 9H / QD 3C QC 5S 5H AD 3S');
    expect(names(t, 'open')).toEqual(['2H']);
    const st = names(t, 'stock');
    expect([st[22], st[0]]).toEqual(['4C', 'AS']);
    expect(pyramid.dealRange).toEqual({ min: 1, max: 1_000_000 });
  });

  it('coverage: (r, i) covered by (r+1, i), (r+1, i+1); base row free; rows and points', () => {
    expect(COVERED_BY[0]).toEqual([1, 2]);
    expect(COVERED_BY[1]).toEqual([3, 4]);
    expect(COVERED_BY[2]).toEqual([4, 5]);
    expect(COVERED_BY[20]).toEqual([26, 27]);
    for (let p = 21; p < 28; p++) expect(COVERED_BY[p]).toEqual([]);
    expect(rowOf(0)).toEqual({ row: 0, index: 0 });
    expect(rowOf(5)).toEqual({ row: 2, index: 2 });
    expect(rowOf(27)).toEqual({ row: 6, index: 6 });
    expect([0, 1, 3, 6, 10, 15, 21].map(positionPoints)).toEqual([35, 30, 25, 20, 15, 10, 5]);
    const s = deal(1);
    for (let p = 0; p < N_POS; p++) expect(isFreePos(s, p)).toBe(p >= 21);
  });
});

describe('Pyramide removals (§5.1)', () => {
  it('deal #1: King, base pairs and the draw; each pair listed once (from = earlier pile)', () => {
    const s = deal(1);
    // base row 2D 7C KD 5D 8S 9H 4H, open 7D
    expect(legalMoves(s, P())).toEqual([mv('p23', 0, 'out'), mv('p24', 0, 'p25'), mv('p26', 0, 'p27'), { t: 'draw' }]);
    // the other direction is legal too (drag B onto A)
    expect(isLegal(s, mv('p25', 0, 'p24'), P())).toBe(true);
    expect(canDrop(s, 'p27', 0, 'p26', P())).toBe(true);
    expect(canDrop(s, 'p24', 0, 'p26', P())).toBe(false);
    expect(canDrop(s, 'p23', 0, 'out', P())).toBe(true);
    expect(canDrop(s, 'p24', 0, 'out', P())).toBe(false);
    expect(canDrop(s, 'p24', 0, 'p24', P())).toBe(false);
    expect(canDrop(s, 'p24', 0, 'stock', P())).toBe(false);
    // covered cards: not picked up, not targets
    expect(canPickUp(s, 'p15', 0)).toBe(false);
    expect(canDrop(s, 'p24', 0, 'p15', P())).toBe(false);
    expect(canPickUp(s, 'open', 0)).toBe(true);
    expect(canPickUp(s, 'stock', 22)).toBe(false);
    expect(canPickUp(s, 'out', 0)).toBe(false);
  });

  it('a pair: A then B to "out" (B on top), points by row, chain + 1; undo restores', () => {
    const s = deal(1);
    const before = cloneState(s);
    const { effects } = applyMove(g, s, mv('p24', 0, 'p25'), P());
    expect(names(s, 'out')).toEqual(['5D', '8S']);
    expect(score(s)).toBe(10);
    expect(pyramid.chain!(s, P())).toBe(1);
    expect(validateState(s)).toBe(true);
    // p18 (covered by p24, p25) is free now
    expect(isFreePos(s, 18)).toBe(true);
    revertEffects(s, effects);
    expect(statesEqual(s, before)).toBe(true);
    // reversed direction: 8S first, 5D on top
    applyMove(g, s, mv('p25', 0, 'p24'), P());
    expect(names(s, 'out')).toEqual(['8S', '5D']);
  });

  it('a King alone; open + pyramid; open + waste top; waste top + pyramid', () => {
    const s = pb({ p27: ['KD'], p26: ['6S'], open: ['7H'], waste: ['2C', '6C'], stock: ['AS', '5D'] }, 'out');
    expect(legalMoves(s, P()).filter((m) => m.t === 'move')).toEqual([mv('p26', 0, 'open'), mv('p27', 0, 'out'), mv('open', 0, 'waste')]);
    const t = cloneState(s);
    applyMove(g, t, mv('open', 0, 'waste'), P());
    expect(names(t, 'open')).toEqual([]);
    expect(names(t, 'waste')).toEqual(['2C']);
    expect(names(t, 'out').slice(-2)).toEqual(['7H', '6C']);
    expect(score(t)).toBe(10);
    // a draw with the open place empty: the stock top goes straight into open, nothing to the waste
    applyMove(g, t, { t: 'draw' }, P());
    expect(names(t, 'open')).toEqual(['5D']);
    expect(names(t, 'waste')).toEqual(['2C']);
    expect(pyramid.chain!(t, P())).toBe(0);
    // waste top + pyramid
    const u = pb({ p27: ['JD'], open: ['9C'], waste: ['2C'] });
    expect(legalMoves(u, P())).toEqual([mv('p27', 0, 'waste'), { t: 'recycle' }]);
    applyMove(g, u, mv('waste', 0, 'p27'), P());
    expect(names(u, 'out').slice(-2)).toEqual(['2C', 'JD']);
  });

  it('only the waste TOP is free; ranks A = 1, B/J = 11, D/Q = 12', () => {
    const s = pb({ p27: ['QD'], p26: ['2D'], open: ['5C'], waste: ['AH', '8S'] });
    expect(isLegal(s, mv('p27', 0, 'waste'), P())).toBe(false); // the Ace is under the 8
    expect(isLegal(s, mv('waste', 0, 'p27'), P())).toBe(false); // index 0 is not the top
    expect(isLegal(s, mv('waste', 1, 'open'), P())).toBe(true); // 8 + 5
    const t = pb({ p27: ['QD'], p26: ['2D'], open: ['JC'], waste: ['AH'] });
    expect(legalMoves(t, P()).filter((m) => m.t === 'move')).toEqual([mv('p26', 0, 'open'), mv('p27', 0, 'waste')]);
  });

  it('draw: open → waste, stock top face up into open; recycle reverses the waste so the order repeats', () => {
    const o = P(3);
    const s = deal(1);
    const seen: CardId[] = [(s.piles.open as CardId[])[0] as CardId];
    while ((s.piles.stock as CardId[]).length) {
      applyMove(g, s, { t: 'draw' }, o);
      seen.push((s.piles.open as CardId[])[0] as CardId);
      expect(s.faceUp[seen.at(-1) as CardId]).toBe(1);
      expect(validateState(s)).toBe(true);
    }
    expect(seen).toHaveLength(24);
    expect(isLegal(s, { t: 'draw' }, o)).toBe(false);
    expect(canRecycle(s, o)).toBe(true);
    expect(legalMoves(s, o).at(-1)).toEqual({ t: 'recycle' });
    const { effects } = applyMove(g, s, { t: 'recycle' }, o);
    expect(s.counters.pass).toBe(2);
    expect(effects.some((e) => e.t === 'move' && e.from === 'waste' && e.to === 'stock' && e.reversed)).toBe(true);
    expect(names(s, 'waste')).toEqual([]);
    expect((s.piles.open as CardId[])[0]).toBe(seen[0]);
    for (const c of s.piles.stock as CardId[]) expect(s.faceUp[c]).toBe(0);
    expect(validateState(s)).toBe(true);
    // the second pass shows the same order
    const again: CardId[] = [(s.piles.open as CardId[])[0] as CardId];
    while ((s.piles.stock as CardId[]).length) {
      applyMove(g, s, { t: 'draw' }, o);
      again.push((s.piles.open as CardId[])[0] as CardId);
    }
    expect(again).toEqual(seen);
    applyMove(g, s, { t: 'recycle' }, o);
    expect(s.counters.pass).toBe(3);
    while ((s.piles.stock as CardId[]).length) applyMove(g, s, { t: 'draw' }, o);
    // the third pass was the last one with 3 passes
    expect(canRecycle(s, o)).toBe(false);
    expect(isLegal(s, { t: 'recycle' }, o)).toBe(false);
    expect(canRecycle(s, P(0))).toBe(true);
    expect(canRecycle(s, P(1))).toBe(false);
  });

  it('passes: 1 → no recycle; unlimited → always; a recycle with only the open card left', () => {
    const s = pb({ p27: ['6S'], open: ['AH'] });
    expect(canRecycle(s, P(1))).toBe(false);
    expect(canRecycle(s, P(3))).toBe(true);
    applyMove(g, s, { t: 'recycle' }, P(0));
    expect(names(s, 'open')).toEqual(['AH']);
    expect(s.counters.pass).toBe(2);
    const e = pb({ p27: ['6S'] });
    expect(canRecycle(e, P(0))).toBe(false);
  });

  it('scoring: (8 − r)·5 per pyramid card, 5 per talon card; clear +500 + 100 per unused pass (finite); the stock turns face up', () => {
    const cases: [PyramidOptions, number, number][] = [
      [P(3), 1, 35 + 5 + 500 + 200],
      [P(3), 3, 35 + 5 + 500],
      [P(1), 1, 35 + 5 + 500],
      [P(0), 4, 35 + 5 + 500],
    ];
    for (const [o, pass, pts] of cases) {
      const s = pb({ p0: ['QH'], open: ['AH'], stock: ['2C', '3C'] }, 'out', pass);
      expect(validateState(s)).toBe(true);
      const { effects } = applyMove(g, s, mv('p0', 0, 'open'), o);
      expect(isWon(s)).toBe(true);
      expect(score(s)).toBe(pts);
      expect(effects.filter((e) => e.t === 'flip' && e.up)).toHaveLength(2);
      for (const c of s.piles.stock as CardId[]) expect(s.faceUp[c]).toBe(1);
      expect(validateState(s)).toBe(true);
      expect(isOver(s, o)).toBe(false);
    }
    // a King from the base row: 5; from the apex: 35 (+ the clear bonus)
    const k = pb({ p21: ['KS'], p22: ['9C'] });
    applyMove(g, k, mv('p21', 0, 'out'), P());
    expect(score(k)).toBe(5);
    expect(isWon(k)).toBe(false);
  });
});

describe('Pyramide end (§5.1 isOver, exact)', () => {
  it('a pair that appears only after two draws is NOT over', () => {
    const s = pb({ p27: ['6S'], open: ['AH'], waste: ['3C'], stock: ['7D', '2S'] }, 'out');
    expect(legalMoves(s, P(1)).filter((m) => m.t === 'move')).toEqual([]);
    expect(isOver(s, P(1))).toBe(false);
    applyMove(g, s, { t: 'draw' }, P(1));
    expect(isOver(s, P(1))).toBe(false);
    applyMove(g, s, { t: 'draw' }, P(1));
    expect(legalMoves(s, P(1))).toContainEqual(mv('p27', 0, 'open'));
  });

  it('unlimited passes, nothing can ever pair: over (one full cycle is the proof)', () => {
    const s = pb({ p27: ['6S'], open: ['AH'], waste: ['3C', '5D'], stock: ['2S', '9C'] }, 'out');
    for (const o of [P(0), P(3), P(1)]) expect(isOver(s, o)).toBe(true);
    expect(pyramid.hintPlan?.(s, P(0))).toBeNull();
  });

  it('a partner deep in the waste: reachable only through a recycle (passes matter)', () => {
    // waste bottom 7C pairs with 6S only after a recycle
    const s = pb({ p27: ['6S'], open: ['AH'], waste: ['7C', '3C', '5D'] }, 'out');
    expect(isOver(s, P(1))).toBe(true);
    expect(isOver(s, P(3))).toBe(false);
    expect(isOver(s, P(0))).toBe(false);
    expect(isOver(pb({ p27: ['6S'], open: ['AH'], waste: ['7C', '3C', '5D'] }, 'out', 3), P(3))).toBe(true);
    // two talon cards that become neighbours only in the next pass (8C … 5D with 3C between now)
    const t = pb({ p27: ['6S'], open: ['3C'], waste: ['8C', '5D'] }, 'out');
    expect(legalMoves(t, P(3)).filter((m) => m.t === 'move')).toEqual([]);
    expect(isOver(t, P(3))).toBe(false);
    expect(isOver(t, P(1))).toBe(true);
    // a King anywhere reachable in the talon → not over
    expect(isOver(pb({ p27: ['6S'], open: ['AH'], stock: ['KC', '2S'] }, 'out'), P(1))).toBe(false);
    // won → never over
    expect(isOver(pb({ open: ['AH'] }), P(1))).toBe(false);
  });

  it('isOver agrees with a brute-force simulation of draws / recycles on random talons', () => {
    // brute force: play only draw / recycle (the only non-removal moves) and look for any removal
    const brute = (s0: GameState, o: PyramidOptions): boolean => {
      const s = cloneState(s0);
      for (let k = 0; k < 200; k++) {
        const ms = legalMoves(s, o);
        if (ms.some((m) => m.t === 'move')) return false;
        const next = ms.find((m) => m.t === 'draw' || m.t === 'recycle');
        if (!next) return true;
        applyMove(g, s, next, o);
      }
      return true;
    };
    let overs = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const s = deal(seed);
      // keep only the top rows of the pyramid (1, 3 or 6 cards; the rows below are cleared, as in play) and a few
      // stock cards, so that many boards are near an end
      const keep = [1, 3, 6][seed % 3] as number;
      for (let p = keep; p < N_POS; p++) (s.piles.out as CardId[]).push(...(s.piles[`p${p}`] as CardId[]).splice(0));
      const st = s.piles.stock as CardId[];
      const gone = st.splice(0, st.length - (seed % 9));
      (s.piles.out as CardId[]).push(...gone);
      for (const c of gone) s.faceUp[c] = 1;
      expect(validateState(s)).toBe(true);
      for (const o of [P(1), P(3), P(0)]) {
        const over = isOver(s, o);
        expect(over, `seed ${seed} ${variantKey(o)}`).toBe(brute(s, o));
        if (over) overs++;
      }
    }
    expect(overs).toBeGreaterThan(0);
  });
});

describe('Pyramide tap and refusals (§7)', () => {
  it("tap: King → out; one partner → the pair; two or more → 'select'; none → null; the stock → draw / recycle / null", () => {
    const s = pb({ p27: ['KD'], p26: ['6S'], p25: ['6H'], p24: ['9C'], open: ['7H'], waste: ['4C'] }, 'stock');
    expect(tapAction(s, 'p27', 0, P())).toEqual(mv('p27', 0, 'out'));
    expect(pyramid.tapAction!(s, 'p26', 0, P())).toEqual(mv('p26', 0, 'open'));
    expect(tapAction(s, 'open', 0, P())).toBe('select'); // 6S and 6H
    expect(partners(s, 'open')).toEqual(['p25', 'p26']);
    expect(tapAction(s, 'p24', 0, P())).toEqual(mv('p24', 0, 'waste'));
    expect(tapAction(s, 'waste', 0, P())).toEqual(mv('waste', 0, 'p24'));
    expect(tapAction(s, 'stock', 0, P())).toEqual({ t: 'draw' });
    const t = pb({ p27: ['2D'], p20: ['9C'], open: ['3H'] });
    expect(tapAction(t, 'p27', 0, P())).toBeNull();
    expect(tapAction(t, 'p20', 0, P())).toBeNull(); // covered by p27
    expect(tapAction(t, 'stock', -1, P(3))).toEqual({ t: 'recycle' });
    expect(tapAction(t, 'stock', -1, P(1))).toBeNull();
    expect(tapAction(t, 'out', 0, P())).toBeNull();
  });

  it("whyNot: covered (tap and drop), noPair (tap only), drops on non-partners and the stock → null", () => {
    const s = pb({ p27: ['2D'], p20: ['9C'], p26: ['5H'], open: ['3H'] });
    expect(whyNot(s, 'p20', 0, null)).toEqual({ code: 'covered' });
    expect(pyramid.whyNot!(s, 'p20', 0, 'p27', P())).toEqual({ code: 'covered' });
    expect(whyNot(s, 'p27', 0, null)).toEqual({ code: 'noPair' });
    expect(whyNot(s, 'open', 0, null)).toEqual({ code: 'noPair' });
    expect(whyNot(s, 'p27', 0, 'p26')).toBeNull();
    expect(whyNot(s, 'stock', -1, null)).toBeNull();
    const k = pb({ p27: ['KD'], p26: ['6S'], open: ['7H'] });
    expect(whyNot(k, 'p27', 0, null)).toBeNull(); // a King plays
    expect(whyNot(k, 'p26', 0, null)).toBeNull(); // has a partner
  });

  it('hintScore is 0 for every move', () => {
    const s = deal(2);
    for (const m of legalMoves(s, P())) expect(hintScore(s, m, P())).toBe(0);
  });
});

describe('Pyramide validateState', () => {
  it('rejects broken boards', () => {
    expect(validateState(deal(5))).toBe(true);
    const bad: ((s: GameState) => void)[] = [
      (s) => void (s.faceUp[(s.piles.p0 as CardId[])[0] as CardId] = 0),
      (s) => void (s.piles.open as CardId[]).push((s.piles.stock as CardId[]).pop() as CardId),
      (s) => void (s.faceUp[(s.piles.stock as CardId[])[0] as CardId] = 1),
      (s) => void (s.piles.out as CardId[]).push(...(s.piles.p3 as CardId[]).splice(0)), // covered place empty
      (s) => void (s.counters.pass = 0),
      (s) => void (s.counters.score = -5),
      (s) => void delete s.piles.out,
    ];
    for (const f of bad) {
      const s = deal(5);
      f(s);
      expect(validateState(s)).toBe(false);
    }
  });
});

describe('Pyramide options, meta, shelf', () => {
  it('normalizeOptions, keys, labels, option spec', () => {
    expect(normalizeOptions(undefined)).toEqual({ passes: 3 });
    expect(normalizeOptions({ passes: 1 })).toEqual({ passes: 1 });
    expect(normalizeOptions({ passes: '0' })).toEqual({ passes: 0 });
    expect(normalizeOptions({ passes: 2 })).toEqual(DEFAULT_OPTIONS);
    expect([P(1), P(3), P(0)].map(variantKey)).toEqual(['p1', 'p3', 'pu']);
    expect([P(1), P(3), P(0)].map(variantLabel)).toEqual(['1 Durchgang', '3 Durchgänge', 'Unbegrenzt']);
    expect(OPTIONS).toEqual([
      {
        key: 'passes',
        label: 'Durchgänge durch den Stapel',
        choices: [
          { value: 1, label: '1' },
          { value: 3, label: '3' },
          { value: 0, label: 'Unbegrenzt' },
        ],
        note: 'Nach dem letzten Durchgang lässt sich der Stapel nicht mehr umdrehen.',
      },
    ]);
  });

  it('module surface', () => {
    expect(pyramid.id).toBe('pyramid');
    expect([pyramid.rulesVersion, pyramid.dealVersion, pyramid.nCards]).toEqual([1, 1, 52]);
    expect(pyramid.meta).toEqual({
      title: 'Pyramide',
      description: 'Nimm Paare weg, die zusammen 13 ergeben, bis die Pyramide abgetragen ist.',
      decks: 1,
      category: 'pair',
      difficulty: 2,
      minutes: 4,
    });
    expect(pyramid.ownTap).toBe(true);
    expect(pyramid.result).toBe('points');
    const m = pyramid as unknown as Record<string, unknown>;
    for (const k of ['solve', 'autoMove', 'autoCompleteStep', 'canAutoComplete', 'knownUnsolvable', 'followUp', 'faces', 'isStuck', 'holes']) expect(m[k], k).toBeUndefined();
  });

  it('shelf agrees with the module', () => {
    expect(pyramidShelf.description).toBe(pyramid.meta.description);
    expect(pyramidShelf.progressUnit).toBe('cleared');
    expect(pyramidShelf.tableauCards).toBe(28);
    expect(pyramidShelf.result).toBe('points');
    expect(pyramidShelf.variantLabel({ passes: 0 })).toBe('Unbegrenzt');
    expect(pyramidShelf.numbered?.isDefaultVariant({})).toBe(true);
    expect(pyramidShelf.numbered?.isDefaultVariant({ passes: 1 })).toBe(false);
    expect(pyramidShelf.art.length).toBeLessThanOrEqual(6);
    for (const or of ['portrait', 'landscape'] as const) expect(pyramidShelf.layout({ passes: '1' }, or)).toEqual(pyramid.layout(P(1), or));
  });
});
