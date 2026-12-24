/** Phase 6: TriPeaks in the app (docs/analyse/schnelle-spiele.md §15 "Integration"). */
import { expect, test } from '@playwright/test';
import { DEFAULT_OPTIONS } from '../../src/games/tripeaks/options';
import { deal, pileIds } from '../../src/games/tripeaks/rules';
import { load, openGame, pile, presetSettings, settle, state } from './helpers';
import { audit, clearFx, clearToast, expectInViewport, fxLog, golden, layout, overSheet, quickPos, sheetText, storedStats, tapAt, tapSlot, toastText, winSheet } from './quick-helpers';

const IDS = pileIds(DEFAULT_OPTIONS);
const g = golden;

/** Only the three peak tops are left; the stock is empty; ♣6 plays on ♠5, then nothing does. */
const LAST_MOVE = quickPos(IDS, { p0: ['KH'], p1: ['KD'], p2: ['6C'], waste: ['5S'] }, { rest: 'waste', counters: { score: 700, chain: 0 }, fresh: true });
/** ♥Q is the last card; ♠K on the waste; three cards in the stock. */
const NEAR_WON = quickPos(IDS, { p0: ['QH'], waste: ['KS'], stock: ['2C', '3C', '4C'] }, { rest: 'waste', counters: { score: 1200, chain: 2 } });

