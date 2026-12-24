/** Phase 1b visual layer: name, theme/scheme, card options, fonts, About screen. */
import { expect, test, type Page } from '@playwright/test';
import { createState, serializeState, type SerializedState } from '../../src/engine/state';
import { PILE_IDS as YUKON_PILES } from '../../src/games/yukon/rules';
import { c } from '../unit/helpers';
import { sp } from '../unit/spider-helpers';
import { load, openGame, position, presetSettings, settle, state } from './helpers';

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

  test('fonts are bundled, preloaded and used; no request leaves the origin', async ({ page, baseURL }) => {
    const origin = `${baseURL ?? 'http://127.0.0.1:4173'}/`;
    const foreign: string[] = [];
    const fonts: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) foreign.push(r.url());
      if (r.url().endsWith('.woff2')) fonts.push(r.url());
    });
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('700 20px "Barlow Semi Condensed"', 'A10'))).toBe(true);
    // the rank font and Fraunces (launcher title, sheet titles) are preloaded: exactly once each, with the
    // hashed URL of the built file, which is also the URL of their @font-face (one download each)
    const html = await (await page.request.get('/index.html')).text();
    const preloads = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin/g)].map((m) => m[1] as string);
    expect(preloads).toHaveLength(2);
    expect(preloads.filter((u) => /\/barlow-semi-condensed-700-ranks-[\w-]+\.woff2$/.test(u))).toHaveLength(1);
    expect(preloads.filter((u) => /\/fraunces-600-latin-[\w-]+\.woff2$/.test(u))).toHaveLength(1);
    expect(await page.locator('link[rel=preload][as=font]').count()).toBe(2);
    await page.evaluate(() => document.fonts.load('600 20px Fraunces'));
    expect(await page.evaluate(() => document.fonts.check('600 20px Fraunces'))).toBe(true);
    const abs = preloads.map((u) => new URL(u, origin).href);
    for (const u of abs) expect(fonts.filter((f) => f === u), u).toHaveLength(1);
    expect(new Set(fonts).size).toBe(fonts.length);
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
          for (const n of g.querySelectorAll('rect, use, circle, path')) {
            if (n.closest('g[transform]') && n.parentElement !== g) continue; // inside a turned picture half: the panel is above it
            if (!n.getClientRects().length) continue; // not drawn (the ace of spades' ring in Großdruck)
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

/** Court cards as uncovered top cards (the whole face shows), both labels. */
const COURT_TOPS = position({ t0: ['Kh'], t1: ['Qs'], t2: ['Jd'], t3: ['Kc'], t4: ['Qd'], t5: ['Jh'], t6: ['Qc'] }, { started: true });

/**
 * Pixels (device px) where the court picture and an index both draw ink: the card face is shot
 * three times (index only, picture only, neither) and a pixel counts as ink where a shot differs
 * from the empty face.
 */
async function indexOverlap(page: Page, cards: number[]): Promise<{ card: number; px: number }[]> {
  const out: { card: number; px: number }[] = [];
  const show = (card: number, part: 'ix' | 'ctr' | 'none' | 'all') =>
    page.evaluate(
      ([c, p]) => {
        const f = document.querySelector<HTMLElement>(`.board [data-card="${c}"] .front`);
        if (!f) throw new Error(`card ${c} missing`);
        for (const e of f.querySelectorAll<HTMLElement | SVGElement>('.ix')) e.style.visibility = p === 'ix' || p === 'all' ? '' : 'hidden';
        for (const e of f.querySelectorAll<SVGElement>('.ctr')) e.style.visibility = p === 'ctr' || p === 'all' ? '' : 'hidden';
      },
      [card, part] as const,
    );
  for (const card of cards) {
    const front = page.locator(`.board [data-card="${card}"] .front`);
    const shots: string[] = [];
    for (const part of ['ix', 'ctr', 'none'] as const) {
      await show(card, part);
      shots.push((await front.screenshot({ animations: 'disabled' })).toString('base64'));
    }
    await show(card, 'all');
    const px = await page.evaluate(async (b64: string[]) => {
      const data = await Promise.all(
        b64.map(async (s) => {
          const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0))], { type: 'image/png' }));
          const cv = new OffscreenCanvas(bmp.width, bmp.height);
          const cx = cv.getContext('2d') as OffscreenCanvasRenderingContext2D;
          cx.drawImage(bmp, 0, 0);
          return cx.getImageData(0, 0, bmp.width, bmp.height).data;
        }),
      );
      const [ix, ctr, none] = data as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
      const ink = (a: Uint8ClampedArray, i: number) => Math.abs(a[i]! - none[i]!) + Math.abs(a[i + 1]! - none[i + 1]!) + Math.abs(a[i + 2]! - none[i + 2]!) > 60;
      let n = 0;
      for (let i = 0; i < none.length; i += 4) if (ink(ix, i) && ink(ctr, i)) n++;
      return n;
    }, shots);
    out.push({ card, px });
  }
  return out;
}

