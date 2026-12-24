/** Yukon in the app (docs/analyse/yukon-erfolge.md §18.3). The rules, hints and searches: tests/unit/yukon-*.test.ts. */
import { expect, test, type Page } from '@playwright/test';
import type { Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, serializeState, type SerializedState } from '../../src/engine/state';
import { deal } from '../../src/games/yukon/deal';
import { TABLEAU } from '../../src/games/yukon/rules';
import { c } from '../unit/helpers';
import { appHint, classic, fnd, game, russian, yb } from '../unit/yukon-helpers';
import { PREFIX, cardPoint, isUp, load, openGame, pile, presetSettings, settle, state, tapCard, touchDrag } from './helpers';

type Pt = { x: number; y: number };
type Slot = { slot: Pt; cards: Pt[] };
type Hook = { __solitaire: { audit(): string[]; ready(): Promise<void>; layout(): { cw: number; ch: number; orientation: string; piles: Record<string, Slot> } } };
const audit = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as Hook).__solitaire.audit());
const layout = (page: Page) => page.evaluate(() => (window as unknown as Hook).__solitaire.layout());
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const toastText = (page: Page) => page.locator('[data-toast=msg]');
const sheet = (page: Page) => page.locator('[data-dialog=stuck]');
const hinted = (page: Page) => page.locator('.board .card.hint[data-card]').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.card)));

/** A Yukon board from readable cards ('#' = face down); every other card lies face down, round robin, under the `fill` columns. */
function yPos(spec: Record<string, string[]>, fill: string[]): SerializedState {
  const s = yb(spec);
  const used = new Set(Object.values(s.piles).flat());
  const under: Record<string, number[]> = {};
  let i = 0;
  for (let card = 0; card < 52; card++) if (!used.has(card)) (under[fill[i++ % fill.length] as string] ??= []).push(card);
  for (const [t, cards] of Object.entries(under)) (s.piles[t] as number[]).unshift(...cards);
  return { ...serializeState(s), started: true, moves: 3, timeMs: 30_000 };
}

/** t3: sixteen open cards in no order. ♦7, the fourth from the top, fits ♠8 (Russisch: not); t6 is empty. */
const GROUP = ['7d', '4s', 'Jh', '2s', '10c', '5h', 'Qc', '6s', '9h', '3d', 'Jc', '4c', '2d'];
const TALL = yPos({ t0: ['8s'], t1: ['5c'], t2: ['Kh'], t3: ['Ks', '3h', '8c', ...GROUP], t4: ['9c'], t5: ['Qd'], t6: [] }, ['t1', 't2', 't4', 't5']);

/** One red 6 for two black 5s (each on a face-down card), and ♥9 that can go to and fro between two black tens: either 5 is a dead end for the other. */
const FORK = yPos(
  { t0: ['#2c', '5s'], t1: ['#2d', '5c'], t2: ['#9c', '6h'], t3: ['#9s', 'Kd'], t4: ['Ks'], t5: ['Kc', '10s', '9h'], t6: ['Kh', '10c'] },
  ['t3', 't4', 't5', 't6'],
);

/** Every card open, the kings below the queens: only "Automatisch ablegen" is left to do. */
const NEAR_WON: SerializedState = {
  ...serializeState(yb({ ...fnd({ s: 11, h: 11, d: 11, c: 11 }), t0: ['Ks', 'Qh'], t1: ['Kh', 'Qs'], t2: ['Kc', 'Qd'], t3: ['Kd', 'Qc'] })),
  started: true,
  moves: 88,
  timeMs: 240_000,
};

async function slotMid(page: Page, id: string): Promise<Pt> {
  const b = await page.locator(`.slot[data-pile="${id}"]`).boundingBox();
  if (!b) throw new Error(`no slot ${id}`);
  return { x: b.x + b.width / 2, y: b.y + b.height * 0.45 };
}

