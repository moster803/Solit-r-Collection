/**
 * Spider layout (§11): pile ids, positions and fans in both orientations, bounds, overlaps, the
 * mirror, the card widths of D14 with the real layout engine, and the stock's grouped fan
 * (`fanGroup`: one back per remaining deal).
 */

import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { chooseOrientation, computeLayout } from '../../src/render/layout-engine';
import { spider } from '../../src/games/spider';
import { deal } from '../../src/games/spider/deal';
import { FOUNDATIONS, STOCK, TABLEAU, pileIds } from '../../src/games/spider/rules';
import { spiderShelf } from '../../src/games/spider/shelf';
import { opts } from './spider-helpers';

const at = (l: LayoutSpec, id: string): PileSpec => l.piles.find((x) => x.id === id) as PileSpec;

/** Box of a pile in card units (fill piles count as one card; fixed-extent fans include their extent). */
function box(p: PileSpec, aspect: number) {
  const ext = typeof p.extent === 'number' ? p.extent : 1;
  let { col: x0, row: y0 } = p.at;
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  if (p.fan === 'left') x0 = x1 - ext;
  if (p.fan === 'right') x1 = x0 + ext;
  if (p.fan === 'down') y1 = y0 + ext;
  return { x0, y0: y0 * aspect, x1, y1: y1 * aspect };
}

