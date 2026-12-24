/** "Tagesaufgabe": the start page's card, the calendar, playing a day beside a normal game, winning, midnight. */

import { expect, test, type Page } from '@playwright/test';
import { dailyDeal } from '../../src/games/klondike/deals/daily';
import type { DealLevel } from '../../src/games/level';
import { PREFIX, load, nearWon, openGame, presetSettings, settle, state, tapPile, touchDrag } from './helpers';

const TODAY = '2026-12-24'; // a Thursday
const NOON = new Date('2026-12-24T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(NOON);
  await presetSettings(page, { animation: 'off', autoPlay: 'off', soundAsked: true });
});

const read = <T>(page: Page, key: string): Promise<T> => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as never, PREFIX + key) as Promise<T>;
/** Stored before the app starts (once: what the app writes later stays). */
const put = async (page: Page, key: string, value: unknown): Promise<void> => {
  await page.addInitScript(([k, v]) => void (localStorage.getItem(k!) ?? localStorage.setItem(k!, v!)), [PREFIX + key, JSON.stringify(value)]);
};
const ready = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
  await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
};
const home = async (page: Page): Promise<void> => {
  await page.goto('/?test=1');
  await ready(page);
  await expect(page.locator('.launcher')).toBeVisible();
};
const inGame = async (page: Page, title: string | RegExp): Promise<void> => {
  await expect(page.locator('[data-hud=variant]')).toHaveAttribute('title', title);
  await settle(page);
};
const goHome = async (page: Page): Promise<void> => {
  await page.locator('[data-action=home]').click();
  await expect(page.locator('.launcher')).toBeVisible();
};
const card = (page: Page) => page.locator('.launcher .daily');
const start = (page: Page) => page.locator('[data-action=daily]').click();
const openCalendar = async (page: Page): Promise<void> => {
  await page.locator('[data-action=calendar]').click();
  await expect(page.locator('[data-dialog=calendar]')).toBeVisible();
};
const day = (page: Page, d: string) => page.locator(`.cal-day[data-day="${d}"]`);
type Slot = { day: string; seed: number; opts: object; flags: { restarted: boolean } } | null;
const saved = (page: Page, level: DealLevel = 'easy'): Promise<Slot> => read(page, level === 'easy' ? 'daily/game' : `daily/game-${level}`);
/** The level buttons of the sheet on top (calendar or menu). */
const level = (page: Page, l: DealLevel) => page.locator('dialog').last().locator(`[data-setting=daily-level] [data-value=${l}]`);
/** Four taps away from the end; plays them. */
const win = async (page: Page): Promise<void> => {
  await load(page, nearWon());
  await page.locator('[data-action=autocomplete]').click();
  await expect(page.locator('[data-dialog=win]')).toBeVisible();
};
/** The board of the challenge or of the normal game after one draw. */
const drawOnce = async (page: Page): Promise<Record<string, number[]>> => {
  await tapPile(page, 'stock');
  return (await state(page)).piles;
};
const back = async (page: Page): Promise<void> => {
  await page.evaluate(() => history.back());
};

test('one tap starts the day, home and reload keep it, one tap continues it', async ({ page }) => {
  await home(page);
  await expect(card(page)).toHaveAttribute('data-state', 'open');
  await expect(card(page)).toContainText('Tagesaufgabe');
  await expect(card(page)).toContainText('Do, 24. Dezember');
  // which of the games it is, and the level one tap begins; no mark: that belongs to a running day, as in the calendar
  await expect(card(page).locator('.daily-state')).toHaveText('Klondike · Leicht');
  await expect(card(page).locator('.daily-state svg')).toHaveCount(0);
  await expect(page.locator('[data-action=daily]')).toHaveAccessibleName('Tagesaufgabe, Donnerstag, 24. Dezember. Klondike, Leicht: Offen.');
  await start(page);
  await inGame(page, 'Tagesaufgabe vom 24. Dezember, Leicht, 1 Karte'.replace('24. ', '24.\u00a0'));
  await expect(page.locator('[data-hud=variant]')).toHaveText('24. Dez. · Leicht');
  expect(new URL(page.url()).hash).toBe(`#/daily/${TODAY}`);
  expect(await saved(page)).toMatchObject({ day: TODAY, seed: dailyDeal(TODAY) });

  // looked at, no move made: still open, nothing to continue
  await goHome(page);
  await expect(card(page)).toHaveAttribute('data-state', 'open');
  await expect(page.locator('.hero')).toHaveCount(0);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  const board = await drawOnce(page);
  await page.locator('[data-action=menu]').click();
  await expect(page.locator('[data-dialog=menu] [data-deal]')).toHaveText('Tagesaufgabe vom 24. Dezember');
  await page.locator('#menu-home').click();

  await expect(card(page)).toHaveAttribute('data-state', 'running');
  await expect(card(page)).toContainText('Läuft');
  await expect(page.locator('.hero')).toContainText('Tagesaufgabe · 24. Dezember');
  // not "0 % gewonnen" while the very first game is running
  await expect(page.locator('.tile[data-game=klondike]')).not.toContainText('0 %');
  await page.reload();
  await ready(page);
  await page.locator('.hero').click();
  await inGame(page, /Tagesaufgabe/);
  expect((await state(page)).piles).toEqual(board);
  await page.reload();
  await ready(page);
  await inGame(page, /Tagesaufgabe/);
  expect((await state(page)).piles).toEqual(board);
  // the start page is below it, also after a reload
  await back(page);
  await expect(card(page)).toHaveAttribute('data-state', 'running');
});

