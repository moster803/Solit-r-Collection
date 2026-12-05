import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { chooseOrientation, computeLayout, type BoardLayout } from '../../src/render/layout-engine';
import { freecell } from '../../src/games/freecell';
import { freecellShelf } from '../../src/games/freecell/shelf';
import { deal } from '../../src/games/freecell/deal';
import { pileIds } from '../../src/games/freecell/rules';
import { fc, opts } from './freecell-helpers';

/** Board viewport as measured on the game screen (§11). */
function vp(width: number, height: number) {
  const landscape = chooseOrientation(width, height) === 'landscape';
  return { width, height, padX: landscape ? 20 : Math.max(6, Math.round(0.02 * width)), padTop: landscape ? 8 : 6, padBottom: 6 };
}

function layoutAt(width: number, height: number, s = deal(1, opts()), leftHanded = false, cells: 2 | 3 | 4 = 4): BoardLayout {
  const o = opts(cells);
  return computeLayout(freecell.layout(o, chooseOrientation(width, height)), s, vp(width, height), { leftHanded });
}

/** Spec box in card units (fill piles count as one card high). */
function box(p: PileSpec, aspect: number) {
  return { x0: p.at.col, y0: p.at.row * aspect, x1: p.at.col + 1, y1: (p.at.row + 1) * aspect };
}

function checkSpec(l: LayoutSpec, cells: 2 | 3 | 4): void {
  expect(l.piles.map((p) => p.id).sort()).toEqual(pileIds(opts(cells)).sort());
  for (const p of l.piles) {
    const b = box(p, 1);
    expect(b.x0).toBeGreaterThanOrEqual(-1e-9);
    expect(b.x1).toBeLessThanOrEqual(l.cols + 1e-9);
    expect(b.y0).toBeGreaterThanOrEqual(0);
    expect(b.y1).toBeLessThanOrEqual(l.rows + 1e-9);
    expect(p.label.length).toBeGreaterThan(0);
  }
  for (let i = 0; i < l.piles.length; i++) {
    for (let j = i + 1; j < l.piles.length; j++) {
      const a = box(l.piles[i] as PileSpec, 1);
      const b = box(l.piles[j] as PileSpec, 1);
      const overlap = a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;
      expect(overlap, `${l.piles[i]?.id} overlaps ${l.piles[j]?.id}`).toBe(false);
    }
  }
}

/** Column t0 as given; every other card dealt round-robin over t1…t7 (≤ 5 cards each). */
function withColumn(col: string[]) {
  const s = fc({ t0: col }, { rest: 't7' });
  const rest = (s.piles.t7 as number[]).splice(0);
  rest.forEach((card, i) => (s.piles[`t${1 + (i % 7)}`] as number[]).push(card));
  return s;
}

