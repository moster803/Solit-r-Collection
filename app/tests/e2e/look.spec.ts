/** Phase 1b visual layer: name, theme/scheme, card options, fonts, About screen. */
import { expect, test, type Page } from '@playwright/test';
import { c } from '../unit/helpers';
import { load, openGame, position, presetSettings } from './helpers';

const QD = c('Qd');
const SETUP = position({ t0: ['#As', 'Kh', 'Qc', 'Jh', '10c'], t1: ['Qd'], t2: ['9d'] }, { started: true });

const attr = (page: Page, name: string) => page.evaluate((n) => document.documentElement.getAttribute(n), name);
const rankText = (page: Page, card: number) => page.locator(`.board [data-card="${card}"] .ix:not(.ix2) .rk`).textContent();

async function openSettingsFromGame(page: Page): Promise<void> {
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-settings').click();
  await expect(page.locator('dialog[data-dialog=settings]')).toBeVisible();
}

test.describe('look and card options', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough for these');
  });

  test('name: launcher heading with Test badge, title, manifest', async ({ page }) => {
    await page.goto('/?test=1#/');
    await expect(page.locator('.launcher h1')).toHaveText(/^Solitär Kollektion\s*Test$/);
    await expect(page).toHaveTitle('Solitär Kollektion (Test)');
    const res = await page.request.get('/manifest.webmanifest');
    const m = (await res.json()) as { name: string; short_name: string; icons: { purpose: string }[] };
    expect(m.name).toBe('Solitär Kollektion (Test)');
    expect(m.short_name).toBe('Solitär Test');
    expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  test('scheme: System follows the device live; Hell/Dunkel override it; theme-color follows', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    expect(await attr(page, 'data-theme')).toBe('kiefer');
    expect(await attr(page, 'data-scheme')).toBe('dark');
    const meta = () => page.locator('meta[name=theme-color]').getAttribute('content');
    const darkMeta = await meta();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => attr(page, 'data-scheme')).toBe('light');
    expect(await meta()).not.toBe(darkMeta);
    await openSettingsFromGame(page);
    await page.locator('[data-setting=scheme] [data-value=dark]').click();
    expect(await attr(page, 'data-scheme')).toBe('dark');
    expect(await meta()).toBe(darkMeta);
    // the sheet itself uses the theme surface
    const bg = await page.locator('dialog[data-dialog=settings]').evaluate((d) => getComputedStyle(d).backgroundColor);
    expect(bg).toBe('rgb(21, 32, 28)'); // Kiefer --surface #15201c
    await page.reload();
    await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
    expect(await attr(page, 'data-scheme')).toBe('dark'); // persisted, although the device is light
  });

  test('Beschriftung switches B/D/K ↔ J/Q/K live, Großdruck and 4 colours apply at once', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, SETUP);
    expect(await rankText(page, QD)).toBe('D');
    const step0 = await page.evaluate(() => {
      const L = (window as unknown as { __solitaire: { layout(): { ch: number; piles: Record<string, { cards: { y: number }[] }> } } }).__solitaire.layout();
      const t0 = L.piles.t0!.cards;
      return { step: t0[3]!.y - t0[2]!.y, ch: L.ch };
    });
    expect(step0.step).toBeGreaterThanOrEqual(0.26 * step0.ch - 0.01);

    await openSettingsFromGame(page);
    await page.locator('[data-setting=cardLabels] [data-value=intl]').click();
    expect(await rankText(page, QD)).toBe('Q'); // live, while the sheet is open
    await expect(page.locator('[data-preview] .ix:not(.ix2) .rk', { hasText: 'Q' })).toHaveCount(1);
    await page.locator('[data-setting=largePrint] [data-value=true]').click();
    await page.locator('[data-setting=suitColors] [data-value=international]').click();
    expect(await attr(page, 'data-print')).toBe('large');
    expect(await attr(page, 'data-suits')).toBe('international');
    const diamond = await page.locator(`[data-card="${QD}"] .front`).evaluate((e) => getComputedStyle(e).color);
    expect(diamond).toBe('rgb(29, 95, 201)'); // --ink-blue #1d5fc9
    await page.locator('#settings-close').click();
    const step1 = await page.evaluate(() => {
      const L = (window as unknown as { __solitaire: { layout(): { ch: number; piles: Record<string, { cards: { y: number }[] }> } } }).__solitaire.layout();
      const t0 = L.piles.t0!.cards;
      return { step: t0[3]!.y - t0[2]!.y, ch: L.ch };
    });
    expect(step1.step).toBeGreaterThanOrEqual(0.34 * step1.ch - 0.01);
    // persisted
    await page.reload();
    await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
    expect(await rankText(page, c('Kh'))).toBe('K');
    expect(await rankText(page, c('Jh'))).toBe('J');
    expect(await attr(page, 'data-print')).toBe('large');
  });

  test('fonts are bundled, preloaded and used; no request leaves the origin', async ({ page }) => {
    const foreign: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('http://127.0.0.1:4173/') && !r.url().startsWith('data:')) foreign.push(r.url());
    });
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('700 20px "Barlow Semi Condensed"', 'A10'))).toBe(true);
    expect(await page.locator('link[rel=preload][as=font]').count()).toBe(1);
    const rankFont = await page.locator('.card .rk').first().evaluate((e) => getComputedStyle(e).fontFamily);
    expect(rankFont).toContain('Barlow Semi Condensed');
    expect(foreign).toEqual([]);
  });

  test('"Über & Lizenzen" from the settings: version, privacy, three OFL fonts with full text', async ({ page }) => {
    await page.goto('/?test=1#/');
    await page.locator('[data-action=settings]').click();
    await page.locator('dialog[data-dialog=settings] [data-action=about]').click();
    const about = page.locator('dialog[data-dialog=about]');
    await expect(about).toBeVisible();
    // opens at its top (showModal focuses the first <summary> halfway down otherwise)
    expect(await about.evaluate((d) => d.scrollTop)).toBe(0);
    await expect(about.locator('h2, .about-head').first()).toBeInViewport();
    await expect(about.locator('[data-about=version]')).toContainText('Version');
    await expect(about).toContainText('keine Anmeldung');
    await expect(about.locator('[data-font]')).toHaveCount(3);
    const first = about.locator('[data-font="Barlow Semi Condensed"]');
    await first.locator('summary').click();
    await expect(first.locator('pre.license')).toContainText('SIL OPEN FONT LICENSE Version 1.1');
    await expect(first.locator('pre.license')).toContainText('PERMISSION & CONDITIONS');
    // Back closes About first, the settings stay open
    await page.goBack();
    await expect(about).toHaveCount(0);
    await expect(page.locator('dialog[data-dialog=settings]')).toBeVisible();
  });
});