/**
 * Per card: does every visible court figure (<use href="#fj|fq|fk">) draw something of figure size?
 * False when the sprite never reached the page (the <use> then points at nothing and has an empty box).
 */
async function figureSizes(page: Page, cards: number[]): Promise<boolean[]> {
  return page.evaluate((list) => {
    const ids = ['symbol#fk', 'symbol#fq', 'symbol#fj', 'clipPath#cc1', 'clipPath#ccn'];
    if (ids.some((sel) => document.querySelectorAll(sel).length !== 1)) return list.map(() => false);
    return list.map((card) => {
      const uses = [...document.querySelectorAll<SVGUseElement>(`.board [data-card="${card}"] .ctr use[href^="#f"]`)].filter((u) => u.getClientRects().length > 0 && getComputedStyle(u.closest('g.c1, g.cn') as Element).display !== 'none');
      return uses.length > 0 && uses.every((u) => {
        const b = u.getBBox();
        return b.width > 50 && b.height > 50; // figure units (0..100)
      });
    });
  }, cards);
}

test.describe('court pictures keep clear of the card index', () => {
  for (const large of [false, true]) {
    for (const labels of ['de', 'intl'] as const) {
      test(`no pixel of the picture under an index${large ? ' (Großdruck)' : ''}, ${labels}`, async ({ page }) => {
        await presetSettings(page, { autoPlay: 'off', largePrint: large, cardLabels: labels });
        await openGame(page);
        await load(page, COURT_TOPS);
        await page.evaluate(() => document.fonts.ready);
        const cards = ['Kh', 'Qs', 'Jd', 'Kc', 'Qd', 'Jh', 'Qc'].map((x) => c(x));
        // the pictures are really there: the sprite reached the built page and every visible figure draws
        expect(await figureSizes(page, cards)).toEqual(cards.map(() => true));
        const hits = (await indexOverlap(page, cards)).filter((x) => x.px > 0);
        expect(hits).toEqual([]);
      });
    }
  }
});

/** Number cards and aces as uncovered top cards. */
const NUMBER_TOPS = position({ t0: ['As'], t1: ['10h'], t2: ['8d'], t3: ['Ac'], t4: ['10s'], t5: ['Ad'], t6: ['4c'] }, { started: true });

test.describe('Großdruck: the large suit symbol on number cards and aces', () => {
  test('one symbol, clear of every index; it follows the 4-colour suits', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', largePrint: true, suitColors: 'international' });
    await openGame(page);
    await load(page, NUMBER_TOPS);
    await page.evaluate(() => document.fonts.ready);
    const cards = ['As', '10h', '8d', 'Ac', '10s', 'Ad', '4c'].map((x) => c(x));
    const seen = await page.evaluate((list) => {
      return list.map((id) => {
        const el = document.querySelector(`.board [data-card="${id}"]`) as HTMLElement;
        const r = el.getBoundingClientRect();
        const uses = [...el.querySelectorAll<SVGElement>('.ctr use, .ctr circle')].filter((u) => u.getClientRects().length > 0).map((u) => u.getBoundingClientRect());
        const u = uses[0];
        return { n: uses.length, w: u ? u.width / r.width : 0, mid: u ? (u.left + u.right) / 2 - (r.left + r.right) / 2 : 99, inside: !!u && u.bottom < r.bottom, big: !!el.closest('.lg') };
      });
    }, cards);
    for (const x of seen) {
      expect(x.n).toBe(1); // one symbol, no ring, no pip grid
      expect(x.w).toBeGreaterThan(x.big ? 0.36 : 0.48); // ♦ is the narrowest: 76 % of its box
      expect(Math.abs(x.mid)).toBeLessThan(0.6);
      expect(x.inside).toBe(true);
    }
    expect((await indexOverlap(page, cards)).filter((x) => x.px > 0)).toEqual([]);
    const blue = await page.locator(`[data-card="${c('8d')}"] .ctr use`).first().evaluate((e) => getComputedStyle(e).fill);
    expect(blue).toBe('rgb(29, 95, 201)');
  });
});

