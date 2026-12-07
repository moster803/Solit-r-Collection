/** Phase 4: FreeCell in the app (docs/analyse/freecell.md §18 "Integration"). */
import { expect, test, type Page } from '@playwright/test';
import { applyMove } from '../../src/engine/moves';
import { serializeState, type SerializedState } from '../../src/engine/state';
import { freecell } from '../../src/games/freecell';
import { deal as fcDeal, msDeal } from '../../src/games/freecell/deal';
import { TABLEAU } from '../../src/games/freecell/rules';
import { c } from '../unit/helpers';
import { fc, type FcBoardOpts } from '../unit/freecell-helpers';
import { PREFIX, cardPoint, load, openGame, pile, presetSettings, settle, state, tapCard, touchDrag } from './helpers';

type Hook = { __solitaire: { audit(): string[]; idle(): boolean; ready(): Promise<void> } };
const audit = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as Hook).__solitaire.audit());
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/**
 * A FreeCell position from readable cards. Every card not mentioned goes, round robin, under the
 * cards of the `fill` columns (default: every mentioned column), so the state holds all 52 and the
 * named cards stay on top.
 */
function fcPos(spec: Partial<Record<string, string[]>>, o: FcBoardOpts & { fill?: string[] } = {}): SerializedState {
  const s = fc(spec, { ...(o.cells ? { cells: o.cells } : {}), ...(o.home ? { home: o.home } : {}) });
  const used = new Set(Object.values(s.piles).flat());
  const fill = o.fill ?? TABLEAU.filter((t) => spec[t]?.length);
  let i = 0;
  const under: Record<string, number[]> = {};
  for (let card = 0; card < 52; card++) {
    if (used.has(card)) continue;
    const t = fill[i++ % fill.length] as string;
    (under[t] ??= []).push(card);
  }
  for (const [t, cards] of Object.entries(under)) (s.piles[t] as number[]).unshift(...cards);
  return { ...serializeState(s), started: true, moves: 3, timeMs: 30_000 };
}

/** t0 9♣ · t1 J♣ 10♦ 9♠ · t2 …Q♠ 8♥ · t3 …K♠ A♦ · t4 …D♣ 7♥ · t5 empty · t6 …B♥ K♦ · t7 …B♦ 5♣ */
const TAPS = fcPos(
  { t0: ['9c'], t1: ['Jc', '10d', '9s'], t2: ['Qs', '8h'], t3: ['Ks', 'Ad'], t4: ['Qc', '7h'], t5: [], t6: ['Jh', 'Kd'], t7: ['Jd', '5c'] },
  { fill: ['t2', 't3', 't4', 't6', 't7'] },
);

/** A run of four (9♠ 8♥ 7♣ 6♦) in t1 and its target 10♥ alone in t0; `cells` cards fill free cells. */
function runPos(cellCards: string[] = []): SerializedState {
  const spec: Record<string, string[]> = { t0: ['10h'], t1: ['Kd', '9s', '8h', '7c', '6d'], t2: ['Qh'], t3: ['Qd'], t4: ['Js'], t5: ['Jc'], t6: ['5s'], t7: ['5h'] };
  cellCards.forEach((x, i) => (spec[`c${i}`] = [x]));
  return fcPos(spec, { fill: ['t1', 't2', 't3', 't4', 't5', 't6', 't7'] });
}
const RUN = ['9s', '8h', '7c', '6d'].map(c);

/** Everything home except the four kings, which wait alone in t0…t3. */
const NEAR_WON: SerializedState = {
  ...serializeState(fc({ t0: ['Ks'], t1: ['Kh'], t2: ['Kc'], t3: ['Kd'] }, { home: { s: 12, h: 12, d: 12, c: 12 } })),
  started: true,
  moves: 88,
  timeMs: 240_000,
};

async function slotBox(page: Page, id: string) {
  const b = await page.locator(`.slot[data-pile="${id}"]`).boundingBox();
  if (!b) throw new Error(`no slot ${id}`);
  return b;
}

const toastText = (page: Page) => page.locator('[data-toast=msg]');