/** For every face-up card with another card fanned over it: how far the top of its visible centre art sits below that card (px; < 0 = it peeks out). */
async function centreClearance(page: Page): Promise<{ card: string; gap: number }[]> {
  return page.evaluate(() => {
    const out: { card: string; gap: number }[] = [];
    const L = (window as unknown as { __solitaire: { layout(): { piles: Record<string, { cards: unknown[] }> } } }).__solitaire.layout();
    const st = (window as unknown as { __solitaire: { state(): { piles: Record<string, number[]> } } }).__solitaire.state();
    for (const [id, cards] of Object.entries(st.piles)) {
      if (!id.startsWith('t') || !L.piles[id]) continue;
      for (let i = 0; i + 1 < cards.length; i++) {
        const el = document.querySelector<HTMLElement>(`.board [data-card="${cards[i]}"]`);
        const next = document.querySelector<HTMLElement>(`.board [data-card="${cards[i + 1]}"]`);
        if (!el || !next || el.classList.contains('down')) continue;
        const ctr = el.querySelector('svg.ctr');
        if (!ctr || getComputedStyle(ctr).display === 'none') continue;
        let top = Infinity;
        for (const g of ctr.querySelectorAll(':scope > g')) {
          if (getComputedStyle(g).display === 'none') continue;
          for (const n of g.querySelectorAll('rect, use, circle')) {
            if (n.closest('g[transform]') && n.parentElement !== g) continue; // inside an emblem: the panel is above it
            top = Math.min(top, n.getBoundingClientRect().top);
          }
        }
        if (top === Infinity) continue;
        out.push({ card: el.title || String(cards[i]), gap: top - next.getBoundingClientRect().top });
      }
    }
    return out;
  });
}

/** Columns full of courts and tens (worst case for the index band). */
const COURTS = position(
  {
    t0: ['#As', 'Kh', 'Qs', 'Jh', '10s'],
    t1: ['Ks', 'Qh', 'Jc', '10d'],
    t2: ['Kd', 'Qc', 'Jd', '10c'],
    t3: ['Kc', 'Qd', 'Js', '10h', '9s'],
    t4: ['9h', '8s', '7h'],
    t5: ['8h', '7s'],
    t6: ['8c', '7d'],
  },
  { started: true },
);

test.describe('centre art never peeks out of a fanned card', () => {
  for (const large of [false, true]) {
    test(`courts and pips stay under the next card${large ? ' (Großdruck)' : ''}`, async ({ page }, info) => {
      test.skip(info.project.name === 'phone-landscape' && !large, 'portrait and tablet cover the normal print');
      await presetSettings(page, { autoPlay: 'off', largePrint: large });
      await openGame(page);
      await load(page, COURTS);
      await page.evaluate(() => document.fonts.ready);
      const peeks = (await centreClearance(page)).filter((x) => x.gap < 1);
      expect(peeks).toEqual([]);
    });
  }
});
