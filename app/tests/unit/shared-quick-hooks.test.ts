/**
 * Shared layers for the quick games (TriPeaks, Golf, Pyramide; docs/analyse/schnelle-spiele.md
 * §16.5 S1–S17): layout extras (z stride, slack, chain pill anchor, overlapping hit-tests, slotless
 * positions), mini-board and launcher model, stats results and rounds, the round record, refusal
 * texts, the chain sound, the HUD hole tag and the `ownTap` tap flow — all generic, tested with
 * `fakeQuickGame` (tests/unit/fake-game.ts) and hand-made layouts.
 */

import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { createState, type GameState } from '../../src/engine/state';
import { GameSession } from '../../src/engine/session';
import { computeLayout, hitTest, slackOffsets, zStrideFor } from '../../src/render/layout-engine';
import { miniBoard, miniBoardSvg } from '../../src/render/mini-board';
import { MOTION } from '../../src/render/motion';
import { heroProgress, launcherSections, tileExtras, tileStats } from '../../src/app/shell/launcher-model';
import { refusalText } from '../../src/app/game/refusal';
import { hudTag } from '../../src/app/game/deal-numbers';
import { ownTapDecision } from '../../src/app/game/tap-flow';
import { feedbackParams } from '../../src/app/feedback-player';
import { FOUNDATION_NOTES, VIBRATION, chainHz, midiToHz, soundFor, vibrationFor } from '../../src/fx/spec';
import {
  averageResult,
  emptyStats,
  emptyVariant,
  normalizeVariant,
  recordFinished,
  recordRound,
  recordStarted,
  recordWin,
  totals,
  validateStats,
  type StatsData,
} from '../../src/stats/stats';
import { addHole, clearRound, currentHole, loadRound, roundComplete, roundKey, roundTotal, saveRound, validateRound } from '../../src/stats/round';
import { Kv, MemoryStorage } from '../../src/persist/kv';
import { t } from '../../src/app/i18n';
import type { GameEntry } from '../../src/games/registry';
import type { GameShelf } from '../../src/games/types';
import { fakeGame, fakeQuickGame, QUICK_PILES } from './fake-game';

const vp = (width: number, height: number) => ({ width, height, padX: 8, padTop: 6, padBottom: 6 });
const pile = (id: string, col: number, row: number, extra: Partial<PileSpec> = {}): PileSpec => ({ id, kind: 'tableau', fan: 'none', at: { col, row }, label: id, ...extra });

/** A board of `n` single-card piles in a row (z stride tests). */
function rowBoard(n: number): { spec: LayoutSpec; s: GameState } {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const spec: LayoutSpec = { orientation: 'portrait', cols: n, rows: 1, cardAspect: 1.4, piles: ids.map((id, i) => pile(id, i, 0)) };
  const s = createState(n, ids);
  ids.forEach((id, i) => (s.piles[id] as number[]).push(i));
  return { spec, s };
}

describe('z stride (S3: more than 19 piles stay below the flights)', () => {
  it('is 200 up to 19 piles, ⌊3800 / n⌋ beyond', () => {
    expect(zStrideFor(1)).toBe(200);
    expect(zStrideFor(19)).toBe(200);
    expect(zStrideFor(20)).toBe(190);
    expect(zStrideFor(30)).toBe(126);
    expect(zStrideFor(32)).toBe(118);
  });

  it('every resting z of a 32-pile board stays below FLY_Z (4000), with room for 52 cards in the last pile', () => {
    const { spec, s } = rowBoard(32);
    const L = computeLayout(spec, s, vp(800, 300));
    expect(L.zStride).toBe(118);
    const zs = L.cards.map((p) => p?.z ?? 0);
    expect(Math.max(...zs)).toBe(31 * 118 + 1);
    expect(31 * 118 + 52).toBeLessThan(3800);
    // pile order is kept
    for (let i = 1; i < zs.length; i++) expect(zs[i]).toBeGreaterThan(zs[i - 1] as number);
  });

  it('boards of up to 19 piles keep z = order × 200 + index + 1 (Klondike … Spider unchanged)', () => {
    const { spec, s } = rowBoard(19);
    const L = computeLayout(spec, s, vp(800, 300));
    expect(L.zStride).toBe(200);
    expect(L.cards[18]?.z).toBe(18 * 200 + 1);
  });
});