/** FreeCell (Phase 4): the board at the phone and tablet sizes, light and dark (screenshots attached). */
test.describe('FreeCell look', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'the sizes are set per test');
  });

  type Box = { x: number; y: number; w: number; h: number };
  const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

  for (const [w, h, minCw] of [
    [320, 640, 36],
    [360, 740, 40],
    [412, 869, 46],
    [740, 360, 54],
    [800, 1280, 89],
  ] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${w}×${h} ${scheme}: readable cards, cells apart from foundations, no overlap, mirrored for the left hand`, async ({ page }, info) => {
        await page.setViewportSize({ width: w, height: h });
        await page.emulateMedia({ colorScheme: scheme });
        await presetSettings(page, { autoPlay: 'off', scheme: 'system' });
        await openGame(page, 1, 'freecell');
        await page.evaluate(() => document.fonts.ready);
        const geo = async () =>
          page.evaluate(() => {
            const L = (window as unknown as { __solitaire: { layout(): { cw: number; orientation: string; piles: Record<string, { slot: { x: number; y: number; w: number; h: number } }> } } }).__solitaire.layout();
            const rank = document.querySelector<HTMLElement>('.board .card .ix .rk');
            return { L, rankPx: rank ? rank.getBoundingClientRect().height : 0 };
          });
        const { L, rankPx } = await geo();
        expect(L.cw).toBeGreaterThanOrEqual(minCw);
        expect(rankPx).toBeGreaterThanOrEqual(10); // the index stays readable on 36 px cards
        const slots = Object.entries(L.piles).map(([id, p]) => ({ id, ...p.slot }));
        for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) expect(overlap(slots[i]!, slots[j]!), `${slots[i]!.id} / ${slots[j]!.id}`).toBe(false);
        const look = (id: string) => page.locator(`.slot[data-pile="${id}"]`).evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, sh: getComputedStyle(e).boxShadow }));
        const [cell, found] = [await look('c0'), await look('f0')];
        expect(cell.bg).not.toBe(found.bg);
        expect(cell.sh).not.toBe('none');
        await info.attach(`freecell-${w}x${h}-${scheme}.png`, { body: await page.screenshot(), contentType: 'image/png' });
        // left hand: the board mirrors (cells and foundations swap sides)
        const c0 = L.piles.c0!.slot.x;
        const f0 = L.piles.f0!.slot.x;
        await page.evaluate(() => {
          const app = (window as unknown as { __solitaire: { app: { ctx: { settings: { global: { leftHanded: boolean } }; saveSettings(): void }; game: { refresh(): void } } } }).__solitaire.app;
          app.ctx.settings.global.leftHanded = true;
          app.ctx.saveSettings();
          app.game.refresh();
        });
        await settle(page);
        const m = (await geo()).L;
        expect(Math.sign(m.piles.c0!.slot.x - m.piles.f0!.slot.x)).toBe(-Math.sign(c0 - f0));
      });
    }
  }
});

/**
 * Spider (Phase 5): a mid-game board with long columns, tens and courts, two runs home and two
 * deals left (4 suits), at the phone and tablet sizes (screenshots attached).
 */
function spiderLong(): SerializedState {
  const s = sp(
    {
      t0: ["Ks'", "Qh'", "Js'", "10h'", "9s'", "8h'", "7s'", "6h'"],
      t1: ['Qd', 'Jd', '10d', '9d', '8d', '7d', '6d', '5d', '4d', '3d', '2d'],
      t2: ['Kc', 'Qc', 'Jc', '10c', '9c'],
      t3: ["10s'"],
      t4: ["Kh'", "Qs'", "Jh'"],
      t5: ["Kd'", "Qc'", "Jd'", "10c'", "9d'"],
      t6: ['8c', "7h'"],
      t7: ["9h'", "8s'"],
      t8: ["Jc'"],
      t9: ['5c', '4c'],
    },
    { runs: 2 },
  );
  const used = new Set(Object.values(s.piles).flat());
  const free: number[] = [];
  for (let k = 0; k < 104; k++) if (!used.has(k)) free.push(k);
  (s.piles.stock as number[]).push(...free.splice(0, 20));
  free.forEach((k, i) => (s.piles[`t${i % 10}`] as number[]).unshift(k));
  return { ...serializeState(s), started: true, moves: 61, timeMs: 400_000 };
}
const SPIDER_LONG = spiderLong();

test.describe('Spider look', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'the sizes are set per test');
  });
  test.use({ deviceScaleFactor: 2 });

  type Box = { x: number; y: number; w: number; h: number };
  const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

  for (const [w, h, minCw, big] of [
    [320, 552, 28, true],
    [360, 640, 32, true],
    [660, 360, 34, true],
    [712, 1138, 60, false],
  ] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${w}×${h} ${scheme}: big index readable, "10" clear of the pip, stock in groups, eight foundation wells`, async ({ page }, info) => {
        await page.setViewportSize({ width: w, height: h });
        await page.emulateMedia({ colorScheme: scheme });
        await presetSettings(page, { autoPlay: 'off', scheme: 'system' });
        await openGame(page, 1, 'spider');
        await load(page, SPIDER_LONG, { suits: 4 });
        await page.evaluate(() => document.fonts.ready);
        const r = await page.evaluate(() => {
          const L = (window as unknown as { __solitaire: { layout(): { cw: number; orientation: string; piles: Record<string, { slot: { x: number; y: number; w: number; h: number }; cards: { x: number; y: number }[] }> } } }).__solitaire.layout();
          const up = [...document.querySelectorAll<HTMLElement>('.board .card:not(.down)')];
          const rank = up[0]?.querySelector('.ix:not(.ix2) .rk')?.getBoundingClientRect().height ?? 0;
          // every face-up ten: the rank box ends before the pip begins
          const tens = up
            .map((e) => e.querySelector('.ix:not(.ix2)'))
            .filter((ix): ix is Element => !!ix?.querySelector('.rk.ten'))
            .map((ix) => (ix.querySelector('.ip') as Element).getBoundingClientRect().left - (ix.querySelector('.rk') as Element).getBoundingClientRect().right);
          return { L, rank, tens, big: document.querySelector('.board')?.classList.contains('bigix') };
        });
        expect(r.L.cw).toBeGreaterThanOrEqual(minCw);
        expect(r.big).toBe(big);
        expect(r.rank).toBeGreaterThanOrEqual(big ? 0.45 * r.L.cw : 12);
        expect(r.rank).toBeGreaterThanOrEqual(12);
        expect(r.tens.length).toBeGreaterThan(3);
        for (const gap of r.tens) expect(gap).toBeGreaterThanOrEqual(1);
        // the stock: 20 cards = two backs
        const st = r.L.piles.stock!.cards.map((p) => (r.L.orientation === 'portrait' ? p.x : p.y));
        expect(new Set(st.map((v) => Math.round(v * 10))).size).toBe(2);
        // eight foundation wells (two filled), no overlapping slots
        await expect(page.locator('.slot[data-kind=foundation]')).toHaveCount(8);
        const slots = Object.entries(r.L.piles).map(([id, p]) => ({ id, ...p.slot }));
        for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) expect(overlap(slots[i]!, slots[j]!), `${slots[i]!.id} / ${slots[j]!.id}`).toBe(false);
        // no art peeks out of a fanned card
        expect((await centreClearance(page)).filter((x) => x.gap < 1)).toEqual([]);
        await info.attach(`spider-${w}x${h}-${scheme}.png`, { body: await page.screenshot(), contentType: 'image/png' });
      });
    }
  }

  for (const [w, h] of [
    [320, 552],
    [360, 640],
  ] as const) {
    test(`${w}×${h} Großdruck: the centre art stays under the next card, "10" clear of the pip`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await presetSettings(page, { autoPlay: 'off', largePrint: true });
      await openGame(page, 1, 'spider');
      await load(page, SPIDER_LONG, { suits: 4 });
      await page.evaluate(() => document.fonts.ready);
      expect((await centreClearance(page)).filter((x) => x.gap < 1)).toEqual([]);
      const tens = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.board .card:not(.down) .ix:not(.ix2)')]
          .filter((ix) => ix.querySelector('.rk.ten'))
          .map((ix) => (ix.querySelector('.ip') as Element).getBoundingClientRect().left - (ix.querySelector('.rk') as Element).getBoundingClientRect().right),
      );
      expect(tens.length).toBeGreaterThan(3);
      for (const gap of tens) expect(gap).toBeGreaterThanOrEqual(1);
    });
  }
});

