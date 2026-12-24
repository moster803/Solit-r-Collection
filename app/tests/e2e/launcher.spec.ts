/** Phase 2 start page: "Weiterspielen" card with preview, game tiles with win rate, navigation. */
import { expect, test, type Page } from '@playwright/test';
import { PREFIX, openGame, presetSettings, settle, state, tapPile } from './helpers';

const STATS = {
  v: 1,
  games: {
    klondike: {
      draw1: { played: 25, won: 11, streak: 1, bestStreak: 3, bestTimeMs: 200_000, fewestMoves: 90, bestScore: null, totalWinTimeMs: 2_200_000, timedWins: 11, lastPlayedAt: 1 },
      draw3: { played: 6, won: 2, streak: 0, bestStreak: 1, bestTimeMs: 300_000, fewestMoves: 120, bestScore: null, totalWinTimeMs: 600_000, timedWins: 2, lastPlayedAt: 1 },
    },
  },
};

async function presetStats(page: Page): Promise<void> {
  await page.addInitScript(
    ([key, s]) => {
      if (!localStorage.getItem(key as string)) localStorage.setItem(key as string, JSON.stringify(s));
    },
    [PREFIX + 'stats', STATS] as const,
  );
}

const fmt = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Opens a game, makes `n` draws from the stock and goes back to the launcher. */
async function runningGame(page: Page, n = 3): Promise<void> {
  await openGame(page, 777);
  for (let i = 0; i < n; i++) await tapPile(page, 'stock');
  await page.goBack();
  await expect(page.locator('[data-screen=launcher]')).toBeVisible();
}

