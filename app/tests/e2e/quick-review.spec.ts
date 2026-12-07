/**
 * Phase 6 review fixes (docs/analyse/schnelle-spiele.md §17): every test here failed before its fix.
 * R = rules/robustness review, D = UX review defects, P = UX review polish.
 */
import { expect, test, type Page } from '@playwright/test';
import * as GOLF from '../../src/games/golf/rules';
import * as PYR from '../../src/games/pyramid/rules';
import * as TP from '../../src/games/tripeaks/rules';
import { PREFIX, load, openGame, pile, presetSettings, settle, state } from './helpers';
import { clearFx, clearToast, fxLog, golden, layout, overSheet, quickPos, sheetText, storedStats, tapAt, tapSlot, toastText, winSheet } from './quick-helpers';

const g = golden;
const GOLF_IDS = GOLF.pileIds({ kings: 'wrap', round: false });
const PYR_IDS = PYR.pileIds({ passes: 3 });
const TP_IDS = TP.pileIds({ wrap: true });

/** Golf: the stock is empty; ♥2 is the last card that plays, then ♣6 and ♦9 stay (result 2). */
const GOLF_LAST = quickPos(GOLF_IDS, { t0: ['6C', '2H'], t1: ['9D'], waste: ['3S'] }, { rest: 'waste', fresh: true });
/** Golf: ♠4 on ♥5 clears the board with two cards in the stock: result −2. */
const GOLF_NEAR_WON = quickPos(GOLF_IDS, { t0: ['4S'], waste: ['5H'], stock: ['2C', '3C'] }, { rest: 'waste' });
/** Pyramide, one pass: ♠6 + ♥7 is the last pair; ♥A stays (410 points). */
const PYR_LAST_PAIR = quickPos(PYR_IDS, { p0: ['AH'], open: ['6S'], waste: ['2C', '7H'] }, { rest: 'out', counters: { pass: 1, score: 400, chain: 0 } });
/** TriPeaks: ♥Q is the last card; ♠K on the waste; three cards in the stock (1.680 points). */
const TP_NEAR_WON = quickPos(TP_IDS, { p0: ['QH'], waste: ['KS'], stock: ['2C', '3C', '4C'] }, { rest: 'waste', counters: { score: 1200, chain: 2 } });
/** TriPeaks: ♣6, ♦7, ♥8 play on ♠5 in a chain of three (♠D stays face down under ♥K); two cards in the stock. */
const TP_CHAIN3 = quickPos(TP_IDS, { p0: ['#QS'], p1: ['6C'], p2: ['7D'], p3: ['8H'], p4: ['KH'], waste: ['5S'], stock: ['2C', '3C'] }, { rest: 'waste' });

async function presetRound(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    const s = JSON.parse(localStorage.getItem(key) ?? '{"v":1,"global":{"autoPlay":"off"},"games":{}}');
    s.games.golf = { kings: 'wrap', round: true };
    localStorage.setItem(key, JSON.stringify(s));
  }, PREFIX + 'settings');
}

async function presetStats(page: Page, games: Record<string, Record<string, Record<string, number | null>>>): Promise<void> {
  await page.addInitScript(([key, d]) => localStorage.setItem(key as string, JSON.stringify({ v: 1, games: d })), [PREFIX + 'stats', games] as const);
}

const storedRound = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'round/golf');

