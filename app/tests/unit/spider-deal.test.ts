/** Spider deals (§3), options and faces (§4), module meta and pile ids (§5). */

import { describe, expect, it } from 'vitest';
import { rankOf, suitFaces, suitOf } from '../../src/engine/card';
import { spider } from '../../src/games/spider';
import { DEAL_MAX, DEAL_MIN, deal, randomDeal } from '../../src/games/spider/deal';
import { DEFAULT_OPTIONS, OPTIONS, SUIT_SETS, faces, normalizeOptions, variantKey, variantLabel } from '../../src/games/spider/options';
import { FOUNDATIONS, STOCK, TABLEAU, pileIds, validateState } from '../../src/games/spider/rules';
import { spiderShelf } from '../../src/games/spider/shelf';
import { cardsConserved } from './helpers';
import { golden, goldenName, opts } from './spider-helpers';

/** §3.2 golden data: column tops t0…t9, t0 ids bottom→top, the next dealt row t0…t9, stock[0]. */
const GOLDEN: { seed: number; tops: string; t0: number[]; row: string; stock0: number }[] = [
  { seed: 1, tops: "8H QD AS' AC' 3C 6D TD' 2C' 8D' 6S'", t0: [72, 6, 93, 97, 1, 20], row: "AH' AS 2S' 9C' 6C' 2D 9S' 5H' 2C 4C'", stock0: 79 },
  { seed: 4711, tops: "TC' JH 6S' 9S' AH' AD' 7D' QH' 9S 6S", t0: [97, 77, 88, 28, 99, 100], row: "QD TH' 7S 4S' 5S KD 9C KS 8C' 2D'", stock0: 75 },
  { seed: 1000000, tops: "KC KC' 9C TC 7C' 4S 9H' 5D 6H 3S'", t0: [44, 71, 38, 94, 7, 51], row: "3D 8D' 5H 8H' 2S' 3H' 4D' QS' 4S' 4C", stock0: 93 },
];