test.describe('launcher', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('no running game: no "Weiterspielen" card; the tile says "not played yet" and has ONE action, "Spielen"', async ({ page }) => {
    await page.goto('/?test=1#/');
    await expect(page.locator('.launcher h1')).toHaveText(/^Solitär Kollektion\s*Test$/);
    await expect(page.locator('[data-action=resume]')).toHaveCount(0);
    const tile = page.locator('.tile[data-game=klondike]');
    await expect(tile.locator('h3')).toHaveText('Klondike');
    await expect(tile.locator('.tile-stats')).toHaveAttribute('data-played', '0');
    await expect(tile.locator('.tile-stats')).toContainText('Noch nicht gespielt');
    await expect(tile.locator('.tile-art .card')).not.toHaveCount(0);
    await expect(tile.locator('button')).toHaveCount(1);
    await expect(tile.locator('[data-action=new]')).toHaveCount(0);
    const play = tile.locator('[data-action=play]');
    await expect(play).toHaveText('Spielen');
    expect((await play.boundingBox())?.height).toBeGreaterThanOrEqual(47.5); // design.md §4: controls ≥ 48 px
    await play.click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
  });

  test('tile shows the win rate and games played from the statistics', async ({ page }) => {
    await presetStats(page);
    await page.goto('/?test=1#/');
    const st = page.locator('.tile[data-game=klondike] .tile-stats');
    // 31 played, 13 won → 42 %
    await expect(st).toHaveAttribute('data-rate', '42');
    await expect(st).toHaveAttribute('data-played', '31');
    await expect(st).toContainText('42 % gewonnen');
    await expect(st).toContainText('31 Spiele · Bestzeit 3:20');
    // streak 1 is not shown (only from 2 on)
    await expect(st).toHaveAttribute('aria-label', 'Klondike: 42 % gewonnen, 31 Spiele, Bestzeit 3:20');
  });

  test('a running game is not counted as lost on the tile (first game: "läuft", later: rate of finished games)', async ({ page }) => {
    await runningGame(page, 1);
    let st = page.locator('.tile[data-game=klondike] .tile-stats');
    // the statistics already count it (from its first move), the tile does not
    await expect(st).toHaveAttribute('data-played', '0');
    await expect(st).toContainText('Deine erste Partie läuft');
    await expect(page.locator('.tile[data-game=klondike] .ring')).toHaveCount(0);

    // with earlier games: the running one is left out of games played and the win rate
    await page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k) ?? '{}');
      const v = s.games.klondike.draw1;
      v.played += 4; // 5 counted (incl. the running game), 2 won
      v.won = 2;
      v.streak = 2;
      localStorage.setItem(k, JSON.stringify(s));
    }, PREFIX + 'stats');
    await page.reload();
    st = page.locator('.tile[data-game=klondike] .tile-stats');
    await expect(st).toHaveAttribute('data-played', '4');
    await expect(st).toHaveAttribute('data-rate', '50');
    await expect(st).toContainText('4 Spiele · Serie 2');
  });

  test('running game: the card shows the real board, time and moves; one tap continues it', async ({ page }) => {
    await openGame(page, 777);
    for (let i = 0; i < 3; i++) await tapPile(page, 'stock');
    const before = await state(page);
    await page.goBack();
    const hero = page.locator('.hero[data-action=resume]');
    await expect(hero).toBeVisible();
    // the clock ran on until the game was left: the card shows the time that was saved then
    before.timeMs = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').snapshot.timeMs, PREFIX + 'game/klondike');
    await expect(hero.locator('.hero-name')).toHaveText('Klondike');
    await expect(hero.locator('[data-variant]')).toHaveText('1 Karte');
    // label first, as in the game's header
    await expect(hero.locator('[data-stat=moves]')).toHaveText('Züge 3');
    await expect(hero.locator('[data-stat=time]')).toHaveText(`Zeit ${fmt(before.timeMs)}`);
    await expect(hero.locator('.hero-prog')).toContainText('0 von 52 Karten abgelegt');
    await expect(hero).toHaveAttribute('aria-label', `Weiterspielen: Klondike, 1 Karte, Zeit ${fmt(before.timeMs)}, 3 Züge`);
    // the preview is the saved position: every tableau card, the waste's top card (3 draws) and the stock's top
    const faceUp = await hero.locator('.mini text').count();
    const backs = await hero.locator('.mini use[href="#pv-b"]').count();
    const up = Object.entries(before.piles)
      .filter(([id]) => id.startsWith('t'))
      .reduce((n, [, cards]) => n + cards.filter((c) => before.faceUp[c] === '1').length, 0);
    expect(faceUp).toBe(up + 1); // + the waste's top card
    expect(backs).toBe(28 - 7 + 1); // covered tableau cards + the stock
    // one clear action: the card continues; the tile only offers "Neues Spiel" (no second yellow button)
    const tile = page.locator('.tile[data-game=klondike]');
    await expect(tile.locator('[data-action=play]')).toHaveCount(0);
    await expect(tile.locator('button')).toHaveCount(1);
    await expect(tile.locator('[data-action=new]')).toHaveText('Neues Spiel');
    // the subtitle gives way to the card
    await expect(page.locator('.lhead .sub')).toBeHidden();

    await hero.click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await settle(page);
    const after = await state(page);
    expect(after.piles).toEqual(before.piles);
    expect(after.moves).toBe(3);
  });

  test('"Neu" on the tile: asks while a game runs, then deals a new game', async ({ page }) => {
    await runningGame(page);
    const old = (await page.evaluate(() => localStorage.getItem('solitaire-beta/game/klondike'))) ?? '';
    await page.locator('.tile[data-game=klondike] [data-action=new]').click();
    const dlg = page.locator('[data-dialog=confirm-new]');
    await expect(dlg).toBeVisible();
    await page.locator('#confirm-yes').click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await settle(page);
    const s = await state(page);
    expect(s.moves).toBe(0);
    expect(JSON.parse(old).seed).not.toBe(await page.evaluate(() => (window as unknown as { __solitaire: { app: { game: { session: { seed: number } } } } }).__solitaire.app.game.session.seed));
    // back on the launcher: the new game has no move yet, so no card
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-action=resume]')).toHaveCount(0);
  });

  test('a tap on the running game\'s tile (not on "Neues Spiel") continues it', async ({ page }) => {
    await runningGame(page);
    const before = await page.evaluate(() => localStorage.getItem('solitaire-beta/game/klondike'));
    await page.locator('.tile[data-game=klondike] .tile-art').scrollIntoViewIfNeeded();
    const art = await page.locator('.tile[data-game=klondike] .tile-art').boundingBox();
    if (!art) throw new Error('no tile art');
    await page.touchscreen.tap(art.x + art.width / 2, art.y + art.height / 2);
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await settle(page);
    expect((await state(page)).moves).toBe(3);
    expect(JSON.parse(before ?? '{}').seed).toBe(await page.evaluate(() => (window as unknown as { __solitaire: { app: { game: { session: { seed: number } } } } }).__solitaire.app.game.session.seed));
    await expect(page.locator('[data-dialog=confirm-new]')).toHaveCount(0);
  });

  test('the in-game header has a way home (chevron): back to the start page with the card', async ({ page }, info) => {
    test.skip(info.project.name === 'phone-landscape', 'the side rail has no room: Menü → Alle Spiele there');
    await page.goto('about:blank');
    await page.goto('/?test=1#/');
    await page.locator('.tile[data-game=klondike] [data-action=play]').click();
    await settle(page);
    await tapPile(page, 'stock');
    const home = page.locator('.hud [data-action=home]');
    await expect(home).toHaveAttribute('aria-label', 'Alle Spiele');
    const box = await home.boundingBox();
    expect(box && box.width).toBeGreaterThanOrEqual(44);
    await home.click();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('.hero [data-stat=moves]')).toHaveText('Züge 1');
    // it went back in history (no extra entry): Back now leaves the app
    await page.goBack();
    await expect(page).toHaveURL('about:blank');
  });

  test('a damaged save: no picture, no absurd numbers, no slow launcher', async ({ page }) => {
    await runningGame(page);
    await page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k) ?? '{}');
      s.snapshot.timeMs = -61_000;
      s.snapshot.moves = -5;
      s.snapshot.piles.t0 = [...s.snapshot.piles.t0, ...Array.from({ length: 20_000 }, (_, i) => i % 52)];
      localStorage.setItem(k, JSON.stringify(s));
    }, PREFIX + 'game/klondike');
    await page.reload();
    const hero = page.locator('.hero[data-action=resume]');
    await expect(hero).toBeVisible();
    await expect(hero.locator('[data-stat=time]')).toHaveText('Zeit 0:00');
    await expect(hero.locator('[data-stat=moves]')).toHaveText('Züge 0');
    await expect(hero.locator('.mini')).toHaveCount(0);
    await expect(hero.locator('.hero-prog')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __solitaire: { launcherRenderMs(): number } }).__solitaire.launcherRenderMs())).toBeLessThan(100);
  });

  test('Back: game → launcher (with the card), launcher → leaves the app', async ({ page }) => {
    await page.goto('about:blank');
    await page.goto('/?test=1#/');
    await page.locator('.tile[data-game=klondike] [data-action=play]').click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await settle(page);
    await tapPile(page, 'stock');
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('.hero [data-stat=moves]')).toHaveText('Züge 1');
    await page.goBack();
    await expect(page).toHaveURL('about:blank');
  });

  test('quick links open Statistik, Einstellungen and Über & Lizenzen', async ({ page }) => {
    await page.goto('/?test=1#/');
    for (const [action, dialog] of [
      ['stats', 'stats'],
      ['settings', 'settings'],
      ['about', 'about'],
    ] as const) {
      const btn = page.locator(`.lhead [data-action=${action}]`);
      const box = await btn.boundingBox();
      expect(box && Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      await btn.click();
      await expect(page.locator(`dialog[data-dialog=${dialog}]`)).toBeVisible();
      await page.goBack();
      await expect(page.locator(`dialog[data-dialog=${dialog}]`)).toHaveCount(0);
    }
  });

  test('no horizontal overflow at 320 px, also with large text', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await presetStats(page);
    await runningGame(page);
    for (const fontSize of ['100%', '130%']) {
      await page.evaluate((f) => (document.documentElement.style.fontSize = f), fontSize);
      const sizes = await page.evaluate(() => {
        const l = document.querySelector('.launcher') as HTMLElement;
        const over = [...l.querySelectorAll<HTMLElement>('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5 && !e.closest('.tile-art, .hero-pv'));
        return { doc: document.documentElement.scrollWidth, launcher: l.scrollWidth, width: innerWidth, over: over.map((e) => e.className || e.tagName) };
      });
      expect(sizes.doc, fontSize).toBeLessThanOrEqual(sizes.width);
      expect(sizes.launcher, fontSize).toBeLessThanOrEqual(sizes.width);
      expect(sizes.over, fontSize).toEqual([]);
    }
  });

  test('light and dark: the cards use the theme surfaces', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await runningGame(page);
    const colors = () =>
      page.evaluate(() => {
        const cs = getComputedStyle(document.documentElement);
        const probe = document.createElement('div');
        document.body.append(probe);
        const resolve = (v: string) => ((probe.style.color = v), getComputedStyle(probe).color);
        const out = {
          scheme: document.documentElement.dataset.scheme,
          hero: getComputedStyle(document.querySelector('.hero') as Element).backgroundColor,
          cta: getComputedStyle(document.querySelector('.hero .cta') as Element).backgroundColor,
          surface: resolve(cs.getPropertyValue('--surface')),
          accent: resolve(cs.getPropertyValue('--accent')),
          face: getComputedStyle(document.querySelector('.hero .mini .mc') as Element).fill,
          faceTok: resolve(cs.getPropertyValue('--face')),
        };
        probe.remove();
        return out;
      });
    const dark = await colors();
    expect(dark.scheme).toBe('dark');
    expect(dark.hero).toBe(dark.surface);
    expect(dark.cta).toBe(dark.accent);
    expect(dark.face).toBe(dark.faceTok);
    await page.locator('.lhead [data-action=settings]').click();
    await page.locator('[data-setting=scheme] [data-value=light]').click();
    await page.locator('#settings-close').click();
    const light = await colors();
    expect(light.scheme).toBe('light');
    expect(light.hero).toBe(light.surface);
    expect(light.cta).toBe(light.accent);
    expect(light.hero).not.toBe(dark.hero);
    expect(light.cta).not.toBe(dark.cta);
  });

  test('a changed card label setting reaches the launcher at once', async ({ page }) => {
    await page.goto('/?test=1#/');
    const rk = page.locator('[data-game=klondike] .tile-art .card:not(.down) .ix:not(.ix2) .rk');
    await expect(rk).toHaveText(['K', 'D', 'B', 'A']);
    await page.locator('.lhead [data-action=settings]').click();
    await page.locator('[data-setting=cardLabels] [data-value=intl]').click();
    await page.locator('#settings-close').click();
    await expect(rk).toHaveText(['K', 'Q', 'J', 'A']);
  });
});