/**
 * Yukon: `n` open cards in no order in one column (about 7 % of the boards met with the hints have
 * 26 or more, tests/unit/yukon-layout.test.ts), face-down cards and short columns beside it.
 */
function yukonLong(n: number): SerializedState {
  const all = Array.from({ length: 52 }, (_, i) => (i * 23) % 52); // courts, tens and aces all over the column
  const s = createState(52, YUKON_PILES);
  s.piles.t3 = all.slice(0, n);
  const rest = all.slice(n);
  const cols = ['t0', 't1', 't2', 't4', 't5'];
  rest.forEach((k, i) => (s.piles[cols[i % cols.length] as string] as number[]).push(k));
  for (const k of s.piles.t3) s.faceUp[k] = 1;
  for (const t of cols) s.faceUp[(s.piles[t] as number[]).at(-1) as number] = 1;
  return { ...serializeState(s), started: true, moves: 40, timeMs: 300_000 };
}

test.describe('Yukon look', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'the sizes are set per test');
  });
  test.use({ deviceScaleFactor: 2 });

  for (const [w, h, n, minCw] of [
    [320, 640, 28, 33],
    [360, 740, 28, 38],
    [412, 869, 28, 43],
    [740, 360, 16, 43], // the second of the card sizes in landscape (LayoutSpec.fill.sizes)
    [740, 360, 24, 34],
    [640, 360, 24, 34],
    [800, 1280, 28, 80],
  ] as const) {
    for (const [scheme, large] of [
      ['light', false],
      ['dark', false],
      ['light', true],
      ['dark', true],
    ] as const) {
      test(`${w}×${h} ${scheme}${large ? ' Großdruck' : ''}: a column of ${n} open cards shows every index whole; a tap on a strip lifts from that card on`, async ({ page }, info) => {
        await page.setViewportSize({ width: w, height: h });
        await page.emulateMedia({ colorScheme: scheme });
        await presetSettings(page, { autoPlay: 'off', scheme: 'system', largePrint: large, tapToMove: false });
        await openGame(page, 1, 'yukon');
        const board = yukonLong(n);
        await load(page, board);
        await page.evaluate(() => document.fonts.ready);
        const r = await page.evaluate(() => {
          const hook = (window as unknown as { __solitaire: { layout(): { cw: number }; state(): { piles: Record<string, number[]> } } }).__solitaire;
          const ids = hook.state().piles.t3 as number[];
          const els = ids.map((id) => document.querySelector(`.board [data-card="${id}"]`) as HTMLElement);
          const cut: string[] = [];
          const strips: number[] = [];
          els.forEach((el, i) => {
            const top = el.getBoundingClientRect().top;
            const next = els[i + 1]?.getBoundingClientRect().top ?? el.getBoundingClientRect().bottom;
            // the baseline of the rank: an empty inline box stands on it
            const rk = el.querySelector('.ix:not(.ix2) .rk') as HTMLElement;
            const mark = document.createElement('span');
            mark.style.cssText = 'display:inline-block;width:0;height:0';
            rk.append(mark);
            const base = mark.getBoundingClientRect().bottom;
            mark.remove();
            if (base > next + 0.5) cut.push(`${rk.textContent}: ${(base - next).toFixed(1)} px`);
            strips.push((top + next) / 2);
          });
          return { cw: hook.layout().cw, cut, strips, x: els[0]!.getBoundingClientRect().left + els[0]!.getBoundingClientRect().width / 2, low: els.at(-1)!.getBoundingClientRect().bottom, board: document.querySelector('.board')!.getBoundingClientRect().bottom };
        });
        expect(r.cw).toBeGreaterThanOrEqual(minCw);
        expect(r.cut).toEqual([]);
        expect(r.low).toBeLessThanOrEqual(r.board);
        // no art peeks out of a fanned card
        expect((await centreClearance(page)).filter((x) => x.gap < 1)).toEqual([]);
        // the kings of the column (t6 is empty): a tap on the middle of the strip picks that card and all above it
        const t3 = board.piles.t3 as number[];
        const kings = t3.map((k, i) => ({ k, i })).filter((x) => x.k % 13 === 12 && x.i > 0);
        expect(kings.length).toBeGreaterThan(0);
        for (const { i } of kings) {
          await page.touchscreen.tap(r.x, r.strips[i] as number);
          await expect(page.locator('.card.selected')).toHaveCount(n - i);
          await page.touchscreen.tap(r.x, r.strips[i] as number);
          await expect(page.locator('.card.selected')).toHaveCount(0);
        }
        await info.attach(`yukon-${w}x${h}-${n}-${scheme}${large ? '-gross' : ''}.png`, { body: await page.screenshot(), contentType: 'image/png' });
      });
    }
  }

  test('court pictures and the big suit symbols keep clear of the index on Yukon’s cards', async ({ page }) => {
    for (const large of [false, true]) {
      await presetSettings(page, { autoPlay: 'off', largePrint: large });
      await openGame(page, 1, 'yukon');
      const tops = ['Kh', 'Qs', '10d', 'As', 'Jc'].map((x) => c(x));
      const s = createState(52, YUKON_PILES);
      const rest = Array.from({ length: 52 }, (_, i) => i).filter((k) => !tops.includes(k));
      rest.forEach((k, i) => (s.piles[`t${i % 5}`] as number[]).push(k));
      tops.forEach((k, i) => ((s.piles[`t${i}`] as number[]).push(k), (s.faceUp[k] = 1)));
      await load(page, { ...serializeState(s), started: true });
      await page.evaluate(() => document.fonts.ready);
      expect((await indexOverlap(page, tops)).filter((x) => x.px > 0)).toEqual([]);
      await page.evaluate(() => localStorage.clear());
    }
  });
});

