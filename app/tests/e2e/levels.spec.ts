/** "Schwierigkeit" (Zufällig / Leicht / Mittel / Schwer): where it is chosen, which deals follow, what the screen says. */

import { expect, test, type Page } from '@playwright/test';
import type { AnyGameModule } from '../../src/games/types';
import type { DealLevel } from '../../src/games/level';
import { freecell } from '../../src/games/freecell/play';
import { golf } from '../../src/games/golf/play';
import { klondike } from '../../src/games/klondike/play';
import { pyramid } from '../../src/games/pyramid/play';
import { spider } from '../../src/games/spider/play';
import { tripeaks } from '../../src/games/tripeaks/play';
import { yukon } from '../../src/games/yukon/play';
import { PREFIX, openGame, settle, state } from './helpers';

const GAMES: Record<string, AnyGameModule> = { klondike, freecell, spider, yukon, tripeaks, golf, pyramid } as unknown as Record<string, AnyGameModule>;
const IDS = Object.keys(GAMES);

interface Saved {
  seed: number;
  opts: Record<string, unknown> & { level?: DealLevel };
  flags: { counted: boolean; restarted: boolean };
}
const read = <T>(page: Page, key: string): Promise<T> => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as never, PREFIX + key) as Promise<T>;
const saved = (page: Page, game: string): Promise<Saved> => read<Saved>(page, `game/${game}`);
const options = async (page: Page, game: string): Promise<Record<string, unknown> | undefined> => (await read<{ games: Record<string, Record<string, unknown>> }>(page, 'settings')).games[game];
/** Settings written once, before the app starts; what the app writes later stays. */
const preset = async (page: Page, games: Record<string, object> = {}): Promise<void> => {
  await page.addInitScript(([k, v]) => void (localStorage.getItem(k!) ?? localStorage.setItem(k!, v!)), [
    PREFIX + 'settings',
    JSON.stringify({ v: 1, global: { animation: 'off', autoPlay: 'off', soundAsked: true }, games }),
  ]);
};
const levelOf = (game: string, s: Saved): DealLevel | null => GAMES[game]!.dealLevel!(s.seed, GAMES[game]!.normalizeOptions(s.opts));
const tag = (page: Page) => page.locator('[data-hud=variant]');
/** The level row of the sheet on top. */
const row = (page: Page) => page.locator('dialog').last().locator('[data-setting=level]');
const pick = (page: Page, level: DealLevel | null) => row(page).locator(`[data-value=${level}]`).click();
const closed = async (page: Page): Promise<void> => {
  await expect(page.locator('dialog')).toHaveCount(0);
  await settle(page);
};
const menu = async (page: Page): Promise<void> => {
  await page.locator('[data-action=menu]').click();
  await expect(page.locator('[data-dialog=menu]')).toBeVisible();
};
/** The first legal move: the game has begun. */
const begin = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const g = (window as unknown as { __solitaire: { app: { game: { session: { legalMoves(): unknown[] }; play(m: unknown): void } } } }).__solitaire.app.game;
    g.play(g.session.legalMoves()[0]);
  });
  await settle(page);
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
const winNow = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const g = (window as unknown as { __solitaire: { app: { game: { session: { state: { won: boolean } }; onWin(): void } } } }).__solitaire.app.game;
    g.session.state.won = true;
    g.onWin();
  });
  await expect(page.locator('[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
};

for (const id of IDS) {
  test(`${id}: chosen in the menu, dealt at once, remembered; the next games come from the list`, async ({ page }) => {
    await preset(page);
    await openGame(page, 1234, id);
    const game = GAMES[id]!;
    // nothing chosen: nothing stored, nothing said
    expect((await saved(page, id)).opts).not.toHaveProperty('level');
    await expect(tag(page)).not.toContainText(/Leicht|Mittel|Schwer/);
    await menu(page);
    await expect(row(page).locator('button')).toHaveText(['Zufällig', 'Leicht', 'Mittel', 'Schwer']);
    await expect(row(page).locator('[aria-pressed=true]')).toHaveText('Zufällig');
    await expect(row(page)).toHaveAccessibleName('Schwierigkeit');
    await expect(page.locator('[data-dialog=menu] .level .note')).toHaveText('Die Stufe ändert die Karten, nicht die Regeln. Leicht, Mittel und Schwer sind lösbar, Schwer gelingt nur selten.');
    // no move yet: the level counts at once, the menu says so
    await pick(page, 'hard');
    const first = await saved(page, id);
    expect(levelOf(id, first)).toBe('hard');
    await expect(page.locator('[data-dialog=menu] [data-deal]')).toHaveText(/^Spiel Nr\. [\d.]+ · Schwer$/);
    await expect(page.locator('[data-note=level-next]')).toBeEmpty();
    await page.locator('#menu-close').click();
    await closed(page);
    await expect(tag(page)).toHaveText(/ · Schwer$/);

    // the rules and the statistics are the same as ever
    const plain = game.normalizeOptions(undefined);
    expect(game.variantKey(game.normalizeOptions(first.opts))).toBe(game.variantKey(plain));

    // new games without a question, all of the level, none twice
    const seeds = [first.seed];
    for (let i = 0; i < 4; i++) {
      await page.locator('[data-action=new]').click();
      await closed(page);
      const s = await saved(page, id);
      expect(levelOf(id, s)).toBe('hard');
      seeds.push(s.seed);
    }
    expect(new Set(seeds).size).toBe(seeds.length);

    // remembered after a reload, and only for this game
    await page.reload();
    await ready(page);
    await settle(page);
    expect((await saved(page, id)).seed).toBe(seeds.at(-1));
    await expect(tag(page)).toHaveText(/ · Schwer$/);
    await menu(page);
    await expect(row(page).locator('[aria-pressed=true]')).toHaveText('Schwer');
    const other = IDS[(IDS.indexOf(id) + 1) % IDS.length]!;
    expect((await options(page, other)) ?? {}).not.toHaveProperty('level');

    // back to "Zufällig": the field is gone, as if it had never been there, and so is the hard deal
    await pick(page, null);
    expect((await options(page, id)) ?? {}).not.toHaveProperty('level');
    expect((await saved(page, id)).seed).not.toBe(seeds.at(-1));
    await page.locator('#menu-close').click();
    await closed(page);
    await expect(tag(page)).not.toContainText('Schwer');
    expect((await saved(page, id)).opts).not.toHaveProperty('level');
  });

  test(`${id}: a running game is never touched; "Neues Spiel?" offers the level of the next one`, async ({ page }) => {
    await preset(page);
    await openGame(page, 1234, id);
    await begin(page);
    const before = await saved(page, id);
    const board = (await state(page)).piles;
    const words = await tag(page).textContent();
    await menu(page);
    await pick(page, 'medium');
    await expect(page.locator('[data-note=level-next]')).toHaveText('Gilt ab dem nächsten Spiel. ');
    await page.locator('#menu-close').click();
    await closed(page);
    expect((await state(page)).piles).toEqual(board);
    expect(await saved(page, id)).toMatchObject({ seed: before.seed, opts: before.opts });
    await expect(tag(page)).toHaveText(words!);

    // the question before a new game shows the choice and lets it be changed there; staying changes nothing
    await page.locator('[data-action=new]').click();
    const ask = page.locator('[data-dialog=confirm-new]');
    await expect(row(page).locator('[aria-pressed=true]')).toHaveText('Mittel');
    // the button that goes on is the one the keyboard is on, not the level
    await expect(ask.locator('#confirm-yes')).toBeFocused();
    await pick(page, 'easy');
    await ask.locator('button', { hasText: 'Weiterspielen' }).click();
    await closed(page);
    expect((await state(page)).piles).toEqual(board);
    expect(await options(page, id)).toMatchObject({ level: 'medium' });
    await page.locator('[data-action=new]').click();
    await expect(row(page).locator('[aria-pressed=true]')).toHaveText('Mittel');
    await pick(page, 'easy');
    await page.locator('#confirm-yes').click();
    await closed(page);
    expect(levelOf(id, await saved(page, id))).toBe('easy');
    await expect(tag(page)).toHaveText(/ · Leicht$/);
  });
}

test('a player who never touches it: the same taps as ever, and no word about levels on the way', async ({ page }) => {
  await preset(page);
  await home(page);
  await expect(page.locator('.tile').filter({ hasText: /Schwierigkeit|Mittel/ })).toHaveCount(0);
  await page.locator('.tile[data-game=freecell] [data-action=play]').click();
  await expect(page.locator('[data-screen=game]')).toBeVisible();
  await closed(page);
  await expect(tag(page)).toHaveAttribute('title', /^Nr\. [\d.]+$/);
  await begin(page);
  // two taps from a running game to the next one
  await page.locator('[data-action=new]').click();
  await page.locator('#confirm-yes').click();
  await closed(page);
  await expect(tag(page)).toHaveAttribute('title', /^Nr\. [\d.]+$/);
  // one tap when it is won
  await begin(page);
  await winNow(page);
  await expect(page.locator('#win-new')).toBeFocused();
  await page.locator('#win-new').click();
  await closed(page);
  expect((await saved(page, 'freecell')).opts).not.toHaveProperty('level');
  expect(await read(page, 'recent/freecell')).toBeNull();
});

test('the start page: "Neues Spiel?" of a tile has the row, too, and says that rules stay', async ({ page }) => {
  await preset(page);
  await openGame(page, 1234, 'spider');
  await begin(page);
  await page.locator('[data-action=home]').click();
  await page.locator('.tile[data-game=spider] .new').click();
  await expect(page.locator('[data-dialog=confirm-new] .level .note')).toContainText('nicht die Regeln');
  // Back: nothing was chosen
  await pick(page, 'hard');
  await page.evaluate(() => history.back());
  await expect(page.locator('dialog')).toHaveCount(0);
  expect((await options(page, 'spider')) ?? {}).not.toHaveProperty('level');
  await page.locator('.tile[data-game=spider] .new').click();
  await pick(page, 'medium');
  await page.locator('#confirm-yes').click();
  await expect(page.locator('[data-screen=game]')).toBeVisible();
  await closed(page);
  expect(levelOf('spider', await saved(page, 'spider'))).toBe('medium');
  await expect(tag(page)).toHaveText(/ · Mittel$/);
});

test('settings: the row leads the rules of every game; a level includes "Nur lösbare Spiele"', async ({ page }) => {
  await preset(page, { klondike: { draw: 1, solvable: false } });
  await home(page);
  await page.locator('[data-action=settings]').click();
  const sheet = page.locator('[data-dialog=settings]');
  await expect(sheet.locator('[data-setting=level]')).toHaveCount(IDS.length);
  const solvable = sheet.locator('[data-setting="game.solvable"]').first();
  await expect(solvable.locator('[aria-pressed=true]')).toHaveText('Aus');
  await sheet.locator('[data-setting=level]').first().locator('[data-value=hard]').click();
  await expect(solvable.locator('[aria-pressed=true]')).toHaveText('An');
  for (const b of await solvable.locator('button').all()) await expect(b).toBeDisabled();
  await expect(sheet).toContainText('Bei Leicht, Mittel und Schwer immer an: Diese Spiele sind alle lösbar.');
  // the player's own choice is still stored and comes back
  await sheet.locator('[data-setting=level]').first().locator('[data-value=null]').click();
  await expect(solvable.locator('[aria-pressed=true]')).toHaveText('Aus');
  for (const b of await solvable.locator('button').all()) await expect(b).toBeEnabled();
  // Spider: the number of suits is a rule, no second scale of difficulty
  await expect(sheet.locator('[data-setting="game.suits"] button')).toHaveText(['1 Farbe', '2 Farben', '4 Farben']);
});

test('changed rules with a level on: deals of the same level for the new rules', async ({ page }) => {
  await preset(page, { klondike: { level: 'hard' }, spider: { level: 'easy' } });
  const rule = async (key: string, value: string): Promise<void> => {
    await menu(page);
    await page.locator('#menu-settings').click();
    await page.locator(`[data-setting="game.${key}"] [data-value="${value}"]`).click();
    await page.locator('#settings-close').click();
    await closed(page);
  };
  await page.goto('/?test=1#/play/klondike');
  await ready(page);
  await settle(page);
  expect(levelOf('klondike', await saved(page, 'klondike'))).toBe('hard');
  await rule('draw', '3');
  const k = await saved(page, 'klondike');
  expect(k.opts).toMatchObject({ draw: 3, level: 'hard' });
  expect(levelOf('klondike', k)).toBe('hard');
  await expect(tag(page)).toHaveText('3 Karten · Schwer');
  // running: the rules and the level wait together
  await begin(page);
  await rule('passes', '1');
  expect((await saved(page, 'klondike')).seed).toBe(k.seed);
  await page.locator('[data-action=new]').click();
  await page.locator('#confirm-yes').click();
  await closed(page);
  const n = await saved(page, 'klondike');
  expect(n.opts).toMatchObject({ draw: 3, passes: 1, level: 'hard' });
  expect(levelOf('klondike', n)).toBe('hard');
  await expect(tag(page)).toHaveAttribute('title', '3 Karten · 1 Durchgang · Schwer');

  await page.goto('/?test=1&x=1#/play/spider');
  await ready(page);
  await settle(page);
  await rule('suits', '4');
  const s = await saved(page, 'spider');
  expect(s.opts).toMatchObject({ suits: 4, level: 'easy' });
  expect(levelOf('spider', s)).toBe('easy');
});

test('a number chosen by hand claims no level it does not have, and stays', async ({ page }) => {
  await preset(page, { freecell: { level: 'hard' } });
  const o = freecell.normalizeOptions({ level: 'hard' });
  const at = (want: DealLevel | null): number => Array.from({ length: 200_000 }, (_, i) => i + 1).find((n) => freecell.dealLevel!(n, o) === want)!;
  const choose = async (n: number): Promise<void> => {
    await menu(page);
    await page.locator('#menu-choose-deal').click();
    await page.locator('dialog input').fill(String(n));
    await page.keyboard.press('Enter');
    await closed(page);
    expect((await saved(page, 'freecell')).seed).toBe(n);
  };
  const number = (n: number): string => `Nr. ${n.toLocaleString('de-DE')}`;
  await page.goto('/?test=1#/play/freecell');
  await ready(page);
  await settle(page);
  const [none, easy, hard] = [at(null), at('easy'), at('hard')];
  await choose(none);
  await expect(tag(page)).toHaveAttribute('title', number(none));
  // the deal that was asked for is on the table: the level is for the next one, and the menu says so
  await menu(page);
  await expect(page.locator('[data-dialog=menu] [data-deal]')).toHaveText(`Spiel ${number(none)}`);
  await expect(page.locator('[data-note=level-next]')).toHaveText('Gilt ab dem nächsten Spiel. ');
  await page.locator('#menu-close').click();
  await closed(page);
  // listed under another level: that one is named
  await choose(easy);
  await expect(tag(page)).toHaveAttribute('title', `${number(easy)} · Leicht`);
  await choose(hard);
  await expect(tag(page)).toHaveAttribute('title', `${number(hard)} · Schwer`);
  // "Neues Spiel" goes back to the level
  await page.locator('[data-action=new]').click();
  await closed(page);
  expect(levelOf('freecell', await saved(page, 'freecell'))).toBe('hard');
});

test('a Golf round: every hole comes from the level, a change counts from the next hole', async ({ page }) => {
  await preset(page, { golf: { round: true, level: 'hard' } });
  await page.goto('/?test=1#/play/golf');
  await ready(page);
  await settle(page);
  await expect(tag(page)).toHaveText('Loch 1/9 · Schwer');
  expect(levelOf('golf', await saved(page, 'golf'))).toBe('hard');
  // to the end of the hole
  const end = async (): Promise<void> => {
    await page.evaluate(async () => {
      const g = (window as unknown as { __solitaire: { app: { game: { finished: boolean; session: { state: { won: boolean }; legalMoves(): unknown[] }; play(m: unknown): void } } } }).__solitaire.app.game;
      for (let i = 0; i < 200 && !g.finished && !g.session.state.won; i++) {
        const m = g.session.legalMoves();
        if (!m.length) break;
        g.play(m.at(-1));
        await new Promise((r) => setTimeout(r));
      }
    });
    await expect(page.locator('[data-dialog=over], [data-dialog=win]')).toBeVisible({ timeout: 10_000 });
  };
  await end();
  await page.locator('#over-new, #win-new').click();
  await closed(page);
  await expect(tag(page)).toHaveText('Loch 2/9 · Schwer');
  expect(levelOf('golf', await saved(page, 'golf'))).toBe('hard');
  await end();
  await pick(page, 'easy');
  await page.locator('#over-new, #win-new').click();
  await closed(page);
  await expect(tag(page)).toHaveText('Loch 3/9 · Leicht');
  expect(levelOf('golf', await saved(page, 'golf'))).toBe('easy');
});

test('the sheets of a finished game: the row is below the buttons, and "Nächstes Spiel" follows it', async ({ page }) => {
  await preset(page);
  await openGame(page, 617, 'freecell');
  await begin(page);
  await winNow(page);
  const next = page.locator('#win-next');
  await expect(next).toHaveText('Nächstes Spiel (Nr. 618)');
  const y = async (sel: string): Promise<number> => (await page.locator(`[data-dialog=win] ${sel}`).last().boundingBox())!.y;
  expect(await y('[data-setting=level]')).toBeGreaterThan(await y('.row button'));
  await pick(page, 'hard');
  const o = freecell.normalizeOptions({ level: 'hard' });
  const n = freecell.dealPool!(o)!.after!(617);
  await expect(next).toHaveText(`Nächstes Spiel (Nr. ${n.toLocaleString('de-DE')})`);
  await expect(page.locator('[data-win=deal]')).toHaveText('Spiel Nr. 617 gelöst');
  await next.click();
  await closed(page);
  expect((await saved(page, 'freecell')).seed).toBe(n);
  await expect(tag(page)).toHaveText(/ · Schwer$/);
  // the sheet names the level that was won; Klondike, whose deals have no numbers there, too
  await begin(page);
  await winNow(page);
  await expect(page.locator('[data-win=deal]')).toHaveText(`Spiel Nr. ${n.toLocaleString('de-DE')} gelöst · Schwer`);
  await page.evaluate(() => (window as unknown as { __solitaire: { app: { ctx: { setLevel(id: string, l: string): void } } } }).__solitaire.app.ctx.setLevel('klondike', 'medium'));
  await page.goto('/?test=1&x=1#/play/klondike');
  await ready(page);
  await settle(page);
  await begin(page);
  await winNow(page);
  await expect(page.locator('[data-win=level]')).toHaveText('Schwierigkeit: Mittel');
});

test('after a deal above the whole list there is no "Nächstes Spiel" of a level', async ({ page }) => {
  await preset(page);
  await openGame(page, 900_001, 'freecell');
  await begin(page);
  await winNow(page);
  await expect(page.locator('#win-next')).toHaveText('Nächstes Spiel (Nr. 900.002)');
  await pick(page, 'hard');
  await expect(page.locator('#win-next')).toBeHidden();
  await pick(page, null);
  await expect(page.locator('#win-next')).toHaveText('Nächstes Spiel (Nr. 900.002)');
});

test('without the lists the menu promises no level for the next game', async ({ page }) => {
  await page.route(/\/assets\/play-[^/]*\.js$/, (r) => r.abort());
  await preset(page, { freecell: { level: 'hard' } });
  await openGame(page, 1234, 'freecell');
  await begin(page);
  await menu(page);
  await expect(row(page).locator('[aria-pressed=true]')).toHaveText('Schwer');
  await expect(page.locator('[data-note=level-next]')).toBeEmpty();
});

test.describe('fits', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'galaxy-portrait', 'sets its own sizes'));
  const text = (page: Page, pct: number) => page.addInitScript((p) => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = `${p}%`)), pct);
  // the longest tags there are, with a long time and many moves
  const LONGEST: [string, object, number?][] = [
    ['klondike', { draw: 3, passes: 1 }],
    ['klondike', { draw: 3, passes: 3 }],
    ['freecell', {}],
    ['spider', { suits: 4 }],
    ['yukon', { variant: 'russian' }],
    ['tripeaks', { wrap: false }],
    ['golf', { round: true, kings: 'stop' }],
    ['pyramid', { passes: 1 }],
  ];
  for (const [w, h, pct] of [[320, 640, 100], [360, 740, 100], [740, 360, 100], [360, 740, 130]] as const)
    test(`${w} × ${h}, text ${pct} %: the level is readable in the header of every game`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await text(page, pct);
      await preset(page, Object.fromEntries(LONGEST.map(([id, o]) => [id, { ...o, level: 'hard' }])));
      let x = 0;
      for (const [id, o] of LONGEST) {
        // a hash alone does not load the page again
        await page.goto(`/?test=1&x=${x++}#/play/${id}`);
        await ready(page);
        await settle(page);
        await page.evaluate(
          ([game, opts]) => {
            const { app } = (window as unknown as { __solitaire: { app: { ctx: { settings: { games: Record<string, object> } }; game: { newGame(): void; session: { state: { timeMs: number; moves: number } }; updateUi(): void } } } }).__solitaire;
            app.ctx.settings.games[game as string] = opts as object;
            app.game.newGame();
            Object.assign(app.game.session.state, { timeMs: 754_000, moves: 128 });
            app.game.updateUi();
          },
          [id, { ...o, level: 'hard' }] as const,
        );
        await settle(page);
        await page.waitForTimeout(50);
        const r = await tag(page).evaluate((e) => {
          const last = e.lastElementChild!.getBoundingClientRect();
          const box = e.getBoundingClientRect();
          return { text: e.lastElementChild!.textContent, over: last.right - box.right, right: innerWidth - box.right, page: document.documentElement.scrollWidth - innerWidth };
        });
        expect(r.text, id).toBe('Schwer');
        expect(r.over, `${id} ${JSON.stringify(o)}`).toBeLessThanOrEqual(0);
        expect(r.right, id).toBeGreaterThanOrEqual(0);
        expect(r.page, id).toBeLessThanOrEqual(0);
      }
    });

  for (const [w, h, pct] of [[320, 568, 100], [320, 640, 130], [360, 740, 100], [360, 740, 130], [360, 740, 160], [740, 360, 100], [740, 360, 130]] as const)
    test(`${w} × ${h}, text ${pct} %: the row fits in every sheet, and "Neues Spiel" needs no scrolling`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await text(page, pct);
      await preset(page);
      await openGame(page, 1234, 'klondike');
      const fits = async (name: string, go?: string): Promise<void> => {
        const sheet = page.locator(`[data-dialog=${name}]`);
        await expect(sheet).toBeVisible();
        // the words within their buttons, "Weiterspielen" beside "Neues Spiel" too
        const bad = await sheet.locator(`[data-setting=level] button${name === 'confirm-new' ? ', .row button' : ''}`).evaluateAll((els) =>
          els
            .filter((b) => {
              const words = document.createRange();
              words.selectNodeContents(b);
              const [t, e] = [words.getBoundingClientRect(), b.getBoundingClientRect()];
              return t.left < e.left || t.right > e.right || e.height < 47.5 || e.width < 47.5;
            })
            .map((b) => b.textContent),
        );
        expect(bad, name).toEqual([]);
        // (other rows of the settings are wider than a small sheet with large text, as they always were)
        const over = await sheet.locator('.level').evaluateAll((els) => Math.max(...els.map((e) => Math.max(e.getBoundingClientRect().right - e.closest('.panel')!.getBoundingClientRect().right, e.scrollWidth - e.clientWidth))));
        expect(over, name).toBeLessThanOrEqual(0);
        if (!go) return;
        const b = (await page.locator(go).boundingBox())!;
        expect(b.y + b.height, go).toBeLessThanOrEqual(h);
      };
      await menu(page);
      await fits('menu', '#menu-new');
      await page.locator('#menu-settings').click();
      await fits('settings');
      await page.locator('#settings-close').click();
      await closed(page);
      await begin(page);
      await page.locator('[data-action=new]').click();
      await fits('confirm-new', '#confirm-yes');
      await page.locator('[data-dialog=confirm-new] button', { hasText: 'Weiterspielen' }).click();
      await closed(page);
      await winNow(page);
      await fits('win', '#win-new');
    });

  for (const [w, pct] of [[320, 100], [320, 115], [320, 130], [360, 130], [360, 160], [360, 200]] as const)
    test(`start page ${w} px, text ${pct} %: the title is never under the buttons`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 740 });
      await text(page, pct);
      await preset(page);
      await home(page);
      // the real build has no TEST badge
      await page.locator('h1 .badge').evaluateAll((els) => els.forEach((e) => e.remove()));
      const r = await page.evaluate(() => {
        const words = document.createRange();
        const h1 = document.querySelector('.launcher h1')!;
        words.selectNodeContents(h1);
        const box = h1.getBoundingClientRect();
        // the letters' width, the lines' height (the font's own box is taller than a line)
        const t = { left: words.getBoundingClientRect().left, right: words.getBoundingClientRect().right, top: box.top, bottom: box.bottom };
        const hit = ['stats', 'settings'].map((a) => document.querySelector(`.launcher [data-action=${a}]`)!.getBoundingClientRect()).filter((b) => b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top);
        return { hit: hit.length, page: document.documentElement.scrollWidth - innerWidth };
      });
      expect(r).toEqual({ hit: 0, page: 0 });
    });
});

test.describe('installed', () => {
  test.use({ serviceWorkers: 'allow' });
  test('offline: every game deals its levels without having been opened before', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough for the service worker');
    await preset(page, Object.fromEntries(IDS.map((id) => [id, { level: 'medium' }])));
    await home(page);
    await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state);
    await context.setOffline(true);
    let x = 0;
    for (const id of IDS) {
      await page.goto(`/?test=1&x=${x++}#/play/${id}`);
      await ready(page);
      await expect(tag(page), id).toHaveText(/ · Mittel$/);
      expect(levelOf(id, await saved(page, id)), id).toBe('medium');
    }
  });
});