async function setVariant(page: Page, variant: string): Promise<void> {
  await page.addInitScript(
    ([key, v]) => {
      const s = JSON.parse(localStorage.getItem(key as string) ?? '{"v":1,"global":{},"games":{}}');
      s.games = { ...s.games, yukon: { variant: v } };
      localStorage.setItem(key as string, JSON.stringify(s));
    },
    [PREFIX + 'settings', variant] as const,
  );
}

test.describe('Yukon', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('launcher tile → play: fourth Klassiker; deal 1 is the known layout, no stock, HUD "Nr. 1"', async ({ page }) => {
    await page.goto('/?test=1#/');
    await expect(page.locator('.tile')).toHaveCount(7);
    const classics = page.locator('.tiles').first().locator('.tile h3');
    await expect(classics).toHaveText(['Klondike', 'FreeCell', 'Spider', 'Yukon']);
    const tile = page.locator('.tile[data-game=yukon]');
    await expect(tile).toContainText('Wie Klondike ohne Stapel: Jede offene Karte nimmt mit, was auf ihr liegt.');
    await tile.locator('[data-action=play]').click();
    await expect(page.locator('[data-screen=game] [data-game=yukon]')).toBeVisible();
    await settle(page);
    await openGame(page, 1, 'yukon');
    const s = await state(page);
    const golden = deal(1, classic);
    for (const t of TABLEAU) expect(pile(s, t)).toEqual(golden.piles[t]);
    // column 1 one open card; columns 2 to 7: 1 to 6 face-down cards, then five open ones
    expect(TABLEAU.map((t) => pile(s, t).filter((x) => !isUp(s, x)).length)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(TABLEAU.map((t) => pile(s, t).filter((x) => isUp(s, x)).length)).toEqual([1, 5, 5, 5, 5, 5, 5]);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 1');
    await expect(page.locator('.slot[data-kind=foundation]')).toHaveCount(4);
    await expect(page.locator('.slot[data-kind=stock], .slot[data-kind=waste], .slot[data-kind=cell]')).toHaveCount(0);
    // every card inside the board
    const vp = page.viewportSize()!;
    for (const t of TABLEAU) {
      const b = (await page.locator(`[data-card="${pile(s, t).at(-1)}"]`).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(4);
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width - 4);
      expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
    }
    expect(await audit(page)).toEqual([]);
  });

  test('touch drag on the index of the 4th of sixteen cards lifts it and the twelve above it; undo brings all back', async ({ page }) => {
    await openGame(page, 1, 'yukon');
    await load(page, TALL);
    const from = await cardPoint(page, c('7d'), 0.06);
    const to = await cardPoint(page, c('8s'), 0.6);
    const at0 = (await page.locator(`[data-card="${c('3h')}"]`).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12) });
      await page.waitForTimeout(16);
    }
    const lifted = await page.locator('.card.dragging').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.card)));
    expect(lifted.sort((a, b) => a - b)).toEqual(GROUP.map(c).sort((a, b) => a - b));
    // the card above the pressed one stays where it was
    expect((await page.locator(`[data-card="${c('3h')}"]`).boundingBox())!.y).toBeCloseTo(at0.y, 0);
    await page.waitForTimeout(120);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await settle(page);
    let s = await state(page);
    expect(pile(s, 't0')).toEqual(['8s', ...GROUP].map(c));
    expect(pile(s, 't3')).toEqual(['Ks', '3h', '8c'].map(c));
    expect(s.moves).toBe(TALL.moves + 1);
    await page.locator('[data-action=undo]').click();
    await settle(page);
    s = await state(page);
    expect(s.piles).toEqual(TALL.piles);
    expect(s.moves).toBe(TALL.moves);
    expect(await audit(page)).toEqual([]);
  });

  test('tap: a card in the middle of a column moves with everything on it', async ({ page }) => {
    await openGame(page, 1, 'yukon');
    await load(page, TALL);
    await tapCard(page, c('7d'), 0.06);
    expect(pile(await state(page), 't0')).toEqual(['8s', ...GROUP].map(c));
    // ♥K goes to the empty column, and the card below it turns over
    const under = pile(await state(page), 't2').at(-2) as number;
    await tapCard(page, c('Kh'), 0.4);
    const s = await state(page);
    expect(pile(s, 't6')).toEqual([c('Kh')]);
    expect(isUp(s, under)).toBe(true);
    expect(await audit(page)).toEqual([]);
  });

  test('"Antippen: auswählen": the group is marked, the tap on its target moves it', async ({ page }) => {
    await page.addInitScript((key) => {
      const s = JSON.parse(localStorage.getItem(key) ?? '{"v":1,"global":{},"games":{}}');
      s.global.tapToMove = false;
      localStorage.setItem(key, JSON.stringify(s));
    }, PREFIX + 'settings');
    await openGame(page, 1, 'yukon');
    await load(page, TALL);
    await tapCard(page, c('7d'), 0.06);
    await expect(page.locator('.card.selected')).toHaveCount(GROUP.length);
    expect((await state(page)).moves).toBe(TALL.moves);
    await tapCard(page, c('8s'), 0.5);
    expect(pile(await state(page), 't0')).toEqual(['8s', ...GROUP].map(c));
    await expect(page.locator('.card.selected')).toHaveCount(0);
  });

  test('an Ace with cards on it: dropped on an Ablage or tapped, the message says what is missing', async ({ page }) => {
    await openGame(page, 1, 'yukon');
    const board = yPos({ t0: ['8s'], t1: ['5c'], t2: ['Kh'], t3: ['Ks', 'Ah', '8c', '4s'], t4: ['9c'], t5: ['Qd'], t6: [] }, ['t1', 't2', 't4', 't5']);
    await load(page, board);
    const text = 'Auf die Ablage geht nur die unterste Karte einer Spalte.';
    await touchDrag(page, await cardPoint(page, c('Ah'), 0.06), await slotMid(page, 'f1'));
    await expect(toastText(page)).toHaveText(text);
    await settle(page);
    await page.evaluate(() => document.querySelector('[data-toast=msg]')?.remove());
    await tapCard(page, c('Ah'), 0.06);
    await expect(toastText(page)).toHaveText(text);
    expect((await state(page)).piles).toEqual(board.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('a tap one card beside the hinted one, on a card with no move of its own, plays the hint', async ({ page }) => {
    // the first deals whose first hint is a card with an open one on either side, neither with a move
    const found: { n: number; m: Move & { t: 'move' }; at: number[] }[] = [];
    for (let n = 1; found.length < 2; n++) {
      const s = deal(n, classic);
      const m = appHint(GameSession.deal(game, n, classic));
      if (m?.t !== 'move') continue;
      const p = s.piles[m.from] as number[];
      const at = [m.index - 1, m.index + 1];
      if (at.every((i) => p[i] !== undefined && s.faceUp[p[i] as number] === 1 && !game.tapAction?.(s, m.from, i, classic))) found.push({ n, m, at });
    }
    for (const { n, m, at } of found) {
      for (const i of at) {
        await openGame(page, n, 'yukon');
        const from = pile(await state(page), m.from);
        await tapCard(page, from[i] as number, 0.06);
        expect((await state(page)).moves, `deal ${n}, ${i} without a hint`).toBe(0);
        await page.locator('[data-action=hint]').click();
        await expect(page.locator(`.board .card.hint[data-card="${from[m.index]}"]`)).toHaveCount(1);
        await tapCard(page, from[i] as number, 0.06);
        const s = await state(page);
        expect(s.moves, `deal ${n}, ${i}`).toBe(1);
        expect(pile(s, m.to).slice(-(from.length - m.index))).toEqual(from.slice(m.index));
      }
    }
    expect(await audit(page)).toEqual([]);
  });

  test('refusals say why: only a King on an empty column; "Russisch" wants the same suit', async ({ page }) => {
    await openGame(page, 1, 'yukon');
    await load(page, TALL);
    await touchDrag(page, await cardPoint(page, c('5c'), 0.4), await slotMid(page, 't6'));
    await expect(toastText(page)).toHaveText('Auf eine leere Spalte passt nur ein König.');
    expect((await state(page)).piles).toEqual(TALL.piles);
    await page.evaluate(() => document.querySelector('[data-toast=msg]')?.remove());
    // the same drag that is legal in Yukon is refused in "Russisch"
    await load(page, TALL, { variant: 'russian' });
    await expect(page.locator('[data-hud=variant]')).toContainText('Russisch');
    await touchDrag(page, await cardPoint(page, c('7d'), 0.06), await cardPoint(page, c('8s'), 0.6));
    await expect(toastText(page)).toHaveText('Bei Russisch passt nur dieselbe Farbe, zum Beispiel Herz 7 auf Herz 8.');
    expect((await state(page)).piles).toEqual(TALL.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('hint: outlines on a legal move, never on a face-down card; nothing is played', async ({ page }) => {
    for (const n of [1, 7, 23]) {
      await openGame(page, n, 'yukon');
      const s = await state(page);
      await page.locator('[data-action=hint]').click();
      await expect(page.locator('.board .card.hint').first()).toBeAttached({ timeout: 5000 });
      const ids = await hinted(page);
      for (const id of ids) expect(isUp(s, id), `deal ${n}, card ${id}`).toBe(true);
      expect((await state(page)).moves).toBe(0);
      await settle(page);
      expect(await audit(page)).toEqual([]);
    }
  });

  test('dead end: "Zurück, bis es weitergeht" shows the other way, and the hint keeps to it after a move of your own', async ({ page }) => {
    await openGame(page, 1, 'yukon');
    await load(page, FORK);
    await tapCard(page, c('5s'), 0.4);
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page)).toContainText('noch ein anderer Weg offen war');
    await page.waitForTimeout(400);
    await page.locator('#stuck-back').click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(toastText(page)).toHaveText('Einen Zug zurückgenommen. „Tipp“ zeigt dir den anderen Weg.');
    await expect(page.locator(`.board .card.hint[data-card="${c('5c')}"]`)).toHaveCount(1);
    await settle(page);
    expect((await state(page)).piles).toEqual(FORK.piles);
    // A move of the player's own: the plan is gone. The solver alone would name ♠5 (the first of two
    // equal ways, the one just taken back), the goal of the way back says ♣5.
    await page.waitForTimeout(450);
    await tapCard(page, c('9h'), 0.4);
    expect(pile(await state(page), 't6').at(-1)).toBe(c('9h'));
    await page.locator('[data-action=hint]').click();
    await expect(page.locator(`.board .card.hint[data-card="${c('5c')}"]`)).toHaveCount(1);
    expect(await hinted(page)).not.toContain(c('5s'));
    await settle(page);
    // that way ends too, and there is no third one: the sheet does not offer any
    await tapCard(page, c('5c'), 0.4);
    await expect(sheet(page)).toContainText('Auch in den früheren Stellungen war kein anderer Weg zu finden.');
    await expect(page.locator('#stuck-back')).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });

  test('dead end in "Russisch" with no way back: the sheet says so at once; not looked through in time, it only says "vielleicht"', async ({ page }) => {
    // deal 9, following the hints, ends after a few moves
    const ses = GameSession.deal(game, 9, russian);
    const moves: Move[] = [];
    for (let m = appHint(ses); m && !ses.isStuck(); m = appHint(ses)) {
      moves.push(m);
      ses.play(m, 'off');
    }
    expect(ses.isStuck()).toBe(true);
    await setVariant(page, 'russian');
    type G = { __solitaire: { app: { game: { backLookMs: number; play(m: unknown): boolean } } } };
    const playAll = async (): Promise<void> => {
      for (const m of moves) {
        await page.evaluate((x) => (window as unknown as G).__solitaire.app.game.play(x), m);
        await settle(page);
      }
    };
    await openGame(page, 9, 'yukon');
    await playAll();
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page)).toContainText('Es gibt keinen Zug mehr, der dich weiterbringt. Auch in den früheren Stellungen war kein anderer Weg zu finden.');
    await expect(page.locator('#stuck-back')).toHaveCount(0);
    await expect(sheet(page).locator('button')).toHaveText(['Zug zurücknehmen', 'Weiter ansehen', 'Partie neu starten', 'Neues Spiel']);
    await sheet(page).getByRole('button', { name: 'Zug zurücknehmen' }).click();
    await settle(page);
    expect((await state(page)).moves).toBe(moves.length - 1);

    // no time to look before the sheet opens: the button is there, and goes on with the search
    await openGame(page, 9, 'yukon');
    await page.evaluate(() => void ((window as unknown as G).__solitaire.app.game.backLookMs = 0));
    await playAll();
    await expect(sheet(page)).toContainText('Vielleicht war in einer früheren Stellung noch ein anderer Weg offen.');
    await page.waitForTimeout(400);
    await page.locator('#stuck-back').click();
    await expect(sheet(page)).toContainText('Auch in den früheren Stellungen war kein neuer Weg mehr zu finden.');
    await expect(page.locator('#stuck-back')).toHaveCount(0);
    expect((await state(page)).moves).toBe(moves.length);
    expect(await audit(page)).toEqual([]);
  });

  test('no hint and no proof of a dead end: the message offers "Zug zurücknehmen"', async ({ page }) => {
    // deal 100, following the hints, ends on such a board (about 3 % of the deals do)
    const ses = GameSession.deal(game, 100, classic);
    let before = cloneState(ses.state);
    let last: Move | null = null;
    for (let m = appHint(ses); m; m = appHint(ses)) {
      before = cloneState(ses.state);
      last = m;
      ses.play(m, 'off');
    }
    expect(ses.isStuck(true)).toBe(false);
    await openGame(page, 1, 'yukon');
    await load(page, { ...serializeState(before), started: true });
    await page.evaluate((m) => (window as unknown as { __solitaire: { app: { game: { play(m: unknown): boolean } } } }).__solitaire.app.game.play(m), last);
    await settle(page);
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toContainText('Kein Tipp gefunden – probier es selbst weiter.', { timeout: 10_000 });
    await expect(sheet(page)).toHaveCount(0);
    await toastText(page).getByRole('button', { name: 'Zug zurücknehmen' }).click();
    await settle(page);
    expect((await state(page)).piles).toEqual(serializeState(before).piles);
    await expect(toastText(page)).toHaveCount(0);
  });

  test('every card open: "Automatisch ablegen" wins; win sheet, statistics and the next number', async ({ page }) => {
    await openGame(page, 41, 'yukon');
    await load(page, NEAR_WON);
    const auto = page.locator('[data-action=autocomplete]');
    await expect(auto).toBeVisible();
    await auto.click();
    const win = page.locator('dialog[data-dialog=win]');
    await expect(win).toBeVisible({ timeout: 10_000 });
    const s = await state(page);
    expect(s.won).toBe(true);
    for (let i = 0; i < 4; i++) expect(pile(s, `f${i}`)).toHaveLength(13);
    await expect(win.locator('[data-win=deal]')).toHaveText('Spiel Nr. 41 gelöst');
    await expect(win.locator('[data-win=first]')).toHaveText('Dein erster Sieg in Yukon!');
    const stats = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'stats');
    expect(stats.games.yukon.classic.won).toBe(1);
    await win.locator('#win-next').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 42');
    expect(pile(await state(page), 't6')).toEqual(deal(42, classic).piles.t6);
    expect(await audit(page)).toEqual([]);
  });

  test('reload resumes with undo; "Weiterspielen" shows the board, and a column of thirty cards fits the picture', async ({ page }) => {
    await openGame(page, 1, 'yukon');
    await load(page, TALL);
    await tapCard(page, c('7d'), 0.06);
    const before = await state(page);
    await page.waitForTimeout(400); // throttled autosave
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
    await settle(page);
    expect((await state(page)).piles).toEqual(before.piles);
    await expect(page.locator('[data-action=undo]')).toBeEnabled();

    // one column of thirty open cards
    const all = Array.from({ length: 52 }, (_, i) => ['s', 'h', 'd', 'c'].map((u) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r) => r + u)).flat()[(i * 23) % 52] as string);
    const long = yPos({ t0: [all[30]!], t1: all.slice(0, 30), t2: [all[31]!], t3: [all[32]!], t4: [all[33]!], t5: [all[34]!], t6: [all[35]!] }, ['t2', 't3', 't4', 't5', 't6']);
    await load(page, long);
    await page.evaluate(() => {
      type G = { __solitaire: { app: { game: { session: { legalMoves(): unknown[] }; play(m: unknown): boolean } } } };
      const g = (window as unknown as G).__solitaire.app.game;
      g.play(g.session.legalMoves()[0]);
    });
    await settle(page);
    const cards = (await state(page)).piles;
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-home').click();
    const hero = page.locator('[data-action=resume]');
    await expect(hero).toHaveAttribute('data-game', 'yukon');
    await expect(hero.locator('.hero-name')).toHaveText('Yukon');
    await expect(hero.locator('.prog-text')).toHaveText(/^\d+ von 52 Karten abgelegt$/);
    const over = await hero.locator('.hero-pv svg').evaluate((svg) => {
      const b = svg.getBoundingClientRect();
      return [...svg.querySelectorAll('rect.mc')].filter((r) => r.getBoundingClientRect().bottom > b.bottom + 0.5 || r.getBoundingClientRect().right > b.right + 0.5).length;
    });
    expect(over).toBe(0);
    await expect(page.locator('.tile[data-game=yukon] [data-action=play]')).toHaveCount(0);
    await hero.click();
    await expect(page.locator('[data-screen=game] [data-game=yukon]')).toBeVisible();
    await settle(page);
    expect((await state(page)).piles).toEqual(cards);
  });

  test('"Spiel wählen" deals a number; settings: "Russisch" re-deals the same number, HUD and statistics name it', async ({ page }) => {
    const v = (played: number, won: number) => ({ played, won, streak: 0, bestStreak: 1, bestTimeMs: won ? 300_000 : null, fewestMoves: won ? 90 : null, bestScore: null, totalWinTimeMs: 300_000 * won, timedWins: won, lastPlayedAt: 1 });
    await page.addInitScript(([key, st]) => localStorage.setItem(key as string, JSON.stringify(st)), [PREFIX + 'stats', { v: 1, games: { yukon: { classic: v(4, 3), russian: v(2, 1) } } }] as const);
    await openGame(page, 1, 'yukon');
    await page.locator('[data-action=menu]').click();
    await expect(page.locator('dialog[data-dialog=menu]')).toContainText('Spiel Nr. 1');
    await page.locator('#menu-choose-deal').click();
    await page.locator('#choose-deal-input').fill('4.711');
    await page.locator('#choose-deal-play').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 4.711');
    const golden = deal(4711, classic);
    for (const t of TABLEAU) expect(pile(await state(page), t)).toEqual(golden.piles[t]);

    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    const dlg = page.locator('dialog[data-dialog=settings]');
    await expect(dlg).toContainText('Yukon: Spielregeln');
    await dlg.locator('[data-setting="game.variant"] [data-value=russian]').click();
    await page.locator('#settings-close').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 4.711 · Russisch');
    expect(pile(await state(page), 't6')).toEqual(deal(4711, russian).piles.t6);

    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-stats').click();
    const stats = page.locator('dialog[data-dialog=stats]');
    await expect(stats).toContainText('Statistik · Yukon');
    await expect(stats.locator('[data-setting=variant] button')).toHaveText(['Gesamt', 'Klassisch', 'Russisch']);
    await expect(stats.locator('[data-setting=variant] [aria-pressed=true]')).toHaveText('Russisch');
    await expect(stats.locator('[data-variant=russian] [data-stat=won] b')).toHaveText('1');
    expect(await audit(page)).toEqual([]);
  });

  test('Russisch from the settings: the deal is the same, a hint is a same-suit move', async ({ page }) => {
    await setVariant(page, 'russian');
    await openGame(page, 5, 'yukon');
    const s = await state(page);
    expect(pile(s, 't6')).toEqual(deal(5, classic).piles.t6);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.board .card.hint').first()).toBeAttached({ timeout: 5000 });
    for (const id of await hinted(page)) expect(isUp(s, id)).toBe(true);
  });

  test('audit stays empty after interruptions: taps during flights, undo and redo spam, rotation', async ({ page }) => {
    await openGame(page, 1, 'yukon');
    await load(page, TALL);
    for (const [x, fy] of [['7d', 0.06], ['Kh', 0.4]] as const) {
      const p = await cardPoint(page, c(x), fy);
      await page.touchscreen.tap(p.x, p.y);
    }
    await settle(page);
    expect((await state(page)).moves).toBe(TALL.moves + 2);
    expect(await audit(page)).toEqual([]);
    for (let i = 0; i < 2; i++) await page.locator('[data-action=undo]').click({ delay: 0 });
    await settle(page);
    expect((await state(page)).piles).toEqual(TALL.piles);
    for (let i = 0; i < 2; i++) await page.locator('[data-action=redo]').click({ delay: 0 });
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await frames(page);
    await settle(page);
    expect(await audit(page)).toEqual([]);
    await page.setViewportSize(vp);
    await frames(page);
    await settle(page);
    expect(await audit(page)).toEqual([]);
    expect((await state(page)).moves).toBe(TALL.moves + 2);
  });

  test('landscape: when a long column makes the cards smaller, no card jumps; they glide to the new size, and a step back returns to the old one', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 360 });
    await openGame(page, 1, 'yukon');
    const G2 = ['7d', '4s', 'Jh', '2s', '10c', '5h', 'Qc', '6s', '9h'];
    await load(page, yPos({ t0: ['Ks', '3h', '8c', 'Jc', '4c', '2d', '6c', '8s'], t1: ['5c'], t2: ['Kh'], t3: ['Kc', ...G2], t4: ['9c'], t5: ['Qd'], t6: ['Kd'] }, ['t1', 't2', 't4', 't5', 't6']));
    const full = (await layout(page)).cw;
    expect(full).toBeGreaterThan(55);
    type G = { __solitaire: { app: { game: { play(m: unknown): boolean; undo(): void } } } };
    /** Runs the move and compares every card's place and size on the screen right before and right after it. */
    const jump = (back: boolean): Promise<number> =>
      page.evaluate((undo) => {
        const g = (window as unknown as G).__solitaire.app.game;
        const all = [...document.querySelectorAll('.board .card')];
        const look = (): number[][] => all.map((e) => ((r) => [r.x, r.y, r.width, r.height])(e.getBoundingClientRect()));
        const a = look();
        if (undo) g.undo();
        else g.play({ t: 'move', from: 't3', index: 1, to: 't0' });
        const b = look();
        return Math.max(...a.flatMap((r, i) => r.map((v, j) => Math.abs(v - (b[i] as number[])[j]!))));
      }, back);
    expect(await jump(false)).toBeLessThan(1.5);
    // only the moved group is lifted over the others
    expect(await page.locator('.board .card.flying').count()).toBe(G2.length);
    await settle(page);
    const small = (await layout(page)).cw;
    expect(small / full).toBeCloseTo(0.72, 1);
    expect(await audit(page)).toEqual([]);
    expect(await jump(true)).toBeLessThan(1.5);
    await settle(page);
    expect((await layout(page)).cw).toBeCloseTo(full, 1);
    expect(await audit(page)).toEqual([]);
  });

  test('landscape puts the foundations in a block of two by two right of the columns; left-hand mode mirrors it', async ({ page }) => {
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width: Math.max(vp.width, vp.height), height: Math.min(vp.width, vp.height) });
    await openGame(page, 1, 'yukon');
    const L = await layout(page);
    expect(L.orientation).toBe('landscape');
    const x = (id: string) => L.piles[id]!.slot.x;
    const y = (id: string) => L.piles[id]!.slot.y;
    expect(x('f0')).toBeGreaterThan(x('t6') + L.cw);
    expect(x('f1')).toBeGreaterThan(x('f0'));
    expect(y('f0')).toBe(y('f1'));
    expect(y('f2')).toBeGreaterThan(y('f0') + L.ch);
    expect(x('f2')).toBe(x('f0'));
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    await page.locator('[data-setting=leftHanded] [data-value=true]').click();
    await page.locator('#settings-close').click();
    await frames(page);
    await settle(page);
    const M = await layout(page);
    expect(M.piles.f0!.slot.x + M.cw).toBeLessThan(Math.min(...TABLEAU.map((t) => M.piles[t]!.slot.x)));
    expect(await audit(page)).toEqual([]);
  });

  test('320 px: the tag "Nr. 1.000.000 · Russisch" fits; with 130 % text nothing runs out of the screen', async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
    await setVariant(page, 'russian');
    await page.setViewportSize({ width: 320, height: 640 });
    await openGame(page, 1_000_000, 'yukon');
    const tag = page.locator('[data-hud=variant]');
    await expect(tag).toHaveText('Nr. 1.000.000 · Russisch');
    expect(await tag.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await page.evaluate(() => (document.documentElement.style.fontSize = '130%'));
    await frames(page);
    await settle(page);
    const r = await page.evaluate(() => {
      // (the tag cuts its own text with "…" at this size, like FreeCell's: its box counts)
      const over = [...document.querySelectorAll<HTMLElement>('[data-screen=game] *:not([data-hud=variant] *)')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className || e.tagName);
      return { doc: document.documentElement.scrollWidth, w: innerWidth, over };
    });
    expect(r.doc).toBeLessThanOrEqual(r.w);
    expect(r.over).toEqual([]);
    expect((await layout(page)).cw).toBeGreaterThanOrEqual(36);
  });
});