/**
 * Ink columns of one character of a rank ("1" or "0" of a ten): the other character is made transparent
 * (same text, same shaping), the index strip is photographed and the columns that differ from the face
 * are found. Returns CSS px relative to the card's left edge.
 */
async function rankInk(page: Page, card: number, keep: 0 | 1): Promise<{ left: number; right: number }> {
  const rk = page.locator(`.board [data-card="${card}"] .ix:not(.ix2) .rk`);
  await rk.evaluate((e, k) => {
    e.dataset.text = e.textContent ?? '';
    const [a, b] = [...(e.dataset.text as string)];
    e.innerHTML = `<span style="${k === 1 ? '' : 'color:transparent'}">${a}</span><span style="${k === 0 ? '' : 'color:transparent'}">${b}</span>`;
  }, keep);
  const c = (await page.locator(`.board [data-card="${card}"]`).boundingBox())!;
  const r = (await rk.boundingBox())!;
  const top = Math.max(r.y, c.y + 3);
  const clip = { x: c.x + 2, y: top, width: c.width * 0.6, height: r.y + r.height - top };
  const png = await page.screenshot({ clip });
  await rk.evaluate((e) => (e.textContent = e.dataset.text ?? ''));
  const cols = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext('2d') as CanvasRenderingContext2D;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    // the face is the most frequent colour of the strip
    const freq = new Map<number, number>();
    for (let i = 0; i < d.length; i += 4) {
      const k = ((d[i] as number) << 16) | ((d[i + 1] as number) << 8) | (d[i + 2] as number);
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
    const face = [...freq].sort((x, y) => y[1] - x[1])[0]![0];
    const fc = [face >> 16, (face >> 8) & 255, face & 255];
    const ink: number[] = [];
    for (let x = 0; x < cv.width; x++) {
      for (let y = 0; y < cv.height; y++) {
        const i = (y * cv.width + x) * 4;
        if (Math.abs((d[i] as number) - fc[0]!) + Math.abs((d[i + 1] as number) - fc[1]!) + Math.abs((d[i + 2] as number) - fc[2]!) > 90) {
          ink.push(x);
          break;
        }
      }
    }
    return { w: cv.width, first: ink[0] ?? -1, last: ink[ink.length - 1] ?? -1 };
  }, png.toString('base64'));
  const scale = cols.w / clip.width;
  return { left: 2 + cols.first / scale, right: 2 + (cols.last + 1) / scale };
}

