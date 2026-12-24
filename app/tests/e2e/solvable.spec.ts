/** Klondike "Nur lösbare Spiele": the switch, where the deals come from, what the player sees. */

import { expect, test, type Page } from '@playwright/test';
import { solvableDeals } from '../../src/games/klondike/deals/solvable';
import { PREFIX, openGame, presetSettings, settle, state, tapPile } from './helpers';

test.beforeEach(({ page }) => presetSettings(page, { animation: 'off', autoPlay: 'off', soundAsked: true }));

interface Saved {
  seed: number;
  opts: Record<string, unknown>;
  flags: { restarted: boolean };
}
const read = <T>(page: Page, key: string): Promise<T> => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as never, PREFIX + key) as Promise<T>;
const saved = (page: Page): Promise<Saved> => read<Saved>(page, 'game/klondike');
const tag = (page: Page): Promise<string | null> => page.locator('[data-hud=variant]').getAttribute('title');
const inList = (n: number, variant = 'draw1'): boolean => solvableDeals(variant)?.has(n) === true;

/** Menü → Einstellungen → "Nur lösbare Spiele". */
async function choose(page: Page, on: boolean): Promise<void> {
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-settings').click();
  await page.locator(`[data-setting="game.solvable"] [data-value="${on}"]`).click();
  await page.locator('#settings-close').click();
  await expect(page.locator('.panel')).toHaveCount(0);
  await settle(page);
}

test('off by default: nothing changes for a player who never touches it', async ({ page }) => {
  await openGame(page, 1234);
  await page.locator('[data-action=new]').click();
  await settle(page);
  expect(await tag(page)).toBe('1 Karte');
  expect((await saved(page)).opts).toEqual({ draw: 1, passes: 'unlimited', scoring: 'none' });
  expect(await read(page, 'recent/klondike')).toBeNull();
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-settings').click();
  const seg = page.locator('[data-setting="game.solvable"]');
  await expect(seg).toHaveAttribute('aria-labelledby', /./);
  await expect(seg.locator('[aria-pressed=true]')).toHaveText('Aus');
  await expect(page.getByText('Neue Spiele sind dann immer lösbar. Das heißt: mit perfektem Spiel und Kenntnis aller Karten. Verlieren kannst du trotzdem.')).toBeAttached();
});

test('switched on, every new game comes from the list and says so; no quick repeats', async ({ page }) => {
  const strange = 1_234_567_890;
  await openGame(page, strange);
  await choose(page, true);
  // the game had not started: another number, because nobody knows whether this one can be won
  const first = (await saved(page)).seed;
  expect(first).not.toBe(strange);
  const seeds = [first];
  for (let i = 0; i < 12; i++) {
    await page.locator('[data-action=new]').click();
    await settle(page);
    seeds.push((await saved(page)).seed);
  }
  expect(seeds.filter((n) => !inList(n))).toEqual([]);
  expect(new Set(seeds).size).toBe(seeds.length);
  expect((await read<{ deals: number[] }>(page, 'recent/klondike')).deals).toEqual(seeds);
  expect(await tag(page)).toBe('1 Karte · lösbar');
  await expect(page.locator('[data-hud=variant]')).toHaveText('1 Karte · lösbar');
  // the tag is not cut
  expect(await page.locator('[data-hud=variant]').evaluate((e) => e.scrollWidth <= e.clientWidth + 0.5)).toBe(true);
  await page.locator('[data-action=menu]').click();
  await expect(page.locator('[data-deal]')).toHaveText(/^Spiel Nr\. [\d.]+ · lösbar$/);
  await page.locator('#menu-close').click();

  // the same statistics as ever, and the game survives a reload
  await tapPile(page, 'stock');
  expect(Object.keys((await read<{ games: Record<string, object> }>(page, 'stats')).games.klondike ?? {})).toEqual(['draw1']);
  const before = await state(page);
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: { state(): unknown } }).__solitaire?.state());
  await settle(page);
  expect((await state(page)).piles).toEqual(before.piles);
  expect(await tag(page)).toBe('1 Karte · lösbar');
});

