/**
 * Phase 6 review fixes, DOM-free parts (docs/analyse/schnelle-spiele.md §17). Each test failed
 * before its fix. R = rules/robustness review, D = UX review defects.
 */
import { describe, expect, it } from 'vitest';
import { ownTapDecision } from '../../src/app/game/tap-flow';
import { golf } from '../../src/games/golf';
import { pyramid } from '../../src/games/pyramid';
import { tripeaks } from '../../src/games/tripeaks';
import { landFx } from '../../src/render/board-view';
import { HIT_SLOP, computeLayout, hitTest, spentCards } from '../../src/render/layout-engine';
import { addHole, removeLastHole, validateRound } from '../../src/stats/round';
import { beatsBest, emptyStats, recordRound } from '../../src/stats/stats';

const vp = { width: 360, height: 620, padX: 8, padTop: 8, padBottom: 8 };

describe('R1 Golf round: a retried hole', () => {
  it('removeLastHole takes the finished hole off the card again (the same deal is the same hole)', () => {
    let r = addHole(null, 'wrap', 9, 5, 2);
    r = addHole(r, 'wrap', 9, 6, -1);
    expect(removeLastHole(r).results).toEqual([{ seed: 5, score: 2 }]);
    expect(removeLastHole(removeLastHole(r)).results).toEqual([]);
  });

  it('a restarted hole marks the round: it still counts, but never as "Beste Runde"', () => {
    let r = addHole(null, 'wrap', 3, 5, 2);
    expect(r.retried).toBeUndefined();
    r = addHole(r, 'wrap', 3, 6, 1, true);
    expect(r.retried).toBe(true);
    r = addHole(r, 'wrap', 3, 7, 0);
    expect(r.retried).toBe(true); // stays marked for the rest of the round
    // the next round starts clean
    expect(addHole(r, 'wrap', 3, 8, 4).retried).toBeUndefined();
    // stored and read back; older records (no flag) stay valid
    expect(validateRound(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(validateRound({ v: 1, variant: 'wrap', holes: 9, results: [] })).toEqual({ v: 1, variant: 'wrap', holes: 9, results: [] });
    const d = emptyStats();
    expect(recordRound(d, 'golf', 'wrap', 3, false)).toEqual({ newBestRound: false });
    expect(d.games.golf?.wrap).toMatchObject({ rounds: 1, bestRound: null });
    expect(recordRound(d, 'golf', 'wrap', 9)).toEqual({ newBestRound: true });
    expect(recordRound(d, 'golf', 'wrap', 1, false)).toEqual({ newBestRound: false });
    expect(d.games.golf?.wrap).toMatchObject({ rounds: 3, bestRound: 9 });
  });
});

describe('R5 "Neuer Rekord!" against the best of every variant', () => {
  it('never on the first result; only when the earlier best is beaten, in the game\'s direction', () => {
    expect(beatsBest(null, 25, false)).toBe(false);
    expect(beatsBest(500, 410, false)).toBe(false);
    expect(beatsBest(300, 410, false)).toBe(true);
    expect(beatsBest(300, 300, false)).toBe(false);
    expect(beatsBest(2, -1, true)).toBe(true);
    expect(beatsBest(-3, 0, true)).toBe(false);
  });
});

describe('D4 Pyramide draw: one sound', () => {
  it('a card moving between two talon piles (open → waste) is part of the draw', () => {
    expect(landFx('waste', 'waste')).toBe('draw');
    expect(landFx('stock', 'waste')).toBe('draw');
    // unchanged elsewhere
    expect(landFx('tableau', 'tableau')).toBe('place');
    expect(landFx('waste', 'tableau')).toBe('place');
    expect(landFx('tableau', 'waste', 'chain')).toBe('chain');
    expect(landFx('waste', 'stock')).toBe('recycle');
    expect(landFx('tableau', 'foundation')).toBe('foundation');
  });
});

describe('D6 a tap on the TriPeaks / Golf waste is no mistake', () => {
  for (const g of [tripeaks, golf] as const) {
    it(`${g.id}: nothing (no shake, no "nope")`, () => {
      const o = g.defaultOptions as never;
      const s = g.deal(1, o);
      const w = (s.piles.waste as number[]).length - 1;
      expect(ownTapDecision({ game: g as never, s, o, selection: null, pile: 'waste', index: w, kind: 'waste', hint: null })).toEqual({ do: 'nothing', clear: false });
    });
  }
  it('Pyramide\'s waste top still plays', () => {
    const o = pyramid.defaultOptions;
    const s = pyramid.deal(1, o);
    s.piles.waste!.push(s.piles.open!.pop()!);
    const d = ownTapDecision({ game: pyramid, s, o, selection: null, pile: 'waste', index: 0, kind: 'waste', hint: null });
    expect(d.do).not.toBe('nothing');
  });
});

describe('D7 hit slop in overlapping layouts', () => {
  it('TriPeaks at 360 px: a tap a few px below a base-row card still hits it; far below hits nothing', () => {
    const o = tripeaks.defaultOptions;
    const s = tripeaks.deal(1, o);
    const L = computeLayout(tripeaks.layout(o, 'portrait'), s, vp);
    const q = L.piles.get('p20')!.cards[0]!;
    const cx = q.x + L.cw / 2;
    expect(hitTest(L, s, cx, q.y + L.ch - 2)).toEqual({ pile: 'p20', index: 0 });
    expect(hitTest(L, s, cx, q.y + L.ch + 6)).toEqual({ pile: 'p20', index: 0 });
    expect(hitTest(L, s, cx, q.y + L.ch + HIT_SLOP * L.cw - 0.5)).toEqual({ pile: 'p20', index: 0 });
    const far = hitTest(L, s, cx, q.y + L.ch + HIT_SLOP * L.cw + 3);
    expect(far?.pile === 'p20').toBe(false);
  });

  it('the nearest card wins (left of a card, in the gap between two base cards)', () => {
    const o = tripeaks.defaultOptions;
    const s = tripeaks.deal(1, o);
    const L = computeLayout(tripeaks.layout(o, 'portrait'), s, vp);
    const a = L.piles.get('p18')!.cards[0]!;
    // 2 px left of the first base card (the board's left end)
    expect(hitTest(L, s, a.x - 2, a.y + L.ch * 0.8)).toEqual({ pile: 'p18', index: 0 });
  });
});

describe('P5 Pyramide "Abgeräumt" is out of play', () => {
  it('its cards are spent (dimmed), nothing else; it shows a caption and a count', () => {
    const o = pyramid.defaultOptions;
    const s = pyramid.deal(1, o);
    s.piles.out!.push(s.piles.p27!.pop()!);
    const L = computeLayout(pyramid.layout(o, 'portrait'), s, vp);
    expect([...spentCards(L, s)]).toEqual(s.piles.out);
    const spec = pyramid.layout(o, 'portrait').piles.find((p) => p.id === 'out')!;
    expect(spec).toMatchObject({ spent: true, caption: 'Abgeräumt', countBadge: true, fanGroup: 1 });
    // no other game has spent piles
    const t = tripeaks.deal(1, tripeaks.defaultOptions);
    expect(spentCards(computeLayout(tripeaks.layout(tripeaks.defaultOptions, 'portrait'), t, vp), t).size).toBe(0);
  });
});
