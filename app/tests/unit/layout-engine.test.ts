import { describe, expect, it } from 'vitest';
import { chooseOrientation, computeLayout, dropTarget, hitTest } from '../../src/render/layout-engine';
import { klondike } from '../../src/games/klondike';
import { board, c } from './helpers';

const opts = klondike.defaultOptions;
const vp = (width: number, height: number) => ({ width, height, padX: 8, padTop: 6, padBottom: 6 });

describe('layout engine', () => {
  it('picks landscape only for clearly wide boards', () => {
    expect(chooseOrientation(360, 600)).toBe('portrait');
    expect(chooseOrientation(1024, 900)).toBe('portrait');
    expect(chooseOrientation(660, 360)).toBe('landscape');
  });

  it('fits a fresh deal into a phone board, inside the edge margins', () => {
    const s = klondike.deal(1234, opts);
    const L = computeLayout(klondike.layout(opts, 'portrait'), s, vp(360, 560));
    expect(L.cw).toBeGreaterThan(40);
    for (const p of L.cards) {
      expect(p).toBeDefined();
      expect(p!.x).toBeGreaterThanOrEqual(8 - 0.01);
      expect(p!.x + L.cw).toBeLessThanOrEqual(352 + 0.01);
    }
  });

  it('compresses long columns down to the minimum face-up overlap, then shrinks cards', () => {
    // 6 face-down + 12 face-up cards in one column
    const down = ['#As', '#2s', '#3s', '#4s', '#5s', '#6s'];
    const run = ['Kh', 'Qc', 'Jh', '10c', '9h', '8c', '7h', '6c', '5h', '4c', '3h', '2c'];
    const s = board({ t0: [...down, ...run] }, { fill: true });
    const L0 = computeLayout(klondike.layout(opts, 'landscape'), klondike.deal(1, opts), vp(740, 360));
    const L = computeLayout(klondike.layout(opts, 'landscape'), s, vp(740, 360));
    const col = L.piles.get('t0')!;
    const last = col.cards.at(-1)!;
    expect(last.y + L.ch).toBeLessThanOrEqual(360 - 6 + 0.01); // fits
    const upSteps = col.cards.slice(6, -1).map((p, i) => col.cards[6 + i + 1]!.y - p.y);
    for (const st of upSteps) expect(st).toBeGreaterThanOrEqual(0.2 * L.ch - 0.01); // index stays readable
    expect(L.cw).toBeLessThanOrEqual(L0.cw);
  });

  it('hit-tests buried face-up cards by their visible strip, and the gap between columns', () => {
    const s = board({ t0: ['#As', 'Kh', 'Qc', 'Jh'], t1: ['Ks'] }, { fill: true });
    const L = computeLayout(klondike.layout(opts, 'portrait'), s, vp(360, 560));
    const g = L.piles.get('t0')!;
    const q = g.cards[2]!; // Q♣
    expect(hitTest(L, s, q.x + L.cw / 2, q.y + 2)).toEqual({ pile: 't0', index: 2 });
    const top = g.cards[3]!;
    expect(hitTest(L, s, top.x + 3, top.y + L.ch - 3)).toEqual({ pile: 't0', index: 3 });
    // just right of the column, in the gap: still t0
    expect(hitTest(L, s, g.slot.x + L.cw + L.gap * 0.4, top.y + 5)?.pile).toBe('t0');
    // far below the cards: the column (generous drop/touch area)
    expect(hitTest(L, s, g.slot.x + 5, 540)?.pile).toBe('t0');
    // empty foundation slot
    expect(hitTest(L, s, L.piles.get('f0')!.slot.x + 5, L.piles.get('f0')!.slot.y + 5)).toEqual({ pile: 'f0', index: -1 });
    expect(c('Qc')).toBe(s.piles.t0![2]);
  });

  it('drop target prefers the column under the dragged card', () => {
    const s = board({ t0: ['Kh'], t1: ['Ks'] }, { fill: true });
    const L = computeLayout(klondike.layout(opts, 'portrait'), s, vp(360, 560));
    const t1 = L.piles.get('t1')!.cards[0]!;
    const rect = { x: t1.x + 4, y: t1.y + 20, w: L.cw, h: L.ch };
    expect(dropTarget(L, ['t0', 't1'], rect, rect.x + rect.w / 2, rect.y + rect.h / 2)).toBe('t1');
    expect(dropTarget(L, ['t0'], { x: 0, y: 0, w: 1, h: 1 }, 0, 0)).toBe(null);
  });

  it('left-hand mode mirrors stock and foundations', () => {
    const s = klondike.deal(7, opts);
    const R = computeLayout(klondike.layout(opts, 'portrait'), s, vp(360, 560));
    const Lh = computeLayout(klondike.layout(opts, 'portrait'), s, vp(360, 560), { leftHanded: true });
    expect(R.piles.get('stock')!.slot.x).toBeLessThan(R.piles.get('f3')!.slot.x);
    expect(Lh.piles.get('stock')!.slot.x).toBeGreaterThan(Lh.piles.get('f3')!.slot.x);
  });
});