test('a running game is left alone; the choice counts from the next one', async ({ page }) => {
  await openGame(page, 1_234_567_890);
  await tapPile(page, 'stock');
  const before = await state(page);
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-settings').click();
  await expect(page.locator('[data-note=next-game]')).toBeVisible();
  await page.locator('#settings-close').click();
  await choose(page, true);
  expect((await state(page)).piles).toEqual(before.piles);
  expect(await tag(page)).toBe('1 Karte');
  await page.locator('[data-action=new]').click();
  await page.locator('#confirm-yes').click();
  await settle(page);
  expect(inList((await saved(page)).seed)).toBe(true);
  expect(await tag(page)).toBe('1 Karte · lösbar');
  // and off again: the same unstarted deal, without the word
  const n = (await saved(page)).seed;
  await choose(page, false);
  expect((await saved(page)).seed).toBe(n);
  expect(await tag(page)).toBe('1 Karte');
});

test('switched on from the start page: a game dealt but not started gives way to a solvable one', async ({ page }) => {
  await openGame(page, 1_234_567_890);
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-home').click();
  await page.locator('[data-screen=launcher] [data-action=settings]').click();
  await page.locator('[data-setting="game.solvable"] [data-value=true]').click();
  await page.locator('#settings-close').click();
  await page.locator('[data-game=klondike] [data-action=play]').click();
  await expect(page.locator('[data-screen=game]')).toBeVisible();
  await settle(page);
  expect(inList((await saved(page)).seed)).toBe(true);
  expect(await tag(page)).toBe('1 Karte · lösbar');
});

test('"Partie neu starten" keeps its deal with the choice on, whatever happens before the first move', async ({ page }) => {
  const own = 1_234_567_890; // begun before the choice was switched on, not in the lists
  const same = async (scoring = 'none'): Promise<void> => {
    expect(await saved(page)).toMatchObject({ seed: own, opts: { solvable: true, scoring }, flags: { restarted: true } });
    expect(await tag(page)).toBe('1 Karte'); // honest: nobody knows whether it can be won
  };
  await openGame(page, own);
  await tapPile(page, 'stock');
  await choose(page, true);
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-restart').click();
  await page.locator('#confirm-yes').click();
  await settle(page);
  expect((await saved(page)).seed).toBe(own);
  // home and back
  await page.locator('[data-action=home]').click();
  await page.locator('[data-game=klondike] [data-action=play]').click();
  await expect(page.locator('[data-screen=game]')).toBeVisible();
  await settle(page);
  await same();
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: { state(): unknown } }).__solitaire?.state());
  await settle(page);
  await same();
  // a setting that has nothing to do with it
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-settings').click();
  await page.locator('[data-setting="game.scoring"] [data-value=standard]').click();
  await page.locator('#settings-close').click();
  await expect(page.locator('.panel')).toHaveCount(0);
  await settle(page);
  await same('standard');
  // "Neues Spiel" is a new game: from the list
  await page.locator('[data-action=new]').click();
  await settle(page);
  expect(inList((await saved(page)).seed)).toBe(true);
  expect((await saved(page)).flags.restarted).toBe(false);
});

test('other rules use their own list; a number from the address bar is dealt as asked', async ({ page }) => {
  await page.addInitScript((k) => {
    const s = JSON.parse(localStorage.getItem(k) as string) as { games: Record<string, unknown> };
    s.games.klondike = { draw: 3, passes: 1, scoring: 'none', solvable: true };
    localStorage.setItem(k, JSON.stringify(s));
  }, `${PREFIX}settings`);
  await openGame(page, 1_234_567_890);
  expect((await saved(page)).seed).toBe(1_234_567_890);
  expect(await tag(page)).toBe('3 Karten · 1 Durchgang');
  for (let i = 0; i < 3; i++) {
    await page.locator('[data-action=new]').click();
    await settle(page);
    expect(inList((await saved(page)).seed, 'draw3-p1')).toBe(true);
    expect(await tag(page)).toBe('3 Karten · 1 Durchgang · lösbar');
    expect(await page.locator('[data-hud=variant]').evaluate((e) => e.scrollWidth <= e.clientWidth + 0.5)).toBe(true);
  }
});

test('without the lists Klondike still plays and never calls a random game solvable', async ({ page }) => {
  await page.route(/\/assets\/play-[^/]*\.js$/, (r) => r.abort());
  await openGame(page, 5);
  await choose(page, true);
  await expect(page.locator('.toast')).toHaveText('Die Liste der lösbaren Spiele fehlt gerade. Dieses Spiel ist zufällig und vielleicht nicht lösbar.');
  expect(await tag(page)).toBe('1 Karte');
  await tapPile(page, 'stock');
  expect((await state(page)).piles.waste).toHaveLength(1);
});
