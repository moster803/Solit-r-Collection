/** Phase 5: Spider in the app (docs/analyse/spider.md §18 "Integration"). */
import { expect, test, type Page } from '@playwright/test';
import { serializeState, type SerializedState } from '../../src/engine/state';
import { deal } from '../../src/games/spider/deal';
import { FOUNDATIONS, TABLEAU } from '../../src/games/spider/rules';
import { opts, sc, sp, type SpBoardOpts } from '../unit/spider-helpers';
import { DEAL4_FILL, DEAL66_4SUITS, DEAL8 } from '../unit/spider-positions';
import { PREFIX, cardPoint, load, openGame, pile, presetSettings, settle, state, tapCard, tapPile, touchDrag } from './helpers';

type FxLog = { e: string; cause: string; card: number | null; vibrate: number[] | null };
type Hook = {
  __solitaire: {
    audit(): string[];
    idle(): boolean;
    ready(): Promise<void>;
    clearFx(): void;
    fx(): { log: FxLog[] };
    layout(): { cw: number; orientation: string; piles: Record<string, { slot: { x: number; y: number; w: number; h: number }; cards: { x: number; y: number }[] }> };
  };
};
const audit = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as Hook).__solitaire.audit());
const clearFx = (page: Page) => page.evaluate(() => (window as unknown as Hook).__solitaire.clearFx());
const fxLog = (page: Page): Promise<FxLog[]> => page.evaluate(() => (window as unknown as Hook).__solitaire.fx().log);
const layout = (page: Page) => page.evaluate(() => (window as unknown as Hook).__solitaire.layout());
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const toastText = (page: Page) => page.locator('[data-toast=msg]');
const clearToast = (page: Page) => page.evaluate(() => document.querySelectorAll('[data-toast=msg]').forEach((e) => e.remove()));

/**
 * A Spider position from readable cards (`sc` notation, '#' = face down). The first `stock`
 * cards not mentioned go face down into the stock; all others round robin face down under the
 * `fill` columns (default: every mentioned column), so the state holds all 104 cards.
 */
function spPos(spec: Partial<Record<string, string[]>>, o: SpBoardOpts & { fill?: string[]; stock?: number } = {}): SerializedState {
  const s = sp(spec, o.runs ? { runs: o.runs } : {});
  const used = new Set(Object.values(s.piles).flat());
  const free: number[] = [];
  for (let c = 0; c < 104; c++) if (!used.has(c)) free.push(c);
  const stock = free.splice(0, o.stock ?? 0);
  (s.piles.stock as number[]).push(...stock);
  const fill = o.fill ?? TABLEAU.filter((t) => spec[t]?.length);
  const under: Record<string, number[]> = {};
  free.forEach((c, i) => (under[fill[i % fill.length] as string] ??= []).push(c));
  for (const [t, cards] of Object.entries(under)) (s.piles[t] as number[]).unshift(...cards);
  return { ...serializeState(s), started: true, moves: 7, timeMs: 60_000 };
}

/** ♠K … ♠2 (deck 0, or deck 1 with "'"). */
const spadesK2 = (d = '') => ['K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'].map((r) => `${r}s${d}`);

/** ♠K…♠2 waits in t0 over face-down cards, ♠A on top of ♥9 in t1; ten cards in the stock. */
const RUN_POS = spPos({ t0: spadesK2(), t1: ['9h', 'As'], t2: ['8d'], t3: ['Jc'], t4: ['4h'], t5: ['Kd'], t6: ['3c'], t7: ['7h'], t8: ['Qd'], t9: ['6c'] }, { stock: 10, fill: [...TABLEAU] });
/** Seven runs home; ♣K'…♣2' in t0 and ♣A' alone in t2: one tap wins. */
const clubsK2 = spadesK2("'").map((x) => x.replace('s', 'c'));
const NEAR_WON = { ...serializeState(sp({ t0: clubsK2, t2: ["Ac'"] }, { runs: 7 })), started: true, moves: 160, timeMs: 600_000 };
/** No column top fits on another (ranks A 3 5 7 9 J K): the only useful move is a deal. */
const NO_MOVES = spPos({ t0: ['As'], t1: ['3h'], t2: ['5d'], t3: ['7c'], t4: ['9s'], t5: ['Jh'], t6: ['Kd'], t7: ["Ac'"], t8: ["3s'"], t9: ["5h'"] }, { stock: 20, fill: [...TABLEAU] });

async function slotBox(page: Page, id: string) {
  const b = await page.locator(`.slot[data-pile="${id}"]`).boundingBox();
  if (!b) throw new Error(`no slot ${id}`);
  return b;
}

/** The card's own animations (flight: the element; flip: its inner parts), by card id. */
async function cardAnims(page: Page, cards: number[]): Promise<Record<number, { delay: number; duration: number }[]>> {
  return page.evaluate((list) => {
    const out: Record<number, { delay: number; duration: number }[]> = {};
    for (const a of document.getAnimations()) {
      const t = (a.effect as KeyframeEffect).target as HTMLElement | null;
      const id = Number(t?.dataset?.card);
      if (!t || !list.includes(id)) continue;
      const tm = a.effect?.getTiming();
      (out[id] ??= []).push({ delay: Number(tm?.delay ?? 0), duration: Number(tm?.duration ?? 0) });
    }
    return out;
  }, cards);
}

