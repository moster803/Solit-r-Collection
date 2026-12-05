import { expect, type Page } from '@playwright/test';
import { serializeState, type SerializedState } from '../../src/engine/state';
import { board } from '../unit/helpers';

export const PREFIX = 'solitaire-beta/';

/** Settings written before the app boots (autoPlay off keeps scripted tests exact). */
export async function presetSettings(page: Page, global: Record<string, unknown>): Promise<void> {
  await page.addInitScript(
    ([key, g]) => {
      if (!localStorage.getItem(key as string)) localStorage.setItem(key as string, JSON.stringify({ v: 1, global: g, games: {} }));
    },
    [PREFIX + 'settings', global] as const,
  );
}

/** Opens a game by URL with a given deal (`game` defaults to Klondike) and waits until it is dealt. */
export async function openGame(page: Page, deal = 1234, game = 'klondike'): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/?test=1#/play/${game}?deal=${deal}`);
  await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
  await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
  await expect(page.locator('[data-screen=game]')).toBeVisible();
  await settle(page);
  expect(errors).toEqual([]);
}

/** Waits until no drag/animation is running. */
export async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as { __solitaire: { idle(): boolean } }).__solitaire.idle());
}

export async function state(page: Page): Promise<SerializedState> {
  return page.evaluate(() => (window as unknown as { __solitaire: { state(): unknown } }).__solitaire.state()) as Promise<SerializedState>;
}

export async function load(page: Page, s: SerializedState, opts?: object): Promise<void> {
  const ok = await page.evaluate(([x, o]) => (window as unknown as { __solitaire: { load(a: unknown, b?: object): boolean } }).__solitaire.load(x, o ?? undefined), [s, opts ?? null] as const);
  expect(ok).toBe(true);
  await settle(page);
}

/** Klondike position from readable cards ('#' = face down), rest goes to the stock. */
export function position(spec: Partial<Record<string, string[]>>, extra: Partial<SerializedState> = {}): SerializedState {
  return { ...serializeState(board(spec, { fill: true })), ...extra };
}

/** Everything on the foundations except the four kings, which wait face up in t0…t3. */
export function nearWon(): SerializedState {
  const spec: Record<string, string[]> = { t0: ['Ks'], t1: ['Kh'], t2: ['Kd'], t3: ['Kc'] };
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q'];
  ['s', 'h', 'd', 'c'].forEach((suit, i) => (spec[`f${i}`] = ranks.map((r) => r + suit)));
  return { ...serializeState(board(spec)), moves: 120, started: true, timeMs: 95_000 };
}

/** A point on the visible part of a card (its top strip), in page coordinates. */
export async function cardPoint(page: Page, card: number, fy = 0.12): Promise<{ x: number; y: number }> {
  const box = await page.locator(`[data-card="${card}"]`).boundingBox();
  if (!box) throw new Error(`card ${card} not visible`);
  return { x: box.x + box.width / 2, y: box.y + Math.max(4, box.height * fy) };
}

export async function tapCard(page: Page, card: number, fy = 0.12): Promise<void> {
  const p = await cardPoint(page, card, fy);
  await page.touchscreen.tap(p.x, p.y);
  await settle(page);
}

export async function tapPile(page: Page, pile: string): Promise<void> {
  const box = await page.locator(`.slot[data-pile="${pile}"]`).boundingBox();
  if (!box) throw new Error(`pile ${pile} not visible`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await settle(page);
}

/** Real touch drag via CDP (pointerType 'touch'), in small steps. */
export async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, y) });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(120); // let the lift ease in
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await settle(page);
}

export const pile = (s: SerializedState, id: string): number[] => s.piles[id] ?? [];
export const isUp = (s: SerializedState, c: number): boolean => s.faceUp[c] === '1';
