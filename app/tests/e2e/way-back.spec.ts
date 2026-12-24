/** "Zurück, bis es weitergeht" on Klondike's stuck sheet (engine/way-back.ts). */

import { expect, test, type Page } from '@playwright/test';
import { c } from '../unit/helpers';
import { PREFIX, cardPoint, load, openGame, pile, position, presetSettings, settle, state, tapCard, tapPile } from './helpers';

const S5 = c('5s');
const C5 = c('5c');
const H6 = c('6h');

/**
 * One red 6 for two black 5s, each on a face-down card (♣2, ♠2) that helps nobody; Kings on the
 * other columns, two black Jacks in the stock, everything else face down underneath.
 */
function fork(t0 = ['#2c', '5s']): ReturnType<typeof position> {
  const tops: Record<string, string[]> = { t0, t1: ['#2s', '5c'], t2: ['6h'], t3: ['Kd'], t4: ['Ks'], t5: ['Kc'], t6: ['Kh'], stock: ['Js', 'Jc'] };
  const used = new Set(Object.values(tops).flat().map((x) => x.replace('#', '')));
  const rest = ['s', 'h', 'd', 'c'].flatMap((su) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r) => r + su)).filter((x) => !used.has(x));
  const spec: Record<string, string[]> = {};
  for (const [id, cards] of Object.entries(tops)) {
    const i = Number(id[1]);
    spec[id] = id === 'stock' ? cards : [...rest.filter((_, j) => j % 7 === i).map((x) => '#' + x), ...cards];
  }
  return position(spec, { started: true });
}