describe('slack (S3: fixed shapes on tall boards)', () => {
  const base = (slack?: LayoutSpec['slack']): LayoutSpec => ({
    orientation: 'portrait',
    cols: 2,
    rows: 2,
    cardAspect: 1.4,
    piles: [pile('a', 0, 0), pile('stock', 1, 1, { kind: 'stock' })],
    ...(slack ? { slack } : {}),
  });
  const s = (): GameState => {
    const st = createState(2, ['a', 'stock']);
    (st.piles.a as number[]).push(0);
    (st.piles.stock as number[]).push(1);
    return st;
  };

  it('without slack the shape sits at the top (as before)', () => {
    const L = computeLayout(base(), s(), vp(200, 800));
    expect(L.piles.get('a')?.slot.y).toBe(6);
    expect(slackOffsets(base(), 788, L.ch)).toEqual({ all: 0, low: 0, bottom: new Set() });
  });

  it('bottom piles sink by min(free, maxGap · ch), then everything moves by (free − gap) · share', () => {
    const H = 800 - 12;
    const L0 = computeLayout(base(), s(), vp(200, 800));
    const free = H - 2 * L0.ch;
    expect(free).toBeGreaterThan(L0.ch);
    // default: maxGap ∞ → the stock reaches the bottom edge, the rest stays at the top
    const L1 = computeLayout(base({ bottom: ['stock'] }), s(), vp(200, 800));
    expect(L1.piles.get('a')?.slot.y).toBeCloseTo(6, 6);
    expect((L1.piles.get('stock')?.slot.y ?? 0) + L1.ch).toBeCloseTo(800 - 6, 6);
    // maxGap 0.5 ch, share 0.5: the gap is half a card, the rest is centred
    const L2 = computeLayout(base({ bottom: ['stock'], maxGap: 0.5, share: 0.5 }), s(), vp(200, 800));
    const gap = 0.5 * L2.ch;
    expect(L2.piles.get('a')?.slot.y).toBeCloseTo(6 + (free - gap) * 0.5, 6);
    expect(L2.piles.get('stock')?.slot.y).toBeCloseTo(6 + L2.ch + gap + (free - gap) * 0.5, 6);
    // hit rects and card positions follow
    expect(L2.cards[1]?.y).toBeCloseTo(L2.piles.get('stock')?.slot.y ?? NaN, 6);
    expect(L2.piles.get('stock')?.hit.y).toBeCloseTo((L2.piles.get('stock')?.slot.y ?? 0) - L2.gap / 2, 6);
  });

  it('no bottom group: the whole shape is centred by share', () => {
    const L = computeLayout(base({ share: 0.5 }), s(), vp(200, 800));
    const free = 788 - 2 * L.ch;
    expect(L.piles.get('a')?.slot.y).toBeCloseTo(6 + free / 2, 6);
  });

  it('a board without spare height is unchanged', () => {
    const wide = computeLayout(base({ bottom: ['stock'] }), s(), vp(800, 200));
    const plain = computeLayout(base(), s(), vp(800, 200));
    expect(wide.piles.get('stock')?.slot).toEqual(plain.piles.get('stock')?.slot);
  });
});

describe('chain pill anchor (S2/S3)', () => {
  it('BoardLayout.chainAt is the px centre (with slack, with left-hand mirroring); absent = null', () => {
    const g = fakeQuickGame();
    const spec = g.layout(g.defaultOptions, 'portrait');
    const s = g.deal(1, g.defaultOptions);
    const L = computeLayout(spec, s, vp(360, 600));
    const sl = slackOffsets(spec, 600 - 12, L.ch);
    const x0 = 8 + (344 - spec.cols * L.cw) / 2;
    expect(L.chainAt?.x).toBeCloseTo(x0 + 0.5 * L.cw, 6);
    expect(L.chainAt?.y).toBeCloseTo(6 + 2 * L.ch + sl.low, 6);
    const M = computeLayout(spec, s, vp(360, 600), { leftHanded: true });
    expect(M.chainAt?.x).toBeCloseTo(x0 + (spec.cols - 0.5) * L.cw, 6);
    const plain = computeLayout(fakeGame().layout({ level: 1 }, 'portrait'), fakeGame().deal(1, { level: 1 }), vp(360, 600));
    expect(plain.chainAt).toBeNull();
  });

  it('mirrorLayout mirrors chainAt.col (a centre: cols − col) and keeps everything else', () => {
    const spec: LayoutSpec = { orientation: 'portrait', cols: 7, rows: 3, cardAspect: 1.4, piles: [pile('a', 0, 0, { noSlot: true, land: 'chain' })], chainAt: { col: 2, row: 2.5 } };
    const m = mirrorLayout(spec);
    expect(m.chainAt).toEqual({ col: 5, row: 2.5 });
    expect(m.piles[0]).toMatchObject({ noSlot: true, land: 'chain', at: { col: 6, row: 0 } });
    expect(mirrorLayout({ ...spec, chainAt: undefined as never }).chainAt).toBeUndefined();
  });
});

