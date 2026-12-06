/**
 * Phase 6 integration (docs/analyse/schnelle-spiele.md §16.4): what only the real quick games
 * show — covered cards hide their centre art on the board and in the mini board.
 */
import { describe, expect, it } from 'vitest';
import { applyMove } from '../../src/engine/moves';
import { golf } from '../../src/games/golf';
import { pyramid } from '../../src/games/pyramid';
import { tripeaks } from '../../src/games/tripeaks';
import { computeLayout, coveredCards } from '../../src/render/layout-engine';
import { miniBoard } from '../../src/render/mini-board';
import { golden } from './spider-helpers';

const vp = { width: 360, height: 620, padX: 8, padTop: 8, padBottom: 8 };

describe('covered cards (overlapping layouts)', () => {
  it('Pyramide: every card but the base row is covered; a removed pair frees the card above it', () => {
    const o = pyramid.defaultOptions;
    const s = pyramid.deal(1, o);
    const L = computeLayout(pyramid.layout(o, 'portrait'), s, vp);
    const cov = coveredCards(L, s);
    for (let p = 0; p < 28; p++) expect(cov.has(s.piles[`p${p}`]![0]!), `p${p}`).toBe(p < 21);
    // talon and "Abgeräumt" never count as covered
    expect(cov.has(s.piles.open![0]!)).toBe(false);
    // ♦5 + ♠8 leave: ♠9 (p18) is free now, its art shows
    applyMove(pyramid, s, { t: 'move', from: 'p24', index: 0, to: 'p25' }, o);
    const after = coveredCards(computeLayout(pyramid.layout(o, 'portrait'), s, vp), s);
    expect(after.has(golden('9S'))).toBe(false);
    // p19 lies under ♥9 (p26) only: most of its centre shows, so its art stays (review D8)
    expect(after.has(golden('2H'))).toBe(false);
    expect(after.has(s.piles.p13![0]!)).toBe(true); // p13 lies under p18 and p19, only slivers show
  });

  it('review D8: a card with one of its two covering cards gone keeps its centre art, in both orientations', () => {
    const o = pyramid.defaultOptions;
    for (const orientation of ['portrait', 'landscape'] as const) {
      const s = pyramid.deal(1, o);
      // the base row's right half leaves (p25 … p27): p19 and p20 are fully free; p18 lies under p24 only
      for (const p of ['p25', 'p26', 'p27']) {
        const c = s.piles[p]!.pop()!;
        s.piles.out!.push(c);
      }
      const v = orientation === 'portrait' ? vp : { width: 660, height: 340, padX: 20, padTop: 8, padBottom: 6 };
      const cov = coveredCards(computeLayout(pyramid.layout(o, orientation), s, v), s);
      expect(cov.has(s.piles.p18![0]!), orientation).toBe(false);
      expect(cov.has(s.piles.p17![0]!), orientation).toBe(true); // under p23 and p24: slivers only
    }
  });

  it('TriPeaks: the face-down rows are covered, the base row is not; Golf (no overlapping layout) never', () => {
    const t = tripeaks.deal(1, tripeaks.defaultOptions);
    const cov = coveredCards(computeLayout(tripeaks.layout(tripeaks.defaultOptions, 'portrait'), t, vp), t);
    for (let p = 0; p < 28; p++) expect(cov.has(t.piles[`p${p}`]![0]!), `p${p}`).toBe(p < 18);
    const gs = golf.deal(1, golf.defaultOptions);
    expect(coveredCards(computeLayout(golf.layout(golf.defaultOptions, 'portrait'), gs, vp), gs).size).toBe(0);
  });

  it('the mini board draws the big centre pip only on uncovered cards', () => {
    const o = pyramid.defaultOptions;
    const s = pyramid.deal(1, o);
    const faceUp = Array.from(s.faceUp, (x) => (x ? '1' : '0')).join('');
    const m = miniBoard(pyramid.layout(o, 'portrait'), { piles: s.piles, faceUp }, 320, 212);
    const tops = new Set(m.cards.filter((c) => c.top).map((c) => c.card));
    for (let p = 0; p < 28; p++) expect(tops.has(s.piles[`p${p}`]![0]!), `p${p}`).toBe(p >= 21);
    expect(m.tableauCards).toBe(28);
  });
});
