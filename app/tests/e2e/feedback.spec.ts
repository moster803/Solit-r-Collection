import { expect, test, type Page } from '@playwright/test';
import { c } from '../unit/helpers';
import { PREFIX, cardPoint, load, openGame, position, presetSettings, settle, state, tapCard, tapPile, touchDrag } from './helpers';

/**
 * Sound and vibration (design.md §3): settings, no AudioContext while sound is off, and
 * that the board reports every event at the right moment (and in the right context).
 */

interface FxLog {
  e: string;
  cause: string;
  card: number | null;
  sound: string | null;
  played: boolean;
  vibrate: number[] | null;
}
interface FxHook {
  created: number;
  state: string;
  log: FxLog[];
}

/** Counts AudioContexts and records navigator.vibrate calls, before the app boots. */
async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __ac: number; __vib: unknown[]; AudioContext: typeof AudioContext };
    w.__ac = 0;
    w.__vib = [];
    const Base = w.AudioContext;
    if (Base) {
      w.AudioContext = class extends Base {
        constructor(o?: AudioContextOptions) {
          super(o);
          w.__ac++;
        }
      };
    }
    Object.defineProperty(Navigator.prototype, 'vibrate', {
      configurable: true,
      value(p: number | number[]) {
        w.__vib.push(p);
        return true;
      },
    });
  });
}

const fx = (page: Page): Promise<FxHook> => page.evaluate(() => (window as unknown as { __solitaire: { fx(): FxHook } }).__solitaire.fx());
const clearFx = (page: Page): Promise<void> =>
  page.evaluate(() => {
    (window as unknown as { __solitaire: { clearFx(): void } }).__solitaire.clearFx();
    (window as unknown as { __vib: unknown[] }).__vib.length = 0;
  });
const audioContexts = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __ac: number }).__ac);
const vibrations = (page: Page): Promise<unknown[]> => page.evaluate(() => (window as unknown as { __vib: unknown[] }).__vib.slice());
const events = async (page: Page): Promise<string[]> => (await fx(page)).log.map((x) => `${x.e}/${x.cause}`);
/** The events `act` caused, sorted. */
async function during(page: Page, act: () => Promise<void>): Promise<string[]> {
  await clearFx(page);
  await act();
  return (await events(page)).sort();
}

async function openSettings(page: Page): Promise<void> {
  await page.locator('[data-action=menu]').click();
  await page.locator('#menu-settings').click();
  await expect(page.locator('[data-setting=sound]')).toBeVisible();
}
async function closeSettings(page: Page): Promise<void> {
  await page.locator('#settings-close').click();
  await settle(page);
}

const KS = c('Ks');
const QH = c('Qh');
const JC = c('Jc');
const AH = c('Ah');
/** t0: K♠ · t1: (2♣) Q♥ · t2: (3♣ 4♣) J♣ · t3: A♥ — rest in the stock. */
const SETUP = position({ t0: ['Ks'], t1: ['#2c', 'Qh'], t2: ['#3c', '#4c', 'Jc'], t3: ['Ah'] });

