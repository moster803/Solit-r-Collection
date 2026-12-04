import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';

const OPTS: KlondikeOptions[] = [
  { draw: 1, passes: 'unlimited', scoring: 'none' },
  { draw: 3, passes: 1, scoring: 'none' },
];

/** Box a pile occupies incl. its fixed fan (tableau 'fill' counts as one card). */
function box(p: PileSpec, aspect: number): { x0: number; y0: number; x1: number; y1: number } {
  const ext = typeof p.extent === 'number' ? p.extent : 1;
  // 'left'/'up' fans grow from the base slot towards smaller coordinates.
  const x0 = p.fan === 'left' ? p.at.col - (ext - 1) : p.at.col;
  const x1 = p.fan === 'right' ? p.at.col + ext : p.at.col + 1;
  const y0 = p.fan === 'up' ? p.at.row - (ext - 1) : p.at.row;
  const y1 = p.fan === 'down' ? p.at.row + ext : p.at.row + 1;
  return { x0, y0: y0 * aspect, x1, y1: y1 * aspect };
}

function checkLayout(l: LayoutSpec): void {
  const ids = l.piles.map((p) => p.id).sort();
  expect(ids).toEqual(klondike.pileIds(OPTS[0] as KlondikeOptions).sort());
  for (const p of l.piles) {
    const b = box(p, 1);
    expect(b.x0).toBeGreaterThanOrEqual(0);
    expect(b.x1).toBeLessThanOrEqual(l.cols + 1e-9);
    expect(b.y0).toBeGreaterThanOrEqual(0);
    if (p.extent !== 'fill') expect(b.y1).toBeLessThanOrEqual(l.rows + 1e-9);
    expect(p.label.length).toBeGreaterThan(0);
  }
  // No two piles overlap (fill-piles counted as one card high).
  for (let i = 0; i < l.piles.length; i++) {
    for (let j = i + 1; j < l.piles.length; j++) {
      const a = box(l.piles[i] as PileSpec, 1);
      const b = box(l.piles[j] as PileSpec, 1);
      const overlap = a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;
      expect(overlap, `${l.piles[i]?.id} overlaps ${l.piles[j]?.id}`).toBe(false);
    }
  }
}

describe('Klondike layout', () => {
  for (const o of OPTS) {
    for (const orientation of ['portrait', 'landscape'] as const) {
      it(`${orientation}, draw ${o.draw}: all piles, in bounds, no overlaps`, () => {
        const l = klondike.layout(o, orientation);
        expect(l.orientation).toBe(orientation);
        checkLayout(l);
        checkLayout(mirrorLayout(l));
      });
    }
  }
  it('landscape is wider than tall and portrait is a 7-column grid', () => {
    const p = klondike.layout(OPTS[0] as KlondikeOptions, 'portrait');
    const l = klondike.layout(OPTS[0] as KlondikeOptions, 'landscape');
    expect(p.cols).toBeCloseTo(7.72);
    expect(l.cols / (l.rows * l.cardAspect)).toBeGreaterThan(p.cols / (p.rows * p.cardAspect));
  });
  it('draw 3 waste fans three cards; passes=1 shows no recycle hint', () => {
    const l = klondike.layout(OPTS[1] as KlondikeOptions, 'portrait');
    expect(l.piles.find((x) => x.id === 'waste')).toMatchObject({ fan: 'right', fanLimit: 3 });
    expect(l.piles.find((x) => x.id === 'stock')?.emptyHint).toBe('none');
  });
});
