/**
 * TriPeaks rules (docs/analyse/schnelle-spiele.md §3, §6, §7): golden deals, coverage, ±1 with
 * and without Rundlauf, flips in the freeing move, chain points and peak bonuses, the winning move,
 * draw, the exact end, tap / whyNot, options and the module surface.
 */

import { describe, expect, it } from 'vitest';
import type { CardId } from '../../src/engine/card';
import { applyMove, revertEffects, type Move } from '../../src/engine/moves';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import { tripeaks } from '../../src/games/tripeaks';
import { hintScore, tapAction, whyNot } from '../../src/games/tripeaks/analysis';
import { DEFAULT_OPTIONS, OPTIONS, normalizeOptions, variantKey, variantLabel } from '../../src/games/tripeaks/options';
import {
  COVERED_BY,
  COVERS,
  N_POS,
  POSITIONS,
  apply,
  canDrop,
  canPickUp,
  deal,
  isFree,
  isLegal,
  isOver,
  isWon,
  legalMoves,
  pileIds,
  randomDeal,
  score,
  validateState,
} from '../../src/games/tripeaks/rules';
import { tripeaksShelf } from '../../src/games/tripeaks/shelf';
import { asGame, golden, names } from './tripeaks-golf-pyramid-helpers';

const WRAP = { wrap: true };
const NOWRAP = { wrap: false };
const g = asGame<typeof WRAP>(tripeaks);

/** Row-by-row names of the 28 positions ('--' = empty). */
const rows = (s: GameState): string => {
  const n = (i: number) => names(s, `p${i}`)[0] ?? '--';
  const row = (a: number, b: number) => Array.from({ length: b - a }, (_, k) => n(a + k)).join(' ');
  return [row(0, 3), row(3, 9), row(9, 18), row(18, 28)].join(' / ');
};

/**
 * Test board from deal #1: `set` puts given cards on positions / the waste top / the stock top
 * (swapping with wherever they are), the listed positions are emptied (their cards go under the
 * waste), `stock` keeps only that many stock cards (the rest go under the waste), then
 * every remaining position card is face up exactly when free.
 */
function board(o: { clear?: number[]; set?: Record<string, string>; stock?: number; waste?: string } = {}): GameState {
  const s = deal(1);
  const swapIn = (pile: string, idx: number, name: string): void => {
    const c = golden(name);
    const dst = s.piles[pile] as CardId[];
    for (const p of Object.values(s.piles)) {
      const k = p.indexOf(c);
      if (k < 0) continue;
      p[k] = dst[idx] as CardId;
      dst[idx] = c;
      return;
    }
  };
  for (const [pile, name] of Object.entries(o.set ?? {})) {
    const p = s.piles[pile] as CardId[];
    swapIn(pile, pile === 'waste' || pile === 'stock' ? p.length - 1 : 0, name);
  }
  for (const i of o.clear ?? []) {
    const p = s.piles[`p${i}`] as CardId[];
    (s.piles.waste as CardId[]).unshift(...p.splice(0));
  }
  if (o.stock !== undefined) {
    const st = s.piles.stock as CardId[];
    (s.piles.waste as CardId[]).unshift(...st.splice(0, st.length - o.stock));
  }
  for (const c of s.piles.waste as CardId[]) s.faceUp[c] = 1;
  for (const c of s.piles.stock as CardId[]) s.faceUp[c] = 0;
  for (let i = 0; i < N_POS; i++) {
    const c = (s.piles[`p${i}`] as CardId[])[0];
    if (c !== undefined) s.faceUp[c] = isFree(s, i) ? 1 : 0;
  }
  return s;
}

const play = (i: number): Move => ({ t: 'move', from: `p${i}`, index: 0, to: 'waste' });
const ALL_BUT = (keep: number[]): number[] => Array.from({ length: N_POS }, (_, i) => i).filter((i) => !keep.includes(i));

