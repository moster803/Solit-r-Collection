/**
 * Pyramide layout (docs/analyse/schnelle-spiele.md §10.4): positions in both orientations, kinds
 * and extras, bounds and overlaps (only covering places overlap), the mirror, the stock's empty
 * hint per option, and the card widths with the real layout engine.
 */

import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { chooseOrientation, computeLayout } from '../../src/render/layout-engine';
import { pyramid } from '../../src/games/pyramid';
import { PASS_CAP_ROWS, positionAt, positionLabel } from '../../src/games/pyramid/layout';
import { COVERED_BY, N_POS, deal, pileIds } from '../../src/games/pyramid/rules';

const O = { passes: 3 } as const;
type Extra = PileSpec & { noSlot?: true; land?: 'chain' };
type LExtra = LayoutSpec & { overlapping?: true; slack?: unknown; chainAt?: { col: number; row: number } };
const at = (l: LayoutSpec, id: string): Extra => l.piles.find((x) => x.id === id) as Extra;

function box(p: PileSpec) {
  const { col: x0, row: y0 } = p.at;
  return { x0, y0, x1: x0 + 1, y1: y0 + 1 };
}
function covers(j: number, i: number): boolean {
  return (COVERED_BY[i] as number[]).some((k) => k === j || covers(j, k));
}

function checkSpec(l: LayoutSpec): void {
  expect(l.piles.map((p) => p.id)).toEqual(pileIds());
  for (let i = 0; i < l.piles.length; i++) {
    const a = box(l.piles[i] as PileSpec);
    expect(a.x0).toBeGreaterThanOrEqual(-1e-9);
    expect(a.x1).toBeLessThanOrEqual(l.cols + 1e-9);
    expect(a.y0).toBeGreaterThanOrEqual(-1e-9);
    expect(a.y1).toBeLessThanOrEqual(l.rows + 1e-9);
    for (let j = i + 1; j < l.piles.length; j++) {
      const b = box(l.piles[j] as PileSpec);
      const overlap = a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;
      if (overlap) expect(i < N_POS && j < N_POS && (covers(j, i) || covers(i, j)), `${l.piles[i]?.id} overlaps ${l.piles[j]?.id}`).toBe(true);
    }
  }
}