test.describe('Spider', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('launcher tile → play; deal Nr. 4.711: golden layout, 104 cards, big index on phones, five stock groups', async ({ page }) => {
    await page.goto('/?test=1#/');
    await expect(page.locator('.tile')).toHaveCount(7);
    const tile = page.locator('.tile[data-game=spider]');
    await expect(tile.locator('h3')).toHaveText('Spider');
    await expect(tile.locator('.tile-art .card')).toHaveCount(9);
    await tile.locator('[data-action=play]').click();
    await expect(page.locator('[data-screen=game] [data-game=spider]')).toBeVisible();
    await settle(page);

    await openGame(page, 4711, 'spider');
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 4.711');
    const s = await state(page);
    const golden = deal(4711, opts(1));
    for (const id of [...TABLEAU, 'stock']) expect(pile(s, id)).toEqual(golden.piles[id]);
    for (const f of FOUNDATIONS) expect(pile(s, f)).toEqual([]);
    await expect(page.locator('.board .card')).toHaveCount(104);
    // 1 suit: every face is a spade
    const titles = await page.locator('.board .card').evaluateAll((els) => els.map((e) => (e as HTMLElement).title));
    expect(titles.every((x) => x.startsWith('Pik'))).toBe(true);
    // big index exactly when the layout says so (phones: < 48 px cards)
    const big = await page.evaluate(() => {
      const L = (window as unknown as { __solitaire: { app: { game: { board: { layout: { bigIndex: boolean; cw: number } } } } } }).__solitaire.app.game.board.layout;
      return { flag: L.bigIndex, cw: L.cw, cls: document.querySelector('.board')?.classList.contains('bigix') };
    });
    expect(big.cls).toBe(big.flag);
    if (big.cw < 40) expect(big.flag).toBe(true);
    // the stock shows one back per remaining deal
    const L = await layout(page);
    const st = L.piles.stock!.cards;
    const along = st.map((p) => (L.orientation === 'portrait' ? p.x : p.y));
    expect(new Set(along.map((v) => Math.round(v * 10))).size).toBe(5);
    // every card inside the viewport
    const vw = page.viewportSize()?.width ?? 0;
    for (const t of ['t0', 't9']) {
      const box = await page.locator(`[data-card="${pile(s, t).at(-1)}"]`).boundingBox();
      expect(box && box.x).toBeGreaterThanOrEqual(2);
      expect(box && box.x + box.width).toBeLessThanOrEqual(vw - 2);
    }
    expect(await audit(page)).toEqual([]);
  });

  test('deal a row by tap and by Space: t0…t9 40 ms apart, flip on arrival, one riffle without buzz; one undo per row', async ({ page }) => {
    await openGame(page, 4711, 'spider');
    const s0 = await state(page);
    const row = pile(s0, 'stock').slice(-10).reverse(); // t0 gets the last stock card
    await clearFx(page);
    const box = await slotBox(page, 'stock');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    const anims = await cardAnims(page, row);
    row.forEach((c, i) => {
      const flight = (anims[c] ?? []).find((a) => a.duration === 260);
      expect(flight, `card ${c} (t${i})`).toBeDefined();
      expect(flight?.delay).toBe(i * 40);
    });
    await settle(page);
    let s = await state(page);
    expect(pile(s, 'stock')).toHaveLength(40);
    TABLEAU.forEach((t, i) => {
      expect(pile(s, t).at(-1)).toBe(row[i]);
      expect(s.faceUp[row[i] as number]).toBe('1');
    });
    expect(s.moves).toBe(1);
    const log = await fxLog(page);
    expect(log.filter((x) => x.e === 'deal')).toHaveLength(1);
    expect(log.some((x) => x.vibrate && x.vibrate.length)).toBe(false);
    expect(log.filter((x) => x.e === 'place')).toHaveLength(0); // the landings are silent

    // keyboard: Space deals the next row
    await page.keyboard.press('Space');
    await settle(page);
    s = await state(page);
    expect(pile(s, 'stock')).toHaveLength(30);
    expect(s.moves).toBe(2);
    // one undo takes back one whole row
    await page.locator('[data-action=undo]').click();
    await settle(page);
    s = await state(page);
    expect(pile(s, 'stock')).toHaveLength(40);
    expect(s.moves).toBe(1);
    for (const c of pile(s, 'stock')) expect(s.faceUp[c]).toBe('0');
    expect(await audit(page)).toEqual([]);
  });

  test('a deal with an empty column is refused: toast and the stock shakes; nothing changes', async ({ page }) => {
    await openGame(page, 1, 'spider');
    const BLOCKED = spPos({ t0: ['9h'], t1: ['8d'], t2: ['Jc'], t3: ['4h'], t4: ['Kd'], t6: ['3c'], t7: ['7h'], t8: ['Qd'], t9: ['6c'] }, { stock: 10 });
    await load(page, BLOCKED, opts(4));
    await clearFx(page);
    const top = pile(BLOCKED, 'stock').at(-1) as number;
    const box = await slotBox(page, 'stock');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(toastText(page)).toHaveText('Erst alle leeren Spalten füllen – dann kannst du austeilen.');
    // the face-down stock top shakes
    const shaking = await page.evaluate((c) => document.getAnimations().some((a) => ((a.effect as KeyframeEffect).target as HTMLElement | null)?.closest?.(`[data-card="${c}"]`)), top);
    expect(shaking).toBe(true);
    expect((await fxLog(page)).map((x) => x.e)).toContain('nope');
    await settle(page);
    const s = await state(page);
    expect(s.piles).toEqual(BLOCKED.piles);
    expect(s.moves).toBe(BLOCKED.moves);
  });

  test('a run of mixed suits does not move: the tap shakes it and says why (4 suits)', async ({ page }) => {
    await openGame(page, 1, 'spider');
    const MIXED = spPos({ t0: ['9s', '8h', '7s'], t1: ['10d'], t2: ['Jc'], t3: ['4h'], t4: ['Kd'], t5: ['3c'], t6: ['2h'], t7: ['Qh'], t8: ['Qd'], t9: ['6c'] }, { stock: 10 });
    await load(page, MIXED, opts(4));
    await tapCard(page, sc('8h'));
    await expect(toastText(page)).toHaveText('Nur Karten einer Farbe lassen sich zusammen verschieben.');
    // a press-and-drag of the same run does not lift it either
    await clearToast(page);
    await touchDrag(page, await cardPoint(page, sc('9s'), 0.1), await cardPoint(page, sc('10d'), 0.6));
    await expect(toastText(page)).toHaveText('Nur Karten einer Farbe lassen sich zusammen verschieben.');
    const s = await state(page);
    expect(s.piles).toEqual(MIXED.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('tap: a run goes to the same suit first, else the longest sequence, the stock tap deals', async ({ page }) => {
    await openGame(page, 1, 'spider');
    // ♠8 fits on ♥9 (t0, leftmost) and ♠9 (t1): the same suit wins
    const TAPS = spPos({ t0: ['9h'], t1: ['9s'], t2: ['8s'], t3: ['Jc'], t4: ['4h'], t5: ['Kd'], t6: ['3c'], t7: ['7h'], t8: ['Qd'], t9: ['6c'] }, { stock: 10 });
    await load(page, TAPS, opts(4));
    await tapCard(page, sc('8s'));
    let s = await state(page);
    expect(pile(s, 't1').slice(-2)).toEqual([sc('9s'), sc('8s')]);
    expect(s.moves).toBe(TAPS.moves + 1);
    // ♥7 (t7) fits on ♠8 now: the only target
    await tapCard(page, sc('7h'));
    s = await state(page);
    expect(pile(s, 't1').slice(-3)).toEqual([sc('9s'), sc('8s'), sc('7h')]);
    await tapPile(page, 'stock');
    s = await state(page);
    expect(pile(s, 'stock')).toHaveLength(0);
    expect(await audit(page)).toEqual([]);
  });

  test('completing a run: the move counts once, the run is collected Ace first and King last, one undo restores it', async ({ page }) => {
    await openGame(page, 1, 'spider');
    await load(page, { ...RUN_POS }, opts(4, 'standard'));
    const before = await state(page);
    const under = pile(before, 't0').at(-13) as number; // the face-down card under ♠K
    expect(before.faceUp[under]).toBe('0');
    const run = [...spadesK2(), 'As'].map(sc); // K … A
    await clearFx(page);
    const p = await cardPoint(page, sc('As'), 0.12);
    await page.touchscreen.tap(p.x, p.y);
    // the collect flights: 320 ms each, 28 ms apart from the Ace (index 0 in the foundation)
    // (read in the same frame the collect starts: the King and Queen still wait in the column)
    const waiting = await page.waitForFunction(
      ([k, q]) => {
        const started = document.getAnimations().some((a) => ((a.effect as KeyframeEffect).target as HTMLElement | null)?.dataset?.card === String(k) && a.effect?.getTiming().duration === 320);
        const z = (c: number) => Number((document.querySelector(`[data-card="${c}"]`) as HTMLElement).style.zIndex);
        return started ? { k: z(k), q: z(q) } : null;
      },
      [sc('Ks'), sc('Qs')] as const,
    );
    const wz = (await waiting.jsonValue()) as { k: number; q: number };
    expect(wz.k, 'the waiting run keeps the column order (King under Queen)').toBeLessThan(wz.q);
    const anims = await cardAnims(page, run);
    run.forEach((c, i) => {
      const fl = (anims[c] ?? []).find((a) => a.duration === 320);
      expect(fl, `card ${c}`).toBeDefined();
      expect(fl?.delay).toBe((12 - i) * 28); // the Ace (i = 12) leaves first
    });
    // the run stays above every resting card while it waits and flies (the card it uncovers,
    // the columns it crosses): flights must not slip under later piles (foundations come first)
    const zs = await page.evaluate((list) => {
      const z = (e: Element) => Number((e as HTMLElement).style.zIndex);
      const all = [...document.querySelectorAll('.board .card')].filter((e) => (e as HTMLElement).style.display !== 'none');
      const flying = all.filter((e) => list.includes(Number((e as HTMLElement).dataset.card)));
      const resting = all.filter((e) => !list.includes(Number((e as HTMLElement).dataset.card)));
      return { minFly: Math.min(...flying.map(z)), maxRest: Math.max(...resting.map(z)) };
    }, run);
    expect(zs.minFly).toBeGreaterThan(zs.maxRest);
    await settle(page);
    const s = await state(page);
    expect(pile(s, 'f0')).toEqual(run.slice().reverse()); // A at the bottom, K on top
    expect(pile(s, 't0').at(-1)).toBe(under);
    expect(s.faceUp[under]).toBe('1');
    expect(s.moves).toBe(before.moves + 1); // the collect is not a move
    await expect(page.locator('[data-hud=score]')).toContainText(String(500 - s.moves + 100));
    const log = await fxLog(page);
    expect(log.filter((x) => x.e === 'suitComplete')).toHaveLength(1);
    expect(log.filter((x) => x.e === 'foundation')).toHaveLength(0);
    // the King lands on top
    const z = await page.evaluate(([k, a]) => [k, a].map((c) => Number(getComputedStyle(document.querySelector(`[data-card="${c}"]`) as Element).zIndex)), [sc('Ks'), sc('As')] as const);
    expect(z[0] as number).toBeGreaterThan(z[1] as number);
    expect(await audit(page)).toEqual([]);

    await page.locator('[data-action=undo]').click();
    await settle(page);
    const u = await state(page);
    expect(u.piles).toEqual(before.piles);
    expect(u.faceUp).toEqual(before.faceUp);
    expect(u.moves).toBe(before.moves);
    expect(await audit(page)).toEqual([]);
  });

  test('win from a prepared board (2 suits): rosette, second deck fades, the win sheet and the stats', async ({ page }) => {
    await openGame(page, 1, 'spider');
    await load(page, NEAR_WON, opts(2));
    await tapCard(page, sc("Ac'"));
    await expect(page.locator('canvas.celebrate')).toHaveCount(1, { timeout: 5000 });
    // second-deck cards leave in place: the one showing on each foundation fades (an opacity
    // animation), the ones under it are hidden at once; first-deck cards form the rosette
    const out = await page.evaluate(() => {
      const fading = document.getAnimations().filter((a) => {
        const t = (a.effect as KeyframeEffect).target as HTMLElement | null;
        return Number(t?.dataset?.card) >= 52 && (a.effect as KeyframeEffect).getKeyframes().some((k) => k.opacity !== undefined);
      }).length;
      const second = [...document.querySelectorAll<HTMLElement>('.board .card')].filter((e) => Number(e.dataset.card) >= 52);
      return {
        fading,
        hidden: second.filter((e) => e.classList.contains('win-gone') && getComputedStyle(e).visibility === 'hidden').length,
        win: second.filter((e) => e.classList.contains('win')).length,
      };
    });
    expect(out.fading).toBeGreaterThan(0);
    expect(out.fading).toBeLessThanOrEqual(8);
    expect(out.fading + out.hidden).toBe(52);
    expect(out.win).toBe(0); // no resting shadows brought back under the rosette
    await expect(page.locator('dialog[data-dialog=win]')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('dialog[data-dialog=win] [data-win=deal]')).toHaveText('Spiel Nr. 1 gelöst · 2\u00a0Farben');
    const s = await state(page);
    expect(s.won).toBe(true);
    for (const f of FOUNDATIONS) expect(pile(s, f)).toHaveLength(13);
    expect(s.moves).toBe(NEAR_WON.moves + 1);
    const stats = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), PREFIX + 'stats');
    expect(stats.games.spider.suits2.won).toBe(1);
    await page.locator('#win-new').click();
    await settle(page);
    expect((await state(page)).won).toBe(false);
    expect(await page.locator('canvas.celebrate, .card.win, .card.win-out, .card.win-gone').count()).toBe(0);
    // the faded and hidden cards are back
    expect(
      await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.board .card')].filter((e) => getComputedStyle(e).opacity !== '1' || getComputedStyle(e).visibility !== 'visible').length),
    ).toBe(0);
    expect(await audit(page)).toEqual([]);
  });

  test('save and resume with a finished run; the launcher shows "1 von 8 Folgen fertig"; undo still restores the run', async ({ page }) => {
    await openGame(page, 1, 'spider');
    await load(page, RUN_POS, opts(1));
    const before = await state(page);
    await tapCard(page, sc('As'));
    const after = await state(page);
    expect(pile(after, 'f0')).toHaveLength(13);
    await page.waitForTimeout(400); // throttled autosave
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __solitaire?: unknown }).__solitaire);
    await page.evaluate(() => (window as unknown as Hook).__solitaire.ready());
    await settle(page);
    expect((await state(page)).piles).toEqual(after.piles);
    await expect(page.locator('[data-action=undo]')).toBeEnabled();

    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-home').click();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    const hero = page.locator('[data-action=resume]');
    await expect(hero).toHaveAttribute('data-game', 'spider');
    await expect(hero.locator('.hero-name')).toHaveText('Spider');
    await expect(hero.locator('.prog-text')).toHaveText('1 von 8 Folgen fertig');
    await expect(page.locator('.tile[data-game=spider] [data-action=play]')).toHaveCount(0);
    await hero.click();
    await expect(page.locator('[data-screen=game] [data-game=spider]')).toBeVisible();
    await settle(page);
    expect((await state(page)).piles).toEqual(after.piles);
    // the replayed save re-derived the collect: one undo takes back move and collect
    await page.locator('[data-action=undo]').click();
    await settle(page);
    const u = await state(page);
    expect(u.piles).toEqual(before.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('settings: "Farben" 4 re-deals the same number with new faces; HUD shows the variant; the stats have their tabs', async ({ page }) => {
    await openGame(page, 4711, 'spider');
    const s0 = await state(page);
    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-settings').click();
    await expect(page.locator('dialog[data-dialog=settings]')).toContainText('Farbe heißt hier Kartenfarbe');
    await page.locator('[data-setting="game.suits"] [data-value="4"]').click();
    await page.locator('#settings-close').click();
    await settle(page);
    await expect(page.locator('[data-hud=variant]')).toHaveText('Nr. 4.711 · 4 Farben');
    expect((await state(page)).piles).toEqual(s0.piles); // the same deal, other faces
    const suits = await page.locator('.board .card').evaluateAll((els) => [...new Set(els.map((e) => (e as HTMLElement).title.split(' ')[0]))].sort());
    expect(suits).toEqual(['Herz', 'Karo', 'Kreuz', 'Pik']);
    // ♥A of deck 0 really shows a heart now
    await expect(page.locator(`.board [data-card="${sc('Ah')}"]`)).toHaveClass(/\bs1\b/);
    expect(await audit(page)).toEqual([]);

    await page.locator('[data-action=menu]').click();
    await page.locator('#menu-stats').click();
    const dlg = page.locator('dialog[data-dialog=stats]');
    await expect(dlg).toContainText('Statistik · Spider');
    await expect(dlg.locator('[data-setting=variant] button')).toHaveText(['Gesamt', '4 Farben']);
  });

  test('hint: deal #1 shows a move; a board without moves points at the stock', async ({ page }) => {
    await openGame(page, 1, 'spider');
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.card.hint')).not.toHaveCount(0, { timeout: 5000 });
    expect((await state(page)).moves).toBe(0);
    await settle(page);

    await load(page, NO_MOVES, opts(4));
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toHaveText('Teile neue Karten aus – tippe auf den Stapel', { timeout: 5000 });
    const top = pile(NO_MOVES, 'stock').at(-1) as number;
    await expect(page.locator(`.board [data-card="${top}"]`)).toHaveClass(/\bhint\b/);
    expect((await state(page)).moves).toBe(NO_MOVES.moves);
    await expect(page.locator('[data-action=hint]')).not.toHaveAttribute('aria-busy', 'true');
  });

  test('rotation keeps the game; landscape: stock left, columns in the middle, foundations right', async ({ page }) => {
    await openGame(page, 4711, 'spider');
    await tapPile(page, 'stock');
    const s0 = await state(page);
    const vp = page.viewportSize();
    if (!vp) throw new Error('no viewport');
    const wide = { width: Math.max(vp.width, vp.height), height: Math.min(vp.width, vp.height) };
    await page.setViewportSize(wide);
    await frames(page);
    await settle(page);
    expect((await layout(page)).orientation).toBe('landscape');
    const [stock, t0, t9, f0, f1, f7] = await Promise.all(['stock', 't0', 't9', 'f0', 'f1', 'f7'].map((id) => slotBox(page, id)));
    expect(stock!.x + stock!.width).toBeLessThan(t0!.x);
    expect(t9!.x + t9!.width).toBeLessThan(f0!.x);
    expect(f1!.x).toBeGreaterThan(f0!.x);
    expect(f7!.y).toBeGreaterThan(f0!.y);
    expect((await state(page)).piles).toEqual(s0.piles);
    expect(await audit(page)).toEqual([]);
    await page.setViewportSize({ width: Math.min(vp.width, vp.height), height: Math.max(vp.width, vp.height) });
    await frames(page);
    await settle(page);
    expect(await audit(page)).toEqual([]);
  });

  test('left-hand mode: the stock moves left, the foundations keep their order', async ({ page }, info) => {
    test.skip(info.project.name === 'phone-landscape', 'portrait layouts');
    await page.addInitScript((key) => {
      const s = JSON.parse(localStorage.getItem(key) ?? '{"v":1,"global":{},"games":{}}');
      s.global.leftHanded = true;
      localStorage.setItem(key, JSON.stringify(s));
    }, PREFIX + 'settings');
    await openGame(page, 1, 'spider');
    const [stock, f0, f7] = await Promise.all(['stock', 'f0', 'f7'].map((id) => slotBox(page, id)));
    expect(stock!.x).toBeLessThan(f0!.x);
    expect(f0!.x).toBeLessThan(f7!.x);
    expect(await audit(page)).toEqual([]);
  });

  test('320 px with 130 % text: no horizontal overflow, the HUD tag fits', async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
    await page.setViewportSize({ width: 320, height: 640 });
    await openGame(page, 999_999, 'spider');
    await page.evaluate(() => (document.documentElement.style.fontSize = '130%'));
    await frames(page);
    await settle(page);
    const r = await page.evaluate(() => {
      const over = [...document.querySelectorAll<HTMLElement>('[data-screen=game] *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className || e.tagName);
      return { doc: document.documentElement.scrollWidth, w: innerWidth, over };
    });
    expect(r.doc).toBeLessThanOrEqual(r.w);
    expect(r.over).toEqual([]);
    const L = await layout(page);
    expect(L.cw).toBeGreaterThanOrEqual(28);
    const tag = page.locator('[data-hud=variant]');
    await expect(tag).toHaveText('Nr. 999.999');
    expect(await tag.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    // the big index: the rank is half a card wide and readable
    const rank = await page.locator('.board .card:not(.down) .ix .rk').first().evaluate((e) => e.getBoundingClientRect().height);
    expect(rank).toBeGreaterThanOrEqual(12);
  });

  test('Back from Spider returns to the launcher, which then offers it to continue', async ({ page }) => {
    await page.goto('/?test=1#/');
    await page.locator('.tile[data-game=spider] [data-action=play]').click();
    await expect(page.locator('[data-screen=game] [data-game=spider]')).toBeVisible();
    await settle(page);
    await tapPile(page, 'stock');
    expect((await state(page)).moves).toBe(1);
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', 'spider');
    await expect(page.locator('[data-action=resume] .prog-text')).toHaveText('0 von 8 Folgen fertig');
  });
});

/** Phase 5 review findings (docs/analyse/spider.md §20): each test failed before its fix. */
test.describe('Spider review fixes', () => {
  test.beforeEach(async ({ page }) => {
    await presetSettings(page, { autoPlay: 'off' });
  });

  test('R2: a quick next tap does not swallow the collect: the run still flies home with its sound', async ({ page }) => {
    await openGame(page, 1, 'spider');
    for (const delay of [60, 200]) {
      await load(page, { ...RUN_POS }, opts(4));
      await clearFx(page);
      const a = await cardPoint(page, sc('As'), 0.12);
      const q = await cardPoint(page, sc('3c'), 0.12);
      await page.touchscreen.tap(a.x, a.y);
      await page.waitForTimeout(delay);
      // the next press lands while the collect still waits for its turn
      await page.touchscreen.tap(q.x, q.y);
      // the run flies (a 320 ms collect flight), it does not jump
      await page.waitForFunction((k) => document.getAnimations().some((x) => ((x.effect as KeyframeEffect).target as HTMLElement | null)?.dataset?.card === String(k) && x.effect?.getTiming().duration === 320), sc('Ks'));
      await settle(page);
      const s = await state(page);
      expect(pile(s, 'f0')).toHaveLength(13);
      expect((await fxLog(page)).filter((x) => x.e === 'suitComplete'), `after ${delay} ms`).toHaveLength(1);
      expect(await audit(page)).toEqual([]);
    }
  });

  test('R2: undo during the collect pause takes the run back without a "complete" sound', async ({ page }) => {
    await openGame(page, 1, 'spider');
    await load(page, { ...RUN_POS }, opts(4));
    await clearFx(page);
    const a = await cardPoint(page, sc('As'), 0.12);
    await page.touchscreen.tap(a.x, a.y);
    await page.waitForTimeout(60);
    await page.locator('[data-action=undo]').click();
    await settle(page);
    expect((await state(page)).piles).toEqual(RUN_POS.piles);
    expect((await fxLog(page)).filter((x) => x.e === 'suitComplete')).toHaveLength(0);
    expect(await audit(page)).toEqual([]);
  });

  test('D1: tapping the card the hint outlines plays the hint (fill the empty column), and says why', async ({ page }) => {
    await openGame(page, 4, 'spider');
    await load(page, DEAL4_FILL, opts(1));
    await page.locator('[data-action=hint]').click();
    await expect(toastText(page)).toHaveText('Erst die leeren Spalten füllen – dann austeilen.', { timeout: 5000 });
    const hint = await page.evaluate(() => {
      const st = (window as unknown as { __solitaire: { state(): { piles: Record<string, number[]> } } }).__solitaire.state();
      const marked = new Set([...document.querySelectorAll<HTMLElement>('.board .card.hint')].map((e) => Number(e.dataset.card)));
      const to = document.querySelector<HTMLElement>('.slot.hint')?.dataset.pile ?? null;
      for (const [id, cards] of Object.entries(st.piles)) {
        const i = cards.findIndex((c) => marked.has(c));
        if (i >= 0 && id.startsWith('t')) return { from: id, index: i, card: cards[i] as number, to };
      }
      return null;
    });
    expect(hint).not.toBeNull();
    expect(hint?.to).toBe('t1'); // the first empty column
    // the plain tap on that run would go to another column (spider-tap.test); the hint wins
    await tapCard(page, hint?.card as number);
    const s = await state(page);
    expect(pile(s, 't1')).toEqual(pile(DEAL4_FILL, hint?.from as string).slice(hint?.index));
    expect(s.moves).toBe(DEAL4_FILL.moves + 1);
    // without a hint shown, a tap keeps the game's own tap rules
    await page.locator('[data-action=undo]').click();
    await settle(page);
    await tapCard(page, hint?.card as number);
    expect(pile(await state(page), 't1')).toEqual([]);
  });

  test('D3: a hint that finds nothing on a dead board opens "Keine sinnvollen Züge mehr"', async ({ page }) => {
    await openGame(page, 8, 'spider');
    await load(page, DEAL8, opts(2));
    // the per-move check gave up (budget): no sheet yet
    await expect(page.locator('dialog[data-dialog=stuck]')).toHaveCount(0);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('dialog[data-dialog=stuck]')).toBeVisible({ timeout: 5000 });
    await expect(toastText(page)).toHaveCount(0);
  });

  test('R5: holding Space deals one row, not all five', async ({ page }) => {
    await openGame(page, 1, 'spider');
    for (let i = 0; i < 6; i++) await page.keyboard.down('Space');
    await page.keyboard.up('Space');
    await settle(page);
    const s = await state(page);
    expect(pile(s, 'stock')).toHaveLength(40);
    expect(s.moves).toBe(1);
  });

  test('R6: select mode: a run of mixed suits shakes and says why', async ({ page }) => {
    await page.addInitScript((k) => {
      const x = JSON.parse(localStorage.getItem(k) ?? '{}');
      localStorage.setItem(k, JSON.stringify({ ...x, global: { ...x.global, tapToMove: false } }));
    }, PREFIX + 'settings');
    await openGame(page, 1, 'spider');
    const MIXED = spPos({ t0: ['9s', '8h', '7s'], t1: ['10d'], t2: ['Jc'], t3: ['4h'], t4: ['Kd'], t5: ['3c'], t6: ['2h'], t7: ['Qh'], t8: ['Qd'], t9: ['6c'] }, { stock: 10 });
    await load(page, MIXED, opts(4));
    await tapCard(page, sc('8h'));
    await expect(toastText(page)).toHaveText('Nur Karten einer Farbe lassen sich zusammen verschieben.');
    await expect(page.locator('.card.selected')).toHaveCount(0);
  });

  test('Feinschliff: select mode: a slightly slipped tap on a mixed run of the target column still plays the selected run', async ({ page }) => {
    await page.addInitScript((k) => {
      const x = JSON.parse(localStorage.getItem(k) ?? '{}');
      localStorage.setItem(k, JSON.stringify({ ...x, global: { ...x.global, tapToMove: false, autoPlay: 'off' } }));
    }, PREFIX + 'settings');
    await openGame(page, 1, 'spider');
    const MIXED = spPos({ t0: ['9s', '8h', '7s'], t1: ['10d'], t2: ['Jc'], t3: ['4h'], t4: ['Kd'], t5: ['3c'], t6: ['2h'], t7: ['Qh'], t8: ['Qd'], t9: ['6c'] }, { stock: 10 });
    await load(page, MIXED, opts(4));
    // select ♣6, then the target: a press on ♠9 (part of the mixed run ♠9♥8♠7) that slips 10 px
    await tapCard(page, sc('6c'));
    await expect(page.locator('.card.selected')).toHaveCount(1);
    const p = await cardPoint(page, sc('9s'), 0.1);
    const cdp = await page.context().newCDPSession(page);
    const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(p.x, p.y) });
    for (let i = 1; i <= 3; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p.x + (10 * i) / 3, p.y) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await settle(page);
    const s = await state(page);
    expect(pile(s, 't0').slice(-1)).toEqual([sc('6c')]);
    expect(pile(s, 't9').length).toBe(pile(MIXED, 't9').length - 1);
    await expect(toastText(page)).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });

  test('Feinschliff: a mixed run says why at the drag threshold, before the finger lifts; a natural run still lifts', async ({ page }) => {
    await openGame(page, 1, 'spider');
    const MIXED = spPos({ t0: ['9s', '8h', '7s'], t1: ['10d'], t2: ['Jc'], t3: ['4h'], t4: ['Kd'], t5: ['3c'], t6: ['2h'], t7: ['Qh'], t8: ['Qd'], t9: ['6c'] }, { stock: 10 });
    await load(page, MIXED, opts(4));
    await clearFx(page);
    const nopes = async () => (await fxLog(page)).filter((x) => x.e === 'nope').length;
    const cdp = await page.context().newCDPSession(page);
    const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    /** Presses at `p` and moves the finger 20 px down in 5 steps, without lifting it. */
    const press20 = async (p: { x: number; y: number }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(p.x, p.y) });
      for (let i = 1; i <= 5; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p.x, p.y + 4 * i) });
        await page.waitForTimeout(16);
      }
    };
    const lift = async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle(page);
    };
    // the mixed run ♠9♥8♠7: shake + toast while the finger is still down, nothing lifts
    await press20(await cardPoint(page, sc('9s'), 0.1));
    await expect(toastText(page)).toHaveText('Nur Karten einer Farbe lassen sich zusammen verschieben.');
    expect(await nopes()).toBe(1);
    await expect(page.locator('.card.dragging')).toHaveCount(0);
    await page.waitForTimeout(300);
    await lift();
    // the release adds nothing: no second "nope", no move
    expect(await nopes()).toBe(1);
    let s = await state(page);
    expect(s.piles).toEqual(MIXED.piles);
    expect(s.moves).toBe(MIXED.moves);
    // a natural run (♥4, no target anywhere) lifts and follows the finger as before: no toast, no "nope"
    await clearToast(page);
    await clearFx(page);
    const four = await cardPoint(page, sc('4h'), 0.5);
    await press20(four);
    await expect(page.locator(`.card.dragging[data-card="${sc('4h')}"]`)).toHaveCount(1);
    await expect(toastText(page)).toHaveCount(0);
    // back over its own column, then lift: it settles home
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(four.x, four.y) });
    await page.waitForTimeout(300);
    await lift();
    await cdp.detach();
    expect(await nopes()).toBe(0);
    s = await state(page);
    expect(s.piles).toEqual(MIXED.piles);
    expect(await audit(page)).toEqual([]);
  });

  test('Feinschliff: before a deal the hint tidies first (a swap through the empty column), without "fill first"', async ({ page }) => {
    await openGame(page, 1, 'spider');
    // ♠8 on ♥9 (t0), ♥8 on ♠9 (t1), t3 empty, no reveal in reach: swap the eights before dealing
    const SWAP = spPos({ t0: ['Jd', '9h', '8s'], t1: ['Jc', '9s', '8h'], t2: ['Ad'], t4: ['Kc'], t5: ['Kd'], t6: ["Kh'"], t7: ["Kc'"], t8: ["Kd'"], t9: ["Ks'"] }, { stock: 10, fill: ['t0', 't1'] });
    await load(page, SWAP, opts(4));
    await page.locator('[data-action=hint]').click();
    await expect(page.locator(`.board .card.hint[data-card="${sc('8s')}"]`)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('.slot.hint[data-pile=t3]')).toHaveCount(1);
    await expect(toastText(page)).toHaveCount(0);
    // the hint's card plays the hint, then the next hints join ♥8 onto ♥9 and ♠8 onto ♠9
    await tapCard(page, sc('8s'));
    expect(pile(await state(page), 't3')).toEqual([sc('8s')]);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator(`.board .card.hint[data-card="${sc('8h')}"]`)).toHaveCount(1, { timeout: 10_000 });
    await tapCard(page, sc('8h'));
    expect(pile(await state(page), 't0').slice(-2)).toEqual([sc('9h'), sc('8h')]);
    await page.locator('[data-action=hint]').click();
    await expect(page.locator(`.board .card.hint[data-card="${sc('8s')}"]`)).toHaveCount(1, { timeout: 10_000 });
    await tapCard(page, sc('8s'));
    expect(pile(await state(page), 't1').slice(-2)).toEqual([sc('9s'), sc('8s')]);
    // nothing left to tidy: now the empty column is filled for the deal, and the hint says why
    await page.locator('[data-action=hint]').click();
    await expect(page.locator('.slot.hint[data-pile=t3]')).toHaveCount(1);
    await expect(toastText(page)).toHaveText('Erst die leeren Spalten füllen – dann austeilen.');
  });

  test('Feinschliff: no hint with an empty stock and no proof: an honest toast with "Zug zurücknehmen" (4 suits, deal 66)', async ({ page }) => {
    test.setTimeout(60_000);
    await openGame(page, 66, 'spider');
    await load(page, DEAL66_4SUITS, opts(4));
    // card 60 onto t2 (its only target): the board still has no hint, and now a move to take back
    await tapCard(page, 60);
    let s = await state(page);
    expect(pile(s, 't2').at(-1)).toBe(60);
    await page.locator('[data-action=hint]').click();
    const msg = page.locator('[data-toast=msg]');
    await expect(msg).toContainText('Kein Weg mehr gefunden – der Stapel ist leer.', { timeout: 15_000 });
    await expect(msg).not.toContainText('Kein Tipp gefunden');
    await expect(page.locator('dialog[data-dialog=stuck]')).toHaveCount(0);
    await msg.getByRole('button', { name: 'Zug zurücknehmen' }).click();
    await settle(page);
    await expect(msg).toHaveCount(0);
    s = await state(page);
    expect(s.piles).toEqual(DEAL66_4SUITS.piles);
  });

  test('stock badge: the number of deals left, gone with the last deal', async ({ page }) => {
    await openGame(page, 1, 'spider');
    const badge = page.locator('.count-badge[data-pile=stock]');
    await expect(badge).toHaveText('5');
    await expect(badge).toBeVisible();
    await tapPile(page, 'stock');
    await expect(badge).toHaveText('4');
    // on the top back of the stock
    const top = pile(await state(page), 'stock').at(-1) as number;
    const [b, c] = await Promise.all([badge.boundingBox(), page.locator(`.board [data-card="${top}"]`).boundingBox()]);
    expect(b && c && b.x < c.x + c.width && b.x + b.width > c.x && b.y < c.y + c.height).toBe(true);
    const vw = page.viewportSize()?.width ?? 0;
    expect(b && b.x + b.width).toBeLessThanOrEqual(vw);
    for (let i = 0; i < 4; i++) await tapPile(page, 'stock');
    expect(pile(await state(page), 'stock')).toHaveLength(0);
    await expect(badge).toBeHidden();
    expect(await audit(page)).toEqual([]);
  });

  test('D2: when a counter gains a digit the HUD fits again: the move counter goes (then words) before the deal number is cut', async ({ page }, info) => {
    test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
    await page.setViewportSize({ width: 412, height: 846 });
    await page.addInitScript((k) => {
      const x = JSON.parse(localStorage.getItem(k) ?? '{}');
      localStorage.setItem(k, JSON.stringify({ ...x, games: { spider: { suits: 4, scoring: 'standard' } } }));
    }, PREFIX + 'settings');
    await openGame(page, 4711, 'spider');
    const tag = page.locator('[data-hud=variant]');
    const hud = page.locator('.hud');
    await expect(tag).toHaveText('Nr. 4.711 · 4\u00a0Farben');
    // 99 moves at 9:59 still fit with the words
    await load(page, { ...serializeState(deal(4711, opts(4))), started: true, moves: 99, timeMs: 599_000 }, opts(4, 'standard'));
    await expect(hud).not.toHaveClass(/\b(lean|bare)\b/);
    expect(await tag.evaluate((e) => e.scrollWidth <= e.clientWidth + 0.5)).toBe(true);
    // the 100th move: no new tag, no resize, one more digit
    await tapPile(page, 'stock');
    await expect(page.locator('[data-hud=moves]')).toHaveText('100');
    expect(await tag.evaluate((e) => e.scrollWidth <= e.clientWidth + 0.5)).toBe(true);
    // a HUD with points drops the move counter first (`.hud.lean`): "Zeit" and "Punkte" keep their words
    await expect(hud).toHaveClass(/\blean\b/);
    await expect(hud).not.toHaveClass(/\b(clock|bare)\b/);
    // a word is seen when it and its counter have width (`.lean` clips the whole move counter)
    const seen = await page.evaluate(() => [...document.querySelectorAll('.hud .lbl')].map((e) => ({ text: e.textContent?.trim(), w: Math.min(e.getBoundingClientRect().width, (e.parentElement as Element).getBoundingClientRect().width) })));
    expect(seen.map((x) => x.text)).toEqual(['Zeit', 'Züge', 'Punkte']);
    expect(seen.map((x) => x.w > 1)).toEqual([true, false, true]);
    // the counter is hidden only visually (screen readers keep it)
    await expect(page.locator('[data-hud=moves]')).toHaveText('100');
    expect(await page.locator('.hud .mv').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  });

  for (const [w, expected] of [
    [360, { rungs: ['tight', 'lean'], words: [true, false, true] }],
    [320, { rungs: ['tight', 'lean', 'clock'], words: [false, false, true] }],
  ] as const) {
    test(`HUD at ${w} px, 4 Farben + Punkte, Nr. 987.654: the moves go first, then "Zeit"; "Punkte" stays, the tag is never cut`, async ({ page }, info) => {
      test.skip(info.project.name !== 'galaxy-portrait', 'one phone is enough');
      await page.setViewportSize({ width: w, height: 740 });
      await page.addInitScript((k) => {
        const x = JSON.parse(localStorage.getItem(k) ?? '{}');
        localStorage.setItem(k, JSON.stringify({ ...x, games: { spider: { suits: 4, scoring: 'standard' } } }));
      }, PREFIX + 'settings');
      await openGame(page, 987654, 'spider');
      await page.evaluate(() => document.fonts.ready);
      const tag = page.locator('[data-hud=variant]');
      await expect(tag).toHaveText('Nr. 987.654 · 4\u00a0Farben');
      await expect(page.locator('[data-hud=score]')).toHaveText('500');
      const r = await page.evaluate(() => {
        const hud = document.querySelector('.hud') as HTMLElement;
        const t = hud.querySelector('.tag') as HTMLElement;
        return {
          rungs: ['tight', 'lean', 'clock', 'bare'].filter((c) => hud.classList.contains(c)),
          words: [...hud.querySelectorAll('.lbl')].map((e) => e.getBoundingClientRect().width > 1 && (e.parentElement as Element).getBoundingClientRect().width > 1),
          cut: t.scrollWidth > t.clientWidth + 0.5,
          oneLine: hud.scrollWidth <= hud.clientWidth + 0.5,
        };
      });
      expect(r).toEqual({ rungs: [...expected.rungs], words: [...expected.words], cut: false, oneLine: true });
    });
  }


  test('D4: the "Weiterspielen" picture of a young Spider game is cut to its cards; Klondike keeps the full box', async ({ page }) => {
    await openGame(page, 4711, 'spider');
    await tapPile(page, 'stock');
    await page.goBack();
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    const box = async () => {
      const r = await page.locator('[data-action=resume] .hero-pv').boundingBox();
      const vb = await page.locator('[data-action=resume] .hero-pv svg').getAttribute('viewBox');
      return { ratio: r ? r.height / r.width : 0, vb };
    };
    const sp = await box();
    expect(sp.ratio).toBeLessThan(212 / 320 - 0.05);
    expect(sp.ratio).toBeGreaterThan(0.3);
    // the lowest card is inside the picture
    const bottom = await page.evaluate(() => {
      const svg = document.querySelector('[data-action=resume] .hero-pv svg') as SVGSVGElement;
      const vbH = svg.viewBox.baseVal.height;
      let max = 0;
      for (const r of svg.querySelectorAll('rect.mc, use[href$="-b"]')) max = Math.max(max, Number(r.getAttribute('y')) + (r.tagName === 'rect' ? Number(r.getAttribute('height')) : 0));
      return { max, vbH };
    });
    expect(bottom.max).toBeLessThanOrEqual(bottom.vbH);
    // the same launcher render again (cached picture) gives the same box
    await page.evaluate(() => (window as unknown as { __solitaire: { launcherRenderMs(): number } }).__solitaire.launcherRenderMs());
    expect((await box()).vb).toBe(sp.vb);

    await openGame(page, 1234, 'klondike');
    await tapPile(page, 'stock');
    await page.goBack();
    await expect(page.locator('[data-action=resume]')).toHaveAttribute('data-game', 'klondike');
    expect((await box()).ratio).toBeCloseTo(212 / 320, 2);
  });
});