describe('TriPeaks deal (§6 golden data)', () => {
  it('#1: rows, waste, stock, faces; the same for both options; valid', () => {
    for (const o of [WRAP, NOWRAP]) {
      const s = tripeaks.deal(1, o);
      expect(rows(s)).toBe('QH 6C JH / JS 5C 6D QC 3C 7S / 4D TD TH 2C 9D QS 4S JC 8D / 9S 2H 5S 2D 7C KD 5D 8S 9H 4H');
      expect(names(s, 'waste')).toEqual(['KS']);
      const st = names(s, 'stock');
      expect(st).toHaveLength(23);
      expect(st[22]).toBe('7D');
      expect(st[0]).toBe('2S');
      for (let i = 0; i < N_POS; i++) expect(s.faceUp[(s.piles[`p${i}`] as CardId[])[0] as CardId]).toBe(i >= 18 ? 1 : 0);
      expect(s.faceUp[golden('KS')]).toBe(1);
      for (const c of s.piles.stock as CardId[]) expect(s.faceUp[c]).toBe(0);
      expect(Object.keys(s.piles)).toEqual(pileIds());
      expect(validateState(s)).toBe(true);
      expect(tripeaks.chain!(s, o)).toBe(0);
      expect(score(s)).toBe(0);
      expect(s.moves).toBe(0);
    }
  });

  it('#617', () => {
    const s = deal(617);
    expect(rows(s)).toBe('4S QS 4D / KC 9C JC 7C 3S AC / 6H 3C 8H 6S 5S KH 4C TC QD / 7H 5D JS KD QH 9D 4H 6D 5H TD');
    expect(names(s, 'waste')).toEqual(['5C']);
    const st = names(s, 'stock');
    expect([st[22], st[0]]).toEqual(['2S', 'TH']);
  });

  it('deterministic, every deal a permutation; numbers 1…1 000 000, uniform random seed', () => {
    expect(deal(4711)).toEqual(deal(4711));
    expect(tripeaks.dealRange).toEqual({ min: 1, max: 1_000_000 });
    expect(randomDeal(WRAP, () => 0)).toBe(1);
    expect(randomDeal(WRAP, () => 0.999999999)).toBe(1_000_000);
    expect(randomDeal(WRAP, () => NaN)).toBe(1);
    expect(tripeaks.randomSeed?.(WRAP, () => 0.5)).toBe(500_001);
  });
});

describe('TriPeaks coverage (§2.1)', () => {
  it('COVERED_BY / COVERS as specified', () => {
    expect(COVERED_BY[0]).toEqual([3, 4]);
    expect(COVERED_BY[2]).toEqual([7, 8]);
    expect(COVERED_BY[3]).toEqual([9, 10]);
    expect(COVERED_BY[4]).toEqual([10, 11]);
    expect(COVERED_BY[5]).toEqual([12, 13]);
    expect(COVERED_BY[8]).toEqual([16, 17]);
    expect(COVERED_BY[9]).toEqual([18, 19]);
    expect(COVERED_BY[17]).toEqual([26, 27]);
    for (let i = 18; i < 28; i++) expect(COVERED_BY[i]).toEqual([]);
    for (let i = 0; i < 18; i++) expect(COVERED_BY[i]).toHaveLength(2);
    for (let i = 0; i < 3; i++) expect(COVERS[i]).toEqual([]);
    expect(COVERS[19]).toEqual([9, 10]);
    expect(COVERS[18]).toEqual([9]);
    expect(COVERS[10]).toEqual([3, 4]);
    expect(COVERS[4]).toEqual([0]);
    for (let i = 0; i < N_POS; i++) for (const j of COVERED_BY[i] as number[]) expect(COVERS[j]).toContain(i);
  });

  it('only free face-up cards can be picked up; only the waste takes them', () => {
    const s = deal(1);
    for (let i = 0; i < N_POS; i++) expect(canPickUp(s, `p${i}`, 0)).toBe(i >= 18);
    expect(canPickUp(s, 'p18', 1)).toBe(false);
    expect(canPickUp(s, 'stock', 22)).toBe(false);
    expect(canPickUp(s, 'waste', 0)).toBe(false);
    // waste KS: QH? no (p0 covered); 2H (p19) plays only with wrap? |2−13| = 11: no.
    const t = board({ set: { waste: 'KS', p18: 'QD', p19: 'AH' } });
    expect(canDrop(t, 'p18', 0, 'waste', NOWRAP)).toBe(true);
    expect(canDrop(t, 'p19', 0, 'waste', NOWRAP)).toBe(false);
    expect(canDrop(t, 'p19', 0, 'waste', WRAP)).toBe(true);
    expect(canDrop(t, 'p18', 0, 'p19', WRAP)).toBe(false);
    expect(canDrop(t, 'p18', 0, 'stock', WRAP)).toBe(false);
  });
});