describe('FreeCell layout', () => {
  for (const cells of [4, 3, 2] as const) {
    for (const orientation of ['portrait', 'landscape'] as const) {
      it(`${orientation}, ${cells} cells: all piles, in bounds, no overlaps (also mirrored)`, () => {
        const l = freecell.layout(opts(cells), orientation);
        expect(l.orientation).toBe(orientation);
        checkSpec(l, cells);
        checkSpec(mirrorLayout(l), cells);
        expect(freecellShelf.layout({ cells }, orientation)).toEqual(l);
      });
    }
  }

  it('portrait / landscape grids, hints, suits and labels (§11)', () => {
    const p = freecell.layout(opts(), 'portrait');
    expect(p.cols).toBeCloseTo(8.49);
    expect(p.rows).toBeCloseTo(3.4);
    expect(p.cardAspect).toBe(1.4);
    const at = (l: LayoutSpec, id: string) => l.piles.find((x) => x.id === id) as PileSpec;
    expect(at(p, 'c3').at).toEqual({ col: 3 * 1.07, row: 0 });
    expect(at(p, 'f0').at.col).toBeCloseTo(4 * 1.07);
    expect(at(p, 't7').at).toEqual({ col: 7 * 1.07, row: 1.18 });
    expect(at(p, 't0')).toMatchObject({ kind: 'tableau', fan: 'down', fanStep: { faceUp: 0.28, faceDown: 0.28 }, extent: 'fill', emptyHint: 'none', label: 'Spalte 1' });
    expect(at(p, 'c0')).toMatchObject({ kind: 'cell', fan: 'none', emptyHint: 'cell', label: 'Zelle 1' });
    expect(['f0', 'f1', 'f2', 'f3'].map((f) => at(p, f).label)).toEqual(['Ablage Pik', 'Ablage Herz', 'Ablage Kreuz', 'Ablage Karo']);
    expect(['f0', 'f1', 'f2', 'f3'].map((f) => (at(p, f) as PileSpec & { suit?: number }).suit)).toEqual([0, 1, 3, 2]);
    expect(at(p, 'f2')).toMatchObject({ kind: 'foundation', emptyHint: 'suit' });

    const l = freecell.layout(opts(), 'landscape');
    expect(l.cols).toBeCloseTo(11.09);
    expect(l.rows).toBeCloseTo(4.24);
    expect(at(l, 'c2').at).toEqual({ col: 0, row: 2 * 1.08 });
    expect(at(l, 't0').at).toEqual({ col: 1.3, row: 0 });
    expect(at(l, 'f3').at.col).toBeCloseTo(10.09);
    expect(at(l, 'f3').at.row).toBeCloseTo(3 * 1.08);
    // the mirror keeps the suit of the ghost
    expect((mirrorLayout(l).piles.find((x) => x.id === 'f3') as PileSpec & { suit?: number }).suit).toBe(2);
  });

  const sizes: [number, number, number][] = [
    [320, 552, 36],
    [360, 634, 40],
    [412, 809, 46],
    [660, 360, 54],
    [712, 1032, 80],
    [800, 1174, 89],
  ];
  for (const [w, h, minCw] of sizes) {
    it(`${w}×${h}: card width ≥ ${minCw} px, every slot and card inside the board`, () => {
      const L = layoutAt(w, h);
      expect(L.cw).toBeGreaterThanOrEqual(minCw);
      const v = vp(w, h);
      for (const [, g] of L.piles) {
        expect(g.slot.x).toBeGreaterThanOrEqual(v.padX - 0.01);
        expect(g.slot.x + g.slot.w).toBeLessThanOrEqual(w - v.padX + 0.01);
        expect(g.slot.y).toBeGreaterThanOrEqual(v.padTop - 0.01);
        expect(g.slot.y + g.slot.h).toBeLessThanOrEqual(h - v.padBottom + 0.01);
      }
      for (const p of L.cards) {
        expect(p).toBeDefined();
        expect(p!.y + L.ch).toBeLessThanOrEqual(h - v.padBottom + 0.01);
      }
    });
  }

  it('portrait: a 19-card column keeps the readable overlap without shrinking the cards', () => {
    // 7 dealt cards + a King-to-2 run of 12 on top (the longest possible column)
    const col = ['3h', '9c', '4d', 'Jh', '6c', '2s', 'Ac', 'Ks', 'Qh', 'Js', '10h', '9s', '8h', '7s', '6h', '5s', '4h', '3s', '2h'];
    const s = withColumn(col);
    for (const [w, h] of [
      [320, 552],
      [360, 634],
      [412, 809],
    ] as const) {
      const fresh = layoutAt(w, h);
      const L = layoutAt(w, h, s);
      expect(L.cw).toBeCloseTo(fresh.cw); // no shrink
      const ys = L.piles.get('t0')!.cards.map((p) => p.y);
      for (let i = 1; i < ys.length; i++) expect((ys[i] as number) - (ys[i - 1] as number)).toBeGreaterThanOrEqual(Math.max(0.26 * L.ch, 0.308 * L.cw + 6) - 0.01);
      expect((ys.at(-1) as number) + L.ch).toBeLessThanOrEqual(h - 6 + 0.01);
    }
  });

  it('landscape: long columns pack tighter first; the cards stay ≥ 80 % and the rank stays visible', () => {
    // review: 13 / 16 / 19 cards shrank the cards from 56 to 54 / 43 / 34 px
    const full = ['3h', '9c', '4d', 'Jh', '6c', '2s', 'Ac', 'Ks', 'Qh', 'Js', '10h', '9s', '8h', '7s', '6h', '5s', '4h', '3s', '2h'];
    const fresh = layoutAt(660, 360).cw;
    for (const [n, minCw] of [
      [13, fresh],
      [16, 47],
      [19, 0.8 * fresh],
    ] as const) {
      const L = layoutAt(660, 360, withColumn(full.slice(0, n)));
      expect(L.cw, `${n} cards`).toBeGreaterThanOrEqual(minCw - 0.01);
      const ys = L.piles.get('t0')!.cards.map((p) => p.y);
      // the rank (cap top at 0.04 cw, cap height 0.308 cw) is never covered by the next card
      for (let i = 1; i < ys.length; i++) expect((ys[i] as number) - (ys[i - 1] as number)).toBeGreaterThanOrEqual(0.348 * L.cw - 0.01);
      expect((ys.at(-1) as number) + L.ch).toBeLessThanOrEqual(360 - 6 + 0.01);
    }
  });

  it('left-hand mode mirrors: foundations left, cells right (portrait); stacks swap sides (landscape)', () => {
    const P = layoutAt(360, 634, deal(1, opts()), true);
    expect(P.piles.get('f3')!.slot.x).toBeLessThan(P.piles.get('c0')!.slot.x);
    expect(P.piles.get('t7')!.slot.x).toBeLessThan(P.piles.get('t0')!.slot.x);
    // the foundations keep their reading order ♠ ♥ ♣ ♦ from left to right (review nit)
    const fx = ['f0', 'f1', 'f2', 'f3'].map((f) => P.piles.get(f)!.slot.x);
    expect([...fx].sort((a, b) => a - b)).toEqual(fx);
    expect(fx[3]).toBeLessThan(P.piles.get('c3')!.slot.x);
    const L = layoutAt(660, 360, deal(1, opts()), true);
    expect(L.piles.get('f0')!.slot.x).toBeLessThan(L.piles.get('t0')!.slot.x);
    expect(L.piles.get('c0')!.slot.x).toBeGreaterThan(L.piles.get('t0')!.slot.x);
  });

  it('cells and foundations never overlap the columns (portrait and landscape)', () => {
    for (const [w, h] of [
      [360, 634],
      [660, 360],
    ] as const) {
      const L = layoutAt(w, h, deal(1, opts()), false, 3);
      const tops = ['c0', 'c1', 'c2', 'f0', 'f1', 'f2', 'f3'].map((id) => L.piles.get(id)!.slot);
      for (let i = 0; i < 8; i++) {
        const col = L.piles.get(`t${i}`)!;
        for (const card of col.cards) {
          for (const t of tops) {
            const overlap = card.x < t.x + t.w - 0.01 && t.x < card.x + L.cw - 0.01 && card.y < t.y + t.h - 0.01 && t.y < card.y + L.ch - 0.01;
            expect(overlap).toBe(false);
          }
        }
      }
    }
  });
});

describe('FreeCell launcher shelf', () => {
  it('matches the module and the spec art', () => {
    expect(freecellShelf.description).toBe(freecell.meta.description);
    expect(freecellShelf.nCards).toBe(52);
    expect(freecellShelf.variantLabel({ cells: 2 })).toBe('2 Zellen');
    expect(freecellShelf.variantLabel(null)).toBe('4 Zellen');
    expect(freecellShelf.art.length).toBe(6);
    expect(freecellShelf.artSlots).toEqual([{ x: 0, y: 1.5, kind: 'cell' }]);
    expect(new Set(freecellShelf.art.map((a) => a.card)).size).toBe(6);
  });
});