test.describe('launcher: "Töne einschalten?" (asked once)', () => {
  /** Counts AudioContexts created by the app. */
  async function countContexts(page: Page): Promise<void> {
    await page.addInitScript(() => {
      const w = window as unknown as { __ac: number; AudioContext: typeof AudioContext };
      w.__ac = 0;
      const Base = w.AudioContext;
      if (Base)
        w.AudioContext = class extends Base {
          constructor(o?: AudioContextOptions) {
            super(o);
            w.__ac++;
          }
        };
    });
  }
  const contexts = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __ac: number }).__ac);
  const saved = (page: Page): Promise<Record<string, unknown>> => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').global ?? {}, PREFIX + 'settings');

  test('"Töne an": sound on, audio unlocked by that tap, the question never comes back', async ({ page }) => {
    await countContexts(page);
    await presetSettings(page, { autoPlay: 'off' });
    await page.goto('/?test=1#/');
    const ask = page.locator('[data-ask=sound]');
    await expect(ask).toBeVisible();
    await expect(ask.locator('h2')).toHaveText('Töne einschalten?');
    expect(await contexts(page)).toBe(0); // asking makes no sound
    await ask.locator('[data-action=sound-on]').click();
    await expect(ask).toHaveCount(0);
    await expect.poll(() => contexts(page)).toBe(1);
    expect(await saved(page)).toMatchObject({ sound: true, soundAsked: true });
    await page.reload();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-ask=sound]')).toHaveCount(0);
  });

  test('"Nein danke": stays off, no AudioContext, not asked again; never shown when sound is already on', async ({ page }) => {
    await countContexts(page);
    await presetSettings(page, { autoPlay: 'off' });
    await page.goto('/?test=1#/');
    await page.locator('[data-ask=sound] [data-action=sound-no]').click();
    await expect(page.locator('[data-ask=sound]')).toHaveCount(0);
    expect(await saved(page)).toMatchObject({ sound: false, soundAsked: true });
    await page.reload();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-ask=sound]')).toHaveCount(0);
    expect(await contexts(page)).toBe(0);
    // sound switched on in the settings before (never asked): no question
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, global: { sound: true }, games: {} })), PREFIX + 'settings');
    await page.reload();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-ask=sound]')).toHaveCount(0);
  });
});

