/** Regressions from the Phase 1a mobile/PWA review (layout at small sizes, toasts, motion, SW). */
import { expect, test, type Page } from '@playwright/test';
import { PREFIX, openGame, position, load, presetSettings, settle, state, tapPile } from './helpers';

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

  for (const w of [320, 360]) {
    test(`settings segment labels never wrap inside "(B, D, K)" or "2 Farben" at ${w} px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 740 });
      await openGame(page);
      await page.locator('[data-action=menu]').click();
      await page.locator('#menu-settings').click();
      const split = await page.$$eval('dialog[data-dialog=settings] [data-setting=cardLabels] button, dialog[data-dialog=settings] [data-setting=suitColors] button', (els) =>
        els
          .filter((b) => {
            const text = b.firstChild;
            if (!text || text.nodeType !== Node.TEXT_NODE) return false;
            const s = text.textContent ?? '';
            // the part that must stay on one line: "(…)" or the whole "2 Farben"
            const from = s.includes('(') ? s.indexOf('(') : 0;
            const r = document.createRange();
            r.setStart(text, from);
            r.setEnd(text, s.length);
            const tops = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
            return tops.size > 1;
          })
          .map((b) => b.textContent),
      );
      expect(split).toEqual([]);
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

  for (const [w, h] of [
    [740, 360],
    [640, 300],
    [800, 400],
  ] as const) {
    test(`landscape ${w}×${h}, text 130 %: the rail goes icons-only and every button fits`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openGame(page);
      await load(page, position({ t0: ['Ks'] }, { started: true }), { draw: 3, passes: 3, scoring: 'cash' });
      await page.evaluate(() => (document.documentElement.style.fontSize = `${16 * 1.3}px`));
      const r = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('.bar button')].map((b) => b.getBoundingClientRect());
        return { bottom: Math.max(...buttons.map((b) => b.bottom)), minH: Math.min(...buttons.map((b) => b.height)), ih: innerHeight };
      });
      expect(r.bottom).toBeLessThanOrEqual(r.ih);
      expect(r.minH).toBeGreaterThanOrEqual(44);
      // the labels are gone, the buttons keep their names
      await expect(page.locator('.bar button span').first()).toBeHidden();
      await expect(page.locator('.bar button[data-action=menu]')).toHaveAttribute('aria-label', /.+/);
    });
  }
});

test.describe('landscape rail: the way home', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'viewport is set per test');
    await presetSettings(page, { autoPlay: 'off' });
  });

  /** Boxes of everything in the rail: home, the HUD lines (and tag), the five buttons. */
  async function rail(page: Page) {
    return page.evaluate(() => {
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height };
      };
      const shown = (e: Element) => e.getBoundingClientRect().height > 1 && !(e as HTMLElement).hidden;
      const items: { name: string; b: ReturnType<typeof box> }[] = [];
      const home = document.querySelector('.hud .home');
      if (home && shown(home)) items.push({ name: 'home', b: box(home) });
      for (const s of document.querySelectorAll('.hud > span:not(.sp)')) if (shown(s)) items.push({ name: s.className || (s.textContent ?? '').trim(), b: box(s) });
      for (const b of document.querySelectorAll('.bar button')) items.push({ name: (b as HTMLElement).dataset.action ?? '', b: box(b) });
      const overlaps: string[] = [];
      for (let i = 0; i < items.length; i++)
        for (let j = i + 1; j < items.length; j++) {
          const [a, b] = [items[i]!.b, items[j]!.b];
          if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlaps.push(`${items[i]!.name} / ${items[j]!.name}`);
        }
      const offscreen = items.filter((x) => x.b.top < -0.5 || x.b.bottom > innerHeight + 0.5 || x.b.right > innerWidth + 0.5).map((x) => x.name);
      const bar = document.querySelector('.bar') as HTMLElement;
      return { items, overlaps, offscreen, scrolls: bar.scrollHeight > bar.clientHeight + 0.5, home: items.find((x) => x.name === 'home')?.b ?? null, hud: box(document.querySelector('.hud') as Element) };
    });
  }

  const cases = [
    ['klondike', 1234, { klondike: { draw: 3, passes: 3, scoring: 'cash' } }, '3 Karten · 3 Durch\u00adgänge'],
    // four HUD lines and a tag of three lines: the tallest rails
    ['golf', 987654, { golf: { kings: 'queen', round: true } }, 'Loch 1/9 · Ohne Rundlauf'],
    ['tripeaks', 987654, { tripeaks: { wrap: false } }, 'Nr. 987.654 · Ohne Rundlauf'],
    ['spider', 987654, { spider: { suits: 4, scoring: 'standard' } }, 'Nr. 987.654 · 4\u00a0Farben'],
  ] as const;
  for (const [w, h] of [
    [740, 360],
    [640, 360],
  ] as const) {
    for (const [game, deal, games, tag] of cases) {
      test(`${w}×${h} ${game}: a back chevron heads the rail; HUD, home and five buttons fit without overlap; it leads home, the game saved`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await page.addInitScript(([k, g]) => {
          const x = JSON.parse(localStorage.getItem(k as string) ?? '{}');
          localStorage.setItem(k as string, JSON.stringify({ ...x, games: g }));
        }, [PREFIX + 'settings', games] as const);
        await openGame(page, deal, game);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('[data-hud=variant]')).toHaveText(tag);
        const r = await rail(page);
        expect(r.overlaps).toEqual([]);
        expect(r.offscreen).toEqual([]);
        expect(r.scrolls).toBe(false);
        expect(r.hud.w).toBeLessThan(90);
        // the chevron: the rail's first row, a 40 × 40 px target at least
        expect(r.home).not.toBeNull();
        expect(r.home!.w).toBeGreaterThanOrEqual(40);
        expect(r.home!.h).toBeGreaterThanOrEqual(40);
        expect(Math.min(...r.items.map((x) => x.b.top))).toBe(r.home!.top);
        const buttons = r.items.filter((i) => ['new', 'undo', 'redo', 'hint', 'menu'].includes(i.name));
        expect(buttons).toHaveLength(5);
        for (const x of buttons) expect(x.b.h, x.name).toBeGreaterThanOrEqual(40);
        // a move, then home: the start page offers this game to resume
        await tapPile(page, 'stock');
        const moves = (await state(page)).moves;
        await page.locator('.hud .home').click();
        await expect(page.locator('[data-screen=launcher]')).toBeVisible();
        await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', game);
        const saved = await page.evaluate((k) => localStorage.getItem(k), `${PREFIX}game/${game}`);
        expect(saved).not.toBeNull();
        expect(moves).toBeGreaterThan(0);
      });
    }
  }

  test('a rail too short for the home row (700×330, three-line tag) keeps its five buttons and drops the chevron; the menu still leads home', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 330 });
    await page.addInitScript((k) => {
      const x = JSON.parse(localStorage.getItem(k) ?? '{}');
      localStorage.setItem(k, JSON.stringify({ ...x, games: { tripeaks: { wrap: false } } }));
    }, PREFIX + 'settings');
    await openGame(page, 987654, 'tripeaks');
    await page.evaluate(() => document.fonts.ready);
    const r = await rail(page);
    expect(r.home).toBeNull();
    expect(r.overlaps).toEqual([]);
    expect(r.offscreen).toEqual([]);
    expect(r.scrolls).toBe(false);
    // taller again (the browser bar hides): the chevron comes back
    await page.setViewportSize({ width: 700, height: 380 });
    await expect(page.locator('.hud .home')).toBeVisible();
    expect((await rail(page)).overlaps).toEqual([]);
  });
});

test.describe('toasts and dialogs', () => {
  test('an action toast (update prompt) is visible and tappable while a sheet is open', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await page.locator('[data-action=menu]').click();
    await expect(page.locator('dialog[data-dialog=menu]')).toBeVisible();
    // Phase 1b motion: the sheet slides up for 280 ms; while its transform runs, the toast
    // (which lives inside the top-layer dialog) is positioned relative to the moving sheet.
    await page.waitForFunction(() => (document.querySelector('dialog[data-dialog=menu]') as HTMLElement).getAnimations().length === 0);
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
  test('a plain message never covers or swallows the tap on "Automatisch ablegen"; the pill stays on one line', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    const spec: Record<string, string[]> = { t0: ['Ks', 'Qh'], t1: ['Kh', 'Qs'], t2: ['Kd', 'Qc'], t3: ['Kc', 'Qd'] };
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J'];
    ['s', 'h', 'd', 'c'].forEach((suit, i) => (spec[`f${i}`] = ranks.map((r) => r + suit)));
    await load(page, { ...position(spec), moves: 100, started: true });
    const pill = page.locator('[data-action=autocomplete]');
    await expect(pill).toBeVisible();
    // one line at 320 px (an absolutely placed box at left 50 % used to shrink to half the board)
    const lines = await pill.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((x) => Math.round(x.top))).size;
    });
    expect(lines).toBe(1);
    // a toast like "Bereit für offline", built the way toast() builds it
    const r = await page.evaluate(() => {
      let box = document.querySelector('.toasts');
      if (!box) {
        box = document.createElement('div');
        box.className = 'toasts';
        document.body.append(box);
      }
      const m = document.createElement('div');
      m.className = 'toast';
      m.textContent = 'Bereit für offline – du kannst ohne Internet spielen.';
      box.append(m);
      const p = (document.querySelector('[data-action=autocomplete]') as HTMLElement).getBoundingClientRect();
      const tr = m.getBoundingClientRect();
      return {
        hit: (document.elementFromPoint(p.x + p.width / 2, p.y + p.height / 2) as HTMLElement | null)?.dataset.action ?? null,
        overlap: tr.bottom > p.top && tr.top < p.bottom,
        events: getComputedStyle(m).pointerEvents,
      };
    });
    expect(r.hit).toBe('autocomplete');
    expect(r.overlap).toBe(false);
    expect(r.events).toBe('none');
    await pill.click();
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('reduced motion', () => {
  // Phase 1b (design.md §3): reduced motion means no MOVEMENT — cards jump; only short
  // opacity crossfades remain (flip 120 ms, deal 150 ms). "Animationen: Aus" means nothing at all.
  // (Phase 1a expected zero animations for reduced motion; the spec now allows the fades.)
  const tapStock = async (page: Page): Promise<{ transform: number; long: number; other: number; total: number }> => {
    const box = await page.locator('.slot[data-pile="stock"]').boundingBox();
    // Tap and inspect animations in the same task (no waiting for the board to settle).
    await page.touchscreen.tap((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
    return page.evaluate(() => {
      const anims = document.getAnimations().filter((a) => a.playState === 'running');
      let transform = 0;
      let long = 0;
      let other = 0;
      for (const a of anims) {
        const eff = a.effect as KeyframeEffect;
        const props = new Set(eff.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p))));
        if (props.has('transform')) transform++;
        else if ([...props].some((p) => p !== 'opacity')) other++;
        if (Number(eff.getComputedTiming().endTime) > 150) long++;
      }
      return { transform, long, other, total: anims.length };
    });
  };

  test('switching reduced motion on while playing: cards jump, only short fades', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe('reduced');
    const r = await tapStock(page);
    expect(r.transform).toBe(0);
    expect(r.other).toBe(0);
    expect(r.long).toBe(0);
    await settle(page);
    expect((await page.evaluate(() => (window as unknown as { __solitaire: { state(): { moves: number } } }).__solitaire.state().moves))).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __solitaire: { audit(): string[] } }).__solitaire.audit())).toEqual([]);
  });

  test('Animationen "Aus": no animation at all, live from the settings', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    await page.locator('[data-setting=animation] [data-value=off]').click();
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe('off');
    await page.locator('#settings-close').click();
    await expect(page.locator('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0); // sheets close without animation, too
    const r = await tapStock(page);
    expect(r.total).toBe(0);
    // a new deal appears at once
    await page.locator('[data-action=new]').click();
    await page.locator('#confirm-yes').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __solitaire: { state(): { moves: number } } }).__solitaire.state().moves)).toBe(0);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __solitaire: { idle(): boolean } }).__solitaire.idle())).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __solitaire: { audit(): string[] } }).__solitaire.audit())).toEqual([]);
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
    // Not from the precache: the worker passes these navigations to the network (its route only
    // adds an offline fallback, see src/sw.ts), so the worker itself requests them from the server.
    const fromWorker: string[] = [];
    const onRequest = (r: { url(): string; serviceWorker(): unknown }): void => {
      if (r.serviceWorker()) fromWorker.push(new URL(r.url()).pathname);
    };
    page.context().on('request', onRequest);
    for (const path of ['/some/other.html', '/next/']) {
      await page.goto(path);
      await expect.poll(() => fromWorker, { message: path }).toContain(path);
    }
    page.context().off('request', onRequest);
    // the old deep link is a precached redirect stub (works offline) into Klondike
    for (const path of ['/klondike/', '/klondike/index.html']) {
      const res = await page.goto(path);
      expect(res?.fromServiceWorker(), path).toBe(true);
      await page.waitForURL(/\/#\/play\/klondike$/);
      await expect(page.locator('[data-screen=game]')).toBeVisible();
    }
    // a query is kept (here: the test hooks), the stub then comes from the network
    await page.goto('/klondike/?test=1');
    await page.waitForURL(/\/\?test=1#\/play\/klondike$/);
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    const root = await page.goto('/index.html?x=1');
    expect(root?.fromServiceWorker()).toBe(true);
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
  });
});