test('a running normal game and the day never touch each other', async ({ page }) => {
  await openGame(page, 4711);
  const own = await drawOnce(page);
  await goHome(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  const daily = await drawOnce(page);
  expect(daily).not.toEqual(own);

  // "Neues Spiel" offers the running normal game, it never replaces it
  await page.locator('[data-action=new]').click();
  await expect(page.locator('[data-dialog=leave-daily]')).toContainText('Deine Tagesaufgabe bleibt gespeichert, bis du eine andere beginnst.');
  await expect(page.locator('#daily-normal')).toHaveText('Laufende Klondike-Partie');
  await page.locator('#daily-stay').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  expect((await state(page)).piles).toEqual(daily);
  await page.locator('[data-action=new]').click();
  await page.locator('#daily-normal').click();
  await inGame(page, '1 Karte');
  expect((await state(page)).piles).toEqual(own);

  // the start page continues the one played last; the card always the day
  await goHome(page);
  await expect(page.locator('.hero')).toContainText('Laufende Partie');
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  expect((await state(page)).piles).toEqual(daily);
  await goHome(page);

  // a new normal game leaves the day alone, too
  await page.locator('.tile[data-game=klondike]').locator('.new').click();
  await page.locator('#confirm-yes').click();
  await inGame(page, '1 Karte');
  expect((await saved(page))?.day).toBe(TODAY);
  const { games } = await read<{ games: { klondike: { draw1: { played: number; won: number } } } }>(page, 'stats');
  expect(games.klondike.draw1).toMatchObject({ played: 2, won: 0 });
});

test('from a day to a new normal game when none is running', async ({ page }) => {
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  await drawOnce(page);
  await page.keyboard.press('n');
  await expect(page.locator('#daily-normal')).toHaveText('Neues Klondike-Spiel');
  await page.locator('#daily-normal').click();
  await inGame(page, '1 Karte');
  expect((await saved(page))?.day).toBe(TODAY);
  // Back leads to the start page, not through the games
  await back(page);
  await expect(card(page)).toHaveAttribute('data-state', 'running');
});

test('winning: the day is ticked, the sheet leads to the calendar and to the latest open day', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1201': [300_000, 140], '1223': [200_000, 120] } });
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  await win(page);
  const sheet = page.locator('[data-dialog=win]');
  await expect(sheet.locator('[data-win=day]')).toHaveText('Tagesaufgabe vom 24. Dezember');
  await expect(sheet.locator('[data-win=month]')).toHaveText('Dezember: 3 von 31 geschafft');
  await expect(sheet.locator('[data-win=summary]')).toBeVisible();
  await expect(sheet.locator('button')).toHaveText(['Kalender', '22. Dezember spielen', 'Alle Spiele']);
  expect(await saved(page)).toBeNull();
  expect((await read<{ days: Record<string, number[]> }>(page, 'daily/2026')).days['1224']).toEqual([95_000, 124]);
  // it counts like any Klondike game
  const { games } = await read<{ games: { klondike: { draw1: { won: number; bestTimeMs: number } } } }>(page, 'stats');
  expect(games.klondike.draw1).toMatchObject({ won: 1, bestTimeMs: 95_000 });

  // the calendar opens on top; Back closes it and the sheet is still there
  await page.locator('#win-calendar').click();
  await expect(day(page, TODAY)).toHaveAccessibleName('Donnerstag, 24. Dezember, heute, Geschafft in Leicht');
  await expect(page.locator('[data-cal=state]')).toHaveText('Geschafft · Bestzeit 1:35 · 124 Züge');
  await expect(page.locator('#calendar-play')).toHaveText('Nochmal spielen');
  // nothing here asks to play the solved day again; an open one does
  await expect(page.locator('[data-dialog=calendar] button.pri')).toHaveCount(0);
  await day(page, '2026-12-22').click();
  await expect(page.locator('#calendar-play')).toHaveClass('pri');
  await back(page);
  await expect(page.locator('[data-dialog=calendar]')).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await page.locator('#win-open-day').click();
  await inGame(page, /22\.\u00a0Dezember/);
  expect(await saved(page)).toMatchObject({ day: '2026-12-22', seed: dailyDeal('2026-12-22') });
  await goHome(page);
  await expect(card(page)).toHaveAttribute('data-state', 'solved');
  await expect(card(page)).toContainText('Geschafft · 1:35');
  // a solved day opens the calendar instead of dealing again
  await start(page);
  await expect(page.locator('[data-dialog=calendar]')).toBeVisible();
  await expect(page.locator('[data-cal=count]')).toHaveText('3 von 31 geschafft');
});

test('playing a day again never sets records; the day keeps its own best', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1224': [500_000, 100] } });
  await home(page);
  await start(page);
  await page.locator('#calendar-play').click();
  await inGame(page, /Tagesaufgabe/);
  expect((await saved(page))?.flags.restarted).toBe(true);
  await win(page);
  await expect(page.locator('[data-dialog=win]')).toContainText('Wiederholung – zählt für diesen Tag, aber nicht für Rekorde.');
  expect((await read<{ days: Record<string, number[]> }>(page, 'daily/2026')).days['1224']).toEqual([95_000, 100]);
  const { games } = await read<{ games: { klondike: { draw1: { won: number; bestTimeMs: number | null } } } }>(page, 'stats');
  expect(games.klondike.draw1.won).toBe(1);
  expect(games.klondike.draw1.bestTimeMs).toBeNull();
});

test('"Partie neu starten" deals the same day again, as a repetition, by the current settings', async ({ page }) => {
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  // not started yet: a changed draw mode deals the same day again at once
  const choose = async (draw: number): Promise<void> => {
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    await expect(page.locator('[data-note=daily]')).toContainText('In der Tagesaufgabe gilt davon nur');
    await page.locator(`[data-setting="game.draw"] [data-value="${draw}"]`).click();
    await page.locator('[data-setting="game.passes"] button').first().click();
    await page.locator('#settings-close').click();
    await expect(page.locator('dialog')).toHaveCount(0);
    await settle(page);
  };
  await choose(3);
  await inGame(page, /, 3 Karten$/);
  expect(await saved(page)).toMatchObject({ day: TODAY, seed: dailyDeal(TODAY), opts: { draw: 3, passes: 'unlimited' }, flags: { restarted: false } });
  await drawOnce(page);
  // running: it keeps its draw mode until it is started again
  await choose(1);
  await inGame(page, /, 3 Karten$/);
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-restart').click();
  await page.locator('#confirm-yes').click();
  await inGame(page, /, 1 Karte$/);
  expect(await saved(page)).toMatchObject({ day: TODAY, seed: dailyDeal(TODAY), opts: { draw: 1, passes: 'unlimited' }, flags: { restarted: true } });
  // left and opened anew before the first move: still a repetition
  await goHome(page);
  await start(page);
  await inGame(page, /, 1 Karte$/);
  expect((await saved(page))?.flags.restarted).toBe(true);
});

