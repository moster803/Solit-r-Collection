/**
 * Feinschliff 1 (everyday polish): short messages never outlive what they were about. A hint answer
 * ("Karte vom Stapel ziehen") goes with the next board change or hint; any short message goes when a
 * sheet opens, so it never covers a sheet's buttons. Action toasts (update prompt) still move into an
 * open sheet (mobile.spec.ts). Every test here failed before the fix.
 */
import { expect, test, type Page } from '@playwright/test';
import type { SerializedState } from '../../src/engine/state';
import { DEFAULT_OPTIONS as PY_DEFAULT } from '../../src/games/pyramid/options';
import * as PY from '../../src/games/pyramid/rules';
import * as TP from '../../src/games/tripeaks/rules';
import { PREFIX, load, openGame, pile, presetSettings, settle, state, tapCard } from './helpers';
import { golden, overSheet, quickPos, tapSlot, toastText } from './quick-helpers';

const TP_IDS = TP.pileIds({ wrap: true });
/** TriPeaks: ♥9 does not play on ♠5; one card (♣2) in the stock. Its draw is the last move: then nothing plays. */
const TP_LAST_DRAW = quickPos(TP_IDS, { p0: ['9H'], waste: ['5S'], stock: ['2C'] }, { rest: 'waste', counters: { score: 400, chain: 0 } });

/** Short messages on the page right now (no retrying: a message also goes by itself after 2.4 s). */
const messagesNow = (page: Page, within = 'body'): Promise<number> => page.evaluate((sel) => document.querySelector(sel)?.querySelectorAll('[data-toast=msg]').length ?? 0, within);

async function hintDraw(page: Page): Promise<void> {
  await page.locator('[data-action=hint]').click();
  await expect(toastText(page)).toHaveText('Karte vom Stapel ziehen');
}

test.describe('short messages and sheets', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name === 'tablet', 'phones are enough');
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('a hint answer goes with the move it asked for, within a frame; the over sheet then holds no message and nothing covers "Partie neu starten"', async ({ page }) => {
    await openGame(page, 617, 'tripeaks');
    await load(page, TP_LAST_DRAW);
    await hintDraw(page);
    // the draw: the message is gone by the next frame (no waiting for its 2.4 s)
    const box = (await page.locator('.slot[data-pile="stock"]').boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    const left = await page.evaluate(() => new Promise<number>((r) => requestAnimationFrame(() => r(document.querySelectorAll('[data-toast=msg]').length))));
    expect(left).toBe(0);
    const d = await overSheet(page);
    expect(await d.evaluate((e) => e.querySelectorAll('[data-toast]').length)).toBe(0);
    expect(await messagesNow(page)).toBe(0);
    // the sheet's buttons are free: the top element at the centre of each is the button itself
    await page.waitForFunction(() => (document.querySelector('dialog[data-dialog=over]') as HTMLElement).getAnimations().length === 0);
    for (const id of ['over-new', 'over-restart', 'over-home', 'over-look']) {
      const hit = await page.locator(`#${id}`).evaluate((b) => {
        const r = b.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!top && b.contains(top);
      });
      expect(hit, id).toBe(true);
    }
  });

  test('a message that was on screen is closed when a sheet opens (Menü): the menu holds none', async ({ page }) => {
    await openGame(page, 617, 'tripeaks');
    await load(page, TP_LAST_DRAW);
    await hintDraw(page);
    await page.locator('[data-action=menu]').click();
    const menu = page.locator('dialog[data-dialog=menu]');
    await expect(menu).toBeVisible();
    expect(await messagesNow(page, 'dialog[data-dialog=menu]')).toBe(0);
    expect(await messagesNow(page)).toBe(0);
    // the menu closes again: the old message does not come back
    await page.locator('#menu-close').click();
    await expect(menu).toHaveCount(0);
    expect(await messagesNow(page)).toBe(0);
  });

  test('a hint answer goes with an undo too', async ({ page }) => {
    await openGame(page, 617, 'tripeaks');
    // two cards in the stock, nothing on the board plays: draw one, ask, take the draw back
    await load(page, quickPos(TP_IDS, { p0: ['9H'], waste: ['5S'], stock: ['2C', '6D'] }, { rest: 'waste' }));
    await tapSlot(page, 'stock');
    await hintDraw(page);
    await page.locator('[data-action=undo]').click();
    expect(await messagesNow(page)).toBe(0);
  });

  test('an action toast (update prompt) still moves into a sheet that opens after it; a short message does not', async ({ page }) => {
    await openGame(page, 617, 'tripeaks');
    await load(page, TP_LAST_DRAW);
    const tapped = page.evaluate(() => (window as unknown as { __solitaire: { actionToast(): Promise<boolean> } }).__solitaire.actionToast());
    await hintDraw(page);
    await page.locator('[data-action=menu]').click();
    const menu = page.locator('dialog[data-dialog=menu]');
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-toast=test]')).toHaveCount(1);
    expect(await messagesNow(page)).toBe(0);
    await page.waitForFunction(() => (document.querySelector('dialog[data-dialog=menu]') as HTMLElement).getAnimations().length === 0);
    await page.locator('#toast-test').click();
    expect(await tapped).toBe(true);
  });

  test('the "newer data" notice (nothing is saved) is not closed by a sheet or a short message: it moves into the sheet', async ({ page }) => {
    await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ schema: 999, migrated: [], updatedAt: 0 })), PREFIX + 'meta');
    await openGame(page, 617, 'tripeaks');
    const notice = page.locator('[data-toast=notice]');
    await expect(notice).toContainText('neueren Version');
    await load(page, TP_LAST_DRAW);
    await hintDraw(page);
    await expect(notice).toHaveCount(1);
    await page.locator('[data-action=menu]').click();
    const menu = page.locator('dialog[data-dialog=menu]');
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-toast=notice]')).toHaveCount(1);
    expect(await messagesNow(page)).toBe(0);
  });
});