describe('overlapping hit-test and slotless positions (S3)', () => {
  const g = fakeQuickGame();
  const spec = g.layout(g.defaultOptions, 'portrait');

  it('the topmost card under the point wins (the covering card, not the covered one)', () => {
    const s = g.deal(1, g.defaultOptions);
    const L = computeLayout(spec, s, vp(360, 600));
    const p0 = L.piles.get('p0')!.slot;
    const p1 = L.piles.get('p1')!.slot;
    // a point inside both p0 (row 0) and p1 (row 0.5, covering it)
    const x = p1.x + L.cw * 0.75;
    const y = p1.y + L.ch * 0.1;
    expect(x).toBeGreaterThan(p0.x);
    expect(y).toBeLessThan(p0.y + L.ch);
    expect(hitTest(L, s, x, y)).toEqual({ pile: 'p1', index: 0 });
    // the visible top of p0 still hits p0
    expect(hitTest(L, s, p0.x + L.cw * 0.6, p0.y + 4)).toEqual({ pile: 'p0', index: 0 });
  });

  it('an emptied position is never hit; the point falls through to the card under it', () => {
    const s = g.deal(1, g.defaultOptions);
    (s.piles.waste as number[]).push((s.piles.p1 as number[]).pop() as number);
    const L = computeLayout(spec, s, vp(360, 600));
    const p1 = L.piles.get('p1')!.slot;
    // inside p1's empty slot and p0's card: p0
    expect(hitTest(L, s, p1.x + L.cw * 0.75, p1.y + L.ch * 0.1)).toEqual({ pile: 'p0', index: 0 });
    // inside p1's empty slot only (below p0): nothing (not "p1, -1")
    const h = hitTest(L, s, p1.x + L.cw * 0.2, p1.y + L.ch * 0.9);
    expect(h?.pile).not.toBe('p1');
  });

  it('non-overlapping layouts keep the nearest-slot rule; empty slotted piles still answer -1', () => {
    const s = g.deal(1, g.defaultOptions);
    (s.piles.waste as number[]).push(...(s.piles.stock as number[]).splice(0));
    const L = computeLayout({ ...spec, overlapping: undefined as never }, s, vp(360, 600));
    expect(L.overlapping).toBe(false);
    const st = L.piles.get('stock')!.slot;
    expect(hitTest(L, s, st.x + 5, st.y + 5)).toEqual({ pile: 'stock', index: -1 });
  });
});