test('another day is only begun after asking while one is running', async ({ page }) => {
  const bucket = { played: 5, won: 2, streak: 2, bestStreak: 2, bestTimeMs: 60_000, fewestMoves: 90, bestScore: null, totalWinTimeMs: 130_000, timedWins: 2, lastPlayedAt: 1 };
  await put(page, 'stats', { v: 1, games: { klondike: { draw1: bucket } } });
  const stats = async () => (await read<{ games: { klondike: { draw1: { played: number; won: number; streak: number } } } }>(page, 'stats')).games.klondike.draw1;
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  const board = await drawOnce(page);
  await goHome(page);
  const other = async (): Promise<void> => {
    await openCalendar(page);
    await expect(page.locator('#calendar-play')).toHaveText('Weiterspielen');
    await day(page, '2026-12-20').click();
    await page.locator('#calendar-play').click();
    await expect(page.locator('[data-dialog=confirm-daily]')).toContainText('Die Aufgabe vom 24. Dezember läuft noch.');
  };
  await other();
  // Back: nothing happened, the calendar is still open
  await back(page);
  await expect(page.locator('[data-dialog=confirm-daily]')).toHaveCount(0);
  await expect(page.locator('[data-dialog=calendar]')).toBeVisible();
  await page.locator('#calendar-close').click();
  await other();
  await page.locator('#daily-keep').click();
  await inGame(page, /24\.\u00a0Dezember/);
  expect((await state(page)).piles).toEqual(board);
  expect(await stats()).toMatchObject({ played: 6, streak: 2 });
  await goHome(page);
  await other();
  await page.locator('#confirm-yes').click();
  await inGame(page, /20\.\u00a0Dezember/);
  expect((await saved(page))?.day).toBe('2026-12-20');
  // the 24th was given up: played and not won, but a challenge left overnight never ends the streak
  expect(await stats()).toMatchObject({ played: 6, won: 2, streak: 2 });
  await goHome(page);
  // the 24th is simply open again
  await expect(card(page)).toHaveAttribute('data-state', 'open');
  await expect(page.locator('.hero')).toHaveCount(0);

  // the same by address: a bookmark never throws a running day away
  await start(page);
  await inGame(page, /24\.\u00a0Dezember/);
  // its cards are known by now
  expect(await saved(page)).toMatchObject({ day: TODAY, flags: { restarted: true } });
  await drawOnce(page);
  await page.goto('/?test=1&x=1#/daily/2026-12-01');
  await ready(page);
  await expect(page.locator('[data-dialog=confirm-daily]')).toBeVisible();
  await page.locator('#daily-keep').click();
  await inGame(page, /24\.\u00a0Dezember/);
});

test('another day after replaying a solved one: the tick stays, and the question says so', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1224': [500_000, 100] } });
  await home(page);
  await start(page);
  await page.locator('#calendar-play').click();
  await inGame(page, /Tagesaufgabe/);
  await drawOnce(page);
  await goHome(page);
  await openCalendar(page);
  await day(page, '2026-12-20').click();
  await page.locator('#calendar-play').click();
  await expect(page.locator('[data-dialog=confirm-daily] p')).toHaveText('Die Aufgabe vom 24. Dezember läuft noch. Sie wird dann beendet und zählt als nicht gewonnen. Dein Häkchen bleibt, und du kannst sie später von vorn spielen.');
  await page.locator('#confirm-yes').click();
  await inGame(page, /20\.\u00a0Dezember/);
  await goHome(page);
  await expect(card(page)).toHaveAttribute('data-state', 'solved');
});

test('"Andere Tagesaufgabe" opens the calendar on another day, not on the running one', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1223': [200_000, 120] } });
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  await drawOnce(page);
  await page.locator('[data-action=new]').click();
  await page.locator('#daily-other').click();
  await expect(page.locator('.cal-grid [aria-selected=true] .cal-day')).toHaveAttribute('data-day', '2026-12-22');
  await expect(page.locator('#calendar-play')).toHaveText('Spielen');
});

test('an address opened right after the first move asks, too', async ({ page }) => {
  await home(page);
  await page.goto('/?test=1&x=1#/daily/2026-12-20');
  await ready(page);
  await inGame(page, /20\.\u00a0Dezember/);
  // the save of a move is written a moment later
  await page.evaluate(() => {
    (window as unknown as { __solitaire: { app: { game: { play(m: object): void } } } }).__solitaire.app.game.play({ t: 'draw' });
    location.hash = '#/daily/2026-12-21';
  });
  await expect(page.locator('[data-dialog=confirm-daily]')).toContainText('Die Aufgabe vom 20. Dezember läuft noch.');
  expect((await saved(page))?.day).toBe('2026-12-20');
});

test('calendar: months, future days, counts, keyboard, Back', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1224': [300_000, 140], '1223': [200_000, 120], '1222': 0, '1130': [250_000, 0] } });
  await home(page);
  await openCalendar(page);
  await expect(page.locator('#cal-month')).toHaveText('Dezember 2026');
  await expect(page.locator('[data-cal=count]')).toHaveText('2 von 31 geschafft');
  await expect(page.locator('.cal-grid th')).toHaveText(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
  await expect(page.locator('.cal-day')).toHaveCount(31);
  // 1 December 2026 is a Tuesday
  await expect(page.locator('.cal-grid tbody tr').first().locator('td').nth(1)).toHaveText('1');
  // the future is visible but switched off
  await expect(day(page, '2026-12-25')).toBeDisabled();
  await expect(day(page, '2026-12-25')).toHaveAccessibleName('Freitag, 25. Dezember, noch nicht spielbar');
  await expect(page.locator('[data-action=month-next]')).toBeDisabled();
  await expect(day(page, TODAY)).toHaveAttribute('aria-current', 'date');
  await expect(page.getByText('Verlieren kannst du trotzdem.')).toBeAttached();
  // begun but never solved is just open
  await expect(day(page, '2026-12-22')).toHaveAccessibleName('Dienstag, 22. Dezember, Offen');
  await day(page, '2026-12-22').click();
  await expect(page.locator('[data-cal=state]')).toHaveText('Noch offen');
  await expect(page.locator('#calendar-play')).toHaveText('Spielen');

  // arrow keys: over the month's edge and back, never into the future
  await day(page, '2026-12-01').click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#cal-month')).toHaveText('November 2026');
  await expect(day(page, '2026-11-30')).toBeFocused();
  await expect(page.locator('[data-cal=state]')).toHaveText('Geschafft · Bestzeit 4:10');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('End');
  await expect(day(page, TODAY)).toBeFocused();
  expect(await page.locator('.cal-day[tabindex="0"]').count()).toBe(1);

  // back to the very first month, one tap each; the arrow stays where it is
  const prev = page.locator('[data-action=month-prev]');
  const box = await prev.boundingBox();
  for (let i = 0; i < 11; i++) await prev.click();
  expect(await prev.boundingBox()).toEqual(box);
  await expect(page.locator('#cal-month')).toHaveText('Januar 2026');
  await expect(prev).toBeDisabled();
  await expect(page.locator('[data-cal=count]')).toHaveText('0 von 31 geschafft');
  await day(page, '2026-01-01').click();
  await page.locator('#calendar-play').click();
  await inGame(page, /1\.\u00a0Januar/);
  expect(await saved(page)).toMatchObject({ day: '2026-01-01', seed: 100_004 });
  await back(page);
  await expect(card(page)).toBeVisible();
  await openCalendar(page);
  await back(page);
  await expect(page.locator('[data-dialog=calendar]')).toHaveCount(0);
  await expect(page.locator('.launcher')).toBeVisible();
});