test.describe('Quick games: review fixes', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('R1 Golf round: "Partie neu starten" on the over sheet retries the hole (same deal, same hole, nothing added); the HUD says only "Loch 1/9" (D5)', async ({ page }) => {
    await presetRound(page);
    await openGame(page, 5, 'golf');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Loch 1/9');
    await load(page, GOLF_LAST, { kings: 'wrap', round: true });
    await tapAt(page, g('2H'), 0.5);
    const d = await overSheet(page);
    expect((await storedRound(page)).results).toEqual([{ seed: 5, score: 2 }]);
    await expect(d.locator('#over-restart')).toHaveText('Partie neu starten');
    await d.locator('#over-restart').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Loch 1/9');
    expect((await storedRound(page)).results).toEqual([]);
    expect((await state(page)).moves).toBe(0);
    // the same deal again (Nr. 5): the golden columns of deal 5
    const golden5 = GOLF.deal(5, { kings: 'wrap', round: true });
    expect(pile(await state(page), 't0')).toEqual(golden5.piles.t0);
  });

  test('R1 Golf round: "Partie neu starten" from the menu after "Ansehen" retries the hole too (nothing added)', async ({ page }) => {
    await presetRound(page);
    await openGame(page, 5, 'golf');
    await load(page, GOLF_LAST, { kings: 'wrap', round: true });
    await tapAt(page, g('2H'), 0.5);
    const d = await overSheet(page);
    expect((await storedRound(page)).results).toEqual([{ seed: 5, score: 2 }]);
    await d.locator('#over-look').click();
    await expect(page.locator('dialog[data-dialog=over]')).toHaveCount(0);
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-restart').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Loch 1/9');
    expect((await storedRound(page)).results).toEqual([]);
    expect((await state(page)).moves).toBe(0);
  });

  test('R1 Golf round: after hole 9 the over sheet offers no retry (the round is counted)', async ({ page }) => {
    await presetRound(page);
    await page.addInitScript((k) => {
      const results = Array.from({ length: 8 }, (_, i) => ({ seed: 100 + i, score: 3 }));
      localStorage.setItem(k, JSON.stringify({ v: 1, variant: 'wrap', holes: 9, results }));
    }, PREFIX + 'round/golf');
    await openGame(page, 5, 'golf');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Loch 9/9');
    await load(page, GOLF_LAST, { kings: 'wrap', round: true });
    await tapAt(page, g('2H'), 0.5);
    const d = await overSheet(page);
    await expect(d.locator('[data-over=round-done]')).toHaveText('Runde beendet – Gesamt 26');
    await expect(d.locator('#over-new')).toHaveText('Neue Runde');
    await expect(d.locator('#over-restart')).toHaveCount(0);
    expect((await storedStats(page, 'golf'))?.wrap).toMatchObject({ rounds: 1, bestRound: 26 });
  });

  test('R2 Pyramide: a stock tap with no passes left says so, also when the open card is empty', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    const pos = quickPos(PYR_IDS, { p0: ['5S'], p1: ['8H'], p2: ['QC'], waste: ['2C', '3C'], stock: [] }, { rest: 'out', counters: { pass: 1, score: 0, chain: 0 } });
    await load(page, pos, { passes: 1 });
    await clearToast(page);
    await tapSlot(page, 'stock');
    await expect(toastText(page)).toHaveText('Keine Durchgänge mehr – der Stapel kann nicht mehr umgedreht werden.');
  });

  test('R5 "Neuer Rekord!" only for a result better than every variant\'s best (not for the first game of a new variant)', async ({ page }) => {
    await presetStats(page, { pyramid: { p3: { played: 2, won: 0, results: 2, resultSum: 800, bestResult: 500 } } });
    await openGame(page, 1, 'pyramid');
    await load(page, PYR_LAST_PAIR, { passes: 1 });
    await tapAt(page, g('6S'), 0.5);
    const d = await overSheet(page);
    await expect(d.locator('[data-over=result]')).toHaveText('410 Punkte');
    await expect(d.locator('[data-over=record]')).toHaveCount(0);
    expect((await storedStats(page, 'pyramid'))?.p1).toMatchObject({ results: 1, bestResult: 410 });
  });

  test('R5 a result better than the best of all variants is a record, also as the first of its variant', async ({ page }) => {
    await presetStats(page, { pyramid: { p3: { played: 2, won: 0, results: 2, resultSum: 500, bestResult: 300 } } });
    await openGame(page, 1, 'pyramid');
    await load(page, PYR_LAST_PAIR, { passes: 1 });
    await tapAt(page, g('6S'), 0.5);
    const d = await overSheet(page);
    await expect(d.locator('[data-over=record]')).toHaveText('Neuer Rekord!');
  });

  test('R6 Golf: a win stores no points record (bestScore stays empty, the result is the record)', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await load(page, GOLF_NEAR_WON);
    await tapAt(page, g('4S'), 0.5);
    await winSheet(page);
    expect((await storedStats(page, 'golf'))?.wrap).toMatchObject({ won: 1, bestResult: -2, bestScore: null });
  });

  test('D3 win sheet: the result is the hero line right after the deal; no time / move records in score games', async ({ page }) => {
    // an earlier, slower win: before the fix this win said "Neue Bestzeit!" and "So wenige Züge wie noch nie!"
    await presetStats(page, { tripeaks: { wrap: { played: 1, won: 1, bestTimeMs: 999_000, fewestMoves: 999, timedWins: 1, totalWinTimeMs: 999_000, results: 1, resultSum: 900, bestResult: 900, bestScore: 900 } } });
    await openGame(page, 1, 'tripeaks');
    await load(page, TP_NEAR_WON);
    await tapAt(page, g('QH'), 0.5);
    const d = await winSheet(page);
    const res = d.locator('[data-win=result]');
    await expect(res).toHaveText('1.680 Punkte');
    await expect(res).toHaveClass(/\bresult\b/);
    expect(await res.evaluate((e) => (e.previousElementSibling as HTMLElement | null)?.dataset.win)).toBe('deal');
    const text = await sheetText(d);
    expect(text).not.toContain('Neue Bestzeit!');
    expect(text).not.toContain('So wenige Züge wie noch nie!');
    expect(text).toContain('Neuer Rekord!');
    // the hero line is set large (like the over sheet's result)
    const big = await res.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    const summary = await d.locator('[data-win=summary]').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(big).toBeGreaterThan(summary);
  });

  test('D4 Pyramide: a draw sounds and buzzes once (the open card going to the waste is part of the draw)', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await clearFx(page);
    await tapSlot(page, 'stock');
    const log = (await fxLog(page)).filter((x) => x.cause === 'player');
    expect(log.filter((x) => x.e === 'place')).toEqual([]);
    expect(log.filter((x) => x.e === 'draw')).toHaveLength(1);
    expect(log.filter((x) => x.vibrate && x.vibrate.length)).toHaveLength(1);
  });

  test('D5 HUD at 320 px with Großdruck: quick games drop the move counter before the words "Zeit" and "Punkte"', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    // Großdruck, as in the review (its HUD read "0:21 50 1.150 Nr. 617")
    await page.addInitScript((key) => {
      const s = JSON.parse(localStorage.getItem(key) ?? '{"v":1,"global":{},"games":{}}');
      s.global.largePrint = true;
      localStorage.setItem(key, JSON.stringify(s));
    }, PREFIX + 'settings');
    await openGame(page, 617, 'tripeaks');
    const pos = quickPos(TP_IDS, { p0: ['6C'], waste: ['5S'], stock: ['2C', '3C'] }, { rest: 'waste', counters: { score: 1150, chain: 0 }, moves: 50 });
    await load(page, pos);
    await expect(page.locator('[data-hud=score]')).toHaveText('1.150');
    const hud = await page.evaluate(() => {
      const vis = (el: Element | null | undefined) => !!el && (el as HTMLElement).getBoundingClientRect().width > 2;
      const span = (b: string) => document.querySelector(`[data-hud=${b}]`)?.parentElement;
      return {
        timeLbl: vis(span('time')?.querySelector('.lbl')),
        scoreLbl: vis(span('score')?.querySelector('.lbl')),
        moves: vis(span('moves')),
        tagCut: (() => {
          const t = document.querySelector('[data-hud=variant]') as HTMLElement;
          return t.scrollWidth > t.clientWidth + 0.5;
        })(),
      };
    });
    expect(hud).toEqual({ timeLbl: true, scoreLbl: true, moves: false, tagCut: false });
  });

  test('D5 HUD at 320 px, Golf round "Loch 1/9 · Ohne Rundlauf": the moves go, then the word "Zeit"; "Rest" keeps its word, nothing is cut', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addInitScript((key) => {
      const s = JSON.parse(localStorage.getItem(key) ?? '{"v":1,"global":{},"games":{}}');
      s.games.golf = { kings: 'queen', round: true };
      localStorage.setItem(key, JSON.stringify(s));
    }, PREFIX + 'settings');
    await openGame(page, 987654, 'golf');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Loch 1/9 · Ohne Rundlauf');
    const hud = await page.evaluate(() => {
      const el = document.querySelector('.hud') as HTMLElement;
      const t = el.querySelector('.tag') as HTMLElement;
      return {
        rungs: ['tight', 'lean', 'clock', 'bare'].filter((c) => el.classList.contains(c)),
        words: [...el.querySelectorAll('.lbl')].map((e) => [e.textContent?.trim(), e.getBoundingClientRect().width > 1 && (e.parentElement as Element).getBoundingClientRect().width > 1]),
        tagCut: t.scrollWidth > t.clientWidth + 0.5,
      };
    });
    expect(hud).toEqual({
      rungs: ['tight', 'lean', 'clock'],
      words: [
        ['Zeit', false],
        ['Züge', false],
        ['Rest', true],
      ],
      tagCut: false,
    });
  });

  test('D6 TriPeaks: a tap on the waste does nothing (no shake, no "nope")', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await clearFx(page);
    await tapAt(page, g('KS'), 0.5);
    expect((await fxLog(page)).filter((x) => x.e === 'nope')).toEqual([]);
    expect(await page.locator('.card.nope').count()).toBe(0);
  });

  test('D1 launcher at 360 px: quick tiles show one extra (no best time), the rate fits one line, both tiles of a row are equally tall', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await presetStats(page, {
      tripeaks: { wrap: { played: 5, won: 2, bestTimeMs: 20_000, fewestMoves: 40, timedWins: 2, totalWinTimeMs: 50_000, results: 5, resultSum: 4000, bestResult: 1470, streak: 0 } },
      golf: { wrap: { played: 4, won: 1, bestTimeMs: 61_000, fewestMoves: 30, timedWins: 1, totalWinTimeMs: 61_000, results: 4, resultSum: 9, bestResult: -3, rounds: 1, bestRound: 21 } },
    });
    await page.goto('/?test=1#/');
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    const tp = page.locator('.tile[data-game=tripeaks] .tile-stats');
    const gf = page.locator('.tile[data-game=golf] .tile-stats');
    await expect(tp).toContainText('5 Spiele · Rekord 1.470 Punkte');
    await expect(gf).toContainText('4 Spiele · Bestes Ergebnis −3');
    await expect(tp).not.toContainText('Bestzeit');
    await expect(gf).not.toContainText('Beste Runde');
    for (const st of [tp, gf]) {
      const r = await st.locator('.rate').evaluate((e) => ({ h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).fontSize) * 1.6 }));
      expect(r.h).toBeLessThan(r.lh * 1.25);
    }
    const hTp = (await page.locator('.tile[data-game=tripeaks]').boundingBox())!.height;
    const hGf = (await page.locator('.tile[data-game=golf]').boundingBox())!.height;
    expect(Math.abs(hTp - hGf)).toBeLessThan(1.5);
  });

  test('P3 nudge: when nothing on the board plays, the stock glows softly after a pause; the draw ends it', async ({ page }) => {
    await openGame(page, 1, 'tripeaks'); // ♠K on the waste: no base card fits
    const top = pile(await state(page), 'stock').at(-1) as number;
    const card = page.locator(`[data-card="${top}"]`);
    await expect(card).not.toHaveClass(/\bnudge\b/);
    await expect(card).toHaveClass(/\bnudge\b/, { timeout: 4000 });
    await tapSlot(page, 'stock');
    await expect(page.locator('.nudge')).toHaveCount(0);
  });

  test('P3 no nudge while a card on the board plays', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await load(page, TP_CHAIN3);
    await page.waitForTimeout(2200);
    await expect(page.locator('.nudge')).toHaveCount(0);
  });

  test('P5 Pyramide "Abgeräumt": removed cards rest dimmed under a label with a count; "+n" rises where the cards were', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    // ♥K at the left end of the base row (p21, far from "Abgeräumt" in the corner) goes alone
    const edge = { p0: ['AH'], p1: ['QS'], p3: ['JS'], p6: ['TS'], p10: ['9S'], p15: ['8S'], p21: ['KH'] };
    const pos = quickPos(PYR_IDS, { ...edge, open: ['2D'], waste: [], stock: ['3C', '4C', '5C'] }, { rest: 'out', counters: { pass: 1, score: 0, chain: 0 } });
    await load(page, pos);
    const before = (await layout(page))!;
    await tapAt(page, g('KH'), 0.5);
    const pop = page.locator('.score-pop');
    await expect(pop).toHaveCount(1);
    const c = await pop.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const from = before.piles.p21!.slot;
    const out = before.piles.out!.slot;
    const dist = (r: { x: number; y: number; w: number; h: number }) => Math.hypot(c.x - (r.x + r.w / 2), c.y - (r.y + r.h / 2));
    expect(dist(from)).toBeLessThan(dist(out));
    await settle(page);
    await expect(page.locator(`[data-card="${g('KH')}"]`)).toHaveClass(/\bspent\b/);
    await expect(page.locator('.slot[data-pile=out] .slot-cap')).toHaveText('Abgeräumt');
    const n = pile(await state(page), 'out').length;
    await expect(page.locator('.count-badge[data-pile=out]')).toHaveText(String(n));
  });

  test('P6 chain end: a chain of three stays readable for a moment after the draw before it fades', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await load(page, TP_CHAIN3);
    await tapAt(page, g('6C'), 0.3);
    await tapAt(page, g('7D'), 0.3);
    await tapAt(page, g('8H'), 0.7);
    await expect(page.locator('.chain-pill')).toHaveText('Kette 3');
    await tapSlot(page, 'stock');
    const pill = page.locator('.chain-pill');
    const r = await pill.evaluate((e) => ({ hidden: (e as HTMLElement).hidden, text: e.textContent, ms: Math.max(0, ...e.getAnimations({ subtree: true }).map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0))) }));
    expect(r).toMatchObject({ hidden: false, text: 'Kette 3' });
    expect(r.ms).toBeGreaterThanOrEqual(700);
    await expect(page.locator('.chain-pill:not([hidden])')).toHaveCount(0, { timeout: 3000 });
  });

  test('P10 Golf: an emptied column leaves no outline', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await load(page, GOLF_NEAR_WON);
    await expect(page.locator('.slot[data-pile=t1]')).toHaveCount(0);
  });
});