const sheet = (page: Page) => page.locator('[data-dialog=stuck]');
/** Taps rest for a moment after the search (`BACK_REST_MS`: a double tap must do no harm). */
const rest = (page: Page) => page.waitForTimeout(450);
/** Every button of the sheet is on the screen, nothing scrolls. */
async function expectFits(page: Page): Promise<void> {
  const m = await sheet(page).evaluate((d) => ({ over: d.scrollHeight - d.clientHeight, low: Math.max(...[...d.querySelectorAll('button')].map((b) => b.getBoundingClientRect().bottom)), h: innerHeight }));
  expect(m.over).toBeLessThanOrEqual(1);
  expect(m.low).toBeLessThanOrEqual(m.h);
}
/** Both ways of the fork tried: the stuck sheet whose search will find nothing. */
async function bothWaysTried(page: Page): Promise<void> {
  await openGame(page);
  await load(page, fork());
  await tapCard(page, S5);
  await page.locator('#stuck-back').click();
  await expect(sheet(page)).toHaveCount(0);
  await rest(page);
  await settle(page);
  await tapCard(page, C5);
  await expect(sheet(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await presetSettings(page, { autoPlay: 'off' });
});

test('a dead end leads back to the last other way, the hint shows it, "Vor" replays the moves', async ({ page }) => {
  await openGame(page);
  await load(page, fork());
  await tapPile(page, 'stock');
  const before = await state(page);
  await tapCard(page, S5);
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toContainText('noch ein anderer Weg offen war');
  await expect(sheet(page)).not.toContainText('lösbar');
  await expectFits(page);
  const dead = await state(page);
  expect(pile(dead, 't2').slice(-2)).toEqual([H6, S5]);

  await page.getByRole('button', { name: 'Zurück, bis es weitergeht' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('Einen Zug zurückgenommen. „Tipp“ zeigt dir den anderen Weg.');
  // the hint is the other 5, onto the same 6
  await expect(page.locator(`.board .card.hint[data-card="${C5}"]`)).toHaveCount(1);
  await expect(page.locator(`.board .card.hint[data-card="${S5}"]`)).toHaveCount(0);
  await settle(page);
  const back = await state(page);
  expect(back.piles).toEqual(before.piles);
  expect(back.faceUp).toBe(before.faceUp);
  expect(back.moves).toBe(before.moves);

  await page.locator('[data-action=redo]').click();
  await settle(page);
  expect((await state(page)).piles).toEqual(dead.piles);
  await expect(page.locator('[data-action=redo]')).toBeDisabled();
});

test('narrow phone and large text: no label runs over the edge of its button', async ({ page }, info) => {
  test.skip(info.project.name !== 'galaxy-portrait', 'one narrow window is enough');
  await page.setViewportSize({ width: 320, height: 640 });
  await openGame(page);
  await load(page, fork());
  await tapCard(page, S5);
  await expect(sheet(page)).toBeVisible();
  for (const size of ['100%', '130%', '160%']) {
    await page.evaluate((s) => void (document.documentElement.style.fontSize = s), size);
    const over = await sheet(page).evaluate((d) =>
      [...d.querySelectorAll('button')]
        .filter((b) => {
          const r = document.createRange();
          r.selectNodeContents(b);
          const [t, o] = [r.getBoundingClientRect(), b.getBoundingClientRect()];
          return t.left < o.left + 4 || t.right > o.right - 4 || o.right > innerWidth;
        })
        .map((b) => b.textContent),
    );
    expect(over, size).toEqual([]);
  }
});

test('both ways tried: the sheet says that no other way was found and keeps the other choices', async ({ page }) => {
  await bothWaysTried(page);
  // the dead ends belong to the saved game: a reload forgets nothing
  await page.getByRole('button', { name: 'Weiter ansehen' }).click();
  await page.waitForTimeout(400); // throttled autosave
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
  await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
  await settle(page);
  await page.locator('[data-action=hint]').click();
  await expect(sheet(page)).toBeVisible();
  const dead = await state(page);
  await page.locator('#stuck-back').click();
  await expect(sheet(page)).toContainText('kein neuer Weg mehr zu finden');
  await expect(sheet(page)).toHaveCount(1);
  await expect(page.locator('#stuck-back')).toHaveCount(0);
  await expectFits(page);
  await rest(page);
  expect((await state(page)).piles).toEqual(dead.piles);
  for (const name of ['Partie neu starten', 'Neues Spiel', 'Zug zurücknehmen', 'Weiter ansehen']) await expect(sheet(page).getByRole('button', { name })).toBeEnabled();
  await sheet(page).getByRole('button', { name: 'Zug zurücknehmen' }).click();
  await settle(page);
  expect(pile(await state(page), 't1').at(-1)).toBe(C5);
});

test('a double tap on the button does no harm when nothing is found', async ({ page }) => {
  await bothWaysTried(page);
  await page.waitForTimeout(400); // the sheet stands
  const dead = await state(page);
  const b = (await page.locator('#stuck-back').boundingBox())!;
  const at = [0.25, 0.75].map((f) => ({ x: b.x + b.width * f, y: b.y + b.height / 2 }));
  // twice in one breath: the search ends in between and the next sheet stands under the finger
  await page.touchscreen.tap(at[0]!.x, at[0]!.y);
  await expect(sheet(page)).toContainText('kein neuer Weg mehr zu finden');
  await page.touchscreen.tap(at[0]!.x, at[0]!.y);
  await page.touchscreen.tap(at[1]!.x, at[1]!.y);
  await page.waitForTimeout(600);
  await expect(sheet(page)).toHaveCount(1);
  const after = await state(page);
  expect(after.moves).toBe(dead.moves);
  expect(after.piles).toEqual(dead.piles);
  // even a slow second tap, anywhere on the old button, never meets one that throws the game away
  const under = await page.evaluate(
    ({ x, y, width, height }) => [0.1, 0.5, 0.9].flatMap((fx) => [0.02, 0.25, 0.5, 0.75, 0.98].map((fy) => document.elementFromPoint(x + width * fx, y + height * fy)?.closest('button')?.textContent ?? '')),
    b,
  );
  for (const name of under) expect(['', 'Zug zurücknehmen', 'Weiter ansehen']).toContain(name);
});

test('a double tap that finds a way does not play a card with its second tap', async ({ page }) => {
  await openGame(page);
  await load(page, fork());
  const p = await cardPoint(page, C5);
  await tapCard(page, S5);
  await expect(sheet(page)).toBeVisible();
  // the tap on the board comes in the very frame in which the sheet is gone
  await page.evaluate(async ({ x, y }) => {
    document.querySelector<HTMLButtonElement>('#stuck-back')!.click();
    while (document.querySelector('dialog[open]')) await new Promise(requestAnimationFrame);
    const el = document.querySelector('.board')!;
    for (const type of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, isPrimary: true, pointerId: 7, pointerType: 'touch', bubbles: true }));
  }, p);
  await expect(page.locator(`.board .card.hint[data-card="${C5}"]`)).toHaveCount(1);
  expect(pile(await state(page), 't2').at(-1)).toBe(H6);
  await expect(page.locator('[data-action=redo]')).toBeEnabled();
  // a moment later the board takes taps again
  await rest(page);
  await tapCard(page, C5);
  expect(pile(await state(page), 't2').at(-1)).toBe(C5);
});

test('the message counts like "Züge" (automatic moves too), stays readable and goes with the next hint', async ({ page }) => {
  // ♠5 uncovers ♠A, which goes home by itself: two moves in one undo step
  await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ v: 1, global: { autoPlay: 'safe' }, games: {} })), PREFIX + 'settings');
  await openGame(page);
  await load(page, fork(['#2c', '#As', '5s']));
  await tapCard(page, S5);
  await expect(sheet(page)).toBeVisible();
  await expect(page.locator('[data-hud=moves]')).toHaveText('2');
  await page.locator('#stuck-back').click();
  await expect(sheet(page)).toHaveCount(0);
  const msg = page.locator('.toast');
  await expect(msg).toHaveText('2 Züge zurückgenommen. „Tipp“ zeigt dir den anderen Weg.');
  await expect(page.locator('[data-hud=moves]')).toHaveText('0');
  await page.waitForTimeout(3400); // the first hint is over
  await expect(page.locator('.hint-layer')).toHaveCount(0);
  await expect(msg).toBeVisible();
  await page.locator('[data-action=hint]').click();
  await expect(msg).toHaveCount(0);
  await expect(page.locator(`.board .card.hint[data-card="${C5}"]`)).toHaveCount(1);
});
