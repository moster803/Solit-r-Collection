/** Phase 6: Pyramide in the app (docs/analyse/schnelle-spiele.md §15 "Integration"). */
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_OPTIONS } from '../../src/games/pyramid/options';
import { deal, pileIds } from '../../src/games/pyramid/rules';
import { MOTION } from '../../src/render/motion';
import { cardPoint, load, openGame, pile, presetSettings, settle, state, touchDrag } from './helpers';
import { audit, clearFx, clearToast, expectInViewport, fxLog, golden, layout, overSheet, quickPos, sheetText, storedStats, tapAt, tapSlot, toastText, winSheet } from './quick-helpers';

const IDS = pileIds(DEFAULT_OPTIONS);
const g = golden;

/** ♠6 at the apex has two partners: the open ♦7 and ♥7 on the waste. */
const TWO_PARTNERS = quickPos(IDS, { p0: ['6S'], open: ['7D'], waste: ['2C', '7H'], stock: ['3C', '4C', '5C'] }, { rest: 'out', counters: { pass: 1, score: 600, chain: 0 } });
/** One pass: ♠6 + ♥7 is the last pair; ♥A stays. */
const LAST_PAIR = quickPos(IDS, { p0: ['AH'], open: ['6S'], waste: ['2C', '7H'] }, { rest: 'out', counters: { pass: 1, score: 400, chain: 0 } });

/** The card's own animations (flight: the element; flip: its inner parts), by card id. */
async function cardAnims(page: Page, cards: number[]): Promise<Record<number, { delay: number; duration: number }[]>> {
  return page.evaluate((list) => {
    const out: Record<number, { delay: number; duration: number }[]> = {};
    for (const a of document.getAnimations()) {
      const t = (a.effect as KeyframeEffect).target as HTMLElement | null;
      const id = Number(t?.dataset?.card);
      if (!t || !list.includes(id)) continue;
      const tm = a.effect?.getTiming();
      (out[id] ??= []).push({ delay: Number(tm?.delay ?? 0), duration: Number(tm?.duration ?? 0) });
    }
    return out;
  }, cards);
}

