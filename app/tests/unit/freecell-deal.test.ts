import { describe, expect, it } from 'vitest';
import { freecell } from '../../src/games/freecell';
import { UNSOLVABLE_4, deal, msDeal, randomDeal } from '../../src/games/freecell/deal';
import { TABLEAU, pileIds } from '../../src/games/freecell/rules';
import { cardsConserved, testRng } from './helpers';
import { ms, msName, opts } from './freecell-helpers';

/** Deal #1, columns bottom (deepest) first (docs/analyse/freecell.md §3.2). */
const DEAL_1 = [
  'JD KD 2S 4C 3S 6D 6S',
  '2D KC KS 5C TD 8S 9C',
  '9H 9S 9D TS 4S 8D 2H',
  'JC 5S QD QH TH QS 6H',
  '5D AD JS 4H 8H 6C',
  '7H QC AS AC 2C 3D',
  '7C KH AH 4D JH 8C',
  '5H 3H 3C 7S 7D TC',
];

/** Rows as players print them (row 1 = deepest), §3.2. */
const ROWS: Record<number, string> = {
  617: '7D AD 5C 3S 5S 8C 2D AH / TD 7S QD AC 6D 8H AS KH / TH QC 3H 9D 6S 8D 3D TC / KD 5H 9S 3C 8S 7H 4D JS / 4C QS 9C 9H 7C 6H 2C 2S / 4S TS 2H 5D JC 6C JH QH / JD KS KC 4H',
  11982: 'AH AS 4H AC 2D 6S TS JS / 3D 3H QS QC 8S 7H AD KS / KD 6H 5S 4D 9H JH 9S 3C / JC 5D 5C 8C 9D TD KH 7C / 6C 2C TH QH 6D TC 4S 7S / JD 7D 8H 9C 2H QD 4C 5H / KC 8D 2S 3S',
  1000000: '2D 6H 6S TH JC 3C 4D TD / 9C 3D 7D 7C QC AC 2S 4C / KD 5H 5D QH JH 6C 9H KS / JD 7S QD 8D 2H AD 5C 8C / 3H 4S 3S KC KH 9D 7H 8S / TC AS 6D 8H 2C QS 5S JS / TS AH 9S 4H',
};

describe('FreeCell deals (classic game numbers)', () => {
  it('deal #1 matches the golden columns', () => {
    const cols = msDeal(1).map((col) => col.map(msName).join(' '));
    expect(cols).toEqual(DEAL_1);
    const s = deal(1, opts());
    TABLEAU.forEach((t, i) => expect(s.piles[t]).toEqual((DEAL_1[i] as string).split(' ').map(ms)));
  });

  for (const [n, text] of Object.entries(ROWS)) {
    it(`deal #${n} matches the printed rows`, () => {
      const cols = msDeal(Number(n));
      const rows = text.split(' / ').map((r) => r.split(' '));
      rows.forEach((row, r) => row.forEach((card, col) => expect(msName(cols[col]?.[r] as number), `row ${r + 1} col ${col + 1}`).toBe(card)));
      expect(cols.reduce((a, col) => a + col.length, 0)).toBe(52);
    });
  }

  it('is deterministic and total: 52 unique cards, columns 7,7,7,7,6,6,6,6, all face up', () => {
    const rnd = testRng(7);
    const seeds = [0, 1, 2, 1_000_000, 0x7fffffff, ...Array.from({ length: 40 }, () => rnd.int(0x7fffffff))];
    for (const seed of seeds) {
      for (const cells of [4, 3, 2] as const) {
        const a = deal(seed, opts(cells));
        const b = deal(seed, opts(cells));
        expect(a).toEqual(b);
        expect(cardsConserved(a)).toBe(true);
        expect(TABLEAU.map((t) => a.piles[t]?.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
        expect(Array.from(a.faceUp).every((x) => x === 1)).toBe(true);
        expect(Object.keys(a.piles).sort()).toEqual(pileIds(opts(cells)).sort());
        expect(a.counters).toEqual({});
        expect(freecell.validateState?.(a, opts(cells))).toBe(true);
      }
    }
    // the deal does not depend on the number of cells
    expect(deal(617, opts(2)).piles.t3).toEqual(deal(617, opts(4)).piles.t3);
  });

  it('pile ids for 4 / 3 / 2 cells', () => {
    expect(pileIds(opts(4))).toEqual(['c0', 'c1', 'c2', 'c3', 'f0', 'f1', 'f2', 'f3', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7']);
    expect(pileIds(opts(3))).toEqual(['c0', 'c1', 'c2', 'f0', 'f1', 'f2', 'f3', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7']);
    expect(pileIds(opts(2)).filter((p) => p.startsWith('c'))).toEqual(['c0', 'c1']);
  });

  it('randomSeed stays in 1…1 000 000 and never picks an unsolvable deal with 4 cells', () => {
    expect(freecell.dealRange).toEqual({ min: 1, max: 1_000_000 });
    const at = (n: number): number => (n - 1 + 0.5) / 1e6; // random() value that draws n
    expect(randomDeal(opts(), () => 0)).toBe(1);
    expect(randomDeal(opts(), () => 0.9999999999)).toBe(1_000_000);
    expect(randomDeal(opts(), () => 1)).toBe(1_000_000); // broken sources: clamped
    expect(randomDeal(opts(), () => -0.5)).toBe(1);
    expect(randomDeal(opts(), () => Number.NaN)).toBe(1);
    for (const bad of UNSOLVABLE_4) {
      const seq = [at(bad), at(bad), at(4242)];
      let i = 0;
      expect(randomDeal(opts(4), () => seq[i++] as number)).toBe(4242);
      expect(randomDeal(opts(3), () => at(bad))).toBe(bad);
      expect(randomDeal(opts(2), () => at(bad))).toBe(bad);
    }
    // a source that always hits the list still terminates outside it
    const stuck = randomDeal(opts(4), () => at(11982));
    expect(UNSOLVABLE_4).not.toContain(stuck);
    expect(stuck).toBeGreaterThanOrEqual(1);
    const rnd = testRng(3);
    for (let i = 0; i < 2000; i++) {
      const n = freecell.randomSeed!(opts(), rnd.next);
      expect(Number.isInteger(n) && n >= 1 && n <= 1_000_000).toBe(true);
    }
  });
});