describe('mini-board and launcher model (S14, S13)', () => {
  const g = fakeQuickGame();
  const spec = g.layout(g.defaultOptions, 'portrait');
  const saved = (s: GameState) => ({ piles: s.piles as Record<string, number[]>, faceUp: Array.from(s.faceUp).join('') });

  it('draws no slot for slotless positions and counts the cards left on the tableau', () => {
    const s = g.deal(1, g.defaultOptions);
    const m = miniBoard(spec, saved(s), 320, 212);
    expect(m.slots.map((x) => x.pile).sort()).toEqual(['stock', 'waste']);
    expect(m.tableauCards).toBe(4);
    // paint order = pile order: the covered p0 under p1
    expect(m.cards.map((c) => c.card)).toEqual([1, 3, 5, 0, 4, 2]);
    expect(m.tableauTop).toBeLessThan(m.height);
    expect(miniBoardSvg(m, t.launcher.games.split('')).match(/class="ms /g)).toHaveLength(2);
  });

  it('heroProgress("cleared"): "n von N Karten abgeräumt" from tableauCards', () => {
    const shelf: Pick<GameShelf, 'nCards' | 'progressUnit' | 'tableauCards'> = { nCards: 52, progressUnit: 'cleared', tableauCards: 28 };
    expect(heroProgress(shelf, { foundationCards: 0, totalCards: 52, tableauCards: 16 })).toEqual({ pct: 43, text: '12 von 28 Karten abgeräumt' });
    expect(heroProgress(shelf, { foundationCards: 0, totalCards: 52, tableauCards: 28 })?.text).toBe('0 von 28 Karten abgeräumt');
    // without the count it falls back to the foundation line (old callers)
    expect(heroProgress(shelf, { foundationCards: 4, totalCards: 52 })?.text).toBe('4 von 52 Karten abgelegt');
    expect(heroProgress({ nCards: 52 }, { foundationCards: 4, totalCards: 52, tableauCards: 3 })?.text).toBe('4 von 52 Karten abgelegt');
  });

  it('tile extras of result games: one line, the best result first (review D1: no best round beside it, never a best time)', () => {
    const d: StatsData = emptyStats();
    recordStarted(d, 'golf', 'wrap');
    recordFinished(d, 'golf', 'wrap', { score: 4, lowerIsBetter: true });
    recordStarted(d, 'golf', 'stop');
    recordFinished(d, 'golf', 'stop', { score: -2, lowerIsBetter: true });
    recordRound(d, 'golf', 'wrap', 21);
    const st = tileStats(d, 'golf', false, 'left');
    expect(st.bestResult).toBe(-2);
    expect(st.bestRound).toBe(21);
    expect(tileExtras(st, 'left')).toEqual(['Bestes Ergebnis −2']);
    expect(tileExtras({ ...st, bestResult: null }, 'left')).toEqual(['Beste Runde 21']);
    expect(tileExtras({ ...st, bestTimeMs: 20_000, streak: 3 }, 'left')).toEqual(['Bestes Ergebnis −2']);
    expect(tileExtras({ ...st, bestResult: null, bestRound: null, bestTimeMs: 20_000, streak: 3 }, 'left')).toEqual(['Serie 3']);
    expect(tileExtras({ ...st, bestResult: null, bestRound: null, bestTimeMs: 20_000, streak: 0 }, 'left')).toEqual([]);
    const tp = emptyStats();
    recordStarted(tp, 'tripeaks', 'wrap');
    recordFinished(tp, 'tripeaks', 'wrap', { score: 1240, lowerIsBetter: false });
    expect(tileExtras(tileStats(tp, 'tripeaks', false, 'points'), 'points')).toEqual(['Rekord 1.240 Punkte']);
    // classic games: no new fields, the same extras as before
    const k = tileStats(tp, 'klondike');
    expect('bestResult' in k).toBe(false);
    expect(tileExtras({ ...k, bestTimeMs: 61_000, streak: 3 })).toEqual(['Bestzeit 1:01', 'Serie 3']);
  });

  it('launcher sections by group (absent = classic), empty groups left out', () => {
    const e = (id: string, group?: 'classic' | 'quick'): GameEntry => ({ id, title: id, shelf: {} as GameShelf, load: async () => fakeGame(), ...(group ? { group } : {}) });
    expect(launcherSections([e('klondike'), e('freecell')]).map((x) => x.group)).toEqual(['classic']);
    const six = [e('klondike'), e('freecell'), e('spider', 'classic'), e('tripeaks', 'quick'), e('golf', 'quick'), e('pyramid', 'quick')];
    const secs = launcherSections(six);
    expect(secs.map((x) => [x.group, x.entries.map((y) => y.id)])).toEqual([
      ['classic', ['klondike', 'freecell', 'spider']],
      ['quick', ['tripeaks', 'golf', 'pyramid']],
    ]);
  });
});

describe('stats: results and rounds (S10, additive in schema v1)', () => {
  it('old data gets the new fields as 0 / null; repaired values stay sane', () => {
    const old = { played: 3, won: 1, streak: 0, bestStreak: 1, bestTimeMs: 90_000, fewestMoves: 80, bestScore: null, totalWinTimeMs: 90_000, timedWins: 1, lastPlayedAt: 1 };
    const v = normalizeVariant(old);
    expect(v).toMatchObject({ ...old, results: 0, resultSum: 0, bestResult: null, rounds: 0, bestRound: null });
    expect(normalizeVariant({ results: 2, resultSum: -3, bestResult: -4, rounds: 1, bestRound: 17 })).toMatchObject({ results: 2, resultSum: -3, bestResult: -4, rounds: 1, bestRound: 17 });
    // a best result without any result counted is dropped; garbage becomes 0 / null
    expect(normalizeVariant({ results: 0, resultSum: 5, bestResult: 5, rounds: 'x', bestRound: 3 })).toMatchObject({ results: 0, resultSum: 0, bestResult: null, rounds: 0, bestRound: null });
    expect(emptyVariant()).toMatchObject({ results: 0, resultSum: 0, bestResult: null, rounds: 0, bestRound: null });
    // the whole file still validates (an older build simply ignores the extra fields)
    const d = validateStats({ v: 1, games: { klondike: { draw1: old }, golf: { wrap: { ...old, results: 1, resultSum: 2, bestResult: 2 } } } });
    expect(d?.games.golf?.wrap?.bestResult).toBe(2);
    expect(d?.games.klondike?.draw1?.results).toBe(0);
  });

  it('recordFinished: streak 0, the result counts; best result by direction; restarted deals never set it', () => {
    const d = emptyStats();
    recordStarted(d, 'golf', 'wrap');
    recordWin(d, 'golf', 'wrap', { timeMs: 1000, moves: 30, result: { score: -1, lowerIsBetter: true } });
    expect(d.games.golf?.wrap?.streak).toBe(1);
    recordStarted(d, 'golf', 'wrap');
    expect(recordFinished(d, 'golf', 'wrap', { score: 5, lowerIsBetter: true, timeMs: 5000, moves: 40 })).toEqual({ newBestResult: false });
    const b = d.games.golf?.wrap;
    expect(b).toMatchObject({ played: 2, won: 1, streak: 0, results: 2, resultSum: 4, bestResult: -1, bestTimeMs: 1000, fewestMoves: 30 });
    expect(averageResult(b!)).toBe(2);
    recordStarted(d, 'golf', 'wrap');
    expect(recordFinished(d, 'golf', 'wrap', { score: -3, lowerIsBetter: true, countsForRecords: false })).toEqual({ newBestResult: false });
    expect(d.games.golf?.wrap?.bestResult).toBe(-1);
    recordStarted(d, 'golf', 'wrap');
    expect(recordFinished(d, 'golf', 'wrap', { score: -2, lowerIsBetter: true })).toEqual({ newBestResult: true });
    expect(d.games.golf?.wrap).toMatchObject({ results: 4, resultSum: -1, bestResult: -2 });
    // points: higher is better
    const p = emptyStats();
    expect(recordFinished(p, 'tripeaks', 'wrap', { score: 300, lowerIsBetter: false }).newBestResult).toBe(true);
    expect(recordFinished(p, 'tripeaks', 'wrap', { score: 200, lowerIsBetter: false }).newBestResult).toBe(false);
    const w = recordWin(p, 'tripeaks', 'wrap', { timeMs: 1, moves: 1, score: 900, result: { score: 900, lowerIsBetter: false } });
    expect(w.newBestResult).toBe(true);
    expect(p.games.tripeaks?.wrap).toMatchObject({ results: 3, resultSum: 1400, bestResult: 900, bestScore: 900 });
  });

  it('wins without a result (Klondike …) leave the new fields alone and say nothing about them', () => {
    const d = emptyStats();
    const rec = recordWin(d, 'klondike', 'draw1', { timeMs: 1000, moves: 100, score: 500 });
    expect('newBestResult' in rec).toBe(false);
    expect(d.games.klondike?.draw1).toMatchObject({ results: 0, resultSum: 0, bestResult: null, rounds: 0, bestRound: null });
  });

  it('recordRound counts rounds and keeps the lowest total', () => {
    const d = emptyStats();
    expect(recordRound(d, 'golf', 'wrap', 20)).toEqual({ newBestRound: true });
    expect(recordRound(d, 'golf', 'wrap', 25)).toEqual({ newBestRound: false });
    expect(recordRound(d, 'golf', 'wrap', -3)).toEqual({ newBestRound: true });
    expect(d.games.golf?.wrap).toMatchObject({ rounds: 3, bestRound: -3 });
  });

  it('totals merge results in both directions; the best round is always the lowest', () => {
    const d = emptyStats();
    recordFinished(d, 'g', 'a', { score: 4, lowerIsBetter: true });
    recordFinished(d, 'g', 'b', { score: 9, lowerIsBetter: true });
    recordRound(d, 'g', 'a', 30);
    recordRound(d, 'g', 'b', 12);
    expect(totals(d, 'g', true)).toMatchObject({ results: 2, resultSum: 13, bestResult: 4, rounds: 2, bestRound: 12 });
    expect(totals(d, 'g').bestResult).toBe(9);
    expect(totals(d, 'g', false).bestResult).toBe(9);
    // the default (higher is better) keeps the old behaviour for the old fields
    expect(totals(d, 'nothing')).toMatchObject({ results: 0, bestResult: null, bestRound: null });
  });
});

describe('Golf round record (S11, stats/round.ts)', () => {
  it('adds holes, knows the next hole, completes, totals', () => {
    let r = addHole(null, 'wrap', 3, 11, 4);
    expect(r).toEqual({ v: 1, variant: 'wrap', holes: 3, results: [{ seed: 11, score: 4 }] });
    expect(currentHole(r, 'wrap', 3)).toBe(2);
    expect(currentHole(null, 'wrap', 3)).toBe(1);
    r = addHole(r, 'wrap', 3, 12, -2);
    r = addHole(r, 'wrap', 3, 13, 7);
    expect(roundComplete(r)).toBe(true);
    expect(roundTotal(r)).toBe(9);
    // a complete round: the next hole starts a new one
    expect(currentHole(r, 'wrap', 3)).toBe(1);
    expect(addHole(r, 'wrap', 3, 14, 1).results).toEqual([{ seed: 14, score: 1 }]);
    // another variant or length starts fresh
    const r2 = addHole(null, 'wrap', 9, 1, 3);
    expect(currentHole(r2, 'stop', 9)).toBe(1);
    expect(currentHole(r2, 'wrap', 3)).toBe(1);
    expect(addHole(r2, 'stop', 9, 2, 5).results).toHaveLength(1);
    expect(addHole(r2, 'wrap', 9, 2, 5).results).toHaveLength(2);
  });

  it('is stored under round/<game> in the namespaced Kv; invalid data reads as null', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st, 'solitaire/');
    expect(roundKey('golf')).toBe('round/golf');
    expect(loadRound(kv, 'golf')).toBeNull();
    const r = addHole(null, 'wrap', 9, 4711, -1);
    saveRound(kv, 'golf', r);
    expect(st.getItem('solitaire/round/golf')).toBe(JSON.stringify(r));
    expect(loadRound(kv, 'golf')).toEqual(r);
    clearRound(kv, 'golf');
    expect(loadRound(kv, 'golf')).toBeNull();
    for (const bad of [null, 3, { v: 2 }, { v: 1, variant: 'x', holes: 0, results: [] }, { v: 1, variant: 'x', holes: 2, results: [{ seed: 1, score: 1 }, { seed: 2, score: 2 }, { seed: 3, score: 3 }] }, { v: 1, variant: 'x', holes: 9, results: [{ seed: 1.5, score: 1 }] }])
      expect(validateRound(bad)).toBeNull();
    st.setItem('solitaire/round/golf', '{"v":1,"variant":"wrap","holes":9,"results":[{"seed":"x"}]}');
    expect(loadRound(kv, 'golf')).toBeNull();
  });
});