test('calendar: numbers on one line, no empty week, and nothing below moves from month to month', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1203': [300_000, 140], '1205': [200_000, 120] } });
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  await drawOnce(page);
  await goHome(page);
  await openCalendar(page);
  // solved, open, running and future days side by side
  const tops = await page.locator('.cal-grid tbody tr').evaluateAll((trs) => trs.map((tr) => new Set([...tr.querySelectorAll('.n')].map((n) => Math.round(n.getBoundingClientRect().top * 2))).size));
  expect(tops).toEqual([1, 1, 1, 1, 1]);
  const below = async () => [(await page.locator('.cal-info').boundingBox())!.y, (await page.locator('.cal-grid').boundingBox())!.height].map((v) => Math.round(v));
  const weeks = (): Promise<number> => page.locator('.cal-grid tbody tr').count();
  const at = await below();
  // November and August 2026 have six weeks, October and September five
  for (const n of [6, 5, 5, 6]) {
    await page.locator('[data-action=month-prev]').click();
    expect(await weeks()).toBe(n);
    expect(await below()).toEqual(at);
  }
  // a finger moving sideways over the month: not the browser's "back", which would close the sheet
  const box = (await page.locator('.cal-grid').boundingBox())!;
  await touchDrag(page, { x: box.x + 40, y: box.y + 120 }, { x: box.x + 260, y: box.y + 120 }, 8);
  await page.waitForTimeout(500);
  await expect(page.locator('[data-dialog=calendar]')).toBeVisible();
});

test('one tick on a solved card, clear of the number; a note keeps off the button below it', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1224': [500_000, 100] } });
  await home(page);
  await expect(card(page).locator('.daily-main svg')).toHaveCount(1);
  const gap = await card(page).evaluate((el) => {
    const digits = document.createRange();
    digits.selectNodeContents(el.querySelector('.leaf-d')!);
    const [d, k, words] = [digits.getBoundingClientRect(), el.querySelector('.leaf-tick')!.getBoundingClientRect(), el.querySelector('.daily-state span')!.getBoundingClientRect()];
    return { digits: k.left - d.right, words: words.left - k.right };
  });
  expect(gap.digits).toBeGreaterThanOrEqual(1);
  expect(gap.words).toBeGreaterThanOrEqual(2);
  await start(page);
  await page.locator('#calendar-play').click();
  await inGame(page, /Tagesaufgabe/);
  const space = (note: string, button: string) => page.evaluate(([n, b]) => document.querySelector(b!)!.getBoundingClientRect().top - document.querySelector(n!)!.getBoundingClientRect().bottom, [note, button]);
  await page.locator('[data-action=menu]').click();
  expect(await space('[data-dialog=menu] .note', '#menu-new')).toBeGreaterThanOrEqual(8);
  await page.locator('#menu-close').click();
  await win(page);
  expect(await space('[data-dialog=win] .note', '#win-calendar')).toBeGreaterThanOrEqual(8);
});

test('midnight: the start page and the calendar move on, a running day stays its own', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-12-24T23:58:00Z'));
  await home(page);
  await start(page);
  await inGame(page, /24\.\u00a0Dezember/);
  await drawOnce(page);
  await goHome(page);
  await openCalendar(page);
  await expect(day(page, '2026-12-25')).toBeDisabled();
  const pass = async (iso: string): Promise<void> => {
    await page.clock.setSystemTime(new Date(iso));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };
  await pass('2026-12-24T23:59:59Z');
  await expect(day(page, '2026-12-25')).toBeDisabled();
  await pass('2026-12-25T00:00:01Z');
  await expect(day(page, '2026-12-25')).toBeEnabled();
  await expect(day(page, '2026-12-25')).toHaveAttribute('aria-current', 'date');
  await expect(day(page, TODAY)).toHaveAttribute('data-state', 'running');
  await page.locator('#calendar-close').click();
  await expect(card(page)).toHaveAttribute('data-day', '2026-12-25');
  await expect(card(page)).toHaveAttribute('data-state', 'open');
  await expect(card(page)).toContainText('Fr, 25. Dezember');

  // one more night on the start page: the card is built anew under the player's focus
  await page.locator('[data-action=daily]').focus();
  await pass('2026-12-26T06:00:00Z');
  await expect(card(page)).toHaveAttribute('data-day', '2026-12-26');
  await expect(page.locator('[data-action=daily]')).toBeFocused();

  // the 24th is still running: "Weiterspielen" leads to it, and finished after midnight it is the 24th's
  await page.locator('.hero').click();
  await inGame(page, /24\.\u00a0Dezember/);
  await win(page);
  await expect(page.locator('[data-win=day]')).toHaveText('Tagesaufgabe vom 24. Dezember');
  await expect(page.locator('#win-open-day')).toHaveText('26. Dezember spielen');
  expect(Object.keys((await read<{ days: object }>(page, 'daily/2026')).days)).toEqual(['1224']);
});

