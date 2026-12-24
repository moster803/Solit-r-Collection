/**
 * "Erfolge" (docs/analyse/yukon-erfolge.md §15): the one-time card for existing players, the
 * calm strip in the win sheet (with &ach=1 under ?test=1), the view, the launcher row and the
 * Statistik action.
 */
import { expect, test, type Page } from '@playwright/test';
import { serializeState } from '../../src/engine/state';
import { DEFAULT_OPTIONS as TRIPEAKS } from '../../src/games/tripeaks/options';
import { pileIds as tripeaksPiles } from '../../src/games/tripeaks/rules';
import { PREFIX, load, nearWon, presetSettings, settle } from './helpers';
import { golden, overSheet, quickPos, tapAt } from './quick-helpers';
import { fnd, yb } from '../unit/yukon-helpers';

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
/** TriPeaks: a chain of 9 is running, ♣6 on ♠5 makes it 10, then nothing plays ("Keine Züge mehr"). */
const CHAIN_TEN = quickPos(tripeaksPiles(TRIPEAKS), { p0: ['KH'], p1: ['KD'], p2: ['6C'], waste: ['5S'] }, { rest: 'waste', counters: { score: 700, chain: 9 }, moves: 30 });

/** The centre of `sel` is that element itself (nothing covers it). */
const hitsItself = (page: Page, sel: string): Promise<boolean> =>
  page.locator(sel).evaluate((b) => {
    const r = b.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
  });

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
  // coming from the start page only the hash changes and `ready` is long resolved: wait for the game itself
  if (url.includes('#/play/')) await expect(page.locator('[data-screen=game]')).toBeVisible();
  await settle(page);
  expect(errors).toEqual([]);
}

const store = (page: Page): Promise<{ unlocked: Record<string, number>; pending: string[]; retro: number }> =>
  page.evaluate(() => (window as unknown as { __solitaire: { achievements(): never } }).__solitaire.achievements());
const fxLog = (page: Page): Promise<{ e: string; cause: string; played: boolean }[]> =>
  page.evaluate(() => (window as unknown as { __solitaire: { fx(): { log: never } } }).__solitaire.fx().log);