describe('TriPeaks plays (§3.1)', () => {
  it('±1 any suit; with Rundlauf A↔K, without only neighbours', () => {
    const cases: [string, string, boolean, boolean][] = [
      // waste, card, legal with wrap, legal without
      ['5C', '4H', true, true],
      ['5C', '6S', true, true],
      ['5C', '5H', false, false],
      ['5C', '7D', false, false],
      ['KS', 'AH', true, false],
      ['AS', 'KH', true, false],
      ['KS', 'QD', true, true],
      ['AS', '2D', true, true],
      ['QS', 'AH', false, false],
    ];
    for (const [w, c, withWrap, without] of cases) {
      const s = board({ set: { waste: w, p20: c } });
      expect(isLegal(s, play(20), WRAP), `${c} on ${w}`).toBe(withWrap);
      expect(isLegal(s, play(20), NOWRAP), `${c} on ${w}`).toBe(without);
    }
  });

  it('a face-down (covered) card never plays, even with the right rank', () => {
    const s = board({ set: { waste: '5C', p9: '4H' } });
    expect(s.faceUp[golden('4H')]).toBe(0);
    expect(isLegal(s, play(9), WRAP)).toBe(false);
    expect(legalMoves(s, WRAP).some((m) => m.t === 'move' && m.from === 'p9')).toBe(false);
  });

  it('a play frees and flips the covered card in the same move; two at once lower first; undo turns them back', () => {
    const s = board({ clear: [18, 20], set: { waste: '5C', p19: '6H' } });
    expect(s.faceUp[(s.piles.p9 as CardId[])[0] as CardId]).toBe(0);
    const c9 = (s.piles.p9 as CardId[])[0] as CardId;
    const c10 = (s.piles.p10 as CardId[])[0] as CardId;
    const before = cloneState(s);
    const { effects } = applyMove(g, s, play(19), WRAP);
    expect(effects.map((e) => e.t)).toEqual(['move', 'flip', 'flip', 'counter', 'counter', 'moves']);
    expect(effects[1]).toEqual({ t: 'flip', card: c9, up: true });
    expect(effects[2]).toEqual({ t: 'flip', card: c10, up: true });
    expect(validateState(s)).toBe(true);
    expect(tripeaks.chain!(s, WRAP)).toBe(1);
    // undo (generic revert) turns both back face down
    revertEffects(s, effects);
    expect(statesEqual(s, before)).toBe(true);
    // a play that frees nothing flips nothing
    const t = board({ set: { waste: '5C', p22: '6H' } });
    expect(apply(t, play(22)).filter((e) => e.t === 'flip')).toEqual([]);
    expect(t.faceUp[(t.piles.p13 as CardId[])[0] as CardId]).toBe(0);
  });

  it('chain points 10·k, a draw ends the chain (score kept), no penalties', () => {
    const s = board({ set: { waste: '5C', p18: '6H', p19: '7S', p20: '8D', p21: '9C', stock: 'TC' } });
    const seq: [Move, number, number][] = [
      [play(18), 1, 10],
      [play(19), 2, 30],
      [play(20), 3, 60],
      [{ t: 'draw' }, 0, 60],
      [play(21), 1, 70],
    ];
    for (const [m, chain, sc] of seq) {
      expect(isLegal(s, m, WRAP), JSON.stringify(m)).toBe(true);
      applyMove(g, s, m, WRAP);
      expect(tripeaks.chain!(s, WRAP)).toBe(chain);
      expect(score(s)).toBe(sc);
      expect(validateState(s)).toBe(true);
    }
    expect(s.moves).toBe(5);
    expect(names(s, 'waste').slice(-2)).toEqual(['TC', '9C']);
  });

  it('peak tops: +150, the last one +300 + 50 per stock card; the stock turns face up; won', () => {
    // two peaks cleared already, one peak top left (p1, free), waste one apart
    const s = board({ clear: ALL_BUT([1]), set: { waste: '5C', p1: '6H' }, stock: 4 });
    s.counters.score = 1000;
    expect(validateState(s)).toBe(true);
    expect(isFree(s, 1)).toBe(true);
    const { effects } = applyMove(g, s, play(1), WRAP);
    expect(isWon(s)).toBe(true);
    expect(score(s)).toBe(1000 + 10 + 300 + 4 * 50);
    expect(effects.filter((e) => e.t === 'flip')).toHaveLength(4);
    for (const c of s.piles.stock as CardId[]) expect(s.faceUp[c]).toBe(1);
    expect(validateState(s)).toBe(true);
    expect(isOver(s, WRAP)).toBe(false);
    // a peak top that is not the last: +150
    const t = board({ clear: ALL_BUT([0, 1, 2]), set: { waste: '5C', p0: '6H', p1: '9S', p2: '9D' } });
    applyMove(g, t, play(0), WRAP);
    expect(score(t)).toBe(10 + 150);
    expect(isWon(t)).toBe(false);
    for (const c of t.piles.stock as CardId[]) expect(t.faceUp[c]).toBe(0);
  });

  it('the last card while the stock still has cards wins; with an empty stock no bonus', () => {
    const s = board({ clear: ALL_BUT([2]), set: { waste: 'KS', p2: 'AH' }, stock: 0 });
    applyMove(g, s, play(2), WRAP);
    expect(isWon(s)).toBe(true);
    expect(score(s)).toBe(310);
  });

  it('draw: the stock top face up onto the waste; illegal when empty; no recycle ever', () => {
    const s = deal(1);
    const top = (s.piles.stock as CardId[]).at(-1) as CardId;
    applyMove(g, s, { t: 'draw' }, WRAP);
    expect((s.piles.waste as CardId[]).at(-1)).toBe(top);
    expect(s.faceUp[top]).toBe(1);
    expect(s.piles.stock).toHaveLength(22);
    const e = board({ stock: 0 });
    expect(isLegal(e, { t: 'draw' }, WRAP)).toBe(false);
    expect(isLegal(e, { t: 'recycle' }, WRAP)).toBe(false);
    expect(isLegal(deal(1), { t: 'recycle' }, WRAP)).toBe(false);
    expect(isLegal(deal(1), { t: 'dealRow' }, WRAP)).toBe(false);
    expect(legalMoves(e, WRAP).some((m) => m.t !== 'move')).toBe(false);
    expect(legalMoves(deal(1), WRAP).at(-1)).toEqual({ t: 'draw' });
  });

  it('legalMoves: plays in position order, then the draw; nothing once won', () => {
    const s = board({ set: { waste: '5C', p27: '4H', p18: '6D', p22: '4S' } });
    const plays = legalMoves(s, NOWRAP).filter((m) => m.t === 'move') as Extract<Move, { t: 'move' }>[];
    const idx = plays.map((m) => Number(m.from.slice(1)));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(idx).toEqual(expect.arrayContaining([18, 22, 27]));
    s.won = true;
    expect(legalMoves(s, WRAP)).toEqual([]);
    expect(isLegal(s, { t: 'draw' }, WRAP)).toBe(false);
  });
});