test('a clock set back: a running day goes on, others wait for their day', async ({ page }) => {
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  await drawOnce(page);
  await page.clock.setSystemTime(new Date('2026-12-20T12:00:00Z'));
  await page.reload();
  await ready(page);
  await inGame(page, /24\.\u00a0Dezember/);
  await goHome(page);
  await expect(card(page)).toContainText('So, 20. Dezember');
  await openCalendar(page);
  await expect(day(page, '2026-12-23')).toBeDisabled();
  await expect(day(page, TODAY)).toBeEnabled();
  await page.goto('/?test=1&x=1#/daily/2026-12-23');
  await ready(page);
  await expect(page.locator('.launcher')).toBeVisible();
  await expect(page.locator('.toasts')).toContainText('Für diesen Tag gibt es keine Tagesaufgabe.');
  // before the first day at all: no card, the start page is as it was
  await page.clock.setSystemTime(new Date('2020-01-01T12:00:00Z'));
  await home(page);
  await expect(card(page)).toHaveCount(0);
});

test('a clock set back by months: days still to come are never offered', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2027-01-01T12:00:00Z'));
  await put(page, 'daily/2026', { v: 1, days: { '1112': [200_000, 120] } });
  await home(page);
  await start(page);
  await inGame(page, /1\.\u00a0Januar/);
  await drawOnce(page);
  await page.clock.setSystemTime(new Date('2026-11-10T12:00:00Z'));
  await home(page);
  await openCalendar(page);
  await expect(page.locator('#cal-month')).toHaveText('November 2026');
  const play = page.locator('#calendar-play');
  // solved in the future: still playable
  await day(page, '2026-11-12').click();
  await expect(play).toHaveText('Nochmal spielen');
  await page.locator('[data-action=month-next]').click();
  await expect(page.locator('#cal-month')).toHaveText('Dezember 2026');
  await expect(page.locator('[data-cal=state]')).toHaveText('Noch nicht spielbar');
  await expect(play).toBeDisabled();
  await page.locator('[data-action=month-next]').click();
  await expect(play).toHaveText('Weiterspielen');
  await expect(play).toBeEnabled();
  // the arrow keys jump over the days between and keep the focus
  await day(page, '2027-01-01').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(day(page, '2026-11-10')).toBeFocused();
  await expect(play).toHaveText('Spielen');
  await page.keyboard.press('ArrowRight');
  await expect(day(page, '2027-01-01')).toBeFocused();
  await expect(play).toHaveText('Weiterspielen');

  // no challenge running: a day solved ahead of the clock can be chosen all the same
  await page.evaluate((k) => localStorage.removeItem(k), `${PREFIX}daily/game`);
  await home(page);
  await openCalendar(page);
  await day(page, '2026-11-12').click();
  await expect(page.locator('.cal-grid [aria-selected=true] .cal-day')).toHaveAttribute('data-day', '2026-11-12');
  await expect(play).toHaveText('Nochmal spielen');
});

for (const [zone, date] of [['Pacific/Kiritimati', 'Fr, 25. Dezember'], ['Pacific/Pago_Pago', 'Do, 24. Dezember'], ['Europe/Berlin', 'Do, 24. Dezember']] as const) {
  test.describe(zone, () => {
    test.use({ timezoneId: zone });
    test("the day is the device's own date", async ({ page }) => {
      await home(page);
      await expect(card(page)).toContainText(date);
    });
  });
}

test('damaged and missing storage: the start page stands, the day can be played', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((p) => {
    localStorage.setItem(`${p}daily/2026`, '{"v":1,"days":{"1224"');
    localStorage.setItem(`${p}daily/game`, '[1,2');
  }, PREFIX);
  await home(page);
  await expect(card(page)).toHaveAttribute('data-state', 'open');
  await start(page);
  await inGame(page, /Tagesaufgabe/);

  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('no storage'); } }));
  await page.goto('/?test=1&x=1');
  await ready(page);
  await expect(card(page)).toHaveAttribute('data-state', 'open');
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  await win(page);
  await page.locator('[data-dialog=win] button', { hasText: 'Alle Spiele' }).click();
  // it counts until the app is closed
  await expect(card(page)).toHaveAttribute('data-state', 'solved');
  expect(errors).toEqual([]);
});

test('levels: chosen in the calendar, remembered for the one tap on the start page', async ({ page }) => {
  await home(page);
  await expect(page.locator('[data-action=calendar]')).toHaveAccessibleName('Kalender & Stufen der Tagesaufgabe');
  await openCalendar(page);
  await expect(level(page, 'easy')).toHaveAttribute('aria-pressed', 'true');
  await level(page, 'hard').click();
  await expect(page.locator('[data-cal=state]')).toHaveText('Noch offen');
  await page.locator('#calendar-play').click();
  await inGame(page, /^Tagesaufgabe vom 24\.\u00a0Dezember, Schwer, 1 Karte$/);
  await expect(page.locator('[data-hud=variant]')).toHaveText('24. Dez. · Schwer');
  expect(new URL(page.url()).hash).toBe(`#/daily/${TODAY}/hard`);
  expect(await saved(page, 'hard')).toMatchObject({ day: TODAY, seed: dailyDeal(TODAY, 'hard') });
  expect(await saved(page)).toBeNull();
  const board = await drawOnce(page);
  await goHome(page);
  await expect(page.locator('.hero')).toContainText('1 Karte · Schwer');
  await expect(card(page)).toContainText('Läuft');
  await page.reload();
  await ready(page);
  await start(page);
  await inGame(page, /, Schwer, 1 Karte$/);
  expect((await state(page)).piles).toEqual(board);
  await win(page);
  await expect(page.locator('[data-win=level]')).toHaveText('Schwierigkeit: Schwer');
  await page.locator('#win-open-day').click();
  await inGame(page, /^Tagesaufgabe vom 23\.\u00a0Dezember, Schwer,/);

  // the next day begins in it with one tap
  await page.clock.setSystemTime(new Date('2026-12-25T12:00:00Z'));
  await goHome(page);
  await page.reload();
  await ready(page);
  await expect(card(page).locator('.daily-state')).toHaveText('Klondike · Schwer');
  await expect(page.locator('[data-action=daily]')).toHaveAccessibleName('Tagesaufgabe, Freitag, 25. Dezember. Klondike, Schwer: Offen.');
  await start(page);
  await inGame(page, /25\.\u00a0Dezember, Schwer,/);
});

