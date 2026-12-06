/** Phase 6: Golf in the app (docs/analyse/schnelle-spiele.md §15 "Integration"). */
import { expect, test } from '@playwright/test';
import { DEFAULT_OPTIONS } from '../../src/games/golf/options';
import { deal, pileIds } from '../../src/games/golf/rules';
import { PREFIX, load, openGame, pile, presetSettings, settle, state } from './helpers';
import { audit, clearFx, clearToast, expectInViewport, fxLog, golden, layout, overSheet, quickPos, sheetText, storedStats, tapAt, tapSlot, toastText, winSheet } from './quick-helpers';

const IDS = pileIds(DEFAULT_OPTIONS);
const g = golden;
const TABLEAU = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'];

/** ♠4 and ♣3 play on ♥5 in a chain; ♦6 lies under ♣9. */
const PLAY = quickPos(IDS, { t0: ['QH', '3C', '4S'], t1: ['6D', '9C'], t2: ['KS'], t3: ['2D'], t4: ['JH'], t5: ['8C'], t6: ['TD'], waste: ['5H'] });
/** Classic kings: ♠K on the waste, ♥D on top of a column. */
const KING_STOP = quickPos(IDS, { t0: ['QH'], t1: ['4C'], waste: ['KS'] });
/** The stock is empty; ♥2 is the last card that plays, then ♣6 and ♦9 stay. */
const LAST_MOVE = quickPos(IDS, { t0: ['6C', '2H'], t1: ['9D'], waste: ['3S'] }, { rest: 'waste', fresh: true });
/** ♠4 on ♥5 clears the board with two cards in the stock: result −2. */
const NEAR_WON = quickPos(IDS, { t0: ['4S'], waste: ['5H'], stock: ['2C', '3C'] }, { rest: 'waste' });

async function presetRound(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript((key) => {
    const s = JSON.parse(localStorage.getItem(key) ?? '{"v":1,"global":{"autoPlay":"off"},"games":{}}');
    s.games.golf = { kings: 'wrap', round: true };
    localStorage.setItem(key, JSON.stringify(s));
  }, PREFIX + 'settings');
}