test.describe('launcher performance', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough');
  });

  test('renders in < 50 ms at 4× CPU throttling and does not shift', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await presetStats(page);
    await runningGame(page, 6);
    // layout shifts while the launcher is shown (fonts, preview, art)
    await page.evaluate(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
      }).observe({ type: 'layout-shift' });
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const ms: number[] = [];
    for (let i = 0; i < 11; i++) {
      ms.push(await page.evaluate(() => (window as unknown as { __solitaire: { launcherRenderMs(): number } }).__solitaire.launcherRenderMs()));
      await page.waitForTimeout(50);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    ms.sort((a, b) => a - b);
    // The lower quartile: other test workers share the CPU, which only ever adds time.
    expect(ms[2], `runs: ${ms.map((x) => x.toFixed(1)).join(', ')}`).toBeLessThan(50);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.01);
  });

  test('renders in < 50 ms at 4× CPU throttling with Spider (104 cards) as the running game', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await presetStats(page);
    await openGame(page, 4711, 'spider');
    for (let i = 0; i < 2; i++) await tapPile(page, 'stock');
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', 'spider');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const ms: number[] = [];
    for (let i = 0; i < 11; i++) {
      ms.push(await page.evaluate(() => (window as unknown as { __solitaire: { launcherRenderMs(): number } }).__solitaire.launcherRenderMs()));
      await page.waitForTimeout(50);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    ms.sort((a, b) => a - b);
    expect(ms[2], `runs: ${ms.map((x) => x.toFixed(1)).join(', ')}`).toBeLessThan(50);
  });

  test('first paint of the launcher does not shift (cold load)', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('/?test=1#/');
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.01);
  });
});

