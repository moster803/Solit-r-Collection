/**
 * "Erfolge" (docs/analyse/yukon-erfolge.md §15): the one-time card for existing players, the
 * calm strip in the win sheet (with &ach=1 under ?test=1), the view, the launcher row and the
 * Statistik action.
 */
import { expect, test, type Page } from '@playwright/test';
import { PREFIX, load, nearWon, presetSettings, settle } from './helpers';

/** Stats of an existing player: 30 Klondike wins (20 from the old app), a FreeCell win with 2 cells (31 wins). */
const OLD_STATS = {
  v: 1,
  games: {
    klondike: { legacy: { played: 40, won: 20, bestTimeMs: 200_000 }, draw1: { played: 12, won: 10, bestTimeMs: 240_000 } },
    freecell: { cells2: { played: 2, won: 1 } },
  },
};
/** first-win, wins-25, klondike-win, freecell-win, freecell-2cells */
const OLD_GRANTS = 5;

async function presetStats(page: Page, stats: unknown = OLD_STATS): Promise<void> {
  await page.addInitScript(
    ([k, s]) => {
      if (!localStorage.getItem(k as string)) localStorage.setItem(k as string, JSON.stringify(s));
    },
    [PREFIX + 'stats', stats] as const,
  );
}

async function boot(page: Page, url: string): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
  await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
  await settle(page);
  expect(errors).toEqual([]);
}

const store = (page: Page): Promise<{ unlocked: Record<string, number>; pending: string[]; retro: number }> =>
  page.evaluate(() => (window as unknown as { __solitaire: { achievements(): never } }).__solitaire.achievements());
const fxLog = (page: Page): Promise<{ e: string; cause: string; played: boolean }[]> =>
  page.evaluate(() => (window as unknown as { __solitaire: { fx(): { log: never } } }).__solitaire.fx().log);
const view = (page: Page) => page.locator('dialog[data-dialog=achievements]');