test('levels: one solved level is the tick; more are shown quietly; the month counts days', async ({ page }) => {
  await put(page, 'daily/2026', { v: 1, days: { '1223': [201_000, 118] } });
  await put(page, 'daily/2026-medium', { v: 1, days: { '1222': [250_000, 130] } });
  await put(page, 'daily/2026-hard', { v: 1, days: { '1222': [400_000, 160], '1221': 0 } });
  await home(page);
  await start(page);
  await inGame(page, /Leicht/);
  await win(page);
  await expect(page.locator('[data-win=month]')).toHaveText('Dezember: 3 von 31 geschafft');
  await page.locator('#win-calendar').click();
  // Leicht alone looks as it always did
  await expect(day(page, '2026-12-23')).toHaveAccessibleName('Mittwoch, 23. Dezember, Geschafft in Leicht');
  await expect(day(page, '2026-12-23').locator('.lv')).toHaveCount(0);
  await expect(day(page, '2026-12-22')).toHaveAccessibleName('Dienstag, 22. Dezember, Geschafft in Mittel und Schwer');
  await expect(day(page, '2026-12-22').locator('.lv')).toHaveText('MS');
  await expect(day(page, '2026-12-21')).toHaveAccessibleName('Montag, 21. Dezember, Offen');
  await day(page, '2026-12-22').click();
  // the day opens with a level that is solved, each has its own best; nothing asks for the others
  await expect(page.locator('[data-dialog=calendar] button.pri')).toHaveCount(0);
  await expect(level(page, 'easy')).toHaveAccessibleName('Leicht');
  await expect(level(page, 'medium')).toHaveAccessibleName('Mittel, Geschafft');
  await expect(level(page, 'hard')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-cal=state]')).toHaveText('Geschafft · Bestzeit 6:40 · 160 Züge');
  await level(page, 'medium').click();
  await expect(page.locator('[data-cal=state]')).toHaveText('Geschafft · Bestzeit 4:10 · 130 Züge');
  await level(page, 'easy').click();
  // not solved in this one: no "offen"; the player chose it, so its button is the main one
  await expect(page.locator('[data-cal=state]')).toHaveText('Geschafft in Mittel und Schwer');
  await expect(page.locator('#calendar-play')).toHaveText('Spielen');
  await expect(page.locator('[data-dialog=calendar] button.pri')).toHaveText(['Spielen']);
  await page.locator('#calendar-play').click();
  await inGame(page, /22\.\u00a0Dezember, Leicht,/);
  // another level's cards are new: no repetition
  expect((await saved(page))?.flags.restarted).toBe(false);
  await win(page);
  await expect(page.locator('[data-win=month]')).toHaveText('Dezember: 3 von 31 geschafft');
  expect((await read<{ days: object }>(page, 'daily/2026')).days).toEqual({ '1222': [95_000, 124], '1223': [201_000, 118], '1224': [95_000, 124] });
  expect((await read<{ days: object }>(page, 'daily/2026-medium')).days).toEqual({ '1222': [250_000, 130] });
  // each won daily game is one Klondike game
  const { games } = await read<{ games: { klondike: { draw1: { played: number; won: number } } } }>(page, 'stats');
  expect(games.klondike.draw1).toMatchObject({ won: 2 });
});

test('levels: one running day at a time, another level is only begun after asking', async ({ page }) => {
  await home(page);
  await start(page);
  await inGame(page, /Leicht/);
  const board = await drawOnce(page);
  const change = async (to: DealLevel): Promise<void> => {
    await page.locator('[data-action=menu]').click();
    await expect(page.locator('[data-dialog=menu]')).toContainText('Für das Häkchen des Tages genügt eine Stufe.');
    await level(page, to).click();
  };
  // the one on the table: nothing happens
  await change('easy');
  await expect(page.locator('[data-dialog=menu]')).toBeVisible();
  await page.locator('#menu-close').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await change('medium');
  const ask = page.locator('[data-dialog=confirm-daily]');
  await expect(ask.locator('p')).toHaveText('Die Aufgabe vom 24. Dezember (Leicht) läuft noch. Sie wird dann beendet und zählt als nicht gewonnen. Du kannst sie später von vorn spielen.');
  await expect(ask.locator('button')).toHaveText(['Leicht weiterspielen', 'Mittel beginnen']);
  await page.locator('#daily-keep').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await inGame(page, /Leicht/);
  expect((await state(page)).piles).toEqual(board);
  await change('medium');
  await page.locator('#confirm-yes').click();
  await inGame(page, /24\.\u00a0Dezember, Mittel,/);
  expect(await saved(page)).toBeNull();
  expect(await saved(page, 'medium')).toMatchObject({ day: TODAY, seed: dailyDeal(TODAY, 'medium'), flags: { restarted: false } });
  // another day and another level: both are named
  await drawOnce(page);
  await goHome(page);
  await openCalendar(page);
  await expect(level(page, 'medium')).toHaveAccessibleName('Mittel, Läuft');
  // the same filled triangle as everywhere
  await expect(level(page, 'medium').locator('.icon')).not.toHaveCSS('fill', 'none');
  await day(page, '2026-12-20').click();
  await level(page, 'hard').click();
  await page.locator('#calendar-play').click();
  await expect(ask.locator('button')).toHaveText(['24. Dezember (Mittel) weiterspielen', '20. Dezember (Schwer) beginnen']);
  await page.locator('#daily-keep').click();
  await inGame(page, /24\.\u00a0Dezember, Mittel,/);
  // Leicht of today was begun before: its cards are known
  await change('easy');
  await page.locator('#confirm-yes').click();
  await inGame(page, /Leicht/);
  expect((await saved(page))?.flags.restarted).toBe(true);
});

test('levels: what was agreed to end is ended, also when the other level was dealt before without a move', async ({ page }) => {
  await home(page);
  await start(page);
  await inGame(page, /Leicht/);
  const change = async (to: DealLevel): Promise<void> => {
    await page.locator('[data-action=menu]').click();
    await level(page, to).click();
  };
  await change('medium');
  await inGame(page, /Mittel/);
  await drawOnce(page);
  await change('easy');
  await page.locator('#confirm-yes').click();
  await inGame(page, /Leicht/);
  expect(await saved(page, 'medium')).toBeNull();
  // the same with other rules meanwhile: Leicht is dealt again then
  await change('hard');
  await inGame(page, /Schwer/);
  await drawOnce(page);
  await page.evaluate(() => {
    const { ctx } = (window as unknown as { __solitaire: { app: { ctx: { setGameOptions(id: string, o: object): void } } } }).__solitaire.app;
    ctx.setGameOptions('klondike', { draw: 3 });
  });
  await change('easy');
  await page.locator('#confirm-yes').click();
  await inGame(page, /Leicht, 3 Karten/);
  expect(await saved(page, 'hard')).toBeNull();
  // so the start page asks nothing any more and shows the day as it is
  await goHome(page);
  await expect(card(page)).toHaveAttribute('data-state', 'open');
});

