/**
 * Golf layout (docs/analyse/schnelle-spiele.md §10.3): positions, kinds and extras in both
 * orientations, bounds without overlaps (also mirrored), and the card widths with the real
 * layout engine (the new shared fields are ignored by it until they land).
 */

import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { chooseOrientation, computeLayout } from '../../src/render/layout-engine';
import { golf } from '../../src/games/golf';
import { TABLEAU, deal, pileIds } from '../../src/games/golf/rules';

const O = { kings: 'wrap', round: false } as const;
type Extra = PileSpec & { noSlot?: true; land?: 'chain' };
type LExtra = LayoutSpec & { overlapping?: true; slack?: unknown; chainAt?: { col: number; row: number } };
const at = (l: LayoutSpec, id: string): Extra => l.piles.find((x) => x.id === id) as Extra;

function box(p: PileSpec) {
  const ext = typeof p.extent === 'number' ? p.extent : 1;
  const { col: x0, row: y0 } = p.at;
  return { x0: p.fan === 'left' ? x0 + 1 - ext : x0, y0, x1: p.fan === 'right' ? x0 + ext : x0 + 1, y1: p.fan === 'down' ? y0 + ext : y0 + 1 };
}

function checkSpec(l: LayoutSpec): void {
  expect(l.piles.map((p) => p.id)).toEqual(pileIds());
  const boxes = l.piles.map(box);
  boxes.forEach((b, i) => {
    const id = l.piles[i]?.id;
    expect(b.x0, id).toBeGreaterThanOrEqual(-1e-9);
    expect(b.x1, id).toBeLessThanOrEqual(l.cols + 1e-9);
    expect(b.y0, id).toBeGreaterThanOrEqual(-1e-9);
    expect(b.y1, id).toBeLessThanOrEqual(l.rows + 1e-9);
    for (let j = i + 1; j < boxes.length; j++) {
      const c = boxes[j] as typeof b;
      const overlap = b.x0 < c.x1 - 1e-9 && c.x0 < b.x1 - 1e-9 && b.y0 < c.y1 - 1e-9 && c.y0 < b.y1 - 1e-9;
      expect(overlap, `${id} overlaps ${l.piles[j]?.id}`).toBe(false);
    }
  });
}

describe('Golf layout spec', () => {
  it('portrait (§10.3): seven fanned columns, waste under the middle column, stock to its right, pill, slack', () => {
    const l = golf.layout(O, 'portrait') as LExtra;
    expect(l.cols).toBeCloseTo(7.72);
    expect(l.rows).toBeCloseTo(3.89);
    expect(l.cardAspect).toBe(1.4);
    TABLEAU.forEach((t, c) => {
      expect(at(l, t).at.col).toBeCloseTo(c * 1.12);
      expect(at(l, t)).toMatchObject({ kind: 'tableau', fan: 'down', at: { row: 0 }, fanStep: { faceUp: 0.36, faceDown: 0.36 }, extent: 2.44, emptyHint: 'none', label: `Spalte ${c + 1}`, noSlot: true });
    });
    expect(at(l, 'waste').at.col).toBeCloseTo(3.36);
    expect(at(l, 'waste')).toMatchObject({ kind: 'waste', fan: 'none', at: { row: 2.89 }, land: 'chain', label: 'Abwurfstapel' });
    expect(at(l, 'stock')).toMatchObject({ kind: 'stock', fan: 'right', at: { col: 4.72, row: 2.89 }, fanStep: { faceUp: 0.12, faceDown: 0.12 }, extent: 2.9, fanGroup: 1, countBadge: true, label: 'Stapel' });
    expect(l.slack).toEqual({ bottom: ['stock', 'waste'], share: 0.5, maxGap: 2 });
    expect(l.chainAt).toEqual({ col: 2.1, row: 3.39 });
    expect(l.overlapping).toBeUndefined();
    checkSpec(l);
    checkSpec(mirrorLayout(l));
  });

  it('landscape (§10.3): columns left, waste and stock in a column on the right, pill under the stock, no slack', () => {
    const l = golf.layout(O, 'landscape') as LExtra;
    expect(l.cols).toBeCloseTo(9.12);
    expect(l.rows).toBeCloseTo(2.66);
    expect(at(l, 'waste')).toMatchObject({ at: { col: 8.12, row: 0 }, land: 'chain' });
    expect(at(l, 'stock')).toMatchObject({ fan: 'none', at: { col: 8.12, row: 1.08 }, fanGroup: 1, countBadge: true });
    expect(l.chainAt).toEqual({ col: 8.62, row: 2.46 });
    expect(l.slack).toBeUndefined();
    checkSpec(l);
    checkSpec(mirrorLayout(l));
  });

  it('the same for every option', () => {
    for (const or of ['portrait', 'landscape'] as const) {
      const l = golf.layout(O, or);
      for (const kings of ['queen', 'stop'] as const) expect(golf.layout({ kings, round: true }, or)).toEqual(l);
    }
  });
});

