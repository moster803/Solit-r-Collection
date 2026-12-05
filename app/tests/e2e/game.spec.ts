import { expect, test } from '@playwright/test';
import { c } from '../unit/helpers';
import { fixture } from '../unit/helpers';
import { PREFIX, cardPoint, isUp, load, nearWon, openGame, pile, position, presetSettings, settle, state, tapCard, tapPile, touchDrag } from './helpers';

const KS = c('Ks');
const QH = c('Qh');
const JC = c('Jc');
const C2 = c('2c');

/** t0: K♠ · t1: (2♣) Q♥ · t2: (3♣ 4♣) J♣ — everything else in the stock. */
const SETUP = position({ t0: ['Ks'], t1: ['#2c', 'Qh'], t2: ['#3c', '#4c', 'Jc'], t3: ['10h'] });

test.describe('Klondike board', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('launcher → game, deal fills seven columns', async ({ page }) => {
    await page.goto('/?test=1#/');
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await page.locator('[data-game=klondike] [data-action=play]').click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await settle(page);
    const s = await state(page);
    for (let i = 0; i < 7; i++) expect(pile(s, `t${i}`).length).toBe(i + 1);
    expect(pile(s, 'stock').length).toBe(24);
    // every card element sits inside the viewport and away from the screen edges
    const vw = page.viewportSize()?.width ?? 0;
    const t6top = pile(s, 't6').at(-1) as number;
    const box = await page.locator(`[data-card="${t6top}"]`).boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(vw - 5);
    const t0 = await page.locator(`[data-card="${pile(s, 't0')[0]}"]`).boundingBox();
    expect(t0 && t0.x).toBeGreaterThanOrEqual(5);
  });

  test('tap moves a card to the best target, undo and redo', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    await tapCard(page, QH);
    let s = await state(page);
    expect(pile(s, 't0')).toEqual([KS, QH]);
    expect(pile(s, 't1')).toEqual([C2]);
    expect(isUp(s, C2)).toBe(true); // revealed
    expect(s.moves).toBe(1);
    // the card element really moved onto the king
    const k = await page.locator(`[data-card="${KS}"]`).boundingBox();
    const q = await page.locator(`[data-card="${QH}"]`).boundingBox();
    expect(Math.abs((k?.x ?? 0) - (q?.x ?? 1))).toBeLessThan(1);
    expect((q?.y ?? 0) > (k?.y ?? 0)).toBe(true);

    await page.locator('[data-action=undo]').click();
    await settle(page);
    s = await state(page);
    expect(pile(s, 't1')).toEqual([C2, QH]);
    expect(isUp(s, C2)).toBe(false);
    expect(s.moves).toBe(0);
    await expect(page.locator('[data-action=redo]')).toBeEnabled();

    await page.locator('[data-action=redo]').click();
    await settle(page);
    s = await state(page);
    expect(pile(s, 't0')).toEqual([KS, QH]);
    await expect(page.locator('[data-action=redo]')).toBeDisabled();
  });

  test('touch drag drops a card on a valid column; invalid drop flies back', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    // invalid: J♣ onto K♠ → back home
    await touchDrag(page, await cardPoint(page, JC, 0.4), await cardPoint(page, KS, 0.6));
    let s = await state(page);
    expect(pile(s, 't2').at(-1)).toBe(JC);
    expect(s.moves).toBe(0);
    // valid: J♣ onto Q♥
    await touchDrag(page, await cardPoint(page, JC, 0.4), await cardPoint(page, QH, 0.7));
    s = await state(page);
    expect(pile(s, 't1')).toEqual([C2, QH, JC]);
    expect(isUp(s, c('4c'))).toBe(true);
    // z-order after the snap: the dropped card lies above the card it landed on
    const zq = await page.locator(`[data-card="${QH}"]`).evaluate((e) => Number((e as HTMLElement).style.zIndex));
    const zj = await page.locator(`[data-card="${JC}"]`).evaluate((e) => Number((e as HTMLElement).style.zIndex));
    expect(zj).toBeGreaterThan(zq);
  });

  test('forgiving drop: a card dropped on another suit’s foundation goes to its own', async ({ page }) => {
    await openGame(page);
    await load(page, position({ f0: ['As'], f1: ['Ah', '2h', '3h', '4h'], t0: ['5h'], t1: ['Kc'] }));
    const box = await page.locator('.slot[data-pile="f0"]').boundingBox();
    if (!box) throw new Error('no f0');
    await touchDrag(page, await cardPoint(page, c('5h'), 0.4), { x: box.x + box.width / 2, y: box.y + box.height * 0.4 });
    const s = await state(page);
    expect(pile(s, 'f1').at(-1)).toBe(c('5h'));
    expect(pile(s, 'f0')).toEqual([c('As')]);
    expect(s.moves).toBe(1);
  });

  test('tap-select-tap mode', async ({ page }) => {
    await openGame(page);
    await page.evaluate(() => {
      const app = (window as unknown as { __solitaire: { app: { ctx: { settings: { global: { tapToMove: boolean } } } } } }).__solitaire.app;
      app.ctx.settings.global.tapToMove = false;
    });
    await load(page, SETUP);
    await tapCard(page, QH);
    await expect(page.locator(`[data-card="${QH}"].selected`)).toHaveCount(1);
    await expect(page.locator(`[data-card="${KS}"].target`)).toHaveCount(1);
    expect((await state(page)).moves).toBe(0);
    await tapCard(page, KS, 0.5);
    const s = await state(page);
    expect(pile(s, 't0')).toEqual([KS, QH]);
    await expect(page.locator('.card.selected')).toHaveCount(0);
  });

  test('draw 1 and draw 3', async ({ page }) => {
    await openGame(page);
    await tapPile(page, 'stock');
    let s = await state(page);
    expect(pile(s, 'waste').length).toBe(1);
    expect(await page.locator('[data-hud=variant]').textContent()).toBe('1 Karte');

    // switch to 3 cards via menu → settings; the running game is counted, so start a new one
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    await page.locator('[data-setting="game.draw"] [data-value="3"]').click();
    await expect(page.locator('[data-note=next-game]')).toBeVisible();
    await page.locator('#settings-close').click();
    await page.locator('[data-action=new]').click();
    await page.locator('#confirm-yes').click();
    await settle(page);
    expect(await page.locator('[data-hud=variant]').textContent()).toBe('3 Karten');
    await tapPile(page, 'stock');
    s = await state(page);
    expect(pile(s, 'waste').length).toBe(3);
    expect(pile(s, 'stock').length).toBe(21);
    // the three waste cards are fanned (different positions)
    const xs = await Promise.all(pile(s, 'waste').map(async (cd) => (await page.locator(`[data-card="${cd}"]`).boundingBox())?.[page.viewportSize()!.width > page.viewportSize()!.height * 1.3 ? 'y' : 'x'] ?? 0));
    expect(new Set(xs.map((v) => Math.round(v))).size).toBe(3);
  });

  test('auto-complete and win from a near-won position', async ({ page }) => {
    await openGame(page);
    await load(page, nearWon());
    const auto = page.locator('[data-action=autocomplete]');
    await expect(auto).toBeVisible();
    await auto.click();
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-win=summary]')).toContainText('Züge');
    const s = await state(page);
    expect(s.won).toBe(true);
    for (let i = 0; i < 4; i++) expect(pile(s, `f${i}`).length).toBe(13);
    const stats = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'stats');
    expect(stats.games.klondike.draw1.won).toBe(1);
    // new game from the dialog
    await page.locator('#win-new').click();
    await settle(page);
    expect((await state(page)).won).toBe(false);
  });

  test('stuck dialog: no productive moves left', async ({ page }) => {
    await openGame(page);
    // nothing playable anywhere: stock and waste empty, every column topped by a black
    // card that fits nowhere, all aces buried face down, no empty column
    const tops = ['Ks', 'Kc', 'Qs', 'Qc', 'Js', 'Jc', '10s'];
    const all = ['s', 'h', 'd', 'c'].flatMap((su) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r) => r + su));
    const rest = all.filter((x) => !tops.includes(x));
    const cols: Record<string, string[]> = {};
    tops.forEach((top, i) => (cols[`t${i}`] = [...rest.filter((_, j) => j % 7 === i).map((x) => '#' + x), top]));
    const s = position(cols, { started: true });
    await load(page, s);
    await page.locator('[data-action=hint]').click();
    const dlg = page.locator('[data-dialog=stuck]');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Keine sinnvollen Züge mehr');
    await expect(dlg).not.toContainText('verloren');
  });

  test('state survives a reload', async ({ page }) => {
    await openGame(page);
    await tapPile(page, 'stock');
    await tapPile(page, 'stock');
    const before = await state(page);
    await page.waitForTimeout(400); // throttled autosave
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
    await settle(page);
    const after = await state(page);
    expect(after.piles).toEqual(before.piles);
    expect(after.moves).toBe(2);
    await expect(page.locator('[data-action=undo]')).toBeEnabled();
  });

  test('Back closes an open dialog first, then returns to the launcher', async ({ page }) => {
    await page.goto('/?test=1#/');
    await page.locator('[data-game=klondike] [data-action=play]').click();
    await settle(page);
    await page.locator('[data-action=menu]').click();
    await expect(page.locator('dialog[data-dialog=menu]')).toBeVisible();
    await page.goBack();
    await expect(page.locator('dialog[data-dialog=menu]')).toHaveCount(0);
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-action=resume]')).toHaveCount(0); // no move made yet
  });

  test('hint marks source and target', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.card.hint, .slot.hint')).not.toHaveCount(0);
    const marked = await page.locator('.card.hint').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.card)));
    expect(marked.length).toBeGreaterThanOrEqual(2); // a run + the card it goes onto
  });

  test('holding Zurück undoes several moves', async ({ page }) => {
    await openGame(page);
    for (let i = 0; i < 5; i++) await tapPile(page, 'stock');
    expect((await state(page)).moves).toBe(5);
    const b = await page.locator('[data-action=undo]').boundingBox();
    if (!b) throw new Error('no undo button');
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(900);
    await page.mouse.up();
    await settle(page);
    const m = (await state(page)).moves;
    expect(m).toBeLessThan(4);
  });

  test('timer runs while playing and pauses while a dialog is open', async ({ page }) => {
    await openGame(page);
    await tapPile(page, 'stock');
    await page.waitForTimeout(2300);
    const t1 = (await state(page)).timeMs;
    expect(t1).toBeGreaterThanOrEqual(1000);
    await page.locator('[data-action=menu]').click();
    await page.waitForTimeout(2300);
    const t2 = (await state(page)).timeMs;
    expect(t2 - t1).toBeLessThan(1100);
  });

  test('abandoning a running game asks first', async ({ page }) => {
    await openGame(page);
    await tapPile(page, 'stock');
    await page.locator('[data-action=new]').click();
    const dlg = page.locator('[data-dialog=confirm-new]');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Weiterspielen' }).click();
    await expect(dlg).toHaveCount(0);
    expect((await state(page)).moves).toBe(1);
  });
});