describe('Spider deal (deal version 1)', () => {
  for (const g of GOLDEN) {
    it(`reproduces the golden data of deal ${g.seed}`, () => {
      const s = deal(g.seed, opts());
      expect(s.piles.t0).toEqual(g.t0);
      expect(TABLEAU.map((t) => goldenName((s.piles[t] as number[]).at(-1) as number)).join(' ')).toBe(g.tops);
      const stock = s.piles[STOCK] as number[];
      expect(stock[0]).toBe(g.stock0);
      // the next row: the LAST stock element goes to t0
      const row = TABLEAU.map((_, i) => stock[stock.length - 1 - i] as number);
      expect(row).toEqual(g.row.split(' ').map(golden));
      // dealRow really deals that row
      spider.apply(s, { t: 'dealRow' }, opts());
      expect(TABLEAU.map((t) => goldenName((s.piles[t] as number[]).at(-1) as number)).join(' ')).toBe(g.row);
    });
  }

  it('deals 6,6,6,6,5,5,5,5,5,5 + 50, only column tops face up, every id once', () => {
    for (const seed of [1, 2, 3, 617, 4711, 999_999, 1_000_000]) {
      const s = deal(seed, opts());
      expect(TABLEAU.map((t) => (s.piles[t] as number[]).length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
      expect((s.piles[STOCK] as number[]).length).toBe(50);
      for (const f of FOUNDATIONS) expect(s.piles[f]).toEqual([]);
      expect(cardsConserved(s, 104)).toBe(true);
      let up = 0;
      for (let c = 0; c < 104; c++) up += s.faceUp[c] as number;
      expect(up).toBe(10);
      for (const t of TABLEAU) {
        const p = s.piles[t] as number[];
        p.forEach((c, i) => expect(s.faceUp[c]).toBe(i === p.length - 1 ? 1 : 0));
      }
      expect(s.moves).toBe(0);
      expect(validateState(s, opts()) && validateState(s, opts(1)) && validateState(s, opts(2))).toBe(true);
    }
  });

  it('does not depend on the options', () => {
    for (const seed of [1, 77, 4711]) {
      const a = deal(seed, opts(1));
      for (const o of [opts(2), opts(4), opts(4, 'standard'), opts(1, 'standard')]) {
        const b = deal(seed, o);
        expect(b.piles).toEqual(a.piles);
        expect([...b.faceUp]).toEqual([...a.faceUp]);
      }
    }
  });

  it('has the right face-suit multiset per variant', () => {
    const s = deal(9, opts());
    for (const n of [1, 2, 4] as const) {
      const f = faces(opts(n));
      const count = new Map<string, number>();
      for (let c = 0; c < 104; c++) {
        const k = `${suitOf(f[c] as number)}:${rankOf(f[c] as number)}`;
        count.set(k, (count.get(k) ?? 0) + 1);
      }
      expect(count.size).toBe(13 * n);
      for (const v of count.values()) expect(v).toBe(8 / n);
      // the board of a deal has the same multiset (all 104 cards are on it)
      expect(Object.values(s.piles).flat().length).toBe(104);
    }
  });

  it('numbers deals 1 … 1 000 000; "Neues Spiel" draws uniformly in that range', () => {
    expect(spider.dealRange).toEqual({ min: 1, max: 1_000_000 });
    expect([DEAL_MIN, DEAL_MAX]).toEqual([1, 1_000_000]);
    expect(spider.randomSeed?.(opts(), () => 0)).toBe(1);
    expect(spider.randomSeed?.(opts(), () => 0.999_999_999)).toBe(1_000_000);
    expect(spider.randomSeed?.(opts(), () => 0.4711)).toBe(1 + Math.floor(0.4711 * 1e6));
    expect(randomDeal(opts(), () => NaN)).toBe(1);
    expect(spider.knownUnsolvable).toBeUndefined();
  });
});

describe('Spider faces', () => {
  it('1 suit = all ♠, 2 suits = ♠ ♥, 4 suits = id % 52; ranks never change', () => {
    const f1 = faces(opts(1));
    const f2 = faces(opts(2));
    const f4 = faces(opts(4));
    for (let c = 0; c < 104; c++) {
      expect(suitOf(f1[c] as number)).toBe(0);
      expect(suitOf(f2[c] as number)).toBe(Math.floor(c / 13) % 2);
      expect(f4[c]).toBe(c % 52);
      for (const f of [f1, f2, f4]) {
        expect(rankOf(f[c] as number)).toBe(rankOf(c));
        expect(f[c]).toBeLessThan(52);
      }
    }
    expect(f1.length).toBe(104);
    expect(f2.filter((x) => suitOf(x) === 1).length).toBe(52);
  });

  it('is the same instance on every call and equals suitFaces', () => {
    for (const n of [1, 2, 4] as const) {
      expect(faces(opts(n))).toBe(faces(opts(n, 'standard')));
      expect(faces(opts(n))).toBe(spider.faces?.(opts(n)));
      expect(spiderShelf.faces?.({ suits: n })).toBe(faces(opts(n)));
      expect([...faces(opts(n))]).toEqual([...suitFaces(104, SUIT_SETS[n])]);
    }
    expect(Object.isFrozen(faces(opts(2)))).toBe(true);
  });
});

describe('Spider options', () => {
  it('normalizes', () => {
    expect(normalizeOptions(undefined)).toEqual({ suits: 1, scoring: 'none' });
    expect(normalizeOptions(null)).toEqual(DEFAULT_OPTIONS);
    expect(normalizeOptions({ suits: 2, scoring: 'standard' })).toEqual({ suits: 2, scoring: 'standard' });
    expect(normalizeOptions({ suits: 4 })).toEqual({ suits: 4, scoring: 'none' });
    expect(normalizeOptions({ suits: '2' })).toEqual({ suits: 2, scoring: 'none' });
    expect(normalizeOptions({ suits: '4', scoring: 'standard' })).toEqual({ suits: 4, scoring: 'standard' });
    for (const bad of [3, 0, 8, '3', ' 2', '2.0', 2.5, true, null, [], {}]) expect(normalizeOptions({ suits: bad }).suits).toBe(1);
    for (const bad of ['Standard', 'vegas', 1, true]) expect(normalizeOptions({ scoring: bad }).scoring).toBe('none');
    expect(spider.normalizeOptions).toBe(normalizeOptions);
  });

  it('variant keys and labels', () => {
    expect([1, 2, 4].map((n) => variantKey(normalizeOptions({ suits: n, scoring: 'standard' })))).toEqual(['suits1', 'suits2', 'suits4']);
    expect(variantKey(opts(2, 'none'))).toBe(variantKey(opts(2, 'standard')));
    expect([1, 2, 4].map((n) => variantLabel(normalizeOptions({ suits: n })))).toEqual(['1\u00a0Farbe', '2\u00a0Farben', '4\u00a0Farben']);
    expect(spiderShelf.variantLabel({ suits: 4 })).toBe('4\u00a0Farben');
  });

  it('option spec verbatim (§4)', () => {
    expect(OPTIONS).toEqual([
      {
        key: 'suits',
        label: 'Farben',
        choices: [
          { value: 1, label: '1 Farbe' },
          { value: 2, label: '2 Farben' },
          { value: 4, label: '4 Farben' },
        ],
        note: 'Farbe heißt hier Kartenfarbe (Pik, Herz, Karo, Kreuz). Mit 1 Farbe sind alle Karten Pik, mit 2 Farben Pik und Herz. Je mehr Farben, desto schwerer. Leicht, Mittel und Schwer gelten jeweils für die Zahl der Farben, die du hier wählst: Mit 4 Farben ist auch Leicht nicht einfach.',
      },
      {
        key: 'scoring',
        label: 'Punkte',
        choices: [
          { value: 'none', label: 'Aus' },
          { value: 'standard', label: 'Standard' },
        ],
        note: 'Standard: Start mit 500 Punkten. Jeder Zug und jedes Austeilen kostet 1 Punkt, jede fertige Folge bringt 100 Punkte.',
      },
    ]);
    // every choice normalizes to itself
    for (const spec of OPTIONS) for (const ch of spec.choices) expect(normalizeOptions({ [spec.key]: ch.value })[spec.key as 'suits']).toBe(ch.value);
    expect(spider.defaultOptions).toEqual({ suits: 1, scoring: 'none' });
  });
});

describe('Spider module', () => {
  it('meta, versions and hooks (§5)', () => {
    expect(spider.id).toBe('spider');
    expect(spider.rulesVersion).toBe(1);
    expect(spider.dealVersion).toBe(1);
    expect(spider.nCards).toBe(104);
    expect(spider.meta).toEqual({
      title: 'Spider',
      description: 'Baue Folgen von König bis Ass in einer Farbe – mit 1, 2 oder 4 Farben.',
      decks: 2,
      category: 'spider',
      difficulty: 2,
      minutes: 12,
    });
    expect(spiderShelf.description).toBe(spider.meta.description);
    expect(spiderShelf.nCards).toBe(104);
    expect(spiderShelf.progressUnit).toBe('run');
    expect(spiderShelf.numbered?.isDefaultVariant({ suits: 1, scoring: 'standard' })).toBe(true);
    expect(spiderShelf.numbered?.isDefaultVariant({})).toBe(true);
    expect(spiderShelf.numbered?.isDefaultVariant({ suits: 2 })).toBe(false);
    const m = spider as unknown as Record<string, unknown>;
    for (const absent of ['autoMove', 'canAutoComplete', 'autoCompleteStep', 'knownUnsolvable']) expect(m[absent]).toBeUndefined();
    for (const present of ['followUp', 'faces', 'tapAction', 'whyNot', 'hintScore', 'hintPlan', 'isStuck', 'score', 'validateState', 'solve']) {
      expect(typeof m[present]).toBe('function');
    }
  });

  it('pile ids and labels are independent of the options', () => {
    const ids = ['stock', 'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'];
    for (const n of [1, 2, 4] as const) {
      expect(spider.pileIds(opts(n))).toEqual(ids);
      expect(Object.keys(deal(1, opts(n)).piles).sort()).toEqual(ids.slice().sort());
    }
    expect(pileIds()).not.toBe(pileIds()); // a fresh array each time
    const labels = Object.fromEntries(spider.layout(opts(), 'portrait').piles.map((p) => [p.id, p.label]));
    expect(labels).toEqual({
      stock: 'Stapel',
      ...Object.fromEntries(FOUNDATIONS.map((f, i) => [f, `Ablage ${i + 1}`])),
      ...Object.fromEntries(TABLEAU.map((t, i) => [t, `Spalte ${i + 1}`])),
    });
  });

  it('shelf art: real ids, two decks of backs, a ♠ run and a King', () => {
    const art = spiderShelf.art;
    expect(art.map((a) => a.card)).toEqual([40, 41, 42, 43, 12, 11, 10, 9, 25]);
    expect(art.filter((a) => a.up).map((a) => rankOf(a.card))).toEqual([13, 12, 11, 10, 13]);
    expect(new Set(art.map((a) => a.card)).size).toBe(art.length);
  });
});