test.describe('Golf', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('deal Nr. 1: golden columns, all face up, "Rest 35"; the board fits the screen', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 1');
    await expect(page.locator('[data-hud=score]')).toHaveText('35');
    await expect(page.locator('.hud')).toContainText('Rest');
    const s = await state(page);
    const golden1 = deal(1, DEFAULT_OPTIONS);
    for (const id of IDS) expect(pile(s, id), id).toEqual(golden1.piles[id]);
    expect(pile(s, 't0').map(String)).toEqual(['QH', '3C', 'QS', '2D', 'KS'].map((x) => String(g(x))));
    expect(pile(s, 'waste')).toEqual([g('5H')]);
    expect(pile(s, 'stock')).toHaveLength(16);
    for (const t of TABLEAU) for (const c of pile(s, t)) expect(s.faceUp[c]).toBe('1');
    await expectInViewport(page);
    // landscape: waste and stock in a column right of the tableau; portrait: below it
    const L = await layout(page);
    if (L!.orientation === 'landscape') expect(L!.piles.waste!.slot.x).toBeGreaterThan(L!.piles.t6!.slot.x);
    else expect(L!.piles.waste!.slot.y).toBeGreaterThan(L!.piles.t0!.slot.y + L!.ch * 2);
    expect(await audit(page)).toEqual([]);
  });

  test('tap plays a column top: a chain of two with the pill; "Rest" counts down; a covered card says why; a mismatch only shakes', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await load(page, PLAY);
    await clearFx(page);
    await tapAt(page, g('4S'), 0.5);
    await tapAt(page, g('3C'), 0.5);
    const s = await state(page);
    expect(pile(s, 'waste').slice(-2)).toEqual([g('4S'), g('3C')]);
    expect(s.counters.chain).toBe(2);
    await expect(page.locator('[data-hud=score]')).toHaveText('8');
    await expect(page.locator('.chain-pill')).toHaveText('Kette 2');
    expect((await fxLog(page)).filter((x) => x.e === 'chain').map((x) => x.count)).toEqual([1, 2]);
    // ♦6 under ♣9: covered
    await tapAt(page, g('6D'), 0.12);
    await expect(toastText(page)).toHaveText('Diese Karte ist noch bedeckt – erst die Karten darauf abräumen.');
    await clearToast(page);
    // ♥D on ♣3: no toast, only "nope"
    await clearFx(page);
    await tapAt(page, g('QH'), 0.5);
    expect((await fxLog(page)).some((x) => x.e === 'nope')).toBe(true);
    await expect(toastText(page)).toHaveCount(0);
    // a draw ends the chain
    await tapSlot(page, 'stock');
    await expect(page.locator('.chain-pill:not([hidden])')).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });

  test('classic kings: nothing goes on a King, and the toast says to draw', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await load(page, KING_STOP, { kings: 'stop', round: false });
    await tapAt(page, g('QH'), 0.5);
    await expect(toastText(page)).toHaveText('Auf einen König passt hier nichts – zieh eine Karte vom Stapel.');
    expect(pile(await state(page), 't0')).toEqual([g('QH')]);
  });

  test('the end: "Der Stapel ist leer.", "Keine Züge mehr – Noch 2 Karten übrig", recorded; the tile and the stats show the best result', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await load(page, LAST_MOVE);
    await tapSlot(page, 'stock');
    await expect(toastText(page)).toHaveText('Der Stapel ist leer.');
    await clearToast(page);
    await tapAt(page, g('2H'), 0.5);
    const d = await overSheet(page);
    await expect(d.locator('[data-over=result]')).toHaveText('Noch 2 Karten übrig');
    await expect(d.locator('[data-over=cleared]')).toHaveCount(0);
    await expect(d.locator('[data-over=scorecard]')).toHaveCount(0);
    expect((await storedStats(page, 'golf'))?.wrap).toMatchObject({ results: 1, resultSum: 2, bestResult: 2, won: 0 });
    await expect(page.locator('[data-action=undo]')).toBeDisabled();
    await d.locator('#over-home').click();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-action=resume]')).toHaveCount(0);
    await expect(page.locator('.tile[data-game=golf] .tile-stats')).toContainText('Bestes Ergebnis 2');
    await page.locator('.lhead [data-action=stats]').click();
    const st = page.locator('dialog[data-dialog=stats]');
    await expect(st).toBeVisible();
    await st.locator('[data-setting=stats-game] [data-value=golf]').click();
    await expect(page.locator('dialog[data-dialog=stats] h2')).toHaveText('Statistik · Golf');
    await expect(page.locator('dialog[data-dialog=stats] [data-stat=bestResult] b')).toHaveText('2');
    await expect(page.locator('dialog[data-dialog=stats] [data-stat=bestResult] span')).toHaveText('Bestes Ergebnis');
  });

  test('win: "Alles abgeräumt – Ergebnis −2", the stock turns face up', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await load(page, NEAR_WON);
    await tapAt(page, g('4S'), 0.5);
    const s = await state(page);
    expect(s.won).toBe(true);
    for (const c of pile(s, 'stock')) expect(s.faceUp[c]).toBe('1');
    const d = await winSheet(page);
    await expect(d.locator('[data-win=result]')).toHaveText('Alles abgeräumt – Ergebnis −2');
    expect((await storedStats(page, 'golf'))?.wrap).toMatchObject({ won: 1, results: 1, bestResult: -2 });
  });

  test('a round over 9 holes: hole 1 ends "Keine Züge mehr", hole 2 is won; the scorecard adds up; the HUD says the hole', async ({ page }) => {
    await presetRound(page);
    await openGame(page, 5, 'golf');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Loch 1/9');
    await load(page, LAST_MOVE, { kings: 'wrap', round: true });
    await tapAt(page, g('2H'), 0.5);
    let d = await overSheet(page);
    let card = d.locator('[data-over=scorecard]');
    await expect(card.locator('caption')).toHaveText('Runde über 9 Löcher');
    await expect(card.locator('td[data-hole="1"]')).toHaveText('2');
    await expect(card.locator('td.sum')).toHaveText('2');
    await expect(d.locator('#over-new')).toHaveText('Nächstes Loch (2 von 9)');
    await d.locator('#over-new').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Loch 2/9');
    await load(page, NEAR_WON, { kings: 'wrap', round: true });
    await tapAt(page, g('4S'), 0.5);
    d = await winSheet(page);
    card = d.locator('[data-over=scorecard]');
    await expect(card.locator('td[data-hole="1"]')).toHaveText('2');
    await expect(card.locator('td[data-hole="2"]')).toHaveText('−2');
    await expect(card.locator('td.sum')).toHaveText('0');
    await expect(d.locator('#win-new')).toHaveText('Nächstes Loch (3 von 9)');
    expect(await sheetText(d)).toContain('Alles abgeräumt – Ergebnis −2');
    const round = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'round/golf');
    expect(round).toMatchObject({ v: 1, variant: 'wrap', holes: 9 });
    expect(round.results.map((r: { score: number }) => r.score)).toEqual([2, -2]);
  });

  test('resume after a reload: the columns, the waste and the chain are back', async ({ page }) => {
    await openGame(page, 1, 'golf');
    await load(page, PLAY);
    await tapAt(page, g('4S'), 0.5);
    await tapAt(page, g('3C'), 0.5);
    const before = await state(page);
    await page.goBack();
    await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', 'golf');
    await page.reload();
    await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
    await page.locator('[data-action=resume]').click();
    await settle(page);
    const after = await state(page);
    expect(after.piles).toEqual(before.piles);
    expect(after.counters).toEqual(before.counters);
    await expect(page.locator('.chain-pill')).toHaveText('Kette 2');
  });
});