/** Near-won Klondike, finished by auto-complete (no hint, no undo): the win sheet opens. */
async function winKlondike(page: Page, flags = '&ach=1'): Promise<void> {
  await boot(page, `/?test=1${flags}#/play/klondike?deal=1234`);
  await load(page, nearWon());
  await page.locator('[data-action=autocomplete]').click();
  await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
  // the sheet slides in: measure once it rests
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

test.describe('Erfolge', () => {
  test.beforeEach(async ({ page }) => {
    // the sound question would take the card's place (it comes first)
    await presetSettings(page, { soundAsked: true, autoPlay: 'off' });
  });

  test('existing player: earlier games are granted silently, one calm card once, the view says "Aus früheren Spielen"', async ({ page }) => {
    await presetStats(page);
    // without &ach=1 (every other spec): granted, but no card
    await boot(page, '/?test=1#/');
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    const s0 = await store(page);
    expect(Object.keys(s0.unlocked)).toHaveLength(OLD_GRANTS);
    expect(Object.values(s0.unlocked).every((t) => t === 0)).toBe(true);
    expect(s0.pending).toHaveLength(OLD_GRANTS);
    expect(s0.retro).toBe(1);
    // the launcher row is always there
    const row = page.locator('button.ach-row[data-action=achievements]');
    await expect(row).toBeVisible();
    await expect(row.locator('.ach-row-count')).toHaveText(`${OLD_GRANTS} von 24`);
    await expect(row).toHaveAttribute('aria-label', `Erfolge: ${OLD_GRANTS} von 24 erreicht`);
    const rowBox = await row.boundingBox();
    expect(rowBox?.height).toBeGreaterThanOrEqual(52);

    await boot(page, '/?test=1&ach=1#/');
    const card = page.locator('[data-ask=achievements]');
    await expect(card).toBeVisible();
    await expect(card.locator('h2')).toHaveText('Neu: Erfolge');
    await expect(card).toContainText(`Mit deinen bisherigen Spielen hast du schon ${OLD_GRANTS} von 24 Erfolgen erreicht.`);
    await card.locator('[data-action=achievements-show]').click();
    await expect(view(page)).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(view(page).locator('h2')).toHaveText('Erfolge');
    await expect(view(page).locator('.ach-count')).toHaveText(`${OLD_GRANTS} von 24 erreicht`);
    await expect(view(page).locator('[data-ach=first-win] .ach-status')).toHaveText('Aus früheren Spielen');
    await expect(view(page).locator('[data-ach=first-win]')).toHaveAttribute('aria-label', 'Erster Sieg. Aus früheren Spielen');
    await expect(view(page).locator('[data-ach=wins-100] .ach-status')).toHaveText('31 von 100');
    await expect(view(page).locator('[data-ach=klondike-draw3] .ach-status')).toHaveText('Noch offen');
    await expect(view(page).locator('[data-ach=klondike-fast] .ach-status')).toHaveText('Bestzeit bisher: 3:20');
    await expect(view(page).locator('[data-ach=no-help]')).toHaveAttribute('data-state', 'locked');
    // sections: Allgemein, then the games in registry order; no Yukon before it is registered
    const secs = await view(page).locator('[data-ach-section]').evaluateAll((els) => els.map((e) => e.getAttribute('data-ach-section')));
    expect(secs).toEqual(['general', 'klondike', 'freecell', 'spider', 'tripeaks', 'golf', 'pyramid']);
    await expect(view(page).locator('[data-ach]')).toHaveCount(24);
    await expect(view(page)).toContainText('Erfolge sind nur für dich. Sie laufen nicht ab, du kannst sie in Ruhe sammeln.');
    await page.locator('#achievements-close').click();
    await expect(view(page)).toHaveCount(0);
    expect((await store(page)).pending).toEqual([]);
    // never again
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
  });

  test('"Schließen" on the card clears it too', async ({ page }) => {
    await presetStats(page);
    await boot(page, '/?test=1&ach=1#/');
    await page.locator('[data-ask=achievements] [data-action=achievements-close]').click();
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    await expect(view(page)).toHaveCount(0);
    expect((await store(page)).pending).toEqual([]);
    await page.reload();
    await settle(page);
    await expect(page.locator('.ach-row-count')).toHaveText(`${OLD_GRANTS} von 24`);
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
  });

  test('a brand-new player never gets the card', async ({ page }) => {
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    await expect(page.locator('.ach-row-count')).toHaveText('0 von 24');
    expect((await store(page)).pending).toEqual([]);
  });

  test('win: a calm strip above the buttons, the chime, "Ansehen" over the sheet; the launcher row counts', async ({ page }) => {
    await presetSettings(page, { soundAsked: true, sound: true, autoPlay: 'off' });
    await winKlondike(page);
    const strip = page.locator('[data-win=achievements]');
    await expect(strip).toBeVisible();
    // Erster Sieg, Ohne Netz, Goldrausch, Flinke Finger (the position's time is 1:35)
    await expect(strip.locator('.ach-text')).toHaveText('4 neue Erfolge');
    await expect(strip.locator('.ach-badge')).toHaveCount(3);
    const sb = await strip.boundingBox();
    expect(sb?.height).toBeLessThanOrEqual(48.5);
    // the strip sits above the buttons and covers none of them
    const primary = page.locator('#win-new');
    const pb = await primary.boundingBox();
    expect((sb?.y ?? 0) + (sb?.height ?? 0)).toBeLessThanOrEqual(pb?.y ?? 0);
    const hit = await primary.evaluate((b) => {
      const r = b.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
    });
    expect(hit).toBe(true);
    const ev = (await fxLog(page)).at(-1);
    expect(ev?.e).toBe('achievement');
    expect(ev?.cause).toBe('player');
    const end = await page.evaluate(() => (window as unknown as { __solitaire: { lastEnd(): { outcome: string; assisted: boolean; game: string } } }).__solitaire.lastEnd());
    expect(end).toMatchObject({ game: 'klondike', outcome: 'won', assisted: false });
    const s = await store(page);
    expect(Object.keys(s.unlocked).sort()).toEqual(['first-win', 'klondike-fast', 'klondike-win', 'no-help']);
    // "Ansehen": the view on top; closing returns to the win sheet
    await strip.locator('[data-action=achievements]').click();
    await expect(view(page)).toBeVisible();
    await expect(view(page).locator('[data-ach=no-help] .ach-status')).toContainText('Erreicht am ');
    await page.locator('#achievements-close').click();
    await expect(view(page)).toHaveCount(0);
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible();
    await page.locator('dialog[data-dialog=win] button', { hasText: 'Alle Spiele' }).click();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('.ach-row-count')).toHaveText('4 von 24');
  });

  for (const vp of [
    { width: 360, height: 740 },
    { width: 740, height: 360 },
  ]) {
    test(`the primary button stays visible with the strip at ${vp.width} × ${vp.height}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'galaxy-portrait', 'sizes are set per test');
      await page.setViewportSize(vp);
      await winKlondike(page);
      await expect(page.locator('[data-win=achievements]')).toBeVisible();
      await page.waitForTimeout(400);
      const pb = await page.locator('#win-new').boundingBox();
      expect(pb).not.toBeNull();
      expect((pb?.y ?? 0) + (pb?.height ?? 0)).toBeLessThanOrEqual(vp.height);
      const hit = await page.locator('#win-new').evaluate((b) => {
        const r = b.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
      });
      expect(hit).toBe(true);
    });
  }

  test('without &ach=1: recorded, but no strip and no chime (other specs stay as they were)', async ({ page }) => {
    await winKlondike(page, '');
    await page.waitForTimeout(300);
    await expect(page.locator('[data-win=achievements]')).toHaveCount(0);
    expect((await fxLog(page)).some((x) => x.e === 'achievement')).toBe(false);
    expect(Object.keys((await store(page)).unlocked)).toContain('no-help');
  });

  test('a hint or an undo means help: no "Ohne Netz"', async ({ page }) => {
    await boot(page, '/?test=1&ach=1#/play/klondike?deal=1234');
    await load(page, nearWon());
    await page.locator('[data-action=hint]').click();
    await settle(page);
    await page.locator('[data-action=autocomplete]').click();
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
    const s = await store(page);
    expect(s.unlocked['no-help']).toBeUndefined();
    expect(s.unlocked['first-win']).toBeGreaterThan(0);
  });

  test('Statistik → "Erfolge" replaces the sheet with the view', async ({ page }) => {
    await presetStats(page);
    await boot(page, '/?test=1#/');
    await page.locator('[data-action=stats]').click();
    const stats = page.locator('dialog[data-dialog=stats]');
    await expect(stats).toBeVisible();
    // the game switch: Klassiker and Schnelle Spiele on their own rows
    const tops = await stats.locator('[data-setting=stats-game] button').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
    expect(tops.slice(0, 3).every((t) => t === tops[0])).toBe(true);
    expect(tops.slice(3).every((t) => t === tops[3])).toBe(true);
    expect(tops[3]).toBeGreaterThan(tops[0] as number);
    await stats.locator('#stats-achievements').click();
    await expect(view(page)).toBeVisible();
    await expect(stats).toHaveCount(0);
    // Back closes it (one history entry, like the sheet it replaced)
    await page.goBack();
    await expect(view(page)).toHaveCount(0);
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
  });

  test('the view at 320 px and with 130 % text: no overflow; light and dark', async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
    await presetStats(page);
    const colours: string[] = [];
    for (const [scheme, width, text] of [
      ['light', 320, 100],
      ['dark', 360, 130],
    ] as const) {
      await page.setViewportSize({ width, height: 700 });
      await page.emulateMedia({ colorScheme: scheme });
      await boot(page, '/?test=1#/');
      await page.evaluate((pct) => (document.documentElement.style.fontSize = `${pct}%`), text);
      await page.locator('button.ach-row').click();
      await expect(view(page)).toBeVisible();
      await page.waitForTimeout(350);
      const fit = await view(page).evaluate((d) => ({ sw: d.scrollWidth, cw: d.clientWidth }));
      expect(fit.sw, `${width} px, ${text} %`).toBeLessThanOrEqual(fit.cw);
      // locked badges are faded, their text is not
      const locked = view(page).locator('[data-ach=spider-4]');
      expect(await locked.locator('.ach-badge').evaluate((b) => getComputedStyle(b).opacity)).toBe('0.45');
      expect(await locked.locator('.ach-title').evaluate((b) => getComputedStyle(b).opacity)).toBe('1');
      colours.push(await view(page).evaluate((d) => getComputedStyle(d).backgroundColor));
      await page.locator('#achievements-close').click();
    }
    expect(colours[0]).not.toBe(colours[1]);
  });
});
