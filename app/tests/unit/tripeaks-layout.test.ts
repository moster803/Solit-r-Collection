/**
 * TriPeaks layout (docs/analyse/schnelle-spiele.md §10.2): pure positions, pile kinds and extras,
 * bounds and overlaps (only covering places overlap), the mirror, and the card widths with the
 * real layout engine (the new shared fields are ignored by it until they land).
 */

import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { chooseOrientation, computeLayout } from '../../src/render/layout-engine';
import { tripeaks } from '../../src/games/tripeaks';
import { positionAt, positionLabel } from '../../src/games/tripeaks/layout';
import { COVERED_BY, N_POS, deal, pileIds } from '../../src/games/tripeaks/rules';

const O = { wrap: true };
type Extra = PileSpec & { noSlot?: true; land?: 'chain' };
type LExtra = LayoutSpec & { overlapping?: true; slack?: unknown; chainAt?: { col: number; row: number } };
const at = (l: LayoutSpec, id: string): Extra => l.piles.find((x) => x.id === id) as Extra;

/** Box of a pile in card units (fixed-extent fans include their extent). */
function box(p: PileSpec) {
  const ext = typeof p.extent === 'number' ? p.extent : 1;
  const { col: x0, row: y0 } = p.at;
  return { x0: p.fan === 'left' ? x0 + 1 - ext : x0, y0, x1: p.fan === 'right' ? x0 + ext : x0 + 1, y1: p.fan === 'down' ? y0 + ext : y0 + 1 };
}
const overlaps = (a: ReturnType<typeof box>, b: ReturnType<typeof box>): boolean => a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;

/** j covers i directly or through other places. */
function covers(j: number, i: number): boolean {
  return (COVERED_BY[i] as number[]).some((k) => k === j || covers(j, k));
}

function checkSpec(l: LayoutSpec): void {
  expect(l.piles.map((p) => p.id)).toEqual(pileIds());
  for (const p of l.piles) {
    const b = box(p);
    expect(b.x0, p.id).toBeGreaterThanOrEqual(-1e-9);
    expect(b.x1, p.id).toBeLessThanOrEqual(l.cols + 1e-9);
    expect(b.y0, p.id).toBeGreaterThanOrEqual(-1e-9);
    expect(b.y1, p.id).toBeLessThanOrEqual(l.rows + 1e-9);
  }
  for (let i = 0; i < l.piles.length; i++) {
    for (let j = i + 1; j < l.piles.length; j++) {
      const a = l.piles[i] as PileSpec;
      const b = l.piles[j] as PileSpec;
      if (!overlaps(box(a), box(b))) continue;
      // only places overlap, and only where one covers the other
      expect(i < N_POS && j < N_POS && (covers(j, i) || covers(i, j)), `${a.id} overlaps ${b.id}`).toBe(true);
    }
  }
}