test.describe('FreeCell', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('launcher tile → play: deal #1 is the classic layout, HUD "Nr. 1", cells and suit ghosts', async ({ page }) => {
    await page.goto('/?test=1#/');
    await expect(page.locator('.tile')).toHaveCount(6);
    const tile = page.locator('.tile[data-game=freecell]');
    await expect(tile.locator('h3')).toHaveText('FreeCell');
    await expect(tile.locator('.tile-art .art-cell')).toHaveCount(1);
    await tile.locator('[data-action=play]').click();
    await expect(page.locator('[data-screen=game] [data-game=freecell]')).toBeVisible();
    await settle(page);
    // "Neues Spiel" deals a random number; the URL deal is exact
    await openGame(page, 1, 'freecell');
    const s = await state(page);
    const golden = msDeal(1);
    for (let i = 0; i < 8; i++) expect(pile(s, `t${i}`)).toEqual(golden[i]);
    for (const p of ['c0', 'c1', 'c2', 'c3', 'f0', 'f1', 'f2', 'f3']) expect(pile(s, p)).toEqual([]);
    expect(s.faceUp).not.toContain('0');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 1');
    // four recessed cell wells with the tray glyph, four foundations with their suit ghost
    await expect(page.locator('.slot[data-kind=cell][data-hint=cell]')).toHaveCount(4);
    await expect(page.locator('.slot[data-kind=cell] svg.tray')).toHaveCount(4);
    await expect(page.locator('.slot[data-kind=foundation] svg.suit-ghost')).toHaveCount(4);
    const bg = await page.locator('.slot[data-pile=c0]').evaluate((e) => getComputedStyle(e).backgroundColor);
    const fbg = await page.locator('.slot[data-pile=f0]').evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(bg).not.toBe(fbg); // cells read differently from foundations
    // every card inside the viewport
    const vw = page.viewportSize()?.width ?? 0;
    for (const t of ['t0', 't7']) {
      const box = await page.locator(`[data-card="${pile(s, t).at(-1)}"]`).boundingBox();
      expect(box && box.x).toBeGreaterThanOrEqual(4);
      expect(box && box.x + box.width).toBeLessThanOrEqual(vw - 4);
    }
    expect(await audit(page)).toEqual([]);
  });

  test('deal: 52 cards rise from the bottom centre of the board, 17 ms apart', async ({ page }) => {
    await page.goto('/?test=1#/play/freecell?deal=1');
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
    const r = await page.evaluate(() => {
      const anims = document.getAnimations().filter((a) => ((a.effect as KeyframeEffect).target as HTMLElement | null)?.dataset?.card);
      const board = document.querySelector('[data-screen=game] [role=application]') as HTMLElement;
      const card = (anims[0]?.effect as KeyframeEffect).target as HTMLElement;
      const starts = anims.map((a) => /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(String((a.effect as KeyframeEffect).getKeyframes()[0]?.transform)) ?? []);
      return {
        n: anims.length,
        delays: anims.map((a) => Number(a.effect?.getTiming().delay ?? 0)).sort((a, b) => a - b),
        starts: starts.map((m) => [Number(m[1]), Number(m[2])]),
        w: board.clientWidth,
        h: board.clientHeight,
        cw: card.offsetWidth,
        ch: card.offsetHeight,
      };
    });
    expect(r.n).toBe(52);
    r.delays.forEach((d, i) => expect(d).toBe(i * 17));
    for (const [x, y] of r.starts) {
      expect(Math.abs((x as number) - (r.w / 2 - r.cw / 2))).toBeLessThan(2);
      expect(Math.abs((y as number) - (r.h - r.ch))).toBeLessThan(2);
    }
    await settle(page);
    expect(await audit(page)).toEqual([]);
  });

  test('tap priorities: foundation, the longer run, a free cell, a king to the empty column', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await load(page, TAPS);
    await tapCard(page, c('Ad'));
    let s = await state(page);
    expect(pile(s, 'f3')).toEqual([c('Ad')]); // f3 = ♦
    // 8♥ fits on 9♣ (t0) and 9♠ (t1): the longer run wins
    await tapCard(page, c('8h'));
    s = await state(page);
    expect(pile(s, 't1')).toEqual(['Jc', '10d', '9s', '8h'].map(c));
    // 7♥ fits no column: the first free cell
    await tapCard(page, c('7h'));
    s = await state(page);
    expect(pile(s, 'c0')).toEqual([c('7h')]);
    // K♦ (not a whole column): the empty column
    await tapCard(page, c('Kd'));
    s = await state(page);
    expect(pile(s, 't5')).toEqual([c('Kd')]);
    expect(s.moves).toBe(TAPS.moves + 4);
    expect(await audit(page)).toEqual([]);
  });

  test('drag: free cell, forgiving foundation drop, refused drop gives no toast', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await load(page, TAPS);
    // A♦ released over the ♠ foundation goes to its own (♦)
    const f0 = await slotBox(page, 'f0');
    await touchDrag(page, await cardPoint(page, c('Ad'), 0.4), { x: f0.x + f0.width / 2, y: f0.y + f0.height * 0.45 });
    let s = await state(page);
    expect(pile(s, 'f3')).toEqual([c('Ad')]);
    expect(pile(s, 'f0')).toEqual([]);
    // 7♥ into the second free cell
    const c1 = await slotBox(page, 'c1');
    await touchDrag(page, await cardPoint(page, c('7h'), 0.4), { x: c1.x + c1.width / 2, y: c1.y + c1.height * 0.45 });
    s = await state(page);
    expect(pile(s, 'c1')).toEqual([c('7h')]);
    // a cell card cannot go to another cell: it flies back
    const c2 = await slotBox(page, 'c2');
    await touchDrag(page, await cardPoint(page, c('7h'), 0.4), { x: c2.x + c2.width / 2, y: c2.y + c2.height * 0.45 });
    s = await state(page);
    expect(pile(s, 'c1')).toEqual([c('7h')]);
    expect(pile(s, 'c2')).toEqual([]);
    await expect(toastText(page)).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });

  test('supermove: a run of four moves as one block and undoes in one step', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await load(page, runPos());
    const before = await state(page);
    const target = await cardPoint(page, c('10h'), 0.6);
    await page.evaluate(() => (window as unknown as { __solitaire: { clearFx(): void } }).__solitaire.clearFx());
    await touchDrag(page, await cardPoint(page, c('9s'), 0.12), target);
    let s = await state(page);
    expect(pile(s, 't0')).toEqual([c('10h'), ...RUN]);
    expect(s.moves).toBe(before.moves + 1);
    // one block, one landing sound (a pick when the press became a drag)
    const fx = await page.evaluate(() => (window as unknown as { __solitaire: { fx(): { log: { e: string }[] } } }).__solitaire.fx().log.map((x) => x.e));
    expect(fx.filter((e) => e === 'place')).toHaveLength(1);
    // the block landed fanned on 10♥
    const ys = await Promise.all(RUN.map(async (x) => (await page.locator(`[data-card="${x}"]`).boundingBox())?.y ?? 0));
    for (let i = 1; i < ys.length; i++) expect(ys[i] as number).toBeGreaterThan(ys[i - 1] as number);
    await page.locator('[data-action=undo]').click();
    await settle(page);
    s = await state(page);
    expect(s.piles).toEqual(before.piles);
    expect(s.moves).toBe(before.moves);
    await page.locator('[data-action=redo]').click();
    await settle(page);
    s = await state(page);
    expect(pile(s, 't0')).toEqual([c('10h'), ...RUN]);
    await expect(page.locator('[data-action=redo]')).toBeDisabled();
    expect(await audit(page)).toEqual([]);
  });

  test('a run longer than the capacity: drag and tap are refused with the toast, the run shakes', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    // three cells taken, no empty column: (1 + 1) · 2⁰ = 2 cards
    await load(page, runPos(['2s', '2h', '3c']));
    const before = await state(page);
    await touchDrag(page, await cardPoint(page, c('9s'), 0.12), await cardPoint(page, c('10h'), 0.6));
    await expect(toastText(page)).toHaveText('Nur 2 Karten auf einmal – mach Zellen oder Spalten frei.');
    let s = await state(page);
    expect(s.piles).toEqual(before.piles);
    // the tap on the run's first card: same reason
    await page.evaluate(() => document.querySelector('[data-toast=msg]')?.remove());
    const p = await cardPoint(page, c('9s'), 0.12);
    await page.touchscreen.tap(p.x, p.y);
    await expect(toastText(page)).toHaveText('Nur 2 Karten auf einmal – mach Zellen oder Spalten frei.');
    await settle(page);
    s = await state(page);
    expect(s.piles).toEqual(before.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('Feinschliff: cards that are not one run say why, on a drag (before the finger lifts) and on a tap', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await load(page, runPos());
    const before = await state(page);
    const NOT_RUN = 'Nur absteigende Folgen in wechselnden Farben lassen sich zusammen verschieben.';
    // ♦K under the run ♠9♥8♣7♦6: not one run
    await touchDrag(page, await cardPoint(page, c('Kd'), 0.12), await cardPoint(page, c('10h'), 0.6));
    await expect(toastText(page)).toHaveText(NOT_RUN);
    await settle(page);
    expect((await state(page)).piles).toEqual(before.piles);
    await page.evaluate(() => document.querySelector('[data-toast=msg]')?.remove());
    const p = await cardPoint(page, c('Kd'), 0.12);
    await page.touchscreen.tap(p.x, p.y);
    await expect(toastText(page)).toHaveText(NOT_RUN);
    await settle(page);
    expect((await state(page)).piles).toEqual(before.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('hint: deal #1 shows a ghost from the solver; deal 11982 says it cannot be solved', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.card.hint')).not.toHaveCount(0, { timeout: 5000 });
    await settle(page);
    expect(await audit(page)).toEqual([]);
    expect((await state(page)).moves).toBe(0); // a hint plays nothing

    await openGame(page, 11982, 'freecell');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 11.982');
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toHaveText('Diese Verteilung ist nicht lösbar – starte ein neues Spiel.', { timeout: 10_000 });
    await expect(page.locator('[data-action=hint]')).not.toHaveAttribute('aria-busy', 'true');
  });

  test('"Spiel wählen": invalid input, a valid number, and the confirm while a game runs', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await page.locator('[data-action=menu]').click();
    await expect(page.locator('dialog[data-dialog=menu]')).toContainText('Spiel Nr. 1');
    await page.locator('#menu-choose-deal').click();
    const dlg = page.locator('dialog[data-dialog=choose-deal]');
    await expect(dlg).toBeVisible();
    const input = dlg.locator('#choose-deal-input');
    await expect(input).toBeFocused();
    await input.fill('2000000');
    await dlg.locator('#choose-deal-play').click();
    await expect(dlg.locator('#choose-deal-error')).toHaveText('Bitte eine Zahl von 1 bis 1.000.000 eingeben.');
    await input.fill('Nr. 617');
    await dlg.locator('#choose-deal-play').click();
    await expect(dlg).toHaveCount(0);
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 617');
    expect(pile(await state(page), 't0')).toEqual(msDeal(617)[0]);

    // a running game asks first
    const top = pile(await state(page), 't7').at(-1) as number;
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-choose-deal').click();
    await page.locator('#choose-deal-random').click();
    const n = Number((await input.inputValue()).replace(/\D/g, ''));
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(1_000_000);
    await input.fill('11.982');
    // make the game "running" first: one move
    await page.locator('#choose-deal-cancel').click();
    await tapCard(page, top);
    if ((await state(page)).moves === 0) {
      // the top card had no move: use a free cell by drag
      const c0 = await slotBox(page, 'c0');
      await touchDrag(page, await cardPoint(page, top, 0.4), { x: c0.x + c0.width / 2, y: c0.y + c0.height / 2 });
    }
    expect((await state(page)).moves).toBe(1);
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-choose-deal').click();
    await input.fill('11982');
    await input.press('Enter');
    await expect(page.locator('[data-dialog=confirm-new]')).toBeVisible();
    await page.locator('#confirm-yes').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 11.982');
    expect(pile(await state(page), 't0')).toEqual(msDeal(11982)[0]);
  });

  test('auto-complete pill on a near-won board, rosette, then the win sheet and the stats', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await load(page, NEAR_WON);
    const auto = page.locator('[data-action=autocomplete]');
    await expect(auto).toBeVisible();
    await auto.click();
    await expect(page.locator('canvas.celebrate')).toHaveCount(1, { timeout: 5000 });
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
    const s = await state(page);
    expect(s.won).toBe(true);
    for (let i = 0; i < 4; i++) expect(pile(s, `f${i}`).length).toBe(13);
    const stats = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'stats');
    expect(stats.games.freecell.cells4.won).toBe(1);
    await page.locator('#win-new').click();
    await settle(page);
    expect((await state(page)).won).toBe(false);
    expect(await page.locator('canvas.celebrate, .card.win').count()).toBe(0);
    expect(await audit(page)).toEqual([]);
  });

  test('reload resumes; the launcher offers "Weiterspielen" with the board preview', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await load(page, TAPS);
    await tapCard(page, c('Ad'));
    const before = await state(page);
    await page.waitForTimeout(400); // throttled autosave
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
    await settle(page);
    const after = await state(page);
    expect(after.piles).toEqual(before.piles);
    await expect(page.locator('[data-action=undo]')).toBeEnabled();

    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-home').click();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    const hero = page.locator('[data-action=resume]');
    await expect(hero).toHaveAttribute('data-game', 'freecell');
    await expect(hero.locator('.hero-name')).toHaveText('FreeCell');
    await expect(hero.locator('.prog-text')).toHaveText('1 von 52 Karten abgelegt');
    await expect(hero.locator('.hero-pv svg .ms-cell')).toHaveCount(4);
    // the FreeCell tile offers only "Neues Spiel"; Klondike still "Spielen"
    await expect(page.locator('.tile[data-game=freecell] [data-action=play]')).toHaveCount(0);
    await expect(page.locator('.tile[data-game=klondike] [data-action=play]')).toHaveText('Spielen');
    await hero.click();
    await expect(page.locator('[data-screen=game] [data-game=freecell]')).toBeVisible();
    await settle(page);
    expect((await state(page)).piles).toEqual(before.piles);
  });

  test('statistics: FreeCell has its own tabs "4 Zellen", "3 Zellen", "2 Zellen" and a game switch', async ({ page }) => {
    const v = (played: number, won: number) => ({ played, won, streak: 0, bestStreak: 1, bestTimeMs: won ? 300_000 : null, fewestMoves: won ? 90 : null, bestScore: null, totalWinTimeMs: 300_000 * won, timedWins: won, lastPlayedAt: 1 });
    const stats = { v: 1, games: { freecell: { cells4: v(4, 3), cells3: v(2, 1), cells2: v(1, 0) } } };
    await page.addInitScript(([key, st]) => {
      if (!localStorage.getItem(key as string)) localStorage.setItem(key as string, JSON.stringify(st));
    }, [PREFIX + 'stats', stats] as const);
    await openGame(page, 1, 'freecell');
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-stats').click();
    const dlg = page.locator('dialog[data-dialog=stats]');
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('[data-setting=variant] button')).toHaveText(['Gesamt', '4 Zellen', '3 Zellen', '2 Zellen']);
    await expect(dlg.locator('[data-variant=cells4] [data-stat=won] b')).toHaveText('3');
    await dlg.locator('[data-setting=variant] [data-value=cells2]').click();
    await expect(dlg.locator('[data-variant=cells2] [data-stat=played] b')).toHaveText('1');
    await expect(dlg.locator('[data-stat=bestScore]')).toHaveCount(0); // FreeCell has no score
    // the game switch on top: Klondike's statistics, and back
    await dlg.locator('[data-setting=stats-game] [data-value=klondike]').click();
    await expect(page.locator('dialog[data-dialog=stats]')).toContainText('Statistik · Klondike');
    await page.locator('dialog[data-dialog=stats] [data-setting=stats-game] [data-value=freecell]').click();
    await expect(page.locator('dialog[data-dialog=stats]')).toContainText('Statistik · FreeCell');
  });

  test('settings: "Freie Zellen" 3 re-deals the same number with three cells; HUD shows the variant', async ({ page }) => {
    await openGame(page, 617, 'freecell');
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    await page.locator('[data-setting="game.cells"] [data-value="3"]').click();
    await page.locator('#settings-close').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 617 · 3 Zellen');
    await expect(page.locator('.slot[data-kind=cell]')).toHaveCount(3);
    expect(pile(await state(page), 't0')).toEqual(msDeal(617)[0]);
    expect(await audit(page)).toEqual([]);
  });

  test('audit stays empty after interruptions: moves during flights, undo spam, rotation', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    await load(page, TAPS);
    // two taps while the first card still flies
    for (const x of ['Ad', '8h']) {
      const p = await cardPoint(page, c(x), 0.12);
      await page.touchscreen.tap(p.x, p.y);
    }
    const p7 = await cardPoint(page, c('7h'), 0.12);
    await page.touchscreen.tap(p7.x, p7.y);
    await settle(page);
    expect(await audit(page)).toEqual([]);
    expect((await state(page)).moves).toBe(TAPS.moves + 3);
    // undo spam (faster than the flights), then redo spam
    for (let i = 0; i < 3; i++) await page.locator("[data-action=undo]").click({ delay: 0 });
    await settle(page);
    expect(await audit(page)).toEqual([]);
    expect((await state(page)).piles).toEqual(TAPS.piles);
    for (let i = 0; i < 3; i++) await page.locator('[data-action=redo]').click({ delay: 0 });
    // rotate while the redo still flies
    const vp = page.viewportSize();
    if (!vp) throw new Error('no viewport');
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await frames(page);
    await settle(page);
    expect(await audit(page)).toEqual([]);
    await page.setViewportSize(vp);
    await frames(page);
    await settle(page);
    expect(await audit(page)).toEqual([]);
    expect((await state(page)).moves).toBe(TAPS.moves + 3);
  });

  test('rotation: portrait ↔ landscape keeps the game; landscape stacks cells left and foundations right', async ({ page }) => {
    await openGame(page, 1, 'freecell');
    const s0 = await state(page);
    const vp = page.viewportSize();
    if (!vp) throw new Error('no viewport');
    const wide = { width: Math.max(vp.width, vp.height), height: Math.min(vp.width, vp.height) };
    await page.setViewportSize(wide);
    await frames(page);
    await settle(page);
    const L = await page.evaluate(() => (window as unknown as { __solitaire: { layout(): { orientation: string } } }).__solitaire.layout());
    expect(L.orientation).toBe('landscape');
    const [c0, c3, t0, t7, f0, f3] = await Promise.all(['c0', 'c3', 't0', 't7', 'f0', 'f3'].map((id) => slotBox(page, id)));
    expect(c0!.x + c0!.width).toBeLessThan(t0!.x);
    expect(t7!.x + t7!.width).toBeLessThan(f0!.x);
    expect(c3!.y).toBeGreaterThan(c0!.y);
    expect(f3!.y).toBeGreaterThan(f0!.y);
    expect((await state(page)).piles).toEqual(s0.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('left-hand mode mirrors the board: foundations left, cells right (portrait)', async ({ page }, info) => {
    test.skip(info.project.name === 'phone-landscape', 'portrait layouts');
    await page.addInitScript((key) => {
      const s = JSON.parse(localStorage.getItem(key) ?? '{"v":1,"global":{},"games":{}}');
      s.global.leftHanded = true;
      localStorage.setItem(key, JSON.stringify(s));
    }, PREFIX + 'settings');
    await openGame(page, 1, 'freecell');
    const [c0, f0, f3] = await Promise.all(['c0', 'f0', 'f3'].map((id) => slotBox(page, id)));
    expect(f0!.x).toBeLessThan(c0!.x);
    expect(f3!.x).toBeLessThan(c0!.x);
    expect(await audit(page)).toEqual([]);
  });

  test('320 px with 130 % text: no horizontal overflow, the HUD tag and the board fit', async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
    await page.setViewportSize({ width: 320, height: 640 });
    await openGame(page, 11982, 'freecell');
    await page.evaluate(() => (document.documentElement.style.fontSize = '130%'));
    await frames(page);
    await settle(page);
    const r = await page.evaluate(() => {
      const over = [...document.querySelectorAll<HTMLElement>('[data-screen=game] *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className || e.tagName);
      return { doc: document.documentElement.scrollWidth, w: innerWidth, over };
    });
    expect(r.doc).toBeLessThanOrEqual(r.w);
    expect(r.over).toEqual([]);
    const L = await page.evaluate(() => (window as unknown as { __solitaire: { layout(): { cw: number } } }).__solitaire.layout());
    expect(L.cw).toBeGreaterThanOrEqual(36);
    const tag = page.locator('[data-hud=variant]');
    await expect(tag).toHaveText('Nr. 11.982');
    const fits = await tag.evaluate((e) => e.scrollWidth <= e.clientWidth + 1);
    expect(fits).toBe(true);
  });

  test('Back from FreeCell returns to the launcher, which then offers it to continue', async ({ page }) => {
    await page.goto('/?test=1#/');
    await page.locator('.tile[data-game=freecell] [data-action=play]').click();
    // wait for the game screen first: before it exists idle() is trivially true, and a press
    // during the deal only skips the deal (flaky under load)
    await expect(page.locator('[data-screen=game] [data-game=freecell]')).toBeVisible();
    await settle(page);
    const s = await state(page);
    const top = TABLEAU.map((t) => pile(s, t).at(-1) as number);
    // drag any top card into a free cell: always legal
    const c0 = await slotBox(page, 'c0');
    await touchDrag(page, await cardPoint(page, top[0] as number, 0.4), { x: c0.x + c0.width / 2, y: c0.y + c0.height / 2 });
    expect((await state(page)).moves).toBe(1);
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', 'freecell');
  });
});

test.describe('FreeCell: hints offline and fast', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough');
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('a hint on deal #1 shows in < 300 ms at 4× CPU throttling (solver worker)', async ({ page }) => {
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      // a fresh page each time: no cached result, no worker yet
      await page.goto(`/?test=1&run=${i}#/play/freecell?deal=1`);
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
              mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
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
    test('FreeCell and its solver hint work offline once the service worker is installed', async ({ page, context }) => {
      await page.goto('/?test=1#/');
      await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state);
      const urls = await page.evaluate(async () => {
        const out: string[] = [];
        for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
        return out;
      });
      expect(urls.some((u) => /\/assets\/worker-[\w-]+\.js$/.test(u))).toBe(true);
      expect(urls.filter((u) => /\/assets\/freecell-[\w-]+\.js$/.test(u)).length).toBeGreaterThanOrEqual(1);
      await context.setOffline(true);
      await page.reload();
      await expect(page.locator('[data-screen=launcher]')).toBeVisible();
      await page.locator('.tile[data-game=freecell] [data-action=play]').click();
      await expect(page.locator('[data-screen=game] [data-game=freecell]')).toBeVisible();
      await settle(page);
      const s = await state(page);
      expect(TABLEAU.reduce((n, t) => n + pile(s, t).length, 0)).toBe(52);
      await page.locator('[data-action=hint]').click();
      await expect(page.locator('.card.hint')).not.toHaveCount(0, { timeout: 5000 });
      await context.setOffline(false);
    });
  });
});

