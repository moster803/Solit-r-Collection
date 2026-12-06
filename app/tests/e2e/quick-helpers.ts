/** Shared helpers of the quick games' E2E tests (TriPeaks, Golf, Pyramide; docs/analyse/schnelle-spiele.md §15). */
import { expect, type Page } from '@playwright/test';
import type { CardId } from '../../src/engine/card';
import { createState, serializeState, type PileId, type SerializedState } from '../../src/engine/state';
import { golden } from '../unit/spider-helpers';
import { PREFIX, settle } from './helpers';

export { golden };

export type FxLog = { e: string; cause: string; card: number | null; count?: number; vibrate: number[] | null };
type Hook = {
  __solitaire: {
    audit(): string[];
    clearFx(): void;
    fx(): { log: FxLog[] };
    layout(): { cw: number; ch: number; orientation: string; piles: Record<string, { slot: { x: number; y: number; w: number; h: number }; cards: { x: number; y: number }[] }> } | null;
    launcherRenderMs(): number;
  };
};

export const audit = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as Hook).__solitaire.audit());
export const clearFx = (page: Page) => page.evaluate(() => (window as unknown as Hook).__solitaire.clearFx());
export const fxLog = (page: Page): Promise<FxLog[]> => page.evaluate(() => (window as unknown as Hook).__solitaire.fx().log);
export const layout = (page: Page) => page.evaluate(() => (window as unknown as Hook).__solitaire.layout());
export const toastText = (page: Page) => page.locator('[data-toast=msg]');
export const clearToast = (page: Page) => page.evaluate(() => document.querySelectorAll('[data-toast=msg]').forEach((e) => e.remove()));

/**
 * A 52-card position from golden notation (`QH`, `TD`; '#' = face down): `{ p3: ['QH'], waste: ['5C'] }`.
 * Cards not mentioned go to the bottom of `rest` (default 'stock', face down there, face up
 * anywhere else). Marked as started (unless `fresh`), so "Weiterspielen" treats it as a running game;
 * a `fresh` position counts as started (stats "played") with its first move, like a new deal.
 */
export function quickPos(pileIds: readonly PileId[], spec: Partial<Record<PileId, string[]>>, o: { rest?: PileId; counters?: Record<string, number>; moves?: number; fresh?: boolean } = {}): SerializedState {
  const s = createState(52, pileIds);
  const used = new Set<CardId>();
  for (const [pile, cards] of Object.entries(spec)) {
    for (const raw of cards ?? []) {
      const down = raw.startsWith('#');
      const id = golden(down ? raw.slice(1) : raw);
      if (used.has(id)) throw new Error(`duplicate ${raw}`);
      used.add(id);
      (s.piles[pile] as CardId[]).push(id);
      s.faceUp[id] = pile === 'stock' || down ? 0 : 1;
    }
  }
  const restPile = o.rest ?? 'stock';
  const rest: CardId[] = [];
  for (let i = 0; i < 52; i++) {
    if (used.has(i)) continue;
    rest.push(i);
    s.faceUp[i] = restPile === 'stock' ? 0 : 1;
  }
  (s.piles[restPile] as CardId[]).unshift(...rest);
  Object.assign(s.counters, o.counters ?? {});
  return o.fresh ? { ...serializeState(s), started: false, moves: 0, timeMs: 0 } : { ...serializeState(s), started: true, moves: o.moves ?? 20, timeMs: 90_000 };
}

/** Tap on the visible part of a card (its top strip; overlapping rows hide the lower part). */
export async function tapAt(page: Page, card: number, fy = 0.15): Promise<void> {
  const box = await page.locator(`[data-card="${card}"]`).boundingBox();
  if (!box) throw new Error(`card ${card} not visible`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + Math.max(4, box.height * fy));
  await settle(page);
}

/** Tap on a pile's slot centre (stock, empty waste). */
export async function tapSlot(page: Page, pile: string): Promise<void> {
  const box = await page.locator(`.slot[data-pile="${pile}"]`).boundingBox();
  if (!box) throw new Error(`pile ${pile} not visible`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await settle(page);
}

/** Stats of one game as stored (all variants). */
export async function storedStats(page: Page, game: string): Promise<Record<string, Record<string, number | null>> | null> {
  return page.evaluate(
    ([key, g]) => {
      const raw = localStorage.getItem(key as string);
      const d = raw ? (JSON.parse(raw) as { games?: Record<string, Record<string, Record<string, number | null>>> }) : null;
      return d?.games?.[g as string] ?? null;
    },
    [PREFIX + 'stats', game] as const,
  );
}

/** Every card of the board lies inside the viewport (2 px margin), nothing scrolls sideways. */
export async function expectInViewport(page: Page): Promise<void> {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.board .card')) {
      const b = el.getBoundingClientRect();
      if (b.left < -0.5 || b.right > vw + 0.5 || b.top < -0.5 || b.bottom > vh + 0.5) out.push(`${el.dataset.card}: ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
    }
    return { out, overflow: document.documentElement.scrollWidth - vw };
  });
  expect(r.out).toEqual([]);
  expect(r.overflow).toBeLessThanOrEqual(0);
}

/** The over sheet ("Keine Züge mehr") is open; returns its locator. */
export async function overSheet(page: Page) {
  const d = page.locator('dialog[data-dialog=over]');
  await expect(d).toBeVisible({ timeout: 10_000 });
  await expect(d.locator('h2')).toHaveText('Keine Züge mehr');
  return d;
}

/** The win sheet is open (after the celebration); returns its locator. */
export async function winSheet(page: Page) {
  const d = page.locator('dialog[data-dialog=win]');
  await expect(d).toBeVisible({ timeout: 15_000 });
  return d;
}

/** A dialog's visible text as one line. */
export const sheetText = async (d: ReturnType<Page['locator']>): Promise<string> => (await d.innerText()).replace(/\s+/g, ' ');