test.describe('Yukon: hints offline and fast', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough');
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('a hint on deal 1 shows in < 300 ms at 4× CPU throttling', async ({ page }) => {
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      await page.goto(`/?test=1&run=${i}#/play/yukon?deal=1`);
      await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
      await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
      await settle(page);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      times.push(
        await page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const t0 = performance.now();
              const mo = new MutationObserver(() => {
                if (!document.querySelector('.card.hint')) return;
                mo.disconnect();
                resolve(performance.now() - t0);
              });
              mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
              document.querySelector<HTMLElement>('[data-action=hint]')?.click();
            }),
        ),
      );
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await cdp.detach();
    }
    // the best of three: other test workers share the CPU, which only ever adds time
    expect(Math.min(...times), `runs: ${times.map((x) => x.toFixed(0)).join(', ')}`).toBeLessThan(300);
  });

  test.describe('offline', () => {
    test.use({ serviceWorkers: 'allow' });
    test('Yukon and its hint work offline once the service worker is installed', async ({ page, context }) => {
      await page.goto('/?test=1#/');
      await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state);
      await context.setOffline(true);
      await page.reload();
      await page.locator('.tile[data-game=yukon] [data-action=play]').click();
      await expect(page.locator('[data-screen=game] [data-game=yukon]')).toBeVisible();
      await settle(page);
      const s = await state(page);
      expect(TABLEAU.reduce((n, t) => n + pile(s, t).length, 0)).toBe(52);
      await page.locator('[data-action=hint]').click();
      await expect(page.locator('.card.hint').or(sheet(page)).first()).toBeAttached({ timeout: 5000 });
      await context.setOffline(false);
    });
  });
});