/** Fixes from the Phase 4 reviews (rules + UX). */
test.describe('FreeCell review fixes', () => {
  const fxLog = (page: Page) => page.evaluate(() => (window as unknown as { __solitaire: { fx(): { log: { e: string }[] } } }).__solitaire.fx().log.map((x) => x.e));
  const clearFx = (page: Page) => page.evaluate(() => (window as unknown as { __solitaire: { clearFx(): void } }).__solitaire.clearFx());

  test('taps that would only shuffle a whole column are refused: no move, a shake', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page, 1, 'freecell');
    // every cell full, one empty column (t5): a lone 9♠ and a lone K♠ stay where they are
    const tops = { t2: ['2c'], t3: ['2d'], t4: ['3c'], t6: ['3d'], t7: ['4c'] };
    await load(page, fcPos({ t0: ['9s'], t1: ['Ks'], t5: [], ...tops, c0: ['Qh'], c1: ['Qd'], c2: ['8c'], c3: ['8d'] }, { fill: ['t2', 't3', 't4', 't6', 't7'] }));
    const before = await state(page);
    await clearFx(page);
    await tapCard(page, c('9s'));
    await tapCard(page, c('Ks'));
    let s = await state(page);
    expect(s.piles).toEqual(before.piles);
    expect(s.moves).toBe(before.moves);
    expect((await fxLog(page)).filter((e) => e === 'nope')).toHaveLength(2);
    // free cells empty: a whole column K♦ D♠ B♥ does not move into the empty column either
    await load(page, fcPos({ t0: ['Kd', 'Qs', 'Jh'], t5: [], ...tops }, { fill: ['t2', 't3', 't4', 't6', 't7'] }));
    const b2 = await state(page);
    await tapCard(page, c('Kd'));
    s = await state(page);
    expect(s.piles).toEqual(b2.piles);
    expect(s.moves).toBe(b2.moves);
    expect(await audit(page)).toEqual([]);
  });

  test('a lifted run longer than the limit marks the cards that cannot come along', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page, 1, 'freecell');
    await load(page, runPos(['2s', '2h', '3c'])); // capacity 2 for the run of four
    const from = await cardPoint(page, c('9s'), 0.12);
    const cdp = await page.context().newCDPSession(page);
    const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
    for (let i = 1; i <= 6; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + i * 4, from.y + i * 6) });
      await page.waitForTimeout(16);
    }
    // 9♠ 8♥ stay behind: marked; 7♣ 6♦ could move
    await expect(page.locator('.card.excess')).toHaveCount(2);
    await expect(page.locator(`[data-card="${c('9s')}"]`)).toHaveClass(/excess/);
    await expect(page.locator(`[data-card="${c('8h')}"]`)).toHaveClass(/excess/);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await settle(page);
    await expect(page.locator('.card.excess')).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });

  test('reduced motion: winning by a touch tap keeps the win sheet open; it names the deal and offers the next', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', animation: 'reduced' });
    await openGame(page, 41, 'freecell');
    await load(page, NEAR_WON);
    for (const k of ['Ks', 'Kh', 'Kc']) await tapCard(page, c(k));
    // the last king: the win sheet opens at once; the click that follows the tap must not close it
    const p = await cardPoint(page, c('Kd'));
    await page.touchscreen.tap(p.x, p.y);
    const win = page.locator('dialog[data-dialog=win]');
    await expect(win).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(600);
    await expect(win).toBeVisible();
    await expect(win.locator('[data-win=deal]')).toHaveText('Spiel Nr. 41 gelöst');
    await expect(win.locator('[data-win=summary]')).toHaveText(/^In 4:0\d Min\. mit 92 Zügen$/);
    await expect(win.locator('[data-win=first]')).toHaveText('Dein erster Sieg in FreeCell!');
    await expect(win).not.toContainText('Bestzeit');
    await expect(win.locator('#win-next')).toHaveText('Nächstes Spiel (Nr. 42)');
    // a real tap on the backdrop still closes it
    await page.mouse.click(5, 5);
    await expect(win).toHaveCount(0);
  });

  test('"Nächstes Spiel" on the win sheet deals the next number', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page, 11981, 'freecell');
    await load(page, NEAR_WON);
    await page.locator('[data-action=autocomplete]').click();
    const win = page.locator('dialog[data-dialog=win]');
    await expect(win).toBeVisible({ timeout: 10_000 });
    // 11982 cannot be won with 4 cells: the next one is 11983
    await expect(win.locator('#win-next')).toHaveText('Nächstes Spiel (Nr. 11.983)');
    await win.locator('#win-next').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 11.983');
    expect(pile(await state(page), 't0')).toEqual(msDeal(11983)[0]);
  });

  test('deal 11982 after a move: the hint still says the DEAL cannot be won (not "take moves back")', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page, 11982, 'freecell');
    const s = await state(page);
    const top = pile(s, 't0').at(-1) as number;
    const c0 = await slotBox(page, 'c0');
    await touchDrag(page, await cardPoint(page, top, 0.4), { x: c0.x + c0.width / 2, y: c0.y + c0.height / 2 });
    expect((await state(page)).moves).toBe(1);
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toHaveText('Diese Verteilung ist nicht lösbar – starte ein neues Spiel.', { timeout: 10_000 });
    // a lost deal has no way back: no "Zurück bis lösbar"
    await expect(page.locator('#hint-back')).toHaveCount(0);
  });

  test('"Immer" autoplay: following the hints still wins (FreeCell plays only safe cards home)', async ({ page }) => {
    test.setTimeout(90_000);
    await presetSettings(page, { autoPlay: 'always' });
    // deal 20 with 2 cells was lost after 10 hinted moves before the fix
    await page.addInitScript((k) => {
      const raw = localStorage.getItem(k);
      const s = raw ? JSON.parse(raw) : { v: 1, global: { autoPlay: 'always' }, games: {} };
      s.games = { ...s.games, freecell: { cells: 2 } };
      localStorage.setItem(k, JSON.stringify(s));
    }, PREFIX + 'settings');
    await openGame(page, 20, 'freecell');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 20 · 2 Zellen');
    type Hint = { __solitaire: { state(): { won: boolean } } };
    for (let i = 0; i < 200; i++) {
      if (await page.evaluate(() => (window as unknown as Hint).__solitaire.state().won)) break;
      await page.locator('[data-action=hint]').click();
      await expect(page.locator('.card.hint').first()).toBeAttached({ timeout: 10_000 });
      type G = { __solitaire: { app: { game: { session: { planHint(): unknown }; play(m: unknown): boolean } } } };
      const m = await page.evaluate(() => (window as unknown as G).__solitaire.app.game.session.planHint() as { from: string; index: number; to: string });
      const ok = await page.evaluate((mv) => (window as unknown as G).__solitaire.app.game.play({ t: 'move', ...mv }), m);
      expect(ok).toBe(true);
      await settle(page);
    }
    expect((await state(page)).won).toBe(true);
  });

  test('Settings on the start page reach an untouched saved deal: same number, new rules', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await page.goto('/?test=1#/play/freecell?deal=312');
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 312');
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-home').click();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await page.locator('[data-screen=launcher] [data-action=settings]').first().click();
    await page.locator('[data-setting="game.cells"] [data-value="3"]').click();
    await page.locator('#settings-close').click();
    await page.locator('.tile[data-game=freecell] [data-action=play]').click();
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 312 · 3 Zellen');
    await settle(page);
    const s = await state(page);
    expect(Object.keys(s.piles).filter((p) => p.startsWith('c'))).toHaveLength(3);
    expect(pile(s, 't0')).toEqual(msDeal(312)[0]);
  });
});