describe('refusal texts, HUD tag, strings (S5, S6, S16)', () => {
  it('one toast per new refusal code', () => {
    expect(refusalText({ code: 'covered' })).toBe('Diese Karte ist noch bedeckt – erst die Karten darauf abräumen.');
    expect(refusalText({ code: 'kingStop' })).toBe('Auf einen König passt hier nichts – zieh eine Karte vom Stapel.');
    expect(refusalText({ code: 'noPair' })).toBe('Keine freie Karte ergibt mit dieser zusammen 13.');
    expect(refusalText({ code: 'stockEmpty' })).toBe('Der Stapel ist leer.');
  });

  it('hudTag: in a round the hole instead of the deal number (review D5), a non-default variant after it', () => {
    const g = fakeGame({ dealRange: { min: 1, max: 1_000_000 } });
    expect(hudTag(g, { level: 1 }, 4711)).toBe('Nr. 4.711');
    expect(hudTag(g, { level: 1 }, 4711, { n: 3, of: 9 })).toBe('Loch 3/9'); // review D5: only the hole
    expect(hudTag(g, { level: 2 }, 4711, { n: 9, of: 9 })).toBe('Loch 9/9 · Stufe 2');
    expect(hudTag(fakeGame(), { level: 1 }, 5, { n: 1, of: 9 })).toBe('Loch 1/9');
  });

  it('signed numbers use a real minus sign and never show "-0"', () => {
    expect(t.fmtSigned(-3)).toBe('−3');
    expect(t.fmtSigned(-1234)).toBe('−1.234');
    expect(t.fmtSigned(0)).toBe('0');
    expect(t.fmtSigned(-0)).toBe('0');
    expect(t.fmtSigned(21)).toBe('21');
    expect(t.win.cleared(3)).toBe('Alles abgeräumt – Ergebnis −3');
    expect(t.win.cleared(0)).toBe('Alles abgeräumt – Ergebnis 0');
    expect(t.over.left(1)).toBe('Noch 1 Karte übrig');
    expect(t.over.left(6)).toBe('Noch 6 Karten übrig');
    expect(t.over.points(1240)).toBe('1.240 Punkte');
    expect(t.over.deal('4.711', 'Ohne Rundlauf')).toBe('Spiel Nr. 4.711 · Ohne Rundlauf');
    expect(t.round.next(4, 9)).toBe('Nächstes Loch (4 von 9)');
    expect(t.round.done(-2)).toBe('Runde beendet – Gesamt −2');
    expect(t.launcher.bestRound(21)).toBe('Beste Runde 21');
    expect(t.board.chain(5)).toBe('Kette 5');
    expect(t.hud.hole(3, 9)).toBe('Loch 3/9');
  });
});