/** Statistics of every game (all variants as the stats sheet shows them), for the tile and sheet tests. */
const v = (o: Record<string, number | null>) => ({ played: 0, won: 0, streak: 0, bestStreak: 0, bestTimeMs: null, fewestMoves: null, bestScore: null, totalWinTimeMs: 0, timedWins: 0, lastPlayedAt: 1, results: 0, resultSum: 0, bestResult: null, rounds: 0, bestRound: null, ...o });
const ALL_STATS = {
  v: 1,
  games: {
    klondike: { draw1: v({ played: 25, won: 11, streak: 1, bestStreak: 3, bestTimeMs: 200_000, fewestMoves: 90, totalWinTimeMs: 2_200_000, timedWins: 11 }), draw3: v({ played: 2, won: 1, bestScore: 640, bestTimeMs: 300_000, fewestMoves: 99, totalWinTimeMs: 300_000, timedWins: 1 }) },
    freecell: { cells4: v({ played: 8, won: 6, streak: 3, bestStreak: 4, bestTimeMs: 250_000, fewestMoves: 95, totalWinTimeMs: 1_600_000, timedWins: 6 }) },
    spider: { suits1: v({ played: 4, won: 2, bestStreak: 1, bestTimeMs: 600_000, fewestMoves: 140, totalWinTimeMs: 1_300_000, timedWins: 2, bestScore: 1200 }) },
    yukon: { classic: v({ played: 9, won: 4, streak: 2, bestStreak: 2, bestTimeMs: 412_000, fewestMoves: 88, totalWinTimeMs: 2_000_000, timedWins: 4 }), russian: v({ played: 3, won: 0 }) },
    tripeaks: { wrap: v({ played: 6, won: 3, streak: 2, bestStreak: 2, results: 6, resultSum: 4000, bestResult: 1470, bestScore: 1470 }) },
    golf: { wrap: v({ played: 5, won: 0, results: 5, resultSum: 35, bestResult: 7, rounds: 1, bestRound: 40 }) },
    pyramid: { p3: v({ played: 4, won: 0, results: 4, resultSum: 2000, bestResult: 810 }) },
  },
};