test.describe('legacy data', () => {
  test('first start copies the old klondike.* save and stats (originals kept)', async ({ page }) => {
    const sc = fixture<{ scenarios: Record<string, Record<string, string>> }>('legacy-saves.json').scenarios['draw1-midgame'] as Record<string, string>;
    // older history: 5 games, 2 won, best 4:10 (the running game's own count moves to its draw bucket)
    sc['klondike.stats'] = JSON.stringify({ played: 5, won: 2, best: 250, streak: 1, bestStreak: 2 });
    await page.addInitScript((data) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      for (const [k, v] of Object.entries(data)) if (typeof v === 'string') localStorage.setItem(k, v);
    }, sc);
    await page.goto('/?test=1#/');
    await expect(page.locator('[data-action=resume]')).toBeVisible();
    await expect(page.locator('.resume-info')).toContainText('Züge 18');
    await page.locator('[data-action=resume]').click();
    await settle(page);
    const legacy = JSON.parse(sc['klondike.game'] as string) as { S: { t: number[][]; moves: number } };
    const s = await state(page);
    for (let i = 0; i < 7; i++) expect(pile(s, `t${i}`)).toEqual(legacy.S.t[i]);
    expect(s.moves).toBe(legacy.S.moves);
    await expect(page.locator('[data-action=undo]')).toBeEnabled(); // legacy undo history came along
    // originals untouched
    const kept = await page.evaluate(() => [localStorage.getItem('klondike.game'), localStorage.getItem('klondike.stats'), localStorage.getItem('klondike.pref')]);
    expect(kept).toEqual([sc['klondike.game'], sc['klondike.stats'], sc['klondike.pref'] ?? null]);
    // stats: legacy bucket shown separately
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-stats').click();
    const legacyGrid = page.locator('[data-stats-legacy]');
    await expect(legacyGrid).toBeVisible();
    await expect(legacyGrid.locator('[data-stat=won] b')).toHaveText('2');
    await expect(legacyGrid.locator('[data-stat=bestTime] b')).toHaveText('4:10');
  });
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });
  test('reload works offline once the service worker is installed', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one device is enough');
    await page.goto('/?test=1#/');
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return reg.active?.state;
    });
    const cached = await page.evaluate(async () => (await caches.keys()).join(','));
    expect(cached).toContain('solitaire-next-');
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await page.locator('[data-game=klondike] [data-action=play]').click();
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await settle(page);
    expect(pile(await state(page), 't6').length).toBe(7);
    await context.setOffline(false);
  });
});