test.describe('Ton und Vibration', () => {
  test.beforeEach(async ({ page }) => {
    await instrument(page);
  });

  test('defaults: sound off (no AudioContext at all), vibration Normal; events still vibrate', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, SETUP);
    await clearFx(page);
    // (a revealed card flips 60 ms after the landing; under load the two may swap: compare sorted)
    // a tap-to-move is ONE buzz (where it lands): no "pick" on the press, the flip is silent too
    expect(await during(page, () => tapCard(page, QH))).toEqual(['flip/player', 'place/player']);
    expect(await vibrations(page)).toEqual([12]);
    expect(await during(page, () => tapPile(page, 'stock'))).toEqual(['draw/player']);
    expect(await vibrations(page)).toEqual([12]);
    expect(await during(page, () => tapCard(page, AH))).toEqual(['foundation/player']);
    expect(await vibrations(page)).toEqual([18]);
    expect((await fx(page)).log.every((x) => !x.played)).toBe(true);

    await openSettings(page);
    await expect(page.locator('[data-setting=sound] [aria-pressed=true]')).toHaveAttribute('data-value', 'false');
    await expect(page.locator('[data-setting=volume] input')).toBeDisabled();
    await expect(page.locator('[data-setting=vibration] [aria-pressed=true]')).toHaveAttribute('data-value', 'normal');
    await closeSettings(page);
    expect(await audioContexts(page)).toBe(0);
    expect((await fx(page)).created).toBe(0);
  });

  test('switching sound on creates one AudioContext from the tap and plays; off again silences it', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, SETUP);
    await openSettings(page);
    await page.locator('[data-setting=sound] [data-value=true]').click();
    await expect(page.locator('[data-setting=volume] input')).toBeEnabled();
    await expect.poll(() => audioContexts(page)).toBe(1);
    await expect.poll(async () => (await fx(page)).state).toBe('running');
    // volume slider: stored when let go
    const slider = page.locator('[data-setting=volume] input');
    await slider.evaluate((el) => {
      const i = el as HTMLInputElement;
      i.value = '40';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('[data-setting=volume] output')).toHaveText('40 %');
    await closeSettings(page);
    const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'settings');
    expect(saved.global).toMatchObject({ sound: true, volume: 0.4 });

    await clearFx(page);
    await tapCard(page, QH);
    const log = (await fx(page)).log;
    expect(log.map((x) => x.e).sort(), JSON.stringify(log)).toEqual(['flip', 'place']);
    expect(log.every((x) => x.played), JSON.stringify(await fx(page))).toBe(true);

    await openSettings(page);
    await page.locator('[data-setting=sound] [data-value=false]').click();
    await closeSettings(page);
    await clearFx(page);
    await tapCard(page, JC);
    expect((await fx(page)).log.some((x) => x.played)).toBe(false);
    expect(await audioContexts(page)).toBe(1);

    // after a reload sound is still on, but no context exists before the first tap
    await page.reload();
    await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
    expect(await audioContexts(page)).toBe(0);
  });

  test('vibration levels scale the patterns; Aus sends nothing', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, SETUP);
    await openSettings(page);
    await clearFx(page);
    await page.locator('[data-setting=vibration] [data-value=strong]').click();
    await expect(page.locator('[data-setting=vibration] [data-value=strong]')).toHaveAttribute('aria-pressed', 'true');
    expect(await vibrations(page)).toEqual([[27, 80, 27]]); // preview: two foundation pulses ×1.5
    await closeSettings(page);
    await clearFx(page);
    await tapCard(page, QH);
    expect(await vibrations(page)).toEqual([18]);

    await openSettings(page);
    await clearFx(page);
    await page.locator('[data-setting=vibration] [data-value=light]').click();
    await expect(page.locator('[data-setting=vibration] [data-value=light]')).toHaveAttribute('aria-pressed', 'true');
    expect(await vibrations(page)).toEqual([[11, 80, 11]]); // "Leicht" is still felt
    await closeSettings(page);
    await clearFx(page);
    await tapCard(page, AH);
    expect(await vibrations(page)).toEqual([11]);

    await openSettings(page);
    await page.locator('[data-setting=vibration] [data-value=off]').click();
    await expect(page.locator('[data-setting=vibration] [data-value=off]')).toHaveAttribute('aria-pressed', 'true');
    await closeSettings(page);
    await clearFx(page);
    await tapCard(page, JC);
    expect(await vibrations(page)).toEqual([]);
    const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'settings');
    expect(saved.global).toMatchObject({ vibration: 'off', haptics: false });
    expect(await audioContexts(page)).toBe(0);
  });

  test('invalid moves say "nope"; undo is quiet (soft place, no buzz); deal never buzzes', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, SETUP);
    await clearFx(page);
    // invalid drag: J♣ onto K♠ (dropped away from its own pile)
    await touchDrag(page, await cardPoint(page, JC, 0.4), await cardPoint(page, KS, 0.6));
    expect(await events(page)).toEqual(['pick/player', 'nope/player']);
    expect(await vibrations(page)).toEqual([10, [10, 40, 10]]);
    // a drag put back onto its own pile is not an error
    await clearFx(page);
    const p = await cardPoint(page, JC, 0.4);
    await touchDrag(page, p, { x: p.x + 4, y: p.y + 40 });
    expect(await events(page)).toEqual(['pick/player']);

    await tapCard(page, QH);
    await clearFx(page);
    await page.locator('[data-action=undo]').click();
    await settle(page);
    expect((await events(page)).sort()).toEqual(['flip/undo', 'place/undo']);
    expect(await vibrations(page)).toEqual([]);

    await clearFx(page);
    await page.locator('[data-action=new]').click();
    await page.locator('#confirm-yes').click();
    await settle(page);
    expect(await events(page)).toEqual(['deal/deal']);
    expect(await vibrations(page)).toEqual([]);
  });

  test('a quick second tap does not swallow the landing sound of a card still in flight', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, SETUP);
    await clearFx(page);
    const q = await cardPoint(page, QH);
    const j = await cardPoint(page, JC);
    await page.touchscreen.tap(q.x, q.y);
    await page.touchscreen.tap(j.x, j.y); // Q♥ is still flying: the press settles it
    await settle(page);
    const log = await events(page);
    // (the two picks may be one: the same event within 40 ms plays once)
    expect(log.filter((e) => e === 'place/player')).toHaveLength(2);
    expect((await state(page)).moves).toBe(2);
  });

  test('reduced motion: every event still fires (sound/vibration do not depend on motion)', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', animation: 'off' });
    await openGame(page);
    await load(page, SETUP);
    expect(await during(page, () => tapCard(page, QH))).toEqual(['flip/player', 'place/player']);
    expect(await during(page, () => tapPile(page, 'stock'))).toEqual(['draw/player']);
    expect(await during(page, () => tapCard(page, AH))).toEqual(['foundation/player']);
  });

  test('an invalid tap is ONE "nope" buzz (the press lifts silently)', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    await load(page, position({ t0: ['Ks'], t1: ['Kh'], t2: ['Kd'], t3: ['Kc'], t4: ['Qs'], t5: ['Qc'], t6: ['5h'] }));
    // 5♥ can go nowhere (no black 6, no ♥ foundation)
    expect(await during(page, () => tapCard(page, c('5h')))).toEqual(['nope/player']);
    expect(await vibrations(page)).toEqual([[10, 40, 10]]);
  });

  test('turning the stock over plays a short riffle ("recycle"), one buzz', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    const s = position({ t0: ['Ks'], t1: ['#2c', 'Qh'], t2: ['#3c', '#4c', 'Jc'], t3: ['Ah'] });
    const stock = s.piles.stock ?? [];
    const up = s.faceUp.split('');
    for (const x of stock) up[x] = '1';
    await load(page, { ...s, piles: { ...s.piles, stock: [], waste: stock.slice().reverse() }, faceUp: up.join(''), moves: 30, started: true });
    expect(await during(page, () => tapPile(page, 'stock'))).toEqual(['recycle/player']);
    expect((await fx(page)).log[0]?.sound).toBe('recycle');
    expect(await vibrations(page)).toEqual([12]);
    // undone: a soft "place", no buzz
    expect(await during(page, async () => (await page.locator('[data-action=undo]').click(), await settle(page)))).toEqual(['draw/undo']);
    expect((await fx(page)).log[0]?.sound).toBe('place');
    expect(await vibrations(page)).toEqual([]);
  });

  test('volume 0 counts as off: no AudioContext is made for silence', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', sound: true, volume: 0 });
    await openGame(page);
    await load(page, SETUP);
    await tapCard(page, QH);
    await tapPile(page, 'stock');
    expect(await audioContexts(page)).toBe(0);
  });

  test('the AudioContext is suspended after a silent while and the next tap wakes it', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off', sound: true });
    await openGame(page);
    await load(page, SETUP);
    await tapPile(page, 'stock'); // the tap creates and starts the context
    await expect.poll(async () => (await fx(page)).state).toBe('running');
    await page.evaluate(() => ((window as unknown as { __solitaire: { app: { fx: { sound: { idleMs: number } } } } }).__solitaire.app.fx.sound.idleMs = 300));
    await tapPile(page, 'stock'); // a sound: the (short) idle countdown starts
    await expect.poll(async () => (await fx(page)).state, { timeout: 5000 }).toBe('suspended');
    // back to the normal countdown, so the woken context stays awake while it is checked
    await page.evaluate(() => ((window as unknown as { __solitaire: { app: { fx: { sound: { idleMs: number } } } } }).__solitaire.app.fx.sound.idleMs = 30_000));
    await clearFx(page);
    await tapCard(page, QH);
    await expect.poll(async () => (await fx(page)).state).toBe('running');
    expect(await audioContexts(page)).toBe(1);
    await clearFx(page);
    await tapCard(page, JC);
    expect((await fx(page)).log.some((x) => x.played)).toBe(true);
  });

  test('auto-complete: rising foundation notes without vibration, then the win', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page);
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J'];
    const spec: Record<string, string[]> = { t0: ['Ks', 'Qh'], t1: ['Kh', 'Qs'], t2: ['Kd', 'Qc'], t3: ['Kc', 'Qd'] };
    ['s', 'h', 'd', 'c'].forEach((suit, i) => (spec[`f${i}`] = ranks.map((r) => r + suit)));
    await load(page, { ...position(spec), moves: 100, started: true });
    await clearFx(page);
    await page.locator('[data-action=autocomplete]').click();
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
    const log = (await fx(page)).log;
    const notes = log.filter((x) => x.e === 'foundation');
    expect(notes.length).toBe(8);
    expect(notes.every((x) => x.cause === 'auto')).toBe(true);
    // one roll per king; two kings landing in the same 40 ms (a janky frame) roll once
    const rolls = log.filter((x) => x.e === 'suitComplete');
    expect(rolls.length).toBeGreaterThanOrEqual(1);
    expect(rolls.length).toBeLessThanOrEqual(4);
    expect(rolls.every((x) => x.card !== null && x.card % 13 === 12)).toBe(true);
    expect(log.at(-1)?.e).toBe('win');
    // only the win buzzes
    expect(await vibrations(page)).toEqual([[30, 60, 30, 60, 80]]);
  });
});