test('levels: opening a day writes only its level, not the settings of an older window', async ({ page, context }) => {
  await home(page);
  const other = await context.newPage();
  await other.clock.setSystemTime(NOON);
  await home(other);
  await other.evaluate(() => {
    const { ctx } = (window as unknown as { __solitaire: { app: { ctx: { setLevel(id: string, l: string): void } } } }).__solitaire.app;
    ctx.setLevel('golf', 'easy');
  });
  await openCalendar(page);
  await level(page, 'hard').click();
  await page.locator('#calendar-play').click();
  await inGame(page, /Schwer/);
  const s = await read<{ global: { dailyLevel: string }; games: { golf?: object } }>(page, 'settings');
  expect([s.global.dailyLevel, s.games.golf]).toEqual(['hard', { level: 'easy' }]);
});

test('levels: what the build before them wrote counts as Leicht and stays as it is; it never sees the others', async ({ page }) => {
  // a running day of the live build: started there, one draw made
  await home(page);
  await start(page);
  await inGame(page, /Leicht/);
  const board = await drawOnce(page);
  await goHome(page);
  const slot = await page.evaluate((k) => localStorage.getItem(k), `${PREFIX}daily/game`);
  // its keys only: no level anywhere, neither in the settings nor in the result
  await page.evaluate(
    ([p, game]) => {
      const s = JSON.parse(localStorage.getItem(`${p}settings`)!) as { global: { dailyLevel?: string } };
      delete s.global.dailyLevel;
      localStorage.clear();
      localStorage.setItem(`${p}settings`, JSON.stringify(s));
      localStorage.setItem(`${p}daily/game`, game!);
      localStorage.setItem(`${p}daily/2026`, '{"v":1,"days":{"1201":[207000,111],"1224":0}}');
    },
    [PREFIX, slot] as const,
  );
  await page.reload();
  await ready(page);
  await expect(card(page)).toHaveAttribute('data-state', 'running');
  await openCalendar(page);
  await expect(page.locator('[data-cal=count]')).toHaveText('1 von 31 geschafft');
  await expect(day(page, '2026-12-01')).toHaveAccessibleName('Dienstag, 1. Dezember, Geschafft in Leicht');
  await page.locator('#calendar-close').click();
  await start(page);
  await inGame(page, /Leicht/);
  expect((await state(page)).piles).toEqual(board);
  await goHome(page);
  // looking does not write
  expect(await page.evaluate((p) => [localStorage.getItem(`${p}daily/2026`), Object.keys(localStorage).filter((k) => k.includes('daily/')).sort()], PREFIX)).toEqual([
    '{"v":1,"days":{"1201":[207000,111],"1224":0}}',
    [`${PREFIX}daily/2026`, `${PREFIX}daily/game`],
  ]);

  // rolled back and forth: that build began a day while another level was still running
  await openCalendar(page);
  await day(page, '2026-12-05').click();
  await level(page, 'medium').click();
  await page.locator('#calendar-play').click();
  await page.locator('#confirm-yes').click();
  await inGame(page, /5\.\u00a0Dezember, Mittel,/);
  await drawOnce(page);
  await goHome(page);
  await page.evaluate(([k, v]) => localStorage.setItem(k!, JSON.stringify({ ...(JSON.parse(v!) as object), savedAt: Date.now() + 1000 })), [`${PREFIX}daily/game`, slot]);
  await page.reload();
  await ready(page);
  await start(page);
  await inGame(page, /24\.\u00a0Dezember, Leicht,/);
  expect(await saved(page, 'medium')).toMatchObject({ day: '2026-12-05' });
  // a third one: both are asked for, one after the other
  await goHome(page);
  await openCalendar(page);
  await day(page, '2026-12-10').click();
  await level(page, 'hard').click();
  await page.locator('#calendar-play').click();
  const ask = page.locator('[data-dialog=confirm-daily]').last();
  await expect(ask.locator('p')).toContainText('24. Dezember (Leicht)');
  await ask.locator('#confirm-yes').click();
  await expect(ask.locator('p')).toContainText('5. Dezember (Mittel)');
  // both still there as long as nothing is decided
  expect([await saved(page), await saved(page, 'medium')].map((x) => x?.day)).toEqual([TODAY, '2026-12-05']);
  await ask.locator('#confirm-yes').click();
  await inGame(page, /10\.\u00a0Dezember, Schwer,/);
  expect([await saved(page), await saved(page, 'medium')]).toEqual([null, null]);
});

test('levels: an address opens its level; an unknown one opens the start page', async ({ page }) => {
  await page.goto(`/?test=1#/daily/${TODAY}/medium`);
  await ready(page);
  await inGame(page, /Mittel/);
  await page.goto(`/?test=1&x=1#/daily/${TODAY}/extrem`);
  await ready(page);
  await expect(page.locator('.launcher')).toBeVisible();
});

test('stuck in a day: starting again and "Neues Spiel" keep to the day', async ({ page }) => {
  await home(page);
  await start(page);
  await inGame(page, /Tagesaufgabe/);
  await drawOnce(page);
  await page.evaluate(() => {
    const g = (window as unknown as { __solitaire: { app: { game: { showStuck(): void } } } }).__solitaire.app.game;
    g.showStuck();
  });
  await page.locator('[data-dialog=stuck] button', { hasText: 'Neues Spiel' }).click();
  await expect(page.locator('[data-dialog=leave-daily]')).toBeVisible();
  await page.locator('#daily-stay').click();
  expect((await saved(page))?.day).toBe(TODAY);
});

