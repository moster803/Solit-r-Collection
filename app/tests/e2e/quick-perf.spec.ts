/** Phase 6: speed of the quick games (docs/analyse/schnelle-spiele.md §16.4 step 5). The launcher budget is in launcher.spec.ts. */
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_OPTIONS } from '../../src/games/tripeaks/options';
import { pileIds } from '../../src/games/tripeaks/rules';
import { load, openGame, presetSettings, settle, state } from './helpers';
import { audit, golden as g, quickPos } from './quick-helpers';

type W = Window & { __lt: number[]; __gaps: number[]; __run: boolean; __playMs: number[] };

/** Ten base cards 2♥…B♥ on ♠A: a chain of ten taps, every second one turns a card above. */
const DOWN = ['AC', '2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', 'TC', 'JC', 'QC', 'KC', 'AD', '2D', '3D', '4D', '5D'];
const BASE = ['2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH'];
const spec: Record<string, string[]> = { waste: ['AS'] };
DOWN.forEach((c, i) => (spec[`p${i}`] = ['#' + c]));
BASE.forEach((c, i) => (spec[`p${18 + i}`] = [c]));
const CHAIN10 = quickPos(pileIds(DEFAULT_OPTIONS), spec);

async function throttle(page: Page, rate: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return cdp;
}

test.describe('quick games: speed', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
  });

  for (const game of ['tripeaks', 'golf', 'pyramid'] as const) {
    test(`${game}: opening it from the launcher at 4× CPU has no long task over 200 ms; hint < 5 ms, isOver < 1 ms`, async ({ page }) => {
      await presetSettings(page, { autoPlay: 'off' });
      await page.addInitScript(() => {
        const w = window as unknown as W;
        w.__lt = [];
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) w.__lt.push(Math.round(e.duration));
        }).observe({ type: 'longtask', buffered: true });
      });
      // a cold open (fresh page) three times; the best of them counts (other test workers share the CPU)
      const worst: number[] = [];
      let cdp = await throttle(page, 1);
      for (let i = 0; i < 3 && !(worst.length && Math.min(...worst) < 200); i++) {
        await page.goto('about:blank');
        await page.goto('/?test=1#/');
        await page.evaluate(() => (window as unknown as { __solitaire: { ready(): Promise<void> } }).__solitaire.ready());
        await page.waitForTimeout(300);
        cdp = await throttle(page, 4);
        await page.evaluate(() => ((window as unknown as W).__lt = []));
        await page.locator(`.tile[data-game=${game}] [data-action=play]`).click();
        await expect(page.locator('[data-screen=game]')).toBeVisible();
        await settle(page);
        await page.waitForTimeout(300);
        worst.push(Math.max(0, ...(await page.evaluate(() => (window as unknown as W).__lt.slice()))));
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      }
      expect(Math.min(...worst), `longest task per open: ${worst.join(', ')}`).toBeLessThan(200);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      // hint planner and end test on the fresh deal (median of 25 calls; the first ones warm up the JIT)
      const t = await page.evaluate(() => {
        const sg = (window as unknown as { __solitaire: { app: { game: { game: { hintPlan(s: unknown, o: unknown): unknown; isOver(s: unknown, o: unknown): boolean }; session: { state: unknown; opts: unknown } } } } }).__solitaire.app.game;
        const { state, opts } = sg.session;
        const med = (f: () => void) => {
          const xs: number[] = [];
          for (let i = 0; i < 25; i++) {
            const a = performance.now();
            f();
            xs.push(performance.now() - a);
          }
          return xs.sort((a, b) => a - b)[12] as number;
        };
        return { hint: med(() => sg.game.hintPlan(state, opts)), over: med(() => sg.game.isOver(state, opts)) };
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      expect(t.hint).toBeLessThan(5);
      expect(t.over).toBeLessThan(1);
    });
  }

  test('a chain of ten taps: no dropped frames; at 4× CPU no long task and every move under 50 ms', async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
    await openGame(page, 1, 'tripeaks');
    const run = async (rate: number) => {
      await load(page, CHAIN10);
      const cdp = await throttle(page, rate);
      const pts: { x: number; y: number }[] = [];
      for (const c of BASE) {
        const b = await page.locator(`[data-card="${g(c)}"]`).boundingBox();
        pts.push({ x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 });
      }
      await page.evaluate(() => {
        const w = window as unknown as W & { __solitaire: { app: { game: { play(m: unknown, v?: unknown): boolean } } } };
        const gs = w.__solitaire.app.game as { play(m: unknown, v?: unknown): boolean; timed?: true };
        w.__playMs = [];
        if (!gs.timed) {
          const orig = gs.play.bind(gs);
          gs.timed = true;
          gs.play = (m: unknown, v?: unknown) => {
            const a = performance.now();
            const r = orig(m, v);
            w.__playMs.push(performance.now() - a);
            return r;
          };
        }
        w.__lt = [];
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) w.__lt.push(Math.round(e.duration));
        }).observe({ type: 'longtask' });
        w.__gaps = [];
        w.__run = true;
        let last = performance.now();
        const f = (t: number) => {
          w.__gaps.push(t - last);
          last = t;
          if (w.__run) requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      for (const p of pts) {
        await page.touchscreen.tap(p.x, p.y);
        await page.waitForTimeout(150);
      }
      await settle(page);
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const w = window as unknown as W;
        w.__run = false;
        return { gaps: w.__gaps.slice(1), lt: w.__lt.slice(), play: w.__playMs.slice() };
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      expect((await state(page)).counters.chain).toBe(10);
      expect(r.play).toHaveLength(10);
      // taps 150 ms apart land on flights still under way: afterwards the DOM agrees with the model
      expect(await audit(page)).toEqual([]);
      return r;
    };
    // a dropped frame = a gap of two frames or more; one stray hiccup of the shared test machine is tolerated
    const smooth = (r: Awaited<ReturnType<typeof run>>) => r.gaps.filter((x) => x > 30).length <= 1;
    const fast = (r: Awaited<ReturnType<typeof run>>) => !r.lt.length && Math.max(...r.play) < 50;
    // each measurement up to three times, the first good one counts: other test workers share the CPU
    // (review R4: two 61 ms long tasks once while the machine was busy; the limits stay as they are)
    for (const rate of [1, 4]) {
      const ok = rate === 1 ? smooth : fast;
      let r = await run(rate);
      for (let i = 1; i < 3 && !ok(r); i++) r = await run(rate);
      if (rate === 1) {
        expect(r.gaps.filter((x) => x > 30).length, `frame gaps: ${r.gaps.map((x) => x.toFixed(0)).join(' ')}`).toBeLessThanOrEqual(1);
      } else {
        expect(r.lt, 'long tasks').toEqual([]);
        expect(Math.max(...r.play), `moves: ${r.play.map((x) => x.toFixed(1)).join(', ')}`).toBeLessThan(50);
      }
    }
  });
});