test.describe('Großdruck "10": the 1 and the 0 stay apart', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'the sizes are set per test');
  });
  // fine pixels: a gap of 0.08 em is 6–8 device pixels here
  test.use({ deviceScaleFactor: 4 });
  const TEN = c('10c');

  for (const [game, w, h] of [
    ['klondike', 412, 846],
    ['klondike', 740, 360],
    ['spider', 360, 640],
  ] as const) {
    test(`${game} ${w}×${h}: a visible gap between "1" and "0", the rank inside its index box, clear of the pip`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await presetSettings(page, { autoPlay: 'off', largePrint: true });
      await openGame(page, 1, game);
      if (game === 'klondike') await load(page, SETUP);
      else await load(page, SPIDER_LONG, { suits: 4 });
      await page.evaluate(() => document.fonts.ready);
      const card =
        game === 'klondike'
          ? TEN
          : // a ten on top of its column (nothing covers the rest of its face: t3 "10s")
            ((await state(page)).piles.t3!.at(-1) as number);
      const one = await rankInk(page, card, 1);
      const zero = await rankInk(page, card, 0);
      const g = await page.evaluate((id) => {
        const el = document.querySelector(`.board [data-card="${id}"]`) as HTMLElement;
        const cd = el.getBoundingClientRect();
        const rk = el.querySelector('.ix:not(.ix2) .rk') as HTMLElement;
        const r = rk.getBoundingClientRect();
        const ip = (el.querySelector('.ix:not(.ix2) .ip') as Element).getBoundingClientRect();
        return { font: parseFloat(getComputedStyle(rk).fontSize), left: r.left - cd.left, right: r.right - cd.left, pip: ip.left - cd.left, big: !!document.querySelector('.board.bigix') };
      }, card);
      expect(g.big).toBe(game === 'spider');
      // the two digits do not touch: at least 0.08 em of face between them (was 0.06 em)
      expect(zero.left - one.right).toBeGreaterThanOrEqual(0.08 * g.font);
      // the rank (box and ink) stays in its index box: right of the card edge, left of the pip
      expect(g.left).toBeGreaterThan(0);
      expect(one.left).toBeGreaterThan(0);
      expect(g.right).toBeLessThanOrEqual(g.pip - 1);
      expect(zero.right).toBeLessThanOrEqual(g.pip - 1);
    });
  }

  test('the zero is plain: one counter, no slash (design/plain-zero.py)', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', largePrint: true });
    await openGame(page);
    await load(page, SETUP);
    const r = await page.evaluate(async () => {
      const rk = document.querySelector('.board .card .ix .rk') as HTMLElement;
      const cs = getComputedStyle(rk);
      const font = `${cs.fontWeight} 200px ${cs.fontFamily}`;
      await document.fonts.load(font, '0');
      const [w, h] = [260, 260];
      const cx = new OffscreenCanvas(w, h).getContext('2d') as OffscreenCanvasRenderingContext2D;
      cx.font = font;
      cx.fillText('0', 60, 210);
      const d = cx.getImageData(0, 0, w, h).data;
      const free = Array.from({ length: w * h }, (_, i) => d[i * 4 + 3]! < 128);
      // areas without ink: the outside and the counters
      let areas = 0;
      for (let i = 0; i < free.length; i++) {
        if (!free[i]) continue;
        areas++;
        const todo = [i];
        free[i] = false;
        while (todo.length) {
          const j = todo.pop() as number;
          const x = j % w;
          for (const k of [j - w, j + w, x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1]) if (k >= 0 && free[k]) { free[k] = false; todo.push(k); }
        }
      }
      return { areas, family: cs.fontFamily, loaded: document.fonts.check(font, '0') };
    });
    expect(r.family).toMatch(/Atkinson/);
    expect(r.loaded).toBe(true);
    expect(r.areas).toBe(2);
  });

  test('normal print keeps its tens as they were', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, SETUP);
    const st = await page.locator(`.board [data-card="${TEN}"] .ix:not(.ix2) .rk`).evaluate((e) => {
      const cs = getComputedStyle(e);
      return { ls: parseFloat(cs.letterSpacing) / parseFloat(cs.fontSize), transform: cs.transform };
    });
    expect(st.ls).toBeCloseTo(-0.07, 3);
    expect(st.transform).toBe('none');
  });
});