function checkSpec(l: LayoutSpec): void {
  expect(l.piles.map((p) => p.id).sort()).toEqual(pileIds().sort());
  for (const p of l.piles) {
    const b = box(p, 1);
    expect(b.x0).toBeGreaterThanOrEqual(-1e-9);
    expect(b.x1).toBeLessThanOrEqual(l.cols + 1e-9);
    expect(b.y0).toBeGreaterThanOrEqual(0);
    expect(b.y1).toBeLessThanOrEqual(l.rows + 1e-9);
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

describe('Spider layout spec', () => {
  for (const orientation of ['portrait', 'landscape'] as const) {
    it(`${orientation}: all piles, in bounds, no overlaps (also mirrored); the same for every variant and the shelf`, () => {
      const l = spider.layout(opts(), orientation);
      expect(l.orientation).toBe(orientation);
      checkSpec(l);
      checkSpec(mirrorLayout(l));
      for (const o of [opts(1), opts(2, 'standard'), opts(4)]) expect(spider.layout(o, orientation)).toEqual(l);
      expect(spiderShelf.layout({ suits: 2 }, orientation)).toEqual(l);
      // the mirror keeps the foundations in reading order (keepOrder)
      const m = mirrorLayout(l);
      const order = (x: LayoutSpec) => FOUNDATIONS.slice().sort((a, b) => at(x, a).at.row - at(x, b).at.row || at(x, a).at.col - at(x, b).at.col);
      expect(order(m)).toEqual([...FOUNDATIONS]);
    });
  }

  it('portrait (§11): grid, foundations, stock, columns', () => {
    const p = spider.layout(opts(), 'portrait');
    expect(p.cols).toBeCloseTo(10.54);
    expect(p.rows).toBe(4);
    expect(p.cardAspect).toBe(1.4);
    expect(p.keepOrder).toEqual([FOUNDATIONS]);
    expect(p.fill).toEqual({ indexPad: 3 }); // §11 said 4; lowered so court art never peeks (look.spec)
    expect(p.bigIndex).toEqual({ below: 48 });
    FOUNDATIONS.forEach((f, i) => {
      expect(at(p, f).at.col).toBeCloseTo(i * 1.06);
      expect(at(p, f).at.row).toBe(0);
      expect(at(p, f)).toMatchObject({ kind: 'foundation', fan: 'none', emptyHint: 'none', label: `Ablage ${i + 1}` });
    });
    const st = at(p, 'stock');
    expect(st.at.col).toBeCloseTo(9.54);
    expect(st).toMatchObject({ kind: 'stock', fan: 'left', fanStep: { faceUp: 0.2, faceDown: 0.2 }, extent: 1.8, emptyHint: 'none', label: 'Stapel', at: { row: 0 } });
    expect(st.fanGroup).toBe(10);
    TABLEAU.forEach((t, i) => {
      expect(at(p, t).at.col).toBeCloseTo(i * 1.06);
      expect(at(p, t).at.row).toBe(1.15);
      expect(at(p, t)).toMatchObject({ kind: 'tableau', fan: 'down', fanStep: { faceUp: 0.28, faceDown: 0.12 }, extent: 'fill', emptyHint: 'none', label: `Spalte ${i + 1}` });
    });
  });

  it('landscape (§11): stock left, columns in the middle, foundations 2 × 4 right', () => {
    const l = spider.layout(opts(), 'landscape');
    expect(l.cols).toBeCloseTo(14.2);
    expect(l.rows).toBeCloseTo(4.24);
    expect(l.keepOrder).toEqual([FOUNDATIONS]);
    expect(l.fill).toEqual({ minUpStep: 0.2, indexPad: 4, minScale: 0.8 });
    expect(l.bigIndex).toEqual({ below: 48 });
    const st = at(l, 'stock');
    expect(st).toMatchObject({ kind: 'stock', at: { col: 0, row: 0 }, fan: 'down', fanStep: { faceUp: 0.14, faceDown: 0.14 }, extent: 1.56, emptyHint: 'none' });
    expect(st.fanGroup).toBe(10);
    TABLEAU.forEach((t, i) => {
      expect(at(l, t).at.col).toBeCloseTo(1.3 + i * 1.06);
      expect(at(l, t).at.row).toBe(0);
      expect(at(l, t)).toMatchObject({ fan: 'down', fanStep: { faceUp: 0.28, faceDown: 0.12 }, extent: 'fill' });
    });
    FOUNDATIONS.forEach((f, i) => {
      expect(at(l, f).at.col).toBeCloseTo(12.14 + (i % 2) * 1.06);
      expect(at(l, f).at.row).toBeCloseTo(Math.floor(i / 2) * 1.08);
      expect(at(l, f)).toMatchObject({ fan: 'none', emptyHint: 'none' });
    });
  });
});

/** Board viewport as measured on the game screen (like freecell-layout.test.ts). */
function vp(width: number, height: number) {
  const landscape = chooseOrientation(width, height) === 'landscape';
  return { width, height, padX: landscape ? 20 : Math.max(6, Math.round(0.02 * width)), padTop: landscape ? 8 : 6, padBottom: 6 };
}

describe('Spider layout with the layout engine', () => {
  // card widths measured for the spec (D14 / §11)
  const sizes: [number, number, number][] = [
    [320, 552, 29.2],
    [360, 634, 32.8],
    [412, 809, 37.6],
    [660, 360, 43.7],
    [712, 1032, 64.9],
    [1138, 600, 77.3],
  ];
  for (const [w, h, cw] of sizes) {
    it(`${w}×${h}: card width ≈ ${cw} px; columns and their cards inside the board`, () => {
      const o = opts();
      const orientation = chooseOrientation(w, h);
      for (const s of [deal(1, o), deal(4711, o)]) {
        const L = computeLayout(spider.layout(o, orientation), s, vp(w, h));
        expect(L.cw).toBeGreaterThan(cw - 0.6);
        expect(L.cw).toBeLessThan(cw + 0.6);
        const v = vp(w, h);
        for (const id of [...TABLEAU, ...FOUNDATIONS]) {
          const g = L.piles.get(id);
          expect(g).toBeDefined();
          if (!g) continue;
          expect(g.slot.x).toBeGreaterThanOrEqual(v.padX - 0.01);
          expect(g.slot.x + g.slot.w).toBeLessThanOrEqual(w - v.padX + 0.01);
          expect(g.slot.y).toBeGreaterThanOrEqual(v.padTop - 0.01);
        }
        for (const t of TABLEAU) {
          for (const c of s.piles[t] as number[]) {
            const p = L.cards[c];
            expect(p).toBeDefined();
            if (p) expect(p.y + L.ch).toBeLessThanOrEqual(h - v.padBottom + 0.5);
          }
        }
      }
    });
  }
});

describe('Spider stock: grouped fan (fanGroup 10)', () => {
  /** Deals `rows` rows from deal #1 so the stock holds 50 − 10·rows cards. */
  function withStock(n: number) {
    const o = opts();
    const s = deal(1, o);
    while ((s.piles[STOCK] as number[]).length > n) spider.apply(s, { t: 'dealRow' }, o);
    return s;
  }
  const distinct = (xs: number[]) => [...new Set(xs.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);

  for (const [w, h] of [
    [360, 634],
    [320, 552],
    [660, 360],
    [712, 1032],
  ] as const) {
    it(`${w}×${h}: one back per remaining deal, step = min(fanStep, (extent − 1)/(groups − 1))`, () => {
      const orientation = chooseOrientation(w, h);
      const spec = spider.layout(opts(), orientation);
      const st = at(spec, STOCK);
      for (const n of [50, 40, 30, 20, 10, 0]) {
        const s = withStock(n);
        expect((s.piles[STOCK] as number[]).length).toBe(n);
        const L = computeLayout(spec, s, vp(w, h));
        const cards = s.piles[STOCK] as number[];
        const pos = cards.map((c) => L.cards[c] as NonNullable<(typeof L.cards)[number]>);
        const along = pos.map((p) => (orientation === 'portrait' ? p.x : p.y));
        const across = pos.map((p) => (orientation === 'portrait' ? p.y : p.x));
        const groups = n / 10;
        expect(distinct(along)).toHaveLength(groups); // 50 → 5 backs, 10 → 1, 0 → none
        expect(distinct(across).length).toBeLessThanOrEqual(1);
        // every card of a group shares its place
        cards.forEach((_, j) => expect(along[j]).toBeCloseTo(along[Math.floor(j / 10) * 10] as number, 6));
        if (groups > 1) {
          const unit = orientation === 'portrait' ? L.cw : L.ch;
          const step = Math.min(st.fanStep?.faceUp ?? 0, ((st.extent as number) - 1) / (groups - 1));
          const d = distinct(along);
          for (let k = 1; k < d.length; k++) expect((d[k] as number) - (d[k - 1] as number)).toBeCloseTo(step * unit, 2);
          // the next row to deal (the top cards) is the leftmost back in portrait, the lowest in landscape
          const top = along[n - 1] as number;
          if (orientation === 'portrait') expect(top).toBeCloseTo(d[0] as number, 2);
          else expect(top).toBeCloseTo(d[d.length - 1] as number, 2);
          // the fan stays inside its extent
          expect((d[d.length - 1] as number) - (d[0] as number)).toBeLessThanOrEqual(((st.extent as number) - 1) * unit + 0.01);
        }
      }
    });
  }

  it('portrait step with 5 groups is min(0.2, 0.8/4) = 0.2 card widths; landscape min(0.14, 0.56/4) = 0.14 card heights', () => {
    const s = withStock(50);
    const P = computeLayout(spider.layout(opts(), 'portrait'), s, vp(360, 634));
    const xs = distinct((s.piles[STOCK] as number[]).map((c) => (P.cards[c] as { x: number }).x));
    expect(xs).toHaveLength(5);
    expect((xs[1] as number) - (xs[0] as number)).toBeCloseTo(Math.min(0.2, 0.8 / 4) * P.cw, 2);
    const L = computeLayout(spider.layout(opts(), 'landscape'), s, vp(660, 360));
    const ys = distinct((s.piles[STOCK] as number[]).map((c) => (L.cards[c] as { y: number }).y));
    expect(ys).toHaveLength(5);
    expect((ys[1] as number) - (ys[0] as number)).toBeCloseTo(Math.min(0.14, 0.56 / 4) * L.ch, 2);
  });
});
