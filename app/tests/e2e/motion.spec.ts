/** Phase 1b motion (design.md §3): deal, drag, magnet, hint, sheets, win — and that interrupting any of it leaves a consistent board. */
import { expect, test, type Page } from '@playwright/test';
import { newDeck, type CardId } from '../../src/engine/card';
import { shuffledDeckV1 } from '../../src/engine/rng';
import { c } from '../unit/helpers';
import { cardPoint, isUp, load, nearWon, openGame, pile, position, presetSettings, settle, state, touchDrag } from './helpers';

const KS = c('Ks');
const QH = c('Qh');
const JC = c('Jc');
const C2 = c('2c');
/** t0: K♠ · t1: (2♣) Q♥ · t2: (3♣ 4♣) J♣ · t3: 10♥ */
const SETUP = position({ t0: ['Ks'], t1: ['#2c', 'Qh'], t2: ['#3c', '#4c', 'Jc'], t3: ['10h'] }, { started: true });

type Hook = { __solitaire: { audit(): string[]; idle(): boolean; ready(): Promise<void>; version(): number } };
const audit = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as Hook).__solitaire.audit());
const idleNow = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as Hook).__solitaire.idle());

async function bootNoSettle(page: Page, deal: number): Promise<void> {
  await page.goto(`/?test=1#/play/klondike?deal=${deal}`);
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
  await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
}

/** Raw touch helpers (CDP), to stop in the middle of a gesture. */
async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  return {
    start: (x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x, y) }),
    move: (x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, y) }),
    end: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    detach: () => cdp.detach(),
  };
}