describe('chain sound and vibration (S9)', () => {
  it('the n-th link plays the n-th foundation note, capped at the 13th; no suit detune', () => {
    expect(chainHz(1)).toBeCloseTo(midiToHz(72), 6);
    expect(chainHz(5)).toBeCloseTo(midiToHz(FOUNDATION_NOTES[4] as number), 6);
    expect(chainHz(13)).toBeCloseTo(midiToHz(100), 6);
    expect(chainHz(40)).toBeCloseTo(midiToHz(100), 6);
    expect(chainHz(0)).toBeCloseTo(midiToHz(72), 6);
    expect(chainHz(NaN)).toBeCloseTo(midiToHz(72), 6);
    for (let n = 1; n < 13; n++) expect(chainHz(n + 1)).toBeGreaterThan(chainHz(n));
    expect(feedbackParams('chain', { count: 3 })).toEqual({ hz: chainHz(3) });
    expect(feedbackParams('chain', {})).toEqual({ hz: chainHz(1) });
  });

  it('uses the foundation recipe, is silent on undo and the deal, vibrates [14] for the player only', () => {
    expect(soundFor('chain')).toEqual({ recipe: 'foundation', gain: 1 });
    expect(soundFor('chain', 'auto')).toEqual({ recipe: 'foundation', gain: 0.75 });
    expect(soundFor('chain', 'undo')).toBeNull();
    expect(soundFor('chain', 'deal')).toBeNull();
    expect(VIBRATION.chain).toEqual([14]);
    expect(vibrationFor('chain')).toEqual([14]);
    expect(vibrationFor('chain', 'auto')).toBeNull();
    expect(vibrationFor('chain', 'player', 'off')).toBeNull();
  });

  it('motion tokens of the quick games', () => {
    expect(MOTION).toMatchObject({ pairStagger: 50, chainPop: 160, scorePop: 650, overDelay: 800 });
  });
});