function vp(width: number, height: number) {
  const landscape = chooseOrientation(width, height) === 'landscape';
  return { width, height, padX: landscape ? 20 : Math.max(6, Math.round(0.02 * width)), padTop: landscape ? 8 : 6, padBottom: 6 };
}

describe('Golf layout with the layout engine', () => {
  const sizes: [number, number, number][] = [
    [320, 520, 40],
    [360, 620, 45],
    [412, 795, 51],
    [660, 360, 68],
    [800, 1170, 100],
    [1180, 740, 118],
  ];
  for (const [w, h, cw] of sizes) {
    it(`${w}×${h}: card width ≈ ${cw} px; columns fanned at 0.36 ch; every card inside the board`, () => {
      const v = vp(w, h);
      const orientation = chooseOrientation(w, h);
      for (const s of [deal(1), deal(4711)]) {
        const L = computeLayout(golf.layout(O, orientation), s, v);
        expect(Math.abs(L.cw - cw)).toBeLessThan(0.8);
        for (let c = 0; c < 52; c++) {
          const p = L.cards[c];
          expect(p).toBeDefined();
          if (!p) continue;
          expect(p.x).toBeGreaterThanOrEqual(v.padX - 0.01);
          expect(p.x + L.cw).toBeLessThanOrEqual(w - v.padX + 0.01);
          expect(p.y).toBeGreaterThanOrEqual(v.padTop - 0.01);
          expect(p.y + L.ch).toBeLessThanOrEqual(h - v.padBottom + 0.5);
        }
        for (const t of TABLEAU) {
          const ys = (s.piles[t] as number[]).map((c) => L.cards[c]?.y ?? 0);
          for (let k = 1; k < ys.length; k++) expect((ys[k] as number) - (ys[k - 1] as number)).toBeCloseTo(0.36 * L.ch, 3);
        }
        // the columns end above the waste / stock row (portrait) or left of it (landscape)
        const wasteY = L.piles.get('waste')!.slot.y;
        const colBottom = Math.max(...TABLEAU.map((t) => (L.cards[(s.piles[t] as number[]).at(-1) as number]?.y ?? 0) + L.ch));
        if (orientation === 'portrait') expect(colBottom).toBeLessThan(wasteY);
        else expect(L.piles.get('waste')!.slot.x).toBeGreaterThan(L.piles.get('t6')!.slot.x + L.cw);
      }
    });
  }
});

describe('Golf landscape: the chain pill clears the stock (review D2)', () => {
  for (const [w, h] of [[660, 360], [740, 360], [800, 412], [1180, 740]] as const) {
    it(`${w}×${h}: the pill (≈ 0.56 × 1.6 cw, centred on chainAt) lies below the stock card and its count, inside the board`, () => {
      const v = vp(w, h);
      const L = computeLayout(golf.layout(O, 'landscape'), deal(3), v);
      const stock = L.piles.get('stock')!.slot;
      const at = L.chainAt!;
      const half = { w: 0.8 * L.cw, h: 0.28 * L.cw };
      // the pill's top is below the stock card (the count badge sits inside the card's corner)
      expect(at.y - half.h).toBeGreaterThan(stock.y + L.ch + 0.08 * L.cw);
      expect(at.y + half.h).toBeLessThanOrEqual(h - v.padBottom + 0.5);
      expect(Math.abs(at.x - (stock.x + L.cw / 2))).toBeLessThan(1);
    });
  }
  it('the landscape cards stay as wide as before (the board is width-bound)', () => {
    const L = computeLayout(golf.layout(O, 'landscape'), deal(1), vp(660, 360));
    expect(L.cw).toBeCloseTo(620 / 9.12, 1);
  });
});