test.describe('Pyramide', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('deal Nr. 1: golden pyramid, open card dealt last, "Abgeräumt" in the corner; on screen', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 1');
    await expect(page.locator('[data-hud=score]')).toHaveText('0');
    const s = await state(page);
    const golden1 = deal(1, DEFAULT_OPTIONS);
    for (const id of IDS) expect(pile(s, id), id).toEqual(golden1.piles[id]);
    expect(pile(s, 'p0')).toEqual([g('QH')]);
    expect(pile(s, 'open')).toEqual([g('7D')]);
    expect(pile(s, 'stock').at(-1)).toBe(g('AS'));
    await expect(page.locator('.slot[data-pile=p0]')).toHaveCount(0);
    await expect(page.locator('.slot[data-pile=out]')).toHaveCount(1);
    await expectInViewport(page);
    // covered cards show no centre art (only the index peeks out between the covering cards)
    expect(await page.locator(`[data-card="${g('QH')}"]`).evaluate((e) => e.classList.contains('covered'))).toBe(true);
    expect(await page.locator(`[data-card="${g('4H')}"]`).evaluate((e) => e.classList.contains('covered'))).toBe(false);
    const L = await layout(page);
    // portrait: the talon under the pyramid (stock under the thumb); landscape: a column right of it
    if (L!.orientation === 'portrait') for (const t of ['stock', 'open', 'waste']) expect(L!.piles[t]!.slot.y).toBeGreaterThanOrEqual(L!.piles.p27!.slot.y);
    else for (const t of ['stock', 'open', 'waste']) expect(L!.piles[t]!.slot.x).toBeGreaterThan(L!.piles.p27!.slot.x);
    expect(await audit(page)).toEqual([]);
  });

  test('a King goes alone, a unique pair at once (the second card 50 ms later), with one chain note each; score by row', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await clearFx(page);
    await tapAt(page, g('KD'), 0.5);
    let s = await state(page);
    expect(pile(s, 'out')).toEqual([g('KD')]);
    expect(s.counters.score).toBe(5);
    // ♦5 + ♠8 = 13, the only partner
    const box = await page.locator(`[data-card="${g('5D')}"]`).boundingBox();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    const anims = await cardAnims(page, [g('5D'), g('8S')]);
    const delays = [g('5D'), g('8S')].map((c) => Math.max(0, ...(anims[c] ?? []).map((a) => a.delay)));
    expect(delays.sort((a, b) => a - b)).toEqual([0, MOTION.pairStagger]);
    await settle(page);
    s = await state(page);
    expect(pile(s, 'out').slice(1).sort()).toEqual([g('5D'), g('8S')].sort());
    expect(s.counters.score).toBe(15);
    expect(s.counters.chain).toBe(2);
    await expect(page.locator('[data-hud=score]')).toHaveText('15');
    await expect(page.locator('.chain-pill:not([hidden])')).toHaveCount(0); // no pill in Pyramide
    expect((await fxLog(page)).filter((x) => x.e === 'chain').map((x) => x.count)).toEqual([1, 2]);
    expect((await fxLog(page)).some((x) => x.e === 'suitComplete')).toBe(false); // never the King sweep
    expect(await audit(page)).toEqual([]);
  });

  test('refusals: a covered card and a card without a partner say why', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await tapAt(page, g('QS'), 0.12); // row 5, covered
    await expect(toastText(page)).toHaveText('Diese Karte ist noch bedeckt – erst die Karten darauf abräumen.');
    await clearToast(page);
    await tapAt(page, g('2D'), 0.5); // needs a Jack: none is free
    await expect(toastText(page)).toHaveText('Keine freie Karte ergibt mit dieser zusammen 13.');
    expect((await state(page)).moves).toBe(0);
  });

  test('two partners: the card is selected, both partners glow; a tap on one pairs and clears the pyramid (win, stock face up)', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await load(page, TWO_PARTNERS);
    await tapAt(page, g('6S'), 0.5);
    await expect(page.locator(`[data-card="${g('6S')}"].selected`)).toHaveCount(1);
    expect((await page.locator('.card.target').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.card)))).sort()).toEqual([g('7D'), g('7H')].sort());
    // a second tap on the card clears the selection
    await tapAt(page, g('6S'), 0.5);
    await expect(page.locator('.card.selected, .card.target')).toHaveCount(0);
    await tapAt(page, g('6S'), 0.5);
    await tapAt(page, g('7H'), 0.5);
    const s = await state(page);
    expect(s.won).toBe(true);
    expect(pile(s, 'open')).toEqual([g('7D')]);
    for (const c of pile(s, 'stock')) expect(s.faceUp[c]).toBe('1');
    // 600 + 35 (apex) + 5 (talon) + 500 + 2 unused passes × 100
    expect(s.counters.score).toBe(1340);
    const d = await winSheet(page);
    await expect(d.locator('[data-win=result]')).toHaveText('1.340 Punkte');
    expect((await storedStats(page, 'pyramid'))?.p3).toMatchObject({ won: 1, results: 1, bestResult: 1340 });
  });

  test('drag: a card onto its partner, a King onto "Abgeräumt"; a wrong drop springs back', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await touchDrag(page, await cardPoint(page, g('9H'), 0.5), await cardPoint(page, g('4H'), 0.5));
    let s = await state(page);
    expect(pile(s, 'out').sort()).toEqual([g('9H'), g('4H')].sort());
    const out = await page.locator('.slot[data-pile=out]').boundingBox();
    await touchDrag(page, await cardPoint(page, g('KD'), 0.5), { x: out!.x + out!.width / 2, y: out!.y + out!.height / 2 });
    s = await state(page);
    expect(pile(s, 'out').at(-1)).toBe(g('KD'));
    // ♣7 onto ♦2: no (no toast for a drop)
    await touchDrag(page, await cardPoint(page, g('7C'), 0.5), await cardPoint(page, g('2D'), 0.5));
    s = await state(page);
    expect(pile(s, 'p22')).toEqual([g('7C')]);
    await expect(toastText(page)).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });

  test('draw and the last pair with one pass: "Keine Züge mehr", points and cleared cards; recorded per variant', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await load(page, LAST_PAIR, { passes: 1 });
    await tapAt(page, g('6S'), 0.5);
    const d = await overSheet(page);
    await expect(d.locator('[data-over=deal]')).toHaveText('Spiel Nr. 1 · 1 Durchgang');
    await expect(d.locator('[data-over=result]')).toHaveText('410 Punkte');
    await expect(d.locator('[data-over=cleared]')).toHaveText('27 von 28 Karten abgeräumt');
    expect((await storedStats(page, 'pyramid'))?.p1).toMatchObject({ results: 1, bestResult: 410, won: 0 });
    await expect(page.locator('[data-action=undo]')).toBeDisabled();
    // "Neues Spiel" deals a fresh game of the same options
    await d.locator('#over-new').click();
    await settle(page);
    const s = await state(page);
    expect(s.moves).toBe(0);
    expect(pile(s, 'open')).toHaveLength(1);
  });

  test('stock: draw moves the open card onto the waste; Space draws too; a hint pair plays from either card', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await tapSlot(page, 'stock');
    let s = await state(page);
    expect(pile(s, 'waste')).toEqual([g('7D')]);
    expect(pile(s, 'open')).toEqual([g('AS')]);
    await page.keyboard.press('Space');
    await settle(page);
    s = await state(page);
    expect(pile(s, 'waste')).toHaveLength(2);
    await page.locator('[data-action=hint]').click();
    const hinted = await page.locator('.card.hint').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.card)));
    expect(hinted.length).toBeGreaterThan(0);
    await tapAt(page, hinted[0] as number, 0.5);
    expect((await state(page)).moves).toBe(3);
  });

  test('"Antippen: Auswählen, dann Ziel" does not change the quick games: one tap plays', async ({ page }) => {
    await page.addInitScript(() => {
      const k = 'solitaire-beta/settings';
      const s = JSON.parse(localStorage.getItem(k) ?? '{"v":1,"global":{},"games":{}}');
      s.global.tapToMove = false;
      localStorage.setItem(k, JSON.stringify(s));
    });
    await openGame(page, 1, 'pyramid');
    await tapAt(page, g('KD'), 0.5);
    expect(pile(await state(page), 'out')).toEqual([g('KD')]);
  });

  test('resume: "3 von 28 Karten abgeräumt" on the launcher card; the board and the passes come back', async ({ page }) => {
    await openGame(page, 1, 'pyramid');
    await tapAt(page, g('KD'), 0.5);
    await tapAt(page, g('9H'), 0.5);
    const before = await state(page);
    await page.goBack();
    await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', 'pyramid');
    await expect(page.locator('.hero .prog-text')).toHaveText('3 von 28 Karten abgeräumt');
    await page.reload();
    await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
    await page.locator('[data-action=resume]').click();
    await settle(page);
    const after = await state(page);
    expect(after.piles).toEqual(before.piles);
    expect(after.counters).toEqual(before.counters);
    expect(await sheetText(page.locator('.hud'))).toContain('15');
  });
});