test.describe('motion', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('deal: real dealing order, 24 ms apart; a tap skips to the end and does nothing else', async ({ page }) => {
    const deal = 4711;
    await bootNoSettle(page, deal);
    const delays = await page.evaluate(() =>
      document
        .getAnimations()
        .map((a) => ({ el: (a.effect as KeyframeEffect).target as HTMLElement, delay: Number(a.effect?.getTiming().delay ?? 0) }))
        .filter((x) => x.el?.classList.contains('card') && x.el.dataset.card)
        .map((x) => [Number(x.el.dataset.card), x.delay] as const),
    );
    expect(delays.length).toBe(28);
    const order = delays.slice().sort((a, b) => a[1] - b[1]);
    const deck = shuffledDeckV1(deal, newDeck(1));
    const expected: CardId[] = [];
    for (let i = 0; i < 28; i++) expected.push(deck.pop() as CardId);
    expect(order.map(([card]) => card)).toEqual(expected);
    order.forEach(([, d], i) => expect(d).toBe(i * 24));

    // tap a column mid-deal: the deal jumps to its end; the tap itself plays nothing
    const box = await page.locator('.slot[data-pile="t6"]').boundingBox();
    await page.touchscreen.tap((box?.x ?? 0) + 10, (box?.y ?? 0) + 10);
    expect(await idleNow(page)).toBe(true);
    expect(await audit(page)).toEqual([]);
    expect((await state(page)).moves).toBe(0);
  });

  test('a movable card lifts at once on pointer down (scale 1.04, lifted shadow)', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    const t = await touch(page);
    const p = await cardPoint(page, JC, 0.4);
    await t.start(p.x, p.y);
    await page.waitForTimeout(150);
    const lifted = await page.locator(`[data-card="${JC}"]`).evaluate((e) => ({ tr: (e as HTMLElement).style.transform, cls: e.className, shadow: getComputedStyle(e, '::after').opacity }));
    expect(lifted.tr).toContain('scale(1.04)');
    expect(lifted.cls).toContain('dragging');
    expect(Number(lifted.shadow)).toBeGreaterThan(0.5);
    await t.end();
    await t.detach();
    await settle(page);
    expect(await audit(page)).toEqual([]);
    expect((await state(page)).moves).toBe(1); // it was a tap: J♣ went onto Q♥
  });

  test('magnet: a drop near the target snaps even with little overlap; invalid drop springs back without a toast', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    // the finger ends half a card right of Q♥'s landing spot: little overlap, but within the magnet
    const q = await page.locator(`[data-card="${QH}"]`).boundingBox();
    const j = await cardPoint(page, JC, 0.4);
    if (!q) throw new Error('no Q♥');
    const L = await page.evaluate(() => (window as unknown as { __solitaire: { layout(): { cw: number; ch: number } } }).__solitaire.layout());
    // grab point is 0.4·ch below the card top; landing spot is ~0.28·ch below Q♥'s top
    const target = { x: q.x + q.width / 2 + 0.35 * L.cw, y: q.y + 0.28 * L.ch + 0.4 * L.ch };
    // drag (touch lift raises the card up to 30 px above the finger: compensate)
    const lift = Math.min(L.ch * 0.32, 30);
    await touchDrag(page, j, { x: target.x, y: target.y + lift });
    let s = await state(page);
    expect(pile(s, 't1')).toEqual([C2, QH, JC]);
    expect(await audit(page)).toEqual([]);

    // invalid: Q♥ (with J♣) onto 10♥ → back home, no toast
    await touchDrag(page, await cardPoint(page, QH, 0.1), await cardPoint(page, c('10h'), 0.5));
    s = await state(page);
    expect(pile(s, 't1')).toEqual([C2, QH, JC]);
    await expect(page.locator('.toast')).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });

  test('target preview: the best valid target is outlined while dragging', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    const t = await touch(page);
    const from = await cardPoint(page, JC, 0.4);
    const to = await cardPoint(page, QH, 0.9);
    await t.start(from.x, from.y);
    for (let i = 1; i <= 8; i++) {
      await t.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(80);
    await expect(page.locator(`[data-card="${QH}"].target-hot`)).toHaveCount(1);
    await t.end();
    await t.detach();
    await settle(page);
    await expect(page.locator('.target-hot, .target')).toHaveCount(0);
  });

  test('interruptions leave a consistent board: undo mid-flight, new game mid-deal, resize, hidden page', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    // undo while the tap move is still flying
    const p = await cardPoint(page, QH, 0.12);
    await page.touchscreen.tap(p.x, p.y);
    expect(await idleNow(page)).toBe(false);
    await page.locator('[data-action=undo]').click();
    await settle(page);
    let s = await state(page);
    expect(pile(s, 't1')).toEqual([C2, QH]);
    expect(isUp(s, C2)).toBe(false);
    expect(await audit(page)).toEqual([]);

    // new game in the middle of the deal (twice in a row)
    await page.evaluate(() => (window as unknown as { __solitaire: { app: { game: { newGame(seed: number): void } } } }).__solitaire.app.game.newGame(77));
    await page.waitForTimeout(200);
    await page.evaluate(() => (window as unknown as { __solitaire: { app: { game: { newGame(seed: number): void } } } }).__solitaire.app.game.newGame(78));
    await page.waitForTimeout(150);
    // the page is hidden mid-deal: everything settles at once (same task)
    const hidden = await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      const out = (window as unknown as Hook).__solitaire.audit();
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
      return out;
    });
    expect(hidden).toEqual([]);
    s = await state(page);
    for (let i = 0; i < 7; i++) expect(pile(s, `t${i}`).length).toBe(i + 1);

    // rotation in the middle of a draw and an auto-move sequence
    const stock = await page.locator('.slot[data-pile="stock"]').boundingBox();
    await page.touchscreen.tap((stock?.x ?? 0) + 5, (stock?.y ?? 0) + 5);
    const vp = page.viewportSize();
    if (!vp) throw new Error('no viewport');
    // two frames: the ResizeObserver reports the new size before "idle" is asked (under load
    // the check could otherwise run before the board even knows it was resized)
    const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await frames();
    await settle(page);
    expect(await audit(page)).toEqual([]);
    await page.setViewportSize(vp);
    await frames();
    await settle(page);
    expect(await audit(page)).toEqual([]);
  });

  test('a drag is cancelled cleanly by a dialog opening and by a resize', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    const t = await touch(page);
    const from = await cardPoint(page, JC, 0.4);
    await t.start(from.x, from.y);
    for (let i = 1; i <= 5; i++) {
      await t.move(from.x - i * 12, from.y + i * 10);
      await page.waitForTimeout(16);
    }
    // a keyboard shortcut (hint) arrives while the finger is down: the drag ends, cards go home
    await page.keyboard.press('h');
    await t.move(from.x - 80, from.y + 80);
    await t.end();
    await t.detach();
    await page.evaluate(() => (window as unknown as { __solitaire: { app: { game: { settle(): boolean } } } }).__solitaire.app.game.settle());
    await settle(page);
    expect((await state(page)).moves).toBe(0);
    expect(await audit(page)).toEqual([]);
  });

  /** t0: … K♥ · t1: … Q♠ J♥ 10♠ · t2: K♣: the run goes onto K♥. */
  const RUN = position(
    { t0: ['#As', '#2h', 'Kh'], t1: ['#3h', '#4h', 'Qs', 'Jh', '10s'], t2: ['Kc'], t3: ['7d'], t4: ['#Kd', '9s'], t5: ['#5h', '6s'], t6: ['#6h', '#7h', '4c'] },
    { started: true },
  );
  type R = { x: number; y: number; w: number; h: number };
  const rects = (page: Page, sel: string): Promise<R[]> =>
    page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })), sel);
  const near = (a: R, b: R): void => {
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} / ${b[k]}`).toBeLessThan(1);
  };

  test('hint: one outline around the run, one glides to the place where the cards then really lie; no card copies', async ({ page }) => {
    await openGame(page);
    await load(page, RUN);
    const cards = await page.locator('.board .card').count();
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.hint-layer .hint-to')).toHaveCount(1);
    expect(await page.locator('.board .card').count()).toBe(cards);
    expect(await page.locator('.card.hint').count()).toBe(4); // the run and the King
    // it glides: an animation on the dashed outline (and the fade that waits on the layer), none on a card
    expect(await page.evaluate(() => document.getAnimations().map((x) => (x.effect as KeyframeEffect).target as Element).filter((e) => e.closest('.board')).map((e) => e.getAttribute('class')).sort())).toEqual(['hint-layer', 'hint-to']);
    await page.waitForFunction(() => (window as unknown as Hook).__solitaire.idle());
    const [from, ...more] = await rects(page, '.hint-from');
    expect(more).toEqual([]); // one frame for three cards
    const [q, ten] = [(await rects(page, `[data-card="${c('Qs')}"]`))[0]!, (await rects(page, `[data-card="${c('10s')}"]`))[0]!];
    near(from!, { x: q.x, y: q.y, w: q.w, h: ten.y + ten.h - q.y });
    const to = (await rects(page, '.hint-to'))[0]!;
    // K♥'s strip is lit and stays readable above the landing outline
    const [base, k] = [(await rects(page, '.hint-base'))[0]!, (await rects(page, `[data-card="${c('Kh')}"]`))[0]!];
    near(base, { x: k.x, y: k.y, w: k.w, h: to.y - k.y });

    // a tap on the lit run plays the hint, and the cards come to rest exactly in the dashed outline
    const p = await cardPoint(page, c('Qs'));
    await page.touchscreen.tap(p.x, p.y);
    await settle(page);
    await expect(page.locator('.hint-layer, .card.hint')).toHaveCount(0);
    expect(pile(await state(page), 't0').slice(-3)).toEqual([c('Qs'), c('Jh'), c('10s')]);
    const [q2, ten2] = [(await rects(page, `[data-card="${c('Qs')}"]`))[0]!, (await rects(page, `[data-card="${c('10s')}"]`))[0]!];
    near(to, { x: q2.x, y: q2.y, w: q2.w, h: ten2.y + ten2.h - q2.y });
    expect(await audit(page)).toEqual([]);
  });

  test('hint: the outlines go by themselves; the board under them takes every touch', async ({ page }) => {
    await openGame(page);
    await load(page, RUN);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.hint-layer')).toHaveCount(1);
    expect(await page.locator('.hint-layer').evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
    // long enough to look at it, then it fades instead of vanishing
    const fade = await page.locator('.hint-layer').evaluate((e) => {
      const f = e.getAnimations()[0]!.effect as KeyframeEffect;
      return { end: f.getComputedTiming().endTime, frames: f.getKeyframes().map((k) => k.opacity) };
    });
    expect(fade).toEqual({ end: 3000, frames: ['1', '0'] });
    await expect(page.locator('.hint-layer, .card.hint')).toHaveCount(0, { timeout: 5000 });
    expect(await audit(page)).toEqual([]);
    // the hint again, then a rotation: the outlines follow the new layout
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.hint-to')).toHaveCount(1);
    const v = page.viewportSize()!;
    await page.setViewportSize({ width: v.width - 24, height: v.height });
    await expect
      .poll(async () => {
        const [a, b] = [(await rects(page, '.hint-from'))[0], (await rects(page, `[data-card="${c('Qs')}"]`))[0]];
        return !a || (!!b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1);
      })
      .toBe(true);
  });

  test('hint with reduced motion: the same outlines at once, nothing glides', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGame(page);
    await load(page, RUN);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.hint-to')).toHaveCount(1);
    await expect(page.locator('.hint-from')).toHaveCount(1);
    await expect(page.locator('.hint-base')).toHaveCount(1);
    expect(await page.evaluate(() => document.querySelector('.hint-layer')!.getAnimations({ subtree: true }).length)).toBe(0);
    const [to, k] = [(await rects(page, '.hint-to'))[0]!, (await rects(page, `[data-card="${c('Kh')}"]`))[0]!];
    expect(Math.abs(to.x - k.x)).toBeLessThan(1);
    expect(to.y).toBeGreaterThan(k.y);
  });

  test('foundation landing pulses and ripples; the king sweeps; win celebration cleans up on a new game', async ({ page }) => {
    await openGame(page);
    await load(page, nearWon());
    // move K♠ by tap: lands on its foundation
    const p = await cardPoint(page, KS, 0.3);
    await page.touchscreen.tap(p.x, p.y);
    // after the flight (≤ 320 ms): ring ripple from the slot (running) and the sweep on the king
    await expect
      .poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.slot .ripple')].some((r) => r.getAnimations().length > 0)), { intervals: [20] })
      .toBe(true);
    expect(await page.locator('.card .sweep').count()).toBe(1);
    await settle(page);
    await page.locator('[data-action=autocomplete]').click();
    await expect(page.locator('canvas.celebrate')).toHaveCount(1, { timeout: 5000 });
    await expect(page.locator('.card.win')).toHaveCount(52);
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 5000 });
    await page.locator('#win-new').click();
    await settle(page);
    expect(await page.locator('canvas.celebrate, .card.win').count()).toBe(0);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await audit(page)).toEqual([]);
  });

  test('reduced motion: win goes straight to the sheet, no rosette, no particles', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGame(page);
    await load(page, nearWon());
    await page.locator('[data-action=autocomplete]').click();
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible();
    expect(await page.locator('canvas.celebrate, .card.win').count()).toBe(0);
    const tr = await page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => 'transform' in k)).length);
    expect(tr).toBe(0);
  });

  test('a menu opened during the celebration: the win sheet waits until it is closed (no stacked sheets)', async ({ page }) => {
    await openGame(page);
    await load(page, nearWon());
    await page.locator('[data-action=autocomplete]').click();
    await expect(page.locator('.card.win')).toHaveCount(52, { timeout: 5000 });
    await page.locator('[data-action=menu]').click();
    await expect(page.locator('dialog[data-dialog=menu]')).toBeVisible();
    await page.waitForTimeout(2200); // well past the moment the win sheet would open
    expect(await page.locator('dialog[open]').evaluateAll((ds) => ds.map((d) => d.getAttribute('data-dialog')))).toEqual(['menu']);
    await page.locator('#menu-close').click();
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible();
    expect(await page.locator('dialog[open]').count()).toBe(1);
  });

  test('undo mid-flight: the card turns back from where it is drawn (no jump to the end first)', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    const start = await page.locator(`[data-card="${QH}"]`).boundingBox();
    const p = await cardPoint(page, QH, 0.12);
    await page.touchscreen.tap(p.x, p.y);
    const r = await page.evaluate(
      async ([card, sx, sy]) => {
        const el = document.querySelector(`[data-card="${card}"]`) as HTMLElement;
        const frame = (): Promise<void> => new Promise((res) => requestAnimationFrame(() => res()));
        await frame();
        await frame();
        const a = el.getBoundingClientRect();
        (window as unknown as { __solitaire: { app: { game: { undo(): void } } } }).__solitaire.app.game.undo();
        // the reverse flight starts where the card was drawn (the old code snapped it to the end first)
        const b = el.getBoundingClientRect();
        await frame();
        const c2 = el.getBoundingClientRect();
        return { before: Math.hypot(a.x - sx, a.y - sy), at: Math.hypot(b.x - sx, b.y - sy), after: Math.hypot(c2.x - sx, c2.y - sy) };
      },
      [QH, start?.x ?? 0, start?.y ?? 0] as const,
    );
    expect(r.before).toBeGreaterThan(1); // it was on its way
    expect(Math.abs(r.at - r.before)).toBeLessThan(3); // the reverse flight starts there
    expect(r.after).toBeLessThanOrEqual(r.before + 2); // and heads back
    await settle(page);
    expect(pile(await state(page), 't1')).toEqual([C2, QH]);
    expect(await audit(page)).toEqual([]);
  });

  test('a slipped tap (just past the drag threshold, quick, no target) still plays the tap move', async ({ page }) => {
    await openGame(page);
    await load(page, SETUP);
    const t = await touch(page);
    const from = await cardPoint(page, QH, 0.12);
    await t.start(from.x, from.y);
    await t.move(from.x + 5, from.y + 1);
    await t.move(from.x + 11, from.y + 2); // past the 8 px drag threshold, under 12 px
    await t.end();
    await t.detach();
    await settle(page);
    expect(pile(await state(page), 't0')).toEqual([KS, QH]);
    expect(await audit(page)).toEqual([]);
  });

  test('reduced motion: the "nope" flash counts as busy until it is gone (idle and audit agree)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGame(page);
    // every column taken: 2♥ has nowhere to go
    await load(page, position({ t0: ['Ks'], t1: ['Kh'], t2: ['Kd'], t3: ['Kc'], t4: ['Qs'], t5: ['Qc'], t6: ['2h'] }, { started: true }));
    const p = await cardPoint(page, c('2h'), 0.12);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.locator('.card.nope')).toHaveCount(1);
    expect(await idleNow(page)).toBe(false);
    await settle(page);
    expect(await audit(page)).toEqual([]);
  });

  test('bottom sheet: a short pull springs back, a long pull closes it (Back still works)', async ({ page }, info) => {
    test.skip(info.project.name === 'phone-landscape', 'the sheet is too short to pull on a 360 px tall screen');
    await openGame(page);
    await page.locator('[data-action=menu]').click();
    const sheet = page.locator('dialog[data-dialog=menu]');
    await expect(sheet).toBeVisible();
    await page.waitForFunction(() => (document.querySelector('dialog[data-dialog=menu]') as HTMLElement).getAnimations().length === 0);
    const b = await sheet.boundingBox();
    if (!b) throw new Error('no sheet');
    const t = await touch(page);
    const x = b.x + b.width / 2;
    const y = b.y + 12; // grabber area
    // short and slow: stays open
    await t.start(x, y);
    for (let i = 1; i <= 10; i++) {
      await t.move(x, y + i * 2);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(120);
    await t.end();
    await page.waitForTimeout(400);
    await expect(sheet).toBeVisible();
    // long pull: closes, and its history entry is gone (Back now leaves the game)
    await t.start(x, y);
    for (let i = 1; i <= 10; i++) {
      await t.move(x, y + i * b.height * 0.05);
      await page.waitForTimeout(16);
    }
    await t.end();
    await t.detach();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('.sheet-exit')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
  });
});