describe('TriPeaks end (§3.1 isOver)', () => {
  it('over only with an empty stock and no play; never when won', () => {
    // make every free card a non-neighbour of 5: put 9s/10s/… on the base row
    const fill = ['9S', '9H', '9D', '9C', 'TS', 'TH', 'TD', 'TC', 'JS', 'JH'];
    const s = board({ stock: 0, set: Object.fromEntries([['waste', '5C'], ...fill.map((n, k) => [`p${18 + k}`, n])]) });
    expect(legalMoves(s, WRAP)).toEqual([]);
    expect(isOver(s, WRAP)).toBe(true);
    expect(tripeaks.isOver!(s, NOWRAP)).toBe(true);
    // one card that plays → not over
    const t = board({ stock: 0, set: Object.fromEntries([['waste', '5C'], ...fill.map((n, k) => [`p${18 + k}`, n]), ['p27', '4D']]) });
    expect(isOver(t, WRAP)).toBe(false);
    // a stock card left → not over
    const u = board({ stock: 1, set: Object.fromEntries([['waste', '5C'], ...fill.map((n, k) => [`p${18 + k}`, n])]) });
    expect(isOver(u, WRAP)).toBe(false);
    // wrap matters: K on the waste, an Ace free
    const v = board({ stock: 0, set: Object.fromEntries([['waste', 'KC'], ...fill.map((n, k) => [`p${18 + k}`, n]), ['p27', 'AD']]) });
    expect(isOver(v, WRAP)).toBe(false);
    expect(isOver(v, NOWRAP)).toBe(true);
  });
});