test.describe('quick games look (TriPeaks, Golf, Pyramide)', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'the sizes are set per test');
  });
  test.use({ deviceScaleFactor: 2 });

  // smallest card width (px) per game at each board size (docs/analyse/schnelle-spiele.md §10)
  const SIZES = [
    { w: 360, h: 740, cw: { tripeaks: 32, golf: 44, pyramid: 45 } },
    { w: 412, h: 915, cw: { tripeaks: 37, golf: 50, pyramid: 51 } },
    { w: 740, h: 360, cw: { tripeaks: 55, golf: 60, pyramid: 60 } },
    { w: 800, h: 1280, cw: { tripeaks: 70, golf: 95, pyramid: 95 } },
  ] as const;
  for (const { w, h, cw } of SIZES) {
    for (const scheme of ['light', 'dark'] as const) {
      for (const game of ['tripeaks', 'golf', 'pyramid'] as const) {
        test(`${game} ${w}×${h} ${scheme}: cards as large as planned, all on screen, readable index`, async ({ page }, info) => {
          await page.setViewportSize({ width: w, height: h });
          await page.emulateMedia({ colorScheme: scheme });
          await presetSettings(page, { autoPlay: 'off', scheme: 'system' });
          await openGame(page, 7, game);
          await page.evaluate(() => document.fonts.ready);
          const r = await page.evaluate(() => {
            const L = (window as unknown as { __solitaire: { layout(): { cw: number } } }).__solitaire.layout();
            const vw = document.documentElement.clientWidth;
            const vh = document.documentElement.clientHeight;
            const off = [...document.querySelectorAll<HTMLElement>('.board .card')].filter((e) => {
              const b = e.getBoundingClientRect();
              return b.left < -0.5 || b.right > vw + 0.5 || b.top < -0.5 || b.bottom > vh + 0.5;
            }).length;
            const up = document.querySelector<HTMLElement>('.board .card:not(.down):not(.covered)');
            const rank = up?.querySelector('.ix:not(.ix2) .rk')?.getBoundingClientRect().height ?? 0;
            return { cw: L.cw, off, rank, overflow: document.documentElement.scrollWidth - vw };
          });
          expect(r.cw).toBeGreaterThanOrEqual(cw[game]);
          expect(r.off).toBe(0);
          expect(r.overflow).toBeLessThanOrEqual(0);
          expect(r.rank).toBeGreaterThanOrEqual(12);
          await info.attach(`${game}-${w}x${h}-${scheme}.png`, { body: await page.screenshot(), contentType: 'image/png' });
        });
      }
    }
  }
});