test.describe('launcher: compact full-width tile, result-led quick tiles', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'phone widths are set per test');
  });

  for (const stats of [false, true]) {
    test(`a lone last tile in a two-column row goes horizontal and stays ≤ 210 px tall (was 350) at 360 and 412 px${stats ? ', with statistics' : ''}`, async ({ page }) => {
      await presetSettings(page, { autoPlay: 'off', soundAsked: true });
      if (stats) await page.addInitScript(([key, s]) => localStorage.setItem(key as string, JSON.stringify(s)), [PREFIX + 'stats', ALL_STATS] as const);
      for (const width of [360, 412]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/?test=1#/');
        await expect(page.locator('[data-screen=launcher]')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        for (const id of ['pyramid']) {
          const tile = page.locator(`.tile[data-game=${id}]`);
          await tile.scrollIntoViewIfNeeded();
          const r = await tile.evaluate((el) => {
            const b = (s: string) => (el.querySelector(s) as HTMLElement).getBoundingClientRect();
            const t = el.getBoundingClientRect();
            const grid = (el.parentElement as HTMLElement).getBoundingClientRect();
            return { h: t.height, w: t.width, gridW: grid.width, art: b('.tile-art'), body: b('.tile-body'), btn: b('.tile-actions .btn'), fan: b('.fan') };
          });
          expect(r.w, `${id} at ${width}`).toBeCloseTo(r.gridW, 0); // the full row
          expect(r.h, `${id} at ${width}`).toBeLessThanOrEqual(210);
          // art on the left (about 40 %), the text beside it
          expect(r.art.right).toBeLessThanOrEqual(r.body.left + 0.5);
          expect(r.art.width / r.w).toBeGreaterThan(0.33);
          expect(r.art.width / r.w).toBeLessThan(0.42);
          expect(r.art.height).toBeCloseTo(r.h - 2, 0); // the strip runs the tile's height (inside the border)
          // the cards fit the strip; the button keeps its 48 px
          expect(r.fan.left).toBeGreaterThanOrEqual(r.art.left);
          expect(r.fan.right).toBeLessThanOrEqual(r.art.right);
          expect(r.fan.top).toBeGreaterThanOrEqual(r.art.top);
          expect(r.fan.bottom).toBeLessThanOrEqual(r.art.bottom);
          expect(r.btn.height).toBeGreaterThanOrEqual(47.5);
        }
        // tiles in a two-column row are unchanged: half the row, the art above the text
        for (const id of ['klondike', 'freecell', 'spider', 'yukon', 'tripeaks', 'golf']) {
          const r = await page.locator(`.tile[data-game=${id}]`).evaluate((el) => ({
            w: el.getBoundingClientRect().width,
            gridW: (el.parentElement as HTMLElement).getBoundingClientRect().width,
            art: (el.querySelector('.tile-art') as HTMLElement).getBoundingClientRect(),
            body: (el.querySelector('.tile-body') as HTMLElement).getBoundingClientRect(),
          }));
          expect(r.w).toBeLessThan(r.gridW * 0.55);
          expect(r.art.bottom).toBeLessThanOrEqual(r.body.top + 0.5);
          expect(r.art.height).toBeCloseTo(8.2 * 16, 0);
        }
      }
    });
  }

  test('320 px (one column): every tile stays stacked, nothing overflows', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', soundAsked: true });
    await page.addInitScript(([key, s]) => localStorage.setItem(key as string, JSON.stringify(s)), [PREFIX + 'stats', ALL_STATS] as const);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/?test=1#/');
    const r = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.tile')].map((t) => {
        const a = (t.querySelector('.tile-art') as HTMLElement).getBoundingClientRect();
        const b = (t.querySelector('.tile-body') as HTMLElement).getBoundingClientRect();
        return { stacked: a.bottom <= b.top + 0.5, right: t.getBoundingClientRect().right };
      }),
    );
    for (const x of r) expect(x).toMatchObject({ stacked: true });
    for (const x of r) expect(x.right).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test('360 px: "+ Neues Spiel" in a half-width tile keeps an even inner margin (it touched the right edge)', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', soundAsked: true });
    await page.setViewportSize({ width: 360, height: 740 });
    await runningGame(page); // the running game's tile offers "Neues Spiel" (the card above continues it)
    const btn = page.locator('.tile[data-game=klondike] [data-action=new]');
    await expect(btn).toHaveText('Neues Spiel');
    await page.evaluate(() => document.fonts.ready);
    const r = await btn.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const c = range.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      return { left: c.left - b.left, right: b.right - c.right, tile: (el.closest('.tile') as HTMLElement).getBoundingClientRect().width, overflow: el.scrollWidth > el.clientWidth };
    });
    expect(r.tile).toBeLessThan(11 * 16); // the narrow tile rule applies
    expect(r.overflow).toBe(false);
    expect(r.left).toBeGreaterThanOrEqual(7);
    expect(r.right).toBeGreaterThanOrEqual(7);
    expect(Math.abs(r.left - r.right)).toBeLessThan(2);
  });

  test('a quick game with results but no win yet leads with its result; the win rate comes second (no empty ring)', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', soundAsked: true });
    await page.addInitScript(([key, s]) => localStorage.setItem(key as string, JSON.stringify(s)), [PREFIX + 'stats', ALL_STATS] as const);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/?test=1#/');
    const py = page.locator('.tile[data-game=pyramid] .tile-stats');
    await expect(py).toHaveClass(/\blead\b/);
    await expect(py.locator('.lead-line')).toHaveText('Rekord 810 Punkte');
    await expect(py.locator('.lead-line b')).toHaveText('810');
    await expect(py.locator('.played')).toHaveText('4\u00a0Spiele · 0\u00a0%\u00a0gewonnen');
    await expect(py.locator('.ring')).toHaveCount(0);
    await expect(py).toHaveAttribute('aria-label', 'Pyramide: Rekord 810 Punkte, 4 Spiele, 0 % gewonnen');
    await expect(py).toHaveAttribute('data-rate', '0');
    const gf = page.locator('.tile[data-game=golf] .tile-stats');
    await expect(gf.locator('.lead-line')).toHaveText('Bestes Ergebnis 7');
    // lead first in the reading order and on screen
    const order = await gf.evaluate((el) => {
      const l = (el.querySelector('.lead-line') as HTMLElement).getBoundingClientRect();
      const p = (el.querySelector('.played') as HTMLElement).getBoundingClientRect();
      return l.bottom <= p.top + 0.5;
    });
    expect(order).toBe(true);
    // a game with a win: unchanged (ring and rate first, the record as the one extra)
    const tp = page.locator('.tile[data-game=tripeaks] .tile-stats');
    await expect(tp).not.toHaveClass(/\blead\b/);
    await expect(tp.locator('.ring')).toHaveCount(1);
    await expect(tp).toContainText('50 % gewonnen');
    await expect(tp).toContainText('6 Spiele · Rekord 1.470 Punkte');
  });
});