/**
 * "Zurück bis lösbar" (docs/analyse/freecell.md §20): deal #1 (4 cells, autoplay off) after
 * these eight moves. The board stays solvable through move 6; moves 7 and 8 lose it.
 */
test.describe('FreeCell: Zurück bis lösbar', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough');
    await presetSettings(page, { autoPlay: 'off' });
  });

  const LOSE: [string, number, string][] = [
    ['t3', 6, 'c0'],
    ['t6', 5, 'c1'],
    ['t4', 5, 'c2'],
    ['t7', 5, 'c3'],
    ['c2', 0, 't7'],
    ['t6', 4, 't3'],
    ['t0', 6, 'c2'], // lost from here on (but not stuck: cards can still go home)
    ['t4', 4, 't1'],
  ];
  /** The board of deal #1 after the first `n` moves of LOSE. */
  const after = (n: number) => {
    const o = { cells: 4 as const };
    const s = fcDeal(1, o);
    for (const [from, index, to] of LOSE.slice(0, n)) applyMove(freecell, s, { t: 'move', from, index, to }, o);
    return s;
  };
  type G = {
    __solitaire: {
      app: {
        game: {
          backMaxMs: number;
          play(m: unknown): boolean;
          session: { history: { undoCount: number; redoCount: number }; legalMoves(): unknown[]; planHint(): unknown };
        };
      };
    };
  };
  const counts = (page: Page) =>
    page.evaluate(() => {
      const h = (window as unknown as G).__solitaire.app.game.session.history;
      return { undo: h.undoCount, redo: h.redoCount };
    });
  async function playLose(page: Page): Promise<void> {
    await openGame(page, 1, 'freecell');
    const ok = await page.evaluate((ms) => ms.map(([from, index, to]) => (window as unknown as G).__solitaire.app.game.play({ t: 'move', from, index, to })), LOSE);
    expect(ok).toEqual(LOSE.map(() => true));
    await settle(page);
    expect((await state(page)).moves).toBe(8);
  }
  async function askHint(page: Page): Promise<void> {
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toContainText('Von hier aus ist die Partie nicht mehr lösbar', { timeout: 10_000 });
    await expect(page.locator('#hint-back')).toHaveText('Zurück bis lösbar');
  }

  test('Feinschliff: the toast with "Zurück bis lösbar" has no time-out; it goes with the next move', async ({ page }) => {
    // the page's clock runs on as usual; fastForward() then jumps it ahead, firing every timer due
    await page.clock.install();
    await playLose(page);
    await askHint(page);
    await page.clock.fastForward(20_000);
    await expect(page.locator('#hint-back')).toBeVisible();
    await page.locator('[data-action=undo]').click();
    await expect(page.locator('#hint-back')).toHaveCount(0);
    await expect(toastText(page)).toHaveCount(0);
  });

  test('undoes exactly to the last solvable board, shows its hint; "Vor" replays; the toast goes with a move', async ({ page }) => {
    await playLose(page);
    await askHint(page);
    await page.locator('#hint-back').click();
    await expect(toastText(page)).toHaveText('2 Züge zurückgenommen – von hier aus ist die Partie lösbar.', { timeout: 10_000 });
    // then the hint of the solvable board (outlined for 1.4 s)
    await expect(page.locator('.card.hint').first()).toBeAttached({ timeout: 5000 });
    expect(await page.evaluate(() => (window as unknown as G).__solitaire.app.game.session.planHint())).not.toBeNull();
    await settle(page);
    let s = await state(page);
    expect(s.moves).toBe(6);
    expect(s.piles).toEqual(serializeState(after(6)).piles);
    expect(await counts(page)).toEqual({ undo: 6, redo: 2 });
    await expect(page.locator('[data-hud=moves]')).toHaveText('6');
    expect(await audit(page)).toEqual([]);

    // "Vor" twice: back on the lost board, every move intact
    await page.locator('[data-action=redo]').click();
    await settle(page);
    await page.locator('[data-action=redo]').click();
    await settle(page);
    s = await state(page);
    expect(s.moves).toBe(8);
    expect(s.piles).toEqual(serializeState(after(8)).piles);
    expect(await counts(page)).toEqual({ undo: 8, redo: 0 });

    // the toast with the button goes with the next board change (an undo here)
    await askHint(page);
    await page.locator('[data-action=undo]').click();
    await expect(toastText(page)).toHaveCount(0);
    await expect(page.locator('#hint-back')).toHaveCount(0);
  });

  test('a move or leaving the game while it searches: nothing is taken back late', async ({ page }) => {
    await playLose(page);
    await askHint(page);
    // the tap starts the search; a move in the same moment must win
    const played = await page.evaluate(() => {
      const g = (window as unknown as G).__solitaire.app.game;
      document.querySelector<HTMLButtonElement>('#hint-back')?.click();
      const busy = document.querySelector('#hint-back')?.getAttribute('aria-busy');
      return { busy, ok: g.play(g.session.legalMoves()[0]) };
    });
    expect(played).toEqual({ busy: 'true', ok: true });
    await page.waitForTimeout(1500);
    await settle(page);
    expect((await state(page)).moves).toBe(9);
    expect(await counts(page)).toEqual({ undo: 9, redo: 0 });
    await expect(page.locator('#hint-back')).toHaveCount(0);

    // leaving: the search stops with the screen; the saved game keeps all its moves
    await page.locator('[data-action=undo]').click();
    await settle(page);
    await askHint(page);
    await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('#hint-back')?.click();
      location.hash = '#/';
    });
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await page.waitForTimeout(1500);
    const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as { log: unknown[]; redo: unknown[]; snapshot: { moves: number } }, PREFIX + 'game/freecell');
    expect(saved.snapshot.moves).toBe(8);
    expect(saved.log).toHaveLength(8);
  });

  test('nothing found in time: says so and takes nothing back', async ({ page }) => {
    await playLose(page);
    await askHint(page);
    await page.evaluate(() => void ((window as unknown as G).__solitaire.app.game.backMaxMs = 0));
    await page.locator('#hint-back').click();
    await expect(toastText(page)).toHaveText('Auf die Schnelle keine lösbare Stellung gefunden – nimm selbst ein paar Züge zurück.');
    expect((await state(page)).moves).toBe(8);
    expect(await counts(page)).toEqual({ undo: 8, redo: 0 });
  });

  test('2 cells, deal 57 (lost from the start): no button once the start board is proved; the search ends there too', async ({ page }) => {
    await page.addInitScript((k) => {
      const raw = localStorage.getItem(k);
      const s = raw ? JSON.parse(raw) : { v: 1, global: { autoPlay: 'off' }, games: {} };
      s.games = { ...s.games, freecell: { cells: 2 } };
      localStorage.setItem(k, JSON.stringify(s));
    }, PREFIX + 'settings');
    const move = { t: 'move', from: 't2', index: 6, to: 't3' };
    // the start board not proved yet (the move comes before the background solve could run):
    // the hint after it offers the way back, and the search ends at the start
    await page.goto('/?test=1#/play/freecell?deal=57');
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
    expect(await page.evaluate((m) => (window as unknown as G).__solitaire.app.game.play(m), move)).toBe(true);
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 57 · 2 Zellen');
    await askHint(page);
    await page.locator('#hint-back').click();
    await expect(toastText(page)).toHaveText('Diese Verteilung ist nicht lösbar – starte ein neues Spiel.', { timeout: 10_000 });
    expect((await state(page)).moves).toBe(1);

    // a hint at move 0 proves the start board: after a move there is no button
    await page.locator('[data-action=undo]').click();
    await settle(page);
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toHaveText('Diese Verteilung ist nicht lösbar – starte ein neues Spiel.', { timeout: 10_000 });
    expect(await page.evaluate((m) => (window as unknown as G).__solitaire.app.game.play(m), move)).toBe(true);
    await settle(page);
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toHaveText('Diese Verteilung ist nicht lösbar – starte ein neues Spiel.', { timeout: 10_000 });
    await expect(page.locator('#hint-back')).toHaveCount(0);
  });
});
