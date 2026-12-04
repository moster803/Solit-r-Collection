/** Regressions from the Phase 1a mobile/PWA review (layout at small sizes, toasts, motion, SW). */
import { expect, test, type Page } from '@playwright/test';
import { openGame, position, load, presetSettings, settle } from './helpers';

/** Elements whose text is cut off (scrollWidth > clientWidth). */
async function clipped(page: Page, selector: string): Promise<string[]> {
  return page.$$eval(selector, (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent ?? ''));
}

test.describe('small screens', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'viewport is set per test');
    await presetSettings(page, { autoPlay: 'off' });
  });

  for (const [w, h, zoom] of [
    [320, 640, 1],
    [360, 740, 1.3],
    [412, 846, 1.3],
  ] as const) {
    test(`settings labels are not clipped at ${w} px, text ${zoom * 100} %`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openGame(page);
      await page.evaluate((z) => (document.documentElement.style.fontSize = `${16 * z}px`), zoom);
      await page.locator('[data-action=menu]').click();
      await page.locator('#menu-settings').click();
      await expect(page.locator('dialog[data-dialog=settings]')).toBeVisible();
      expect(await clipped(page, 'dialog[data-dialog=settings] button')).toEqual([]);
    });
  }

  test('HUD fits at 320 px with 3 cards, 3 passes and scoring', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openGame(page);
    await load(page, position({ t0: ['Ks'] }, { started: true }), { draw: 3, passes: 3, scoring: 'cash' });
    const hud = await page.locator('.hud').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, h: e.getBoundingClientRect().height }));
    expect(hud.sw).toBeLessThanOrEqual(hud.cw);
    expect(hud.h).toBeLessThan(40); // one line
    for (const sel of ['[data-hud=time]', '[data-hud=moves]', '[data-hud=score]']) {
      const box = await page.locator(sel).boundingBox();
      expect(box?.height ?? 99).toBeLessThan(26);
    }
    await expect(page.locator('[data-hud=variant]')).toHaveAttribute('title', '3 Karten · 3 Durchgänge');
  });

  for (const [w, h] of [
    [740, 360],
    [640, 260],
  ] as const) {
    test(`landscape ${w}×${h}: side rail fits and stays narrow`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openGame(page);
      await load(page, position({ t0: ['Ks'] }, { started: true }), { draw: 3, passes: 3, scoring: 'cash' });
      const r = await page.evaluate(() => {
        const rect = (s: string) => (document.querySelector(s) as HTMLElement).getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.bar button')].map((b) => b.getBoundingClientRect());
        return { hud: rect('.hud'), bar: rect('.bar'), last: buttons[buttons.length - 1] as DOMRect, first: buttons[0] as DOMRect, ih: innerHeight };
      });
      expect(r.hud.width).toBeLessThan(90);
      expect(r.last.bottom).toBeLessThanOrEqual(r.ih);
      expect(r.first.top).toBeGreaterThanOrEqual(r.hud.bottom - 0.5);
      expect(r.last.height).toBeGreaterThanOrEqual(39);
    });
  }
});

test.describe('toasts and dialogs', () => {
  test('an action toast (update prompt) is visible and tappable while a sheet is open', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await page.locator('[data-action=menu]').click();
    await expect(page.locator('dialog[data-dialog=menu]')).toBeVisible();
    const tapped = page.evaluate(() => (window as unknown as { __solitaire: { actionToast(): Promise<boolean> } }).__solitaire.actionToast());
    const btn = page.locator('#toast-test');
    await expect(btn).toBeVisible();
    const hit = await btn.evaluate((b) => {
      const r = b.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
    });
    expect(hit).toBe(true);
    await btn.click();
    expect(await tapped).toBe(true);
    // The menu is still open and works.
    await page.locator('#menu-close').click();
    await expect(page.locator('dialog[data-dialog=menu]')).toHaveCount(0);
  });
});

test.describe('reduced motion', () => {
  test('switching reduced motion on while playing stops animations', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(50);
    const box = await page.locator('.slot[data-pile="stock"]').boundingBox();
    // Tap and count animations in the same task (no waiting for the board to settle).
    await page.touchscreen.tap((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    expect(running).toBe(0);
    await settle(page);
    expect((await page.evaluate(() => (window as unknown as { __solitaire: { state(): { moves: number } } }).__solitaire.state().moves))).toBe(1);
  });
});

test.describe('service worker', () => {
  test.use({ serviceWorkers: 'allow' });
  test('only the scope root is answered with the app shell; other paths go to the network', async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough');
    await page.goto('/?test=1#/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload(); // now controlled
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    for (const path of ['/klondike/', '/klondike/index.html', '/some/other.html']) {
      const res = await page.goto(path);
      expect(res?.fromServiceWorker(), path).toBe(false);
    }
    const root = await page.goto('/index.html?x=1');
    expect(root?.fromServiceWorker()).toBe(true);
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
  });
});