test.describe('TriPeaks', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('launcher: two sections, TriPeaks tile → play; deal Nr. 1: golden layout, no slots for the peaks, all cards on screen', async ({ page }) => {
    await page.goto('/?test=1#/');
    await expect(page.locator('.tile')).toHaveCount(7);
    await expect(page.locator('section[data-group=classic] h2')).toHaveText('Klassiker');
    await expect(page.locator('section[data-group=quick] h2')).toHaveText('Schnelle Spiele');
    await expect(page.locator('section[data-group=quick] .group-note')).toHaveText('Kurze Runden für zwischendurch.');
    expect(await page.locator('section[data-group=classic] .tile').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.game))).toEqual(['klondike', 'freecell', 'spider', 'yukon']);
    expect(await page.locator('section[data-group=quick] .tile').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.game))).toEqual(['tripeaks', 'golf', 'pyramid']);
    const tile = page.locator('.tile[data-game=tripeaks]');
    await expect(tile.locator('h3')).toHaveText('TriPeaks');
    expect(await tile.locator('.tile-art .card').count()).toBeLessThanOrEqual(6);
    await tile.locator('[data-action=play]').click();
    await expect(page.locator('[data-screen=game] [data-game=tripeaks]')).toBeVisible();
    await settle(page);

    await openGame(page, 1, 'tripeaks');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 1');
    await expect(page.locator('[data-hud=score]')).toHaveText('0');
    const s = await state(page);
    const golden1 = deal(1, DEFAULT_OPTIONS);
    for (const id of IDS) expect(pile(s, id), id).toEqual(golden1.piles[id]);
    expect(pile(s, 'waste')).toEqual([g('KS')]);
    expect(pile(s, 'stock').at(-1)).toBe(g('7D'));
    // only the base row is face up
    for (let i = 0; i < 28; i++) expect(s.faceUp[pile(s, `p${i}`)[0] as number], `p${i}`).toBe(i >= 18 ? '1' : '0');
    await expect(page.locator('.board .card')).toHaveCount(52);
    await expect(page.locator('.slot[data-pile=p0]')).toHaveCount(0);
    await expect(page.locator('.chain-pill:not([hidden])')).toHaveCount(0);
    await expectInViewport(page);
    // covering cards lie above the cards they cover (z), the stock beside the waste
    const L = await layout(page);
    const zOf = (c: number) => page.locator(`[data-card="${c}"]`).evaluate((e) => Number((e as HTMLElement).style.zIndex));
    expect(await zOf(g('9S'))).toBeGreaterThan(await zOf(g('4D'))); // p18 covers p9
    expect(await zOf(g('4D'))).toBeGreaterThan(await zOf(g('JS'))); // p9 covers p3
    expect(L!.piles.stock!.slot.x).toBeGreaterThan(L!.piles.waste!.slot.x);
    expect(await audit(page)).toEqual([]);
  });

  test('draw, then a chain by tap: pill "Kette 2", score 10 + 20 with pops, a rising chain note, the freed card turns; undo/redo', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await clearFx(page);
    await tapSlot(page, 'stock');
    let s = await state(page);
    expect(pile(s, 'waste').at(-1)).toBe(g('7D'));
    await tapAt(page, g('8S'));
    await expect(page.locator('[data-hud=score]')).toHaveText('10');
    await expect(page.locator('.chain-pill:not([hidden])')).toHaveCount(0); // a chain of one shows no pill
    await tapAt(page, g('9H'), 0.5);
    s = await state(page);
    expect(pile(s, 'waste').slice(-2)).toEqual([g('8S'), g('9H')]);
    expect(s.counters.chain).toBe(2);
    expect(s.counters.score).toBe(30);
    expect(s.faceUp[g('JC')]).toBe('1'); // p16 was freed by p25 and p26
    await expect(page.locator('[data-hud=score]')).toHaveText('30');
    const pill = page.locator('.chain-pill');
    await expect(pill).toBeVisible();
    await expect(pill).toHaveText('Kette 2');
    await expect(pill).toHaveAttribute('data-chain', '2');
    // the pill sits left of the waste, on its height
    const pb = await pill.boundingBox();
    const wb = await page.locator(`[data-card="${g('9H')}"]`).boundingBox();
    expect(pb!.x + pb!.width).toBeLessThanOrEqual(wb!.x + 1);
    expect(Math.abs(pb!.y + pb!.height / 2 - (wb!.y + wb!.height / 2))).toBeLessThan(wb!.height * 0.6);
    // the chain sings: one note per link, rising, a light tick
    const chain = (await fxLog(page)).filter((x) => x.e === 'chain');
    expect(chain.map((x) => x.count)).toEqual([1, 2]);
    expect(chain.every((x) => x.vibrate === null || x.vibrate.join() === '14')).toBe(true);
    expect((await fxLog(page)).some((x) => x.e === 'place')).toBe(false);
    // a draw ends the chain: the pill goes
    await tapSlot(page, 'stock');
    await expect(page.locator('.chain-pill:not([hidden])')).toHaveCount(0);
    expect((await state(page)).counters.chain).toBe(0);
    // undo the draw and the 9: chain 1, score 10, the knave turns back
    await page.locator('[data-action=undo]').click();
    await settle(page);
    await expect(pill).toHaveText('Kette 2');
    await page.locator('[data-action=undo]').click();
    await settle(page);
    s = await state(page);
    expect(s.counters.chain).toBe(1);
    expect(s.counters.score).toBe(10);
    expect(s.faceUp[g('JC')]).toBe('0');
    await expect(page.locator('.chain-pill:not([hidden])')).toHaveCount(0);
    await page.locator('[data-action=redo]').click();
    await settle(page);
    expect((await state(page)).counters.score).toBe(30);
    await expect(pill).toHaveText('Kette 2');
    expect(await audit(page)).toEqual([]);
  });

  test('score pops rise from the waste in normal motion', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await tapSlot(page, 'stock');
    const box = await page.locator(`[data-card="${g('8S')}"]`).boundingBox();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + 8);
    await expect(page.locator('.score-pop')).toHaveText('+10');
    await settle(page);
  });

  test('a face-down card does nothing; a card that does not fit shakes without a toast; a hint plays when tapped', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    const s0 = await state(page);
    await clearFx(page);
    await tapAt(page, g('QH'), 0.1); // p0, face down
    expect((await fxLog(page)).some((x) => x.e === 'nope')).toBe(false);
    await tapAt(page, g('2H'), 0.5); // ♥2 on ♠K: no
    expect((await fxLog(page)).some((x) => x.e === 'nope')).toBe(true);
    await expect(toastText(page)).toHaveCount(0);
    expect((await state(page)).piles).toEqual(s0.piles);
    // nothing fits the King: the hint is the stock, and the stock glows
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.slot.hint, .card.hint')).not.toHaveCount(0);
    await tapSlot(page, 'stock');
    await page.locator('[data-action=hint]').click();
    const hinted = await page.locator('.card.hint').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.card)));
    expect(hinted.length).toBeGreaterThan(0);
    await tapAt(page, hinted[0] as number, 0.5);
    expect((await state(page)).moves).toBe(2);
  });

  test('the last move: "Der Stapel ist leer.", then the sheet "Keine Züge mehr" with the result; recorded, no undo, no "Weiterspielen"', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await load(page, LAST_MOVE);
    await tapSlot(page, 'stock');
    await expect(toastText(page)).toHaveText('Der Stapel ist leer.');
    await clearToast(page);
    await tapAt(page, g('6C'), 0.5);
    const d = await overSheet(page);
    await expect(d.locator('[data-over=deal]')).toHaveText('Spiel Nr. 1');
    await expect(d.locator('[data-over=result]')).toHaveText('860 Punkte'); // 700 + 10 + 150 for a peak
    await expect(d.locator('[data-over=cleared]')).toHaveText('26 von 28 Karten abgeräumt');
    await expect(d.locator('[data-over=record]')).toHaveCount(0); // the first result is no record
    await expect(d.locator('#over-new')).toHaveText('Neues Spiel');
    const v = (await storedStats(page, 'tripeaks'))?.wrap;
    expect(v).toMatchObject({ results: 1, resultSum: 860, bestResult: 860, won: 0, streak: 0 });
    // "Ansehen": the board stays, nothing plays, nothing goes back
    await d.locator('#over-look').click();
    await expect(page.locator('dialog[data-dialog=over]')).toHaveCount(0);
    await expect(page.locator('[data-action=undo]')).toBeDisabled();
    await expect(page.locator('[data-action=hint]')).toBeDisabled();
    const s = await state(page);
    await tapAt(page, g('KH'), 0.5);
    expect((await state(page)).piles).toEqual(s.piles);
    // the launcher: no running game, the tile shows the record
    await page.goto('/?test=1#/');
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-action=resume]')).toHaveCount(0);
    await expect(page.locator('.tile[data-game=tripeaks] .tile-stats')).toContainText('Rekord 860 Punkte');
  });

  test('win: the stock turns face up and scores, the sheet shows the points', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await load(page, NEAR_WON);
    await tapAt(page, g('QH'), 0.5);
    const s = await state(page);
    expect(s.won).toBe(true);
    for (const c of pile(s, 'stock')) expect(s.faceUp[c]).toBe('1');
    expect(s.counters.score).toBe(1200 + 30 + 300 + 3 * 50);
    const d = await winSheet(page);
    await expect(d.locator('[data-win=result]')).toHaveText('1.680 Punkte');
    expect(await sheetText(d)).toContain('Spiel Nr. 1 gelöst');
    const v = (await storedStats(page, 'tripeaks'))?.wrap;
    expect(v).toMatchObject({ won: 1, results: 1, bestResult: 1680 });
  });

  test('resume: the launcher card shows cleared cards and a mini board; after a reload chain and score are back', async ({ page }) => {
    await openGame(page, 1, 'tripeaks');
    await tapSlot(page, 'stock');
    await tapAt(page, g('8S'));
    await tapAt(page, g('9H'), 0.5);
    const before = await state(page);
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    const hero = page.locator('.hero');
    await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', 'tripeaks');
    await expect(hero.locator('.prog-text')).toHaveText('2 von 28 Karten abgeräumt');
    await expect(hero.locator('.mini')).toHaveCount(1);
    await page.reload();
    await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
    await page.locator('[data-action=resume]').click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await settle(page);
    const after = await state(page);
    expect(after.piles).toEqual(before.piles);
    expect(after.counters).toEqual(before.counters);
    await expect(page.locator('[data-hud=score]')).toHaveText('30');
    await expect(page.locator('.chain-pill')).toHaveText('Kette 2');
    expect(await audit(page)).toEqual([]);
  });

  test('left hand: the stock moves to the other side of the waste, the board stays on screen', async ({ page }) => {
    await page.addInitScript(() => {
      const k = 'solitaire-beta/settings';
      const s = JSON.parse(localStorage.getItem(k) ?? '{"v":1,"global":{},"games":{}}');
      s.global.leftHanded = true;
      localStorage.setItem(k, JSON.stringify(s));
    });
    await openGame(page, 1, 'tripeaks');
    const L = await layout(page);
    expect(L!.piles.stock!.slot.x).toBeLessThan(L!.piles.waste!.slot.x);
    await expectInViewport(page);
    expect(await audit(page)).toEqual([]);
  });

  test('Großdruck: the base row stays on screen with a readable index', async ({ page }) => {
    await page.addInitScript(() => {
      const k = 'solitaire-beta/settings';
      const s = JSON.parse(localStorage.getItem(k) ?? '{"v":1,"global":{},"games":{}}');
      s.global.largePrint = true;
      localStorage.setItem(k, JSON.stringify(s));
    });
    await openGame(page, 1, 'tripeaks');
    await expectInViewport(page);
    const rank = await page.locator(`.board [data-card="${g('9S')}"] .ix:not(.ix2) .rk`).boundingBox();
    expect(rank!.height).toBeGreaterThanOrEqual(12);
  });
});