test.describe('seven games: tile columns and the Statistik switch', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'sizes are set per test');
  });

  test('both sections have equally wide tiles; the four Klassiker stand four in a row, two by two or one by one', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', soundAsked: true });
    for (const [width, height, cols] of [
      [320, 640, 1],
      [360, 740, 2],
      [412, 915, 2],
      [600, 960, 2],
      [740, 360, 4],
      [800, 1280, 4],
      [1138, 712, 2],
      [1280, 800, 2],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/?test=1#/');
      await expect(page.locator('[data-screen=launcher]')).toBeVisible();
      const r = await page.evaluate(() =>
        [...document.querySelectorAll('.tiles')].map((g) => {
          const b = [...g.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect());
          return { cols: new Set(b.map((x) => Math.round(x.left))).size, rows: new Set(b.map((x) => Math.round(x.top))).size, w: b.map((x) => x.width), full: g.clientWidth };
        }),
      );
      const at = `${width}×${height}`;
      expect(r.map((x) => x.w.length), at).toEqual([4, 3]);
      expect([r[0]!.cols, r[0]!.rows], at).toEqual([cols, 4 / cols]);
      const w0 = r[0]!.w[0]!;
      for (const w of r[0]!.w) expect(w, at).toBeCloseTo(w0, 0);
      // two columns: the odd third quick game takes a full row, else all are as wide as the Klassiker
      r[1]!.w.forEach((w, i) => expect(w, at).toBeCloseTo(cols === 2 && i === 2 ? r[1]!.full : w0, 0));
    }
  });

  test('the Statistik switch: four Klassiker over three Schnelle Spiele, at 320 px two and two over three', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', soundAsked: true });
    for (const [width, rows] of [
      [320, [2, 2, 3]],
      [360, [4, 3]],
      [412, [4, 3]],
      [800, [4, 3]],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('about:blank');
      await page.goto('/?test=1#/');
      await page.locator('.lhead [data-action=stats]').click();
      const seg = page.locator('dialog[data-dialog=stats] [data-setting=stats-game]');
      await expect(seg).toBeVisible();
      const m = await seg.evaluate((el) => {
        const by = new Map<number, number[]>();
        const cut: string[] = [];
        for (const b of el.querySelectorAll('button')) {
          const k = b.offsetTop;
          by.set(k, [...(by.get(k) ?? []), b.offsetWidth]);
          if (b.scrollWidth > b.clientWidth || b.offsetHeight < 48) cut.push(b.textContent ?? '');
        }
        return { rows: [...by.values()], tops: [...by.keys()], cut };
      });
      expect(m.rows.map((r) => r.length), `${width} px`).toEqual(rows);
      expect(m.cut, `${width} px`).toEqual([]);
      // calm: even gaps between the rows
      const gaps = m.tops.slice(1).map((t, i) => t - (m.tops[i] as number));
      expect(Math.max(...gaps) - Math.min(...gaps), `${width} px`).toBeLessThanOrEqual(6);
    }
  });
});