describe('TriPeaks tap and refusals (§7)', () => {
  it('tap: a playable card → its move; a non-playable → null; the stock → draw / null', () => {
    const s = board({ set: { waste: '5C', p20: '6H', p21: '9S' } });
    expect(tapAction(s, 'p20', 0, WRAP)).toEqual(play(20));
    expect(tripeaks.tapAction!(s, 'p21', 0, WRAP)).toBeNull();
    expect(tapAction(s, 'p9', 0, WRAP)).toBeNull();
    expect(tapAction(s, 'waste', 0, WRAP)).toBeNull();
    expect(tapAction(s, 'stock', 22, WRAP)).toEqual({ t: 'draw' });
    const e = board({ stock: 0 });
    expect(tapAction(e, 'stock', -1, WRAP)).toBeNull();
  });

  it('whyNot: only the empty stock (stockEmpty); a rank mismatch and covered cards → null', () => {
    const e = board({ stock: 0, set: { waste: '5C', p21: '9S' } });
    expect(whyNot(e, 'stock', -1, null)).toEqual({ code: 'stockEmpty' });
    expect(tripeaks.whyNot!(e, 'p21', 0, null, WRAP)).toBeNull();
    expect(whyNot(e, 'p21', 0, 'waste')).toBeNull();
    expect(whyNot(e, 'p9', 0, null)).toBeNull();
    expect(whyNot(deal(1), 'stock', 22, null)).toBeNull();
  });

  it('hintScore is 0 for every move', () => {
    const s = deal(3);
    for (const m of legalMoves(s, WRAP)) expect(hintScore(s, m, WRAP)).toBe(0);
    for (const m of legalMoves(s, WRAP)) expect(tripeaks.hintScore?.(s, m, WRAP)).toBe(0);
  });
});

describe('TriPeaks validateState', () => {
  it('rejects broken boards', () => {
    expect(validateState(deal(5))).toBe(true);
    const bad: ((s: GameState) => void)[] = [
      (s) => void (s.faceUp[(s.piles.p0 as CardId[])[0] as CardId] = 1), // a covered card face up
      (s) => void (s.faceUp[(s.piles.p20 as CardId[])[0] as CardId] = 0), // a free card face down
      (s) => void (s.piles.p27 as CardId[]).push((s.piles.stock as CardId[]).pop() as CardId), // two cards on a place
      (s) => void (s.piles.waste as CardId[]).splice(0), // empty waste
      (s) => void (s.faceUp[(s.piles.stock as CardId[])[0] as CardId] = 1), // stock face up before the win
      (s) => void (s.counters.chain = -1),
      (s) => {
        // a covered place empty while its cover is still there
        (s.piles.waste as CardId[]).unshift(...(s.piles.p9 as CardId[]).splice(0));
      },
      (s) => void delete s.piles.waste,
    ];
    for (const f of bad) {
      const s = deal(5);
      f(s);
      expect(validateState(s)).toBe(false);
    }
  });
});