describe('ownTap tap flow (S5, app/game/tap-flow.ts)', () => {
  const g = fakeQuickGame();
  const o = g.defaultOptions;
  const decide = (s: GameState, pile: string, index: number, extra: { selection?: { pile: string; index: number } | null; hint?: Parameters<typeof ownTapDecision>[0]['hint'] } = {}) =>
    ownTapDecision({ game: g, s, o, selection: extra.selection ?? null, pile, index, kind: g.layout(o, 'portrait').piles.find((p) => p.id === pile)?.kind, hint: extra.hint ?? null });

  it('a playable card plays at once; a covered face-up card is refused (whyNot "covered"); nothing for empty piles', () => {
    const s = g.deal(1, o);
    expect(decide(s, 'p1', 0)).toEqual({ do: 'play', move: { t: 'move', from: 'p1', index: 0, to: 'waste' }, hinted: false, clear: false });
    expect(decide(s, 'p0', 0)).toEqual({ do: 'refuse', clear: false });
    expect(g.whyNot?.(s, 'p0', 0, null, o)).toEqual({ code: 'covered' });
    expect(decide(s, 'p1', -1)).toEqual({ do: 'nothing', clear: false });
    // a face-down card: no reaction
    s.faceUp[1] = 0;
    expect(decide(s, 'p0', 0).do).toBe('nothing');
  });

  it('"select" with two or more partners marks them as targets; the next tap on one plays the pair; the same card deselects', () => {
    const s = g.deal(1, o);
    const d = decide(s, 'p2', 0);
    expect(d).toEqual({ do: 'select', targets: ['p1', 'p3'], clear: false });
    // a single free partner pairs at once
    const one = g.deal(1, o);
    (one.piles.waste as number[]).push((one.piles.p3 as number[]).pop() as number);
    expect(decide(one, 'p2', 0)).toMatchObject({ do: 'play', move: { t: 'move', from: 'p2', index: 0, to: 'p1' } });
    // with a selection: the selected card deselects, a target plays, anything else is a fresh tap
    const sel = { pile: 'p2', index: 0 };
    expect(decide(s, 'p2', 0, { selection: sel })).toEqual({ do: 'nothing', clear: true });
    expect(decide(s, 'p3', 0, { selection: sel })).toEqual({ do: 'play', move: { t: 'move', from: 'p2', index: 0, to: 'p3' }, hinted: false, clear: true });
    expect(decide(s, 'p1', 0, { selection: sel })).toMatchObject({ do: 'play', move: { from: 'p2', to: 'p1' }, clear: true });
    // a tap elsewhere: the selection goes, the tap counts on its own (the waste top cannot move:
    // nothing, a tap on the waste is no mistake, review D6)
    expect(decide(s, 'waste', 0, { selection: sel })).toEqual({ do: 'nothing', clear: true });
    expect(decide(s, 'p0', 0, { selection: sel })).toEqual({ do: 'refuse', clear: true });
  });

  it('a tap on the hinted card or on the top card of its target plays the hint', () => {
    const s = g.deal(1, o);
    (s.piles.waste as number[]).push((s.piles.p1 as number[]).pop() as number);
    const hint = { t: 'move' as const, from: 'p2', index: 0, to: 'p0' };
    expect(decide(s, 'p0', 0, { hint })).toEqual({ do: 'play', move: hint, hinted: true, clear: false });
    expect(decide(s, 'p2', 0, { hint })).toEqual({ do: 'play', move: hint, hinted: true, clear: false });
    // a stale (illegal) hint is ignored: p2 has two partners (p0, p3) again
    const stale = { t: 'move' as const, from: 'p2', index: 0, to: 'p1' };
    expect(decide(s, 'p2', 0, { hint: stale })).toEqual({ do: 'select', targets: ['p0', 'p3'], clear: false });
  });

  it('foundations never react', () => {
    const s = g.deal(1, o);
    expect(ownTapDecision({ game: g, s, o, selection: null, pile: 'waste', index: 0, kind: 'foundation', hint: null })).toEqual({ do: 'nothing', clear: false });
  });
});