describe('TriPeaks layout spec', () => {
  it('positions (§10.2): rows 3 / 6 / 9 / 10 with pitch 1.05 and row step 0.5; covering places really overlap', () => {
    expect(positionAt(0)).toEqual({ col: 1.5 * 1.05, row: 0 });
    expect(positionAt(2).col).toBeCloseTo(7.5 * 1.05);
    expect(positionAt(3)).toEqual({ col: 1.05, row: 0.5 });
    expect(positionAt(4).col).toBeCloseTo(2.1);
    expect(positionAt(5).col).toBeCloseTo(4 * 1.05);
    expect(positionAt(9)).toEqual({ col: 0.5 * 1.05, row: 1 });
    expect(positionAt(17).col).toBeCloseTo(8.5 * 1.05);
    expect(positionAt(18)).toEqual({ col: 0, row: 1.5 });
    expect(positionAt(27).col).toBeCloseTo(9 * 1.05);
    expect(positionLabel(0)).toBe('Reihe 1, Karte 1');
    expect(positionLabel(8)).toBe('Reihe 2, Karte 6');
    expect(positionLabel(27)).toBe('Reihe 4, Karte 10');
    // every cover overlaps the card it covers (so the covered card is hidden in part)
    for (let i = 0; i < N_POS; i++) {
      for (const j of COVERED_BY[i] as number[]) {
        const a = positionAt(i);
        const b = positionAt(j);
        expect(Math.abs(a.col - b.col)).toBeLessThan(1);
        expect(b.row - a.row).toBeCloseTo(0.5);
      }
    }
  });

  for (const orientation of ['portrait', 'landscape'] as const) {
    it(`${orientation}: piles, kinds, extras; in bounds, no bad overlaps (also mirrored); same for both options`, () => {
      const l = tripeaks.layout(O, orientation) as LExtra;
      expect(l.orientation).toBe(orientation);
      expect(l.cols).toBeCloseTo(10.45);
      expect(l.rows).toBeCloseTo(3.95);
      expect(l.cardAspect).toBe(1.4);
      expect(l.bigIndex).toEqual({ below: 48 });
      expect(l.overlapping).toBe(true);
      expect(l.slack).toEqual({ bottom: ['stock', 'waste'], share: 0.5, maxGap: 2.5 });
      expect(l.chainAt).toEqual({ col: 3.65, row: 3.45 });
      for (let i = 0; i < N_POS; i++) {
        const p = at(l, `p${i}`);
        expect(p).toMatchObject({ kind: 'tableau', fan: 'none', emptyHint: 'none', noSlot: true, at: positionAt(i), label: positionLabel(i) });
      }
      expect(at(l, 'waste')).toMatchObject({ kind: 'waste', fan: 'none', at: { col: 4.725, row: 2.95 }, land: 'chain', label: 'Abwurfstapel' });
      expect(at(l, 'stock')).toMatchObject({
        kind: 'stock',
        fan: 'right',
        at: { col: 6.1, row: 2.95 },
        fanStep: { faceUp: 0.12, faceDown: 0.12 },
        extent: 3.2,
        fanGroup: 1,
        countBadge: true,
        label: 'Stapel',
      });
      checkSpec(l);
      checkSpec(mirrorLayout(l));
      expect(tripeaks.layout({ wrap: false }, orientation)).toEqual(l);
      // chain pill left of the waste, inside the board
      expect(l.chainAt!.col).toBeLessThan(at(l, 'waste').at.col);
      expect(l.chainAt!.col).toBeGreaterThan(0);
    });
  }
});

/** Board viewport as measured on the game screen (board-view.ts viewport()). */
function vp(width: number, height: number) {
  const landscape = chooseOrientation(width, height) === 'landscape';
  return { width, height, padX: landscape ? 20 : Math.max(6, Math.round(0.02 * width)), padTop: landscape ? 8 : 6, padBottom: 6 };
}

describe('TriPeaks layout with the layout engine', () => {
  // card widths of §10.2 (D14): phones 320/360/412, landscape 660×360, tablets
  const sizes: [number, number, number, boolean][] = [
    [320, 520, 30, true],
    [360, 620, 33, true],
    [412, 795, 38, true],
    [660, 360, 59, false],
    [800, 1170, 74, false],
    [1180, 740, 109, false],
  ];
  for (const [w, h, cw, big] of sizes) {
    it(`${w}×${h}: card width ≈ ${cw} px${big ? ', big index' : ''}; every card inside the board`, () => {
      const orientation = chooseOrientation(w, h);
      const v = vp(w, h);
      for (const s of [deal(1), deal(617)]) {
        const L = computeLayout(tripeaks.layout(O, orientation), s, v);
        expect(Math.abs(L.cw - cw)).toBeLessThan(0.8);
        expect(L.bigIndex).toBe(big);
        for (const c of Array.from({ length: 52 }, (_, i) => i)) {
          const p = L.cards[c];
          expect(p).toBeDefined();
          if (!p) continue;
          expect(p.x).toBeGreaterThanOrEqual(v.padX - 0.01);
          expect(p.x + L.cw).toBeLessThanOrEqual(w - v.padX + 0.01);
          expect(p.y).toBeGreaterThanOrEqual(v.padTop - 0.01);
          expect(p.y + L.ch).toBeLessThanOrEqual(h - v.padBottom + 0.5);
        }
        // covering cards stack above the covered ones (z = pile order)
        for (let i = 0; i < 18; i++) {
          const zi = L.cards[(s.piles[`p${i}`] as number[])[0] as number]?.z ?? 0;
          for (const j of COVERED_BY[i] as number[]) expect(L.cards[(s.piles[`p${j}`] as number[])[0] as number]?.z ?? 0).toBeGreaterThan(zi);
        }
        // the stock fans right in one step per card, inside its extent
        const stock = (s.piles.stock as number[]).map((c) => L.cards[c]?.x ?? 0);
        expect(stock.at(-1)! - stock[0]!).toBeLessThanOrEqual(2.2 * L.cw + 0.01);
      }
    });
  }
});
