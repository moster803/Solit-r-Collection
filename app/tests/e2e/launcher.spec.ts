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