test.describe('Statistik: the number grid has no empty cell', () => {
  const SIZES = [
    { project: 'galaxy-portrait', width: 320, height: 640 },
    { project: 'galaxy-portrait', width: 360, height: 740 },
    { project: 'galaxy-portrait', width: 412, height: 915 },
    { project: 'phone-landscape', width: 740, height: 360 },
    { project: 'phone-landscape', width: 915, height: 412 },
  ];
  for (const size of SIZES) {
    test(`${size.width}×${size.height}: every game and variant fills its last row; numbers and labels unchanged`, async ({ page }, info) => {
      test.skip(info.project.name !== size.project, 'one project per size');
      await presetSettings(page, { autoPlay: 'off', soundAsked: true });
      await page.addInitScript(([key, s]) => localStorage.setItem(key as string, JSON.stringify(s)), [PREFIX + 'stats', ALL_STATS] as const);
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/?test=1#/');
      await page.locator('.lhead [data-action=stats]').click();
      const dlg = page.locator('dialog[data-dialog=stats]');
      await expect(dlg).toBeVisible();
      const games = await dlg.locator('[data-setting=stats-game] button').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.value as string));
      expect(games.length).toBe(7);
      const counts = new Set<number>();
      for (const game of games) {
        await dlg.locator(`[data-setting=stats-game] [data-value=${game}]`).click();
        await expect(dlg.locator('h2')).toContainText(game === 'pyramid' ? 'Pyramide' : game === 'klondike' ? 'Klondike' : game === 'freecell' ? 'FreeCell' : game === 'spider' ? 'Spider' : game === 'yukon' ? 'Yukon' : game === 'tripeaks' ? 'TriPeaks' : 'Golf');
        const variants = await dlg.locator('[data-setting=variant] button').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.value as string));
        for (const variant of variants) {
          await dlg.locator(`[data-setting=variant] [data-value="${variant}"]`).click();
          const grids = await dlg.locator('.stats-grid').evaluateAll((els) =>
            els.map((g) => {
              const gr = g.getBoundingClientRect();
              const rows = new Map<number, DOMRect[]>();
              for (const c of [...g.children].map((x) => x.getBoundingClientRect())) {
                const k = Math.round(c.top);
                rows.set(k, [...(rows.get(k) ?? []), c]);
              }
              // every row starts at the grid's left edge and ends at its right edge
              const gaps = [...rows.values()].map((r) => ({ left: Math.min(...r.map((c) => c.left)) - gr.left, right: gr.right - Math.max(...r.map((c) => c.right)) }));
              const labels = [...g.children].map((c) => (c.querySelector('span') as HTMLElement).textContent);
              return { n: g.children.length, gaps, labels };
            }),
          );
          for (const g of grids) {
            counts.add(g.n);
            for (const gap of g.gaps) {
              expect(gap.left, `${game} ${variant}: ${g.labels.join(', ')}`).toBeLessThan(1);
              expect(gap.right, `${game} ${variant}: ${g.labels.join(', ')}`).toBeLessThan(1);
            }
          }
        }
      }
      // the counts that used to leave holes are covered: 8 (classic), 10 (result games), and 9, 12
      for (const n of [8, 9, 10, 12]) expect([...counts]).toContain(n);
      // numbers and labels as before
      await dlg.locator('[data-setting=stats-game] [data-value=klondike]').click();
      await dlg.locator('[data-setting=variant] [data-value="*"]').click();
      await expect(dlg.locator('[data-stat=played] b')).toHaveText('27');
      await expect(dlg.locator('[data-stat=played] span')).toHaveText('Gespielt');
      await expect(dlg.locator('[data-stat=rate] b')).toHaveText('44 %');
    });
  }
});