/** Klondike deal 1234 after 73 hint moves: the hint takes ♦4 (card 29) from its foundation back onto ♣5 in t4. */
const KL_BACK_FROM_FOUNDATION: SerializedState = {
  piles: {
    stock: [48, 25, 2, 24, 19, 11, 23, 12, 33, 37, 34, 49],
    waste: [38],
    f0: [0],
    f1: [26, 27, 28, 29],
    f2: [13, 14],
    f3: [],
    t0: [3, 15, 40],
    t1: [35],
    t2: [45, 31, 4, 16, 41],
    t3: [47, 46, 10, 32, 44, 17, 42],
    t4: [1, 22, 8, 20, 6, 18, 43],
    t5: [5],
    t6: [7, 39, 51, 30, 50, 36, 9, 21],
  },
  faceUp: '1001111011000111111011100011110110011010111111000010',
  counters: { recycles: 2 },
  moves: 73,
  timeMs: 23008,
  started: true,
  won: false,
};

test.describe('hints: what glows is what plays', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name === 'tablet', 'phones are enough');
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('Klondike: a hint that takes a card back from a foundation plays when that glowing card is tapped', async ({ page }) => {
    await openGame(page, 1234, 'klondike');
    await load(page, KL_BACK_FROM_FOUNDATION);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.card.hint[data-card="29"]')).toHaveCount(1);
    await tapCard(page, 29);
    await settle(page);
    const s = await state(page);
    expect(pile(s, 't4').slice(-1)).toEqual([29]);
    expect(pile(s, 'f1')).toEqual([26, 27, 28]);
    expect(s.moves).toBe(74);
  });

  test('Klondike: without a hint shown, a tap on a foundation card still does nothing', async ({ page }) => {
    await openGame(page, 1234, 'klondike');
    await load(page, KL_BACK_FROM_FOUNDATION);
    await tapCard(page, 29);
    await settle(page);
    const s = await state(page);
    expect(pile(s, 'f1')).toEqual([26, 27, 28, 29]);
    expect(s.moves).toBe(73);
  });

  test('Pyramide: the hint for a King alone lights the King, not the top card of "Abgeräumt"', async ({ page }) => {
    const ids = PY.pileIds(PY_DEFAULT);
    await openGame(page, 7, 'pyramid');
    await load(page, quickPos(ids, { p0: ['KC'], open: ['5D'] }, { rest: 'out', counters: { pass: 1, score: 600, chain: 0 } }));
    await page.locator('[data-action=hint]').click();
    await expect(page.locator(`.card.hint[data-card="${golden('KC')}"]`)).toHaveCount(1);
    await expect(page.locator('.card.hint')).toHaveCount(1);
    await expect(page.locator('.slot.hint')).toHaveCount(0);
    // one outline around the King; the one that glides to "Abgeräumt" does not stay there
    await expect(page.locator('.hint-from')).toHaveCount(1);
    await expect(page.locator('.hint-to')).toHaveCount(0);
    await expect(page.locator('.hint-from')).toHaveCount(1);
  });

  test('Pyramide: a pair is lit alike, both cards, and nothing glides between them', async ({ page }) => {
    const ids = PY.pileIds(PY_DEFAULT);
    await openGame(page, 7, 'pyramid');
    await load(page, quickPos(ids, { p0: ['9D'], p1: ['QS'], p2: ['AH'] }, { rest: 'out', counters: { pass: 1, score: 600, chain: 0 } }));
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.hint-from')).toHaveCount(2);
    await expect(page.locator('.hint-to, .hint-base')).toHaveCount(0);
    const at = (sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)).sort((a, b) => a - b));
    const lit = await at('.hint-from');
    const cards = await at(`.card[data-card="${golden('QS')}"], .card[data-card="${golden('AH')}"]`);
    lit.forEach((x, i) => expect(Math.abs(x - cards[i]!)).toBeLessThanOrEqual(1));
    await tapCard(page, golden('QS'));
    await settle(page);
    expect(pile(await state(page), 'out').slice(-2).sort()).toEqual([golden('QS'), golden('AH')].sort());
  });
});

