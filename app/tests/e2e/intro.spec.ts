/**
 * "Kurze Einführung" (docs/analyse/yukon-erfolge.md §16): the sheet "So geht’s: <Spiel>" on a
 * game's first start (only with &intro=1 under ?test=1), once; Menü → "So geht’s" any time; the
 * setting; stats, a save or a resume suppress it.
 */
import { expect, test, type Page } from '@playwright/test';
import { PREFIX, presetSettings, settle } from './helpers';

/** Opens a game by URL (`flags` after ?test=1) and waits until it is dealt. */
async function open(page: Page, game: string, flags = '&intro=1', deal: number | null = 5): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/?test=1${flags}#/play/${game}${deal === null ? '' : `?deal=${deal}`}`);
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
  await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
  await expect(page.locator('[data-screen=game]')).toBeVisible();
  await settle(page);
  expect(errors).toEqual([]);
}

const sheet = (page: Page) => page.locator('dialog[data-dialog=intro]');
const seen = (page: Page): Promise<string[]> =>
  page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{"seen":[]}') as { seen: string[] }).seen, PREFIX + 'intro');

/** No intro opens (the deal has settled and a moment passed). */
async function expectNone(page: Page): Promise<void> {
  await page.waitForTimeout(700);
  await expect(sheet(page)).toHaveCount(0);
}

test.describe('Kurze Einführung', () => {
  test('first start shows it once; "Los geht’s" closes it; never again after a reload', async ({ page }) => {
    await open(page, 'golf');
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).locator('h2')).toHaveText('So geht’s: Golf');
    await expect(sheet(page).locator('[data-intro=goal]')).toHaveText('Ziel: Räume alle sieben Spalten ab.');
    await expect(sheet(page).locator('[data-intro=bullets] li')).toHaveCount(4);
    await expect(sheet(page).locator('[data-intro=later]')).toHaveText('Diese Hilfe findest du jederzeit im Menü unter „So geht’s“.');
    expect(await seen(page)).toEqual(['golf']);
    // the timer does not run while it is open
    const t0 = await page.locator('[data-hud=time]').textContent();
    await page.waitForTimeout(1300);
    expect(await page.locator('[data-hud=time]').textContent()).toBe(t0);
    await page.locator('#intro-ok').click();
    await expect(sheet(page)).toHaveCount(0);
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await settle(page);
    await expectNone(page);
    // another game still gets its own
    await open(page, 'klondike', '&intro=1', 7);
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).locator('h2')).toHaveText('So geht’s: Klondike');
    expect(await seen(page)).toEqual(['golf', 'klondike']);
  });

  test('without &intro=1 (other e2e specs) it never opens', async ({ page }) => {
    await open(page, 'golf', '');
    await expectNone(page);
    expect(await seen(page)).toEqual([]);
  });

  test('Menü → "So geht’s" shows it any time (without the first-start note)', async ({ page }) => {
    await open(page, 'pyramid', '');
    await expectNone(page);
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-howto').click();
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('dialog[data-dialog=menu]')).toHaveCount(0);
    await expect(sheet(page).locator('h2')).toHaveText('So geht’s: Pyramide');
    await expect(sheet(page).locator('[data-intro=later]')).toHaveCount(0);
    await page.locator('#intro-ok').click();
    await expect(sheet(page)).toHaveCount(0);
  });

  test('setting off: none (and the setting is in Steuerung)', async ({ page }) => {
    await presetSettings(page, { intros: false });
    await open(page, 'spider');
    await expectNone(page);
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    const seg = page.locator('dialog[data-dialog=settings] [data-setting=intros]');
    await expect(seg.locator('[aria-pressed=true]')).toHaveText('Aus');
    await expect(page.locator('dialog[data-dialog=settings]')).toContainText('Kurze Einführung beim ersten Start');
    await expect(page.locator('dialog[data-dialog=settings]')).toContainText('Im Spiel jederzeit über Menü → „So geht’s“.');
  });

  test('stats for the game: none, and it counts as seen', async ({ page }) => {
    await page.addInitScript((k) => {
      if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ v: 1, games: { tripeaks: { wrap: { played: 4, won: 1 } } } }));
    }, PREFIX + 'stats');
    await open(page, 'tripeaks');
    await expectNone(page);
    expect(await seen(page)).toEqual(['tripeaks']);
  });

  test('a saved game: resume shows none', async ({ page }) => {
    // a first visit without the flag writes a save (and plays a card)
    await open(page, 'golf', '');
    await page.locator('[data-action=hint]').click();
    await page.waitForTimeout(200);
    await page.evaluate(() => (window as unknown as { __solitaire: { app: { flushSave(): void } } }).__solitaire.app.flushSave());
    // the same game again, now with the flag: it resumes (no deal number)
    await open(page, 'golf', '&intro=1', null);
    await expectNone(page);
    expect(await seen(page)).toEqual(['golf']);
  });

  test('320 px: nothing overflows; light and dark', async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
    const bgs: string[] = [];
    await page.setViewportSize({ width: 320, height: 640 });
    await open(page, 'klondike', '&intro=1', 11);
    await expect(sheet(page)).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      const fit = await sheet(page).evaluate((d) => ({ sw: d.scrollWidth, cw: d.clientWidth }));
      expect(fit.sw).toBeLessThanOrEqual(fit.cw);
      await expect(page.locator('#intro-ok')).toBeVisible();
      bgs.push(await sheet(page).evaluate((d) => getComputedStyle(d).backgroundColor));
    }
    // the sheet follows the scheme (Salbei light, Kiefer dark)
    expect(bgs[0]).not.toBe(bgs[1]);
  });

  for (const [game, text] of [
    ['freecell', 100],
    ['pyramid', 130],
  ] as const) {
    test(`a low landscape phone (740 × 360, ${text} % text): "Los geht’s" is in view at once, the text scrolls (${game})`, async ({ page }, info) => {
      test.skip(info.project.name !== 'galaxy-portrait', 'sizes are set per test');
      await page.setViewportSize({ width: 740, height: 360 });
      await page.addInitScript((pct) => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = `${pct}%`)), text);
      await open(page, game, '&intro=1', 12);
      await expect(sheet(page)).toBeVisible();
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      const hits = (): Promise<boolean> =>
        page.locator('#intro-ok').evaluate((b) => {
          const r = b.getBoundingClientRect();
          return r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
        });
      expect(await hits()).toBe(true);
      // the bullets are reachable by scrolling, the button stays
      await sheet(page).locator('[data-intro=bullets] li').last().scrollIntoViewIfNeeded();
      expect(await hits()).toBe(true);
      await page.locator('#intro-ok').click();
      await expect(sheet(page)).toHaveCount(0);
    });
  }
});