describe('TriPeaks options, meta, shelf', () => {
  it('normalizeOptions accepts booleans and "true"/"false"; keys and labels', () => {
    expect(normalizeOptions(undefined)).toEqual({ wrap: true });
    expect(normalizeOptions({ wrap: false })).toEqual({ wrap: false });
    expect(normalizeOptions({ wrap: 'false' })).toEqual({ wrap: false });
    expect(normalizeOptions({ wrap: 'true' })).toEqual({ wrap: true });
    expect(normalizeOptions({ wrap: 3 })).toEqual({ wrap: true });
    expect(normalizeOptions('x')).toEqual(DEFAULT_OPTIONS);
    expect(variantKey(WRAP)).toBe('wrap');
    expect(variantKey(NOWRAP)).toBe('nowrap');
    expect(variantLabel(WRAP)).toBe('Rundlauf');
    expect(variantLabel(NOWRAP)).toBe('Ohne Rundlauf');
    expect(OPTIONS).toEqual([
      {
        key: 'wrap',
        label: 'König und Ass',
        choices: [
          { value: true, label: 'Rundlauf (Ass auf König, König auf Ass)' },
          { value: false, label: 'Kein Rundlauf' },
        ],
        note: 'Mit Rundlauf passt ein Ass auf einen König und ein König auf ein Ass.',
      },
    ]);
  });

  it('module surface: meta, ownTap, result, no solve / autoMove / knownUnsolvable', () => {
    expect(tripeaks.id).toBe('tripeaks');
    expect(tripeaks.rulesVersion).toBe(1);
    expect(tripeaks.dealVersion).toBe(1);
    expect(tripeaks.meta).toEqual({
      title: 'TriPeaks',
      description: 'Räume drei Gipfel ab: Karten eins höher oder niedriger, in langen Ketten.',
      decks: 1,
      category: 'chain',
      difficulty: 1,
      minutes: 3,
    });
    expect(tripeaks.nCards).toBe(52);
    expect(tripeaks.ownTap).toBe(true);
    expect(tripeaks.result).toBe('points');
    expect(tripeaks.defaultOptions).toEqual({ wrap: true });
    const m = tripeaks as unknown as Record<string, unknown>;
    for (const k of ['solve', 'autoMove', 'autoCompleteStep', 'canAutoComplete', 'knownUnsolvable', 'followUp', 'faces', 'isStuck', 'holes']) expect(m[k], k).toBeUndefined();
    expect(tripeaks.score?.(deal(1), WRAP)).toBe(0);
  });

  it('shelf agrees with the module', () => {
    expect(tripeaksShelf.description).toBe(tripeaks.meta.description);
    expect(tripeaksShelf.nCards).toBe(52);
    expect(tripeaksShelf.progressUnit).toBe('cleared');
    expect(tripeaksShelf.tableauCards).toBe(28);
    expect(tripeaksShelf.result).toBe(tripeaks.result);
    expect(tripeaksShelf.variantLabel({ wrap: false })).toBe('Ohne Rundlauf');
    expect(tripeaksShelf.numbered?.isDefaultVariant({})).toBe(true);
    expect(tripeaksShelf.numbered?.isDefaultVariant({ wrap: false })).toBe(false);
    expect(tripeaksShelf.art.length).toBeLessThanOrEqual(6);
    expect(new Set(tripeaksShelf.art.map((c) => c.card)).size).toBe(tripeaksShelf.art.length);
    for (const o of ['portrait', 'landscape'] as const) expect(tripeaksShelf.layout({ wrap: 'false' }, o)).toEqual(tripeaks.layout(NOWRAP, o));
    expect(POSITIONS).toHaveLength(28);
  });
});