test.describe('fits', () => {
  for (const [w, h] of [[320, 640], [360, 740], [740, 360], [800, 1280]] as const) {
    test(`${w} × ${h}: card and calendar`, async ({ page }, info) => {
      test.skip(info.project.name !== 'galaxy-portrait', 'sets its own sizes');
      await page.setViewportSize({ width: w, height: h });
      await put(page, 'daily/2026', { v: 1, days: { '1223': [200_000, 120] } });
      await home(page);
      // one line per text, nothing cut, nothing over the edge
      expect(await card(page).evaluate((el) => [...el.querySelectorAll<HTMLElement>('.daily-title, .daily-date, .daily-state span, .daily-cal span')].filter((x) => x.getClientRects().length > 1 || x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline').map((x) => x.className))).toEqual([]);
      expect((await card(page).boundingBox())!.height).toBeLessThan(100);
      for (const a of ['daily', 'calendar']) expect((await page.locator(`[data-action=${a}]`).boundingBox())!.width).toBeGreaterThanOrEqual(48);
      await openCalendar(page);
      const sizes = await page.locator('.cal-day').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.width * 10) / 10, r.height]));
      expect(Math.min(...sizes.map((s) => s[1]!))).toBeGreaterThanOrEqual(44);
      expect(Math.min(...sizes.map((s) => s[0]!))).toBeGreaterThanOrEqual(40);
      // the day's button is on the screen without scrolling
      const play = (await page.locator('#calendar-play').boundingBox())!;
      expect(play.y + play.height).toBeLessThanOrEqual(h);
      expect(await page.locator('[data-dialog=calendar]').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('large text', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'sets its own sizes');
    await put(page, 'daily/2026', { v: 1, days: { '1201': [207_000, 111], '1223': [200_000, 120], '1224': [201_000, 118] } });
  });
  const text = (page: Page, pct: number) => page.addInitScript((p) => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = `${p}%`)), pct);
  /** Buttons whose words run over their own edge. */
  const cut = (page: Page): Promise<(string | null)[]> =>
    page.locator('.cal .row button').evaluateAll((els) =>
      els
        .filter((b) => {
          const words = document.createRange();
          words.selectNodeContents(b);
          const [w, e] = [words.getBoundingClientRect(), b.getBoundingClientRect()];
          return w.left < e.left || w.right > e.right || w.top < e.top || w.bottom > e.bottom;
        })
        .map((b) => b.textContent),
    );

  for (const [w, h, pct] of [[320, 640, 130], [320, 640, 160], [360, 640, 115], [360, 740, 130], [360, 740, 160], [412, 915, 160], [740, 360, 130], [740, 360, 160]] as const) {
    test(`calendar ${w} × ${h}, text ${pct} %: the levels and the button stay in view`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await text(page, pct);
      await home(page);
      await openCalendar(page);
      const sheet = page.locator('[data-dialog=calendar]');
      for (const d of ['2026-12-01', '2026-12-02', TODAY]) {
        await day(page, d).click();
        const play = (await page.locator('#calendar-play').boundingBox())!;
        expect(play.y + play.height, d).toBeLessThanOrEqual(h);
        // the levels right above it, none under another and none behind it
        const levels = await page.locator('.cal .seg button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom] as const));
        expect(new Set(levels.map(([top]) => Math.round(top))).size, d).toBe(1);
        expect(levels[0]![1], d).toBeLessThanOrEqual(play.y);
        expect(await cut(page), d).toEqual([]);
      }
      expect(await sheet.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      // the month is not all behind it (held sideways it is beside it), and the note below can still be read to its end
      if (h > w) expect((await page.locator('.cal .row').boundingBox())!.y).toBeGreaterThan(h * 0.7);
      await sheet.evaluate((e) => void (e.scrollTop = e.scrollHeight));
      const [row, note] = [(await page.locator('.cal .row').boundingBox())!, (await page.locator('.cal > .note').boundingBox())!];
      expect(note.y).toBeGreaterThanOrEqual(row.y + row.height - 0.5);
      expect(note.y + note.height).toBeLessThanOrEqual(h + 0.5);
    });
  }

  for (const [w, h, pct] of [[320, 568, 100], [360, 668, 115], [360, 740, 130], [412, 774, 130], [740, 360, 130]] as const) {
    test(`calendar ${w} × ${h}, text ${pct} %: the result of the chosen day is in view, and so is the day`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await text(page, pct);
      await home(page);
      await start(page);
      await expect(page.locator('[data-dialog=calendar]')).toBeVisible();
      for (const d of ['2026-12-01', '2026-12-23', TODAY]) {
        await day(page, d).click();
        await expect(page.locator('[data-cal=state]')).toContainText('Geschafft · Bestzeit');
        const top = (await page.locator('.cal .row').boundingBox())!.y;
        const [result, cell] = [(await page.locator('[data-cal=state]').boundingBox())!, (await day(page, d).boundingBox())!];
        expect(result.y + result.height, `${d}: result`).toBeLessThanOrEqual(top + 0.5);
        const sheet = (await page.locator('[data-dialog=calendar]').boundingBox())!;
        expect(cell.y + (h > w ? 0 : cell.height / 2), `${d}: day`).toBeGreaterThanOrEqual(sheet.y - 0.5);
        if (h > w) expect(cell.y + cell.height, `${d}: day`).toBeLessThanOrEqual(top + 0.5);
      }
    });
  }

  for (const [w, h, pct] of [[320, 640, 130], [320, 640, 160], [360, 740, 160]] as const) {
    test(`start page ${w} × ${h}, text ${pct} %: the card keeps its words together`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await text(page, pct);
      await home(page);
      const r = await card(page).evaluate((el) => ({
        right: el.getBoundingClientRect().right,
        words: [...el.querySelectorAll('.daily-title, .daily-date, .daily-state')].map((x) => {
          const words = document.createRange();
          words.selectNodeContents(x);
          const { right, height } = words.getBoundingClientRect();
          return { right, lines: Math.floor(height / parseFloat(getComputedStyle(x).fontSize)), text: x.textContent };
        }),
      }));
      expect(r.words.filter((l) => l.right > r.right - 4 || l.lines > 1)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('installed', () => {
  test.use({ serviceWorkers: 'allow' });
  test('works offline from the first tap: card, day, calendar, win', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough for the service worker');
    await home(page);
    await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state);
    await context.setOffline(true);
    // neither the calendar nor the list of days was ever loaded before
    await page.reload();
    await ready(page);
    await openCalendar(page);
    await day(page, '2026-12-05').click();
    await page.locator('#calendar-play').click();
    await inGame(page, /5\.\u00a0Dezember/);
    expect((await saved(page))?.seed).toBe(dailyDeal('2026-12-05'));
    await win(page);
    await page.locator('#win-calendar').click();
    await expect(page.locator('[data-cal=count]')).toHaveText('1 von 31 geschafft');
  });
});