describe('GameSession with a quick game (S1)', () => {
  it('tapResult passes "select" on; tapAction (old callers) sees null for it', () => {
    const g = fakeQuickGame({ tapAction: () => 'select' });
    const ss = GameSession.deal(g, 1, g.defaultOptions);
    expect(ss.tapResult('p2', 0)).toBe('select');
    expect(ss.tapAction('p2', 0)).toBeNull();
    const plain = GameSession.deal(fakeQuickGame(), 1, g.defaultOptions);
    expect(plain.tapAction('p1', 0)).toEqual({ t: 'move', from: 'p1', index: 0, to: 'waste' });
    expect(plain.tapResult('stock', 1)).toEqual({ t: 'draw' });
  });

  it('isOver is exact for the fake; result, chain and holes are hooks', () => {
    const g = fakeQuickGame();
    const o = g.defaultOptions;
    const ss = GameSession.deal(g, 1, o);
    expect(g.isOver?.(ss.state, o)).toBe(false);
    expect(ss.play({ t: 'move', from: 'p1', index: 0, to: 'waste' })).not.toBeNull(); // 3 on 2
    expect(g.chain?.(ss.state, o)).toBe(1);
    expect(ss.score()).toBe(10);
    ss.play({ t: 'draw' }); // 4, the stock is empty
    expect(g.chain?.(ss.state, o)).toBe(0);
    expect(ss.state.piles.stock).toEqual([]);
    // pairs are still possible: not over
    expect(g.isOver?.(ss.state, o)).toBe(false);
    // only p0 (1) left with 4 on the waste and nothing to draw: over, not won
    const end = createState(6, QUICK_PILES);
    (end.piles.p0 as number[]).push(1);
    (end.piles.waste as number[]).push(0, 2, 3, 5, 4);
    end.faceUp.fill(1);
    expect(g.isOver?.(end, o)).toBe(true);
    expect(g.isWon(end)).toBe(false);
    expect(g.holes?.({ level: 2 })).toBe(3);
    expect(g.holes?.(o)).toBe(0);
    expect(QUICK_PILES).toEqual(g.pileIds(o));
  });
});