describe('Pyramide layout spec', () => {
  it('positions: ((6 − r)·P/2 + i·P, r·V) with P 1.1, V 0.5 / 0.42; labels', () => {
    expect(positionAt(0, 'portrait').col).toBeCloseTo(3.3);
    expect(positionAt(0, 'portrait').row).toBe(0);
    expect(positionAt(1, 'portrait').col).toBeCloseTo(2.75);
    expect(positionAt(27, 'portrait')).toEqual({ col: 6 * 1.1, row: 3 });
    expect(positionAt(21, 'landscape')).toEqual({ col: 0, row: 6 * 0.42 });
    expect(positionLabel(0)).toBe('Reihe 1, Karte 1');
    expect(positionLabel(5)).toBe('Reihe 3, Karte 3');
    expect(positionLabel(21)).toBe('Reihe 7, Karte 1');
  });

  it('portrait (§10.4): pyramid, talon at the bottom (stock under the thumb), "Abgeräumt" top-right, slack, no pill', () => {
    const l = pyramid.layout(O, 'portrait') as LExtra;
    expect(l.cols).toBeCloseTo(7.6);
    // 5.4 + room for the pass caption under the talon (3 passes)
    expect(l.rows).toBeCloseTo(5.7);
    expect((pyramid.layout({ passes: 0 }, 'portrait') as LExtra).rows).toBeCloseTo(5.4);
    expect(l.bigIndex).toEqual({ below: 44 });
    expect(l.overlapping).toBe(true);
    expect(l.slack).toEqual({ bottom: ['stock', 'open', 'waste'], share: 0.5, maxGap: 1.5 });
    expect(l.chainAt).toBeUndefined();
    for (let p = 0; p < N_POS; p++) expect(at(l, `p${p}`)).toMatchObject({ kind: 'tableau', fan: 'none', noSlot: true, emptyHint: 'none', at: positionAt(p, 'portrait'), label: positionLabel(p) });
    expect(at(l, 'waste')).toMatchObject({ kind: 'waste', at: { col: 3.3, row: 4.4 }, label: 'Abwurfstapel' });
    expect(at(l, 'open')).toMatchObject({ kind: 'waste', at: { col: 4.4, row: 4.4 }, label: 'Aufgedeckte Karte' });
    expect(at(l, 'stock')).toMatchObject({ kind: 'stock', at: { col: 5.5, row: 4.4 }, fanGroup: 1, countBadge: true, emptyHint: 'recycle', label: 'Stapel' });
    expect(at(l, 'out')).toMatchObject({ kind: 'foundation', at: { col: 6.6, row: 0 }, land: 'chain', label: 'Abgeräumt' });
    checkSpec(l);
    checkSpec(mirrorLayout(l));
  });

  it('landscape (§10.4): talon as a column on the right, "Abgeräumt" top-left', () => {
    const l = pyramid.layout(O, 'landscape') as LExtra;
    expect(l.cols).toBeCloseTo(9);
    expect(l.rows).toBeCloseTo(3.52);
    expect(at(l, 'stock').at).toEqual({ col: 8, row: 0 });
    expect(at(l, 'open').at).toEqual({ col: 8, row: 1.15 });
    expect(at(l, 'waste').at).toEqual({ col: 8, row: 2.3 });
    expect(at(l, 'out').at).toEqual({ col: 0, row: 0 });
    expect(l.slack).toBeUndefined();
    expect(l.overlapping).toBe(true);
    checkSpec(l);
    checkSpec(mirrorLayout(l));
  });

  it("the stock's empty hint: recycle arrow, none with 1 pass", () => {
    for (const or of ['portrait', 'landscape'] as const) {
      expect(at(pyramid.layout({ passes: 1 }, or), 'stock').emptyHint).toBe('none');
      expect(at(pyramid.layout({ passes: 0 }, or), 'stock').emptyHint).toBe('recycle');
    }
  });

  it('pass caption (review P8): "Durchgang n von N" at the stock with 1 or 3 passes, never unlimited; under it in portrait, beside it in landscape (mirrored)', () => {
    for (const passes of [1, 3] as const) {
      const p = at(pyramid.layout({ passes }, 'portrait'), 'stock');
      expect(p.passCaption).toEqual({ counter: 'pass', of: passes });
      expect(p.captionSide).toBe('below');
      const l = at(pyramid.layout({ passes }, 'landscape'), 'stock');
      expect(l.passCaption).toEqual({ counter: 'pass', of: passes });
      expect(l.captionSide).toBe('left');
      expect(at(mirrorLayout(pyramid.layout({ passes }, 'landscape')), 'stock').captionSide).toBe('right');
      expect(at(mirrorLayout(pyramid.layout({ passes }, 'portrait')), 'stock').captionSide).toBe('below');
    }
    for (const or of ['portrait', 'landscape'] as const) {
      expect(at(pyramid.layout({ passes: 0 }, or), 'stock').passCaption).toBeUndefined();
      // "Abgeräumt" ends with its slot at the board's edge (the word is wider than the card)
      const out = at(pyramid.layout(O, or), 'out');
      expect(out.captionAlign).toBe(or === 'portrait' ? 'right' : 'left');
      expect(at(mirrorLayout(pyramid.layout(O, or)), 'out').captionAlign).toBe(or === 'portrait' ? 'left' : 'right');
    }
  });
});

function vp(width: number, height: number) {
  const landscape = chooseOrientation(width, height) === 'landscape';
  return { width, height, padX: landscape ? 20 : Math.max(6, Math.round(0.02 * width)), padTop: landscape ? 8 : 6, padBottom: 6 };
}