const view = (page: Page) => page.locator('dialog[data-dialog=achievements]');
const lastEnd = (page: Page): Promise<unknown> => page.evaluate(() => (window as unknown as { __solitaire: { lastEnd(): unknown } }).__solitaire.lastEnd());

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
    await expect(row.locator('.ach-row-count')).toHaveText(`${OLD_GRANTS} von 25`);
    await expect(row).toHaveAttribute('aria-label', `Erfolge: ${OLD_GRANTS} von 25 erreicht`);
    const rowBox = await row.boundingBox();
    expect(rowBox?.height).toBeGreaterThanOrEqual(52);

    await boot(page, '/?test=1&ach=1#/');
    const card = page.locator('[data-ask=achievements]');
    await expect(card).toBeVisible();
    await expect(card.locator('h2')).toHaveText('Neu: Erfolge');
    await expect(card).toContainText(`Mit deinen bisherigen Spielen hast du schon ${OLD_GRANTS} von 25 Erfolgen erreicht.`);
    await card.locator('[data-action=achievements-show]').click();
    await expect(view(page)).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(view(page).locator('h2')).toHaveText('Erfolge');
    await expect(view(page).locator('.ach-count')).toHaveText(`${OLD_GRANTS} von 25 erreicht`);
    await expect(view(page).locator('[data-ach=first-win] .ach-status')).toHaveText('Aus früheren Spielen');
    await expect(view(page).locator('[data-ach=first-win]')).toHaveAttribute('aria-label', 'Erster Sieg. Aus früheren Spielen');
    await expect(view(page).locator('[data-ach=wins-100] .ach-status')).toHaveText('31 von 100');
    // nothing yet: no status line (the dashed badge says it), the label does; progress only once there is some
    await expect(view(page).locator('[data-ach=klondike-draw3] .ach-status')).toHaveCount(0);
    await expect(view(page).locator('[data-ach=klondike-draw3]')).toHaveAttribute('aria-label', 'Drei auf einmal. Noch offen');
    await expect(view(page).locator('[data-ach=spider-win] .ach-status')).toHaveCount(0);
    await expect(view(page).locator('.ach-new')).toHaveCount(0);
    await expect(view(page).locator('[data-ach=klondike-fast] .ach-status')).toHaveText('Bestzeit bisher: 3:20');
    await expect(view(page).locator('[data-ach=no-help]')).toHaveAttribute('data-state', 'locked');
    // sections: Allgemein, then the games in registry order (exactly the seven games)
    const secs = await view(page).locator('[data-ach-section]').evaluateAll((els) => els.map((e) => e.getAttribute('data-ach-section')));
    expect(secs).toEqual(['general', 'klondike', 'freecell', 'spider', 'yukon', 'tripeaks', 'golf', 'pyramid']);
    await expect(view(page).locator('[data-ach]')).toHaveCount(25);
    await expect(view(page)).toContainText('Erfolge sind nur für dich. Sie laufen nicht ab, du kannst sie in Ruhe sammeln.');
    await page.locator('#achievements-close').click();
    await expect(view(page)).toHaveCount(0);
    expect((await store(page)).pending).toEqual([]);
    // never again (a real new start: the same URL would not reload)
    await page.goto('about:blank');
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
  });

  test('the update that brings Yukon: "Rundreise" stays, no card, nothing unlocks by itself; the first Yukon win does', async ({ page }) => {
    // an existing player of the build before: every one of the six games won, the card answered long ago
    const one = { played: 2, won: 1 };
    await presetStats(page, { v: 1, games: { ...OLD_STATS.games, spider: { suits1: one }, tripeaks: { wrap: one }, golf: { wrap: one }, pyramid: { p3: one } } });
    const had = ['first-win', 'wins-25', 'all-games', 'klondike-win', 'freecell-win', 'freecell-2cells', 'spider-win', 'tripeaks-win', 'golf-win', 'pyramid-win'];
    const at = new Date(2026, 11, 1, 12).getTime();
    await page.addInitScript(
      ([k, u]) => {
        if (!localStorage.getItem(k as string)) localStorage.setItem(k as string, JSON.stringify({ v: 1, unlocked: u, days: { last: '2026-12-01', count: 3 }, bestChain: {}, retro: 1, pending: [], shown: 0 }));
      },
      [PREFIX + 'achievements', Object.fromEntries(had.map((id) => [id, at]))] as const,
    );
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    await expect(page.locator('.ach-row-count')).toHaveText('10 von 25');
    expect(Object.keys((await store(page)).unlocked).sort()).toEqual([...had].sort());
    await page.locator('button.ach-row').click();
    await expect(view(page).locator('[data-ach=all-games]')).toHaveAttribute('data-state', 'unlocked');
    await expect(view(page).locator('[data-ach=all-games] .ach-status')).toHaveText('Erreicht am 1. Dezember 2026');
    await expect(view(page).locator('[data-ach=yukon-win]')).toHaveAttribute('data-state', 'locked');
    // the Yukon badge has its own glyph
    const glyph = (id: string) => view(page).locator(`[data-ach=${id}] svg`).first().innerHTML();
    expect(await glyph('yukon-win')).not.toBe(await glyph('tripeaks-win'));
    await page.locator('#achievements-close').click();

    // the first win: a Klassiker without "Zurück" or a hint
    await boot(page, '/?test=1&ach=1#/play/yukon?deal=41');
    await load(page, { ...serializeState(yb({ ...fnd({ s: 12, h: 12, d: 12, c: 12 }), t0: ['Ks'], t1: ['Kh'], t2: ['Kc'], t3: ['Kd'] })), started: true, moves: 88, timeMs: 240_000 });
    await page.locator('[data-action=autocomplete]').click();
    const win = page.locator('dialog[data-dialog=win]');
    await expect(win).toBeVisible({ timeout: 10_000 });
    await expect(win).toContainText('2 neue Erfolge');
    const got = Object.keys((await store(page)).unlocked).filter((id) => !had.includes(id));
    expect(got.sort()).toEqual(['no-help', 'yukon-win']);
    expect((await store(page)).unlocked['all-games']).toBe(at);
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
    await expect(page.locator('.ach-row-count')).toHaveText(`${OLD_GRANTS} von 25`);
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
  });

  test('not answered: it stays on the start page until a game opens, comes back on the next start once, then never', async ({ page }) => {
    await presetStats(page);
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toBeVisible();
    // e.g. "Weiterspielen" first: the card is not lost yet
    expect((await store(page)).pending).toHaveLength(OLD_GRANTS);
    // a settings change rebuilds the start page: the card is still there
    await page.locator('.lhead [data-action=settings]').click();
    await page.locator('[data-setting=cardLabels] [data-value=intl]').click();
    await page.locator('#settings-close').click();
    await expect(page.locator('[data-game=klondike] .tile-art .card:not(.down) .ix:not(.ix2) .rk').first()).toHaveText('K');
    await expect(page.locator('[data-game=klondike] .tile-art .card:not(.down) .ix:not(.ix2) .rk').nth(1)).toHaveText('Q');
    await expect(page.locator('[data-ask=achievements]')).toBeVisible();
    // into a game and back: gone
    await page.locator('.tile[data-game=golf] [data-action=play]').click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    // the next start: once more (its last start: storage forgets it at once)
    await page.goto('about:blank');
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toBeVisible();
    expect((await store(page)).pending).toEqual([]);
    await page.locator('.tile[data-game=golf] [data-action=play]').click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await page.goBack();
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    await page.goto('about:blank');
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    await expect(page.locator('.ach-row-count')).toHaveText(`${OLD_GRANTS} von 25`);
  });

  test('a brand-new player never gets the card', async ({ page }) => {
    await boot(page, '/?test=1&ach=1#/');
    await expect(page.locator('[data-ask=achievements]')).toHaveCount(0);
    await expect(page.locator('.ach-row-count')).toHaveText('0 von 25');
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
    expect(await hitsItself(page, '#win-new')).toBe(true);
    expect(await hitsItself(page, 'dialog[data-dialog=win] [data-win=achievements] [data-action=achievements]')).toBe(true);
    const ev = (await fxLog(page)).at(-1);
    expect(ev?.e).toBe('achievement');
    expect(ev?.cause).toBe('player');
    const end = await page.evaluate(() => (window as unknown as { __solitaire: { lastEnd(): { outcome: string; assisted: boolean; game: string } } }).__solitaire.lastEnd());
    expect(end).toMatchObject({ game: 'klondike', outcome: 'won', assisted: false });
    const s = await store(page);
    expect(Object.keys(s.unlocked).sort()).toEqual(['first-win', 'klondike-fast', 'klondike-win', 'no-help']);
    // "Erfolge ›" (not a second "Ansehen"): the view on top, the four new ones tagged "Neu"; closing returns to the win sheet
    const show = strip.locator('[data-action=achievements]');
    await expect(show).toHaveText('Erfolge');
    await expect(show).toHaveAttribute('aria-label', 'Erfolge ansehen');
    await show.click();
    await expect(view(page)).toBeVisible();
    await expect(view(page).locator('[data-ach=no-help] .ach-status')).toContainText('Erreicht am ');
    const fresh = await view(page).locator('.ach-item.fresh').evaluateAll((els) => els.map((e) => e.getAttribute('data-ach')));
    expect(fresh).toEqual(['first-win', 'no-help', 'klondike-win', 'klondike-fast']);
    await expect(view(page).locator('[data-ach=no-help] .ach-new')).toHaveText('Neu');
    await expect(view(page).locator('[data-ach=no-help]')).toHaveAttribute('aria-label', /^Ohne Netz \(Neu\)\. Erreicht am /);
    // the first new one is in view (once the sheet rests)
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    expect(await view(page).locator('[data-ach=first-win]').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight;
    })).toBe(true);
    await page.locator('#achievements-close').click();
    await expect(view(page)).toHaveCount(0);
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible();
    await page.locator('dialog[data-dialog=win] button', { hasText: 'Alle Spiele' }).click();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('.ach-row-count')).toHaveText('4 von 25');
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
      expect(await hitsItself(page, '#win-new')).toBe(true);
    });
  }

  test('a quick game: a chain of 10 in TriPeaks unlocks on "Keine Züge mehr"; the strip covers no button', async ({ page }) => {
    await presetSettings(page, { soundAsked: true, sound: true, autoPlay: 'off' });
    await boot(page, '/?test=1&ach=1#/play/tripeaks?deal=1');
    await load(page, CHAIN_TEN);
    await tapAt(page, golden('6C'), 0.5);
    const d = await overSheet(page);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const strip = d.locator('[data-over=achievements]');
    await expect(strip.locator('.ach-text')).toHaveText('Neuer Erfolg: Lange Kette');
    await expect(strip.locator('.ach-badge')).toHaveCount(1);
    // two different buttons, two different words: the view vs. the board
    await expect(strip.locator('[data-action=achievements]')).toHaveText('Erfolge');
    await expect(d.locator('#over-look')).toHaveText('Ansehen');
    // the primary button is in view at once; on a low landscape phone the sheet scrolls to the others
    expect(await hitsItself(page, '#over-new')).toBe(true);
    for (const id of ['#over-restart', '#over-home', '#over-look', '[data-over=achievements] [data-action=achievements]']) {
      await d.locator(id).scrollIntoViewIfNeeded();
      expect(await hitsItself(page, id), id).toBe(true);
    }
    const sb = await strip.boundingBox();
    const nb = await d.locator('#over-new').boundingBox();
    expect((sb?.y ?? 0) + (sb?.height ?? 0)).toBeLessThanOrEqual(nb?.y ?? 0);
    expect((await fxLog(page)).at(-1)?.e).toBe('achievement');
    const end = await page.evaluate(() => (window as unknown as { __solitaire: { lastEnd(): unknown } }).__solitaire.lastEnd());
    expect(end).toMatchObject({ game: 'tripeaks', outcome: 'over', maxChain: 10, restarted: false });
    const s = await store(page);
    expect(Object.keys(s.unlocked)).toEqual(['tripeaks-chain']);
    // "Partie neu starten": the same deal again is no record (the cards are known)
    await d.locator('#over-restart').click();
    await settle(page);
    await load(page, CHAIN_TEN);
    await tapAt(page, golden('6C'), 0.5);
    const d2 = await overSheet(page);
    await expect(d2.locator('[data-over=achievements]')).toHaveCount(0);
    expect(await lastEnd(page)).toMatchObject({ game: 'tripeaks', restarted: true });
  });

  test('"Spiel wählen" with the number of the deal just played is a restart (known cards: no record)', async ({ page }) => {
    await boot(page, '/?test=1&ach=1#/play/tripeaks?deal=1');
    await load(page, CHAIN_TEN);
    await page.locator('[data-action=menu]').click();
    const no = (await page.locator('dialog[data-dialog=menu] [data-deal]').getAttribute('data-deal')) as string;
    await page.locator('#menu-choose-deal').click();
    await page.locator('#choose-deal-input').fill(no);
    await page.locator('#choose-deal-play').click();
    await page.locator('#confirm-yes').click();
    await settle(page);
    await load(page, CHAIN_TEN);
    await tapAt(page, golden('6C'), 0.5);
    const d = await overSheet(page);
    await expect(d.locator('[data-over=achievements]')).toHaveCount(0);
    expect(await lastEnd(page)).toMatchObject({ game: 'tripeaks', maxChain: 10, restarted: true });
    expect((await store(page)).unlocked['tripeaks-chain']).toBeUndefined();
    // another number is a new deal: it counts
    await d.locator('#over-look').click();
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-choose-deal').click();
    await page.locator('#choose-deal-input').fill(String(Number(no) + 1));
    await page.locator('#choose-deal-play').click();
    await settle(page);
    await load(page, CHAIN_TEN);
    await tapAt(page, golden('6C'), 0.5);
    await expect((await overSheet(page)).locator('[data-over=achievements] .ach-text')).toHaveText('Neuer Erfolg: Lange Kette');
  });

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
    // the game switch: the four Klassiker (two by two at 320 px) and the three Schnelle Spiele on their own rows
    const tops = await stats.locator('[data-setting=stats-game] button').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
    expect(tops).toHaveLength(7);
    const perRow = page.viewportSize()!.width < 340 ? 2 : 4;
    expect(tops.slice(0, perRow).every((t) => t === tops[0])).toBe(true);
    expect(tops.slice(perRow, 4).every((t) => t === tops[perRow])).toBe(true);
    expect(tops.slice(4).every((t) => t === tops[4])).toBe(true);
    expect(tops[4]).toBeGreaterThan(tops[3] as number);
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
      ['light', 320, 130],
      ['dark', 360, 130],
      ['dark', 320, 130],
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
    expect(colours[0]).toBe(colours[1]);
    expect(colours[0]).not.toBe(colours[2]);
  });
});