describe('Pyramide layout with the layout engine', () => {
  // §10.4 says 67 px for 660×360 (height-bound); with the game screen's pads it is width-bound at 68.9
  const sizes: [number, number, number, boolean][] = [
    [320, 520, 41, true],
    [360, 620, 46, false],
    [412, 795, 52, false],
    [660, 360, 68.9, false],
    [800, 1170, 101, false],
    [1180, 740, 118, false],
  ];
  for (const [w, h, cw, big] of sizes) {
    it(`${w}×${h}: card width ≈ ${cw} px${big ? ', big index' : ''}; every card inside the board; covers stack above`, () => {
      const v = vp(w, h);
      const orientation = chooseOrientation(w, h);
      for (const s of [deal(1), deal(1_000_000)]) {
        const L = computeLayout(pyramid.layout(O, orientation), s, v);
        expect(Math.abs(L.cw - cw)).toBeLessThan(0.8);
        expect(L.bigIndex).toBe(big);
        for (let c = 0; c < 52; c++) {
          const p = L.cards[c];
          expect(p).toBeDefined();
          if (!p) continue;
          expect(p.x).toBeGreaterThanOrEqual(v.padX - 0.01);
          expect(p.x + L.cw).toBeLessThanOrEqual(w - v.padX + 0.01);
          expect(p.y).toBeGreaterThanOrEqual(v.padTop - 0.01);
          expect(p.y + L.ch).toBeLessThanOrEqual(h - v.padBottom + 0.5);
        }
        for (let p = 0; p < 21; p++) {
          const zp = L.cards[(s.piles[`p${p}`] as number[])[0] as number]?.z ?? 0;
          for (const q of COVERED_BY[p] as number[]) expect(L.cards[(s.piles[`p${q}`] as number[])[0] as number]?.z ?? 0).toBeGreaterThan(zp);
        }
      }
    });
  }
});

describe('Pyramide pass caption: inside the board, over no card or slot', () => {
  // Estimated like styles/board.css .slot-cap: font max(10 px, 0.2 cw), line 1.2, gap 0.06 cw below /
  // 0.1 cw beside; width of "Durchgang 3 von 3" ≤ 17 characters × 0.62 em (Inter 600 averages 0.56).
  function capRect(L: ReturnType<typeof computeLayout>, side: string) {
    const g = L.piles.get('stock')!;
    const font = Math.max(10, 0.2 * L.cw);
    const w = 17 * 0.62 * font;
    const hh = 1.2 * font;
    if (side === 'below') {
      const y = g.slot.y + L.ch + 0.06 * L.cw;
      return { x0: g.slot.x + L.cw / 2 - w / 2, x1: g.slot.x + L.cw / 2 + w / 2, y0: y, y1: y + hh };
    }
    const cy = g.slot.y + L.ch / 2;
    const x = side === 'left' ? g.slot.x - 0.1 * L.cw - w : g.slot.x + L.cw + 0.1 * L.cw;
    return { x0: x, x1: x + w, y0: cy - hh / 2, y1: cy + hh / 2 };
  }
  // board sizes of 320×568, 360×740, 412×915 (portrait, minus HUD and bar) and phones held sideways
  const sizes: [number, number][] = [
    [320, 450],
    [360, 620],
    [412, 795],
    [660, 352],
    [488, 312],
    [835, 404],
  ];
  for (const [w, h] of sizes) {
    for (const left of [false, true]) {
      it(`${w}×${h}${left ? ', left hand' : ''}`, () => {
        const v = vp(w, h);
        const orientation = chooseOrientation(w, h);
        const spec = pyramid.layout(O, orientation);
        const s = deal(1);
        const L = computeLayout(spec, s, v, { leftHanded: left });
        const side = L.piles.get('stock')!.spec.captionSide ?? 'below';
        const r = capRect(L, side);
        expect(r.x0).toBeGreaterThanOrEqual(0);
        expect(r.x1).toBeLessThanOrEqual(w);
        expect(r.y0).toBeGreaterThanOrEqual(0);
        expect(r.y1).toBeLessThanOrEqual(h);
        // every pile's place (cards and empty slots) and every card at the deal
        const rects = [...L.piles.values()].map((g) => ({ id: g.spec.id, x0: g.slot.x, y0: g.slot.y, x1: g.slot.x + L.cw, y1: g.slot.y + L.ch }));
        for (let c = 0; c < 52; c++) {
          const p = L.cards[c]!;
          rects.push({ id: `card ${c}`, x0: p.x, y0: p.y, x1: p.x + L.cw, y1: p.y + L.ch });
        }
        for (const b of rects) {
          const overlap = r.x0 < b.x1 && b.x0 < r.x1 && r.y0 < b.y1 && b.y0 < r.y1;
          expect(overlap, `caption over ${b.id}`).toBe(false);
        }
        // portrait: the talon kept its place under the pyramid (room for the caption is extra)
        if (orientation === 'portrait') expect(L.piles.get('stock')!.slot.y + L.ch + PASS_CAP_ROWS * L.ch).toBeLessThanOrEqual(h - v.padBottom + 0.5);
      });
    }
  }
});
