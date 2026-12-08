/**
 * Umstieg (Phase 2): the installed LEGACY app turns into the new app by itself.
 *
 * Builds both channels, assembles the two Pages artifacts with the real deploy script
 * (scripts/assemble-site.mjs) and serves them from a small server under /solit-r-collection/
 * with GitHub Pages' `Cache-Control: max-age=600`:
 *   OLD = legacy/ at the root + the /next/ beta (what the previous deploy.yml published)
 *   NEW = the stable build at the root + klondike/ stub + retired /next/ (deploy.yml now)
 * The test plays the legacy app (its service worker installed and controlling), swaps the
 * served files from OLD to NEW like a deploy does, and lets the legacy page check for an
 * update the way it does itself on returning to the app (registration.update()).
 *
 * Project 'upgrade' in playwright.config.ts (Galaxy S9+, service workers allowed).
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { extname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serializeState, type SerializedState } from '../../src/engine/state';
import { legacyBoardToState } from '../../src/persist/migrations/001-legacy-klondike';
import { totals, validateStats } from '../../src/stats/stats';

const APP = fileURLToPath(new URL('../..', import.meta.url));
const PATH = '/solit-r-collection/';
let work = '';
let OLD = '';
let NEW = '';
let NEW2 = '';
let ROLLBACK = '';

function run(cmd: string, args: string[], env: Record<string, string> = {}): void {
  const r = spawnSync(cmd, args, { cwd: APP, env: { ...process.env, ...env }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stdout}\n${r.stderr}`);
}

const vite = (channel: 'stable' | 'next', out: string): void =>
  run(process.execPath, [join(APP, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { APP_CHANNEL: channel });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  work = mkdtempSync(join(tmpdir(), 'umstieg-'));
  vite('stable', join(work, 'dist-stable'));
  vite('next', join(work, 'dist-next'));
  OLD = join(work, 'old');
  NEW = join(work, 'new');
  NEW2 = join(work, 'new2');
  ROLLBACK = join(work, 'rollback');
  run(process.execPath, ['scripts/assemble-site.mjs', OLD, '--legacy']);
  rmSync(join(OLD, 'next'), { recursive: true, force: true });
  cpSync(join(work, 'dist-next'), join(OLD, 'next'), { recursive: true }); // the beta, as deployed before
  run(process.execPath, ['scripts/assemble-site.mjs', ROLLBACK, '--legacy']); // deploy.yml fassung = alt
  run(process.execPath, ['scripts/assemble-site.mjs', NEW, '--app', join(work, 'dist-stable')]);
  // a later release: same app, byte-different service worker
  cpSync(NEW, NEW2, { recursive: true });
  appendFileSync(join(NEW2, 'sw.js'), '\n// next release\n');
});

test.afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** A GitHub-Pages-like static server whose content can be swapped (= a deploy). */
class Site {
  root: string;
  /** Answer 404 for the root sw.js (the new worker "not there yet"). */
  hideSw = false;
  /** Drop every connection (the phone has no network; navigator.onLine stays true). */
  offline = false;
  private server!: Server;
  base = '';

  constructor(root: string) {
    this.root = root;
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://x');
      let p = decodeURIComponent(url.pathname);
      if (this.offline) {
        req.socket.destroy();
        return;
      }
      if (!p.startsWith(PATH) || (this.hideSw && p === PATH + 'sw.js')) {
        res.writeHead(404, { 'content-type': 'text/html' }).end('404');
        return;
      }
      let file = join(this.root, p.slice(PATH.length));
      if (existsSync(file) && statSync(file).isDirectory()) {
        if (!p.endsWith('/')) {
          res.writeHead(301, { location: p + '/' + url.search }).end();
          return;
        }
        file = join(file, 'index.html');
      }
      if (!existsSync(file)) {
        res.writeHead(404, { 'content-type': 'text/html' }).end('404');
        return;
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
      res.end(readFileSync(file));
    });
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', ok));
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}${PATH}`;
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((ok) => this.server.close(() => ok()));
  }
}

/* ---------------------------------------------------------------- legacy helpers */

interface LegacySave {
  v?: number;
  S: Record<string, unknown> & { moves: number; draw: number; seed: number };
  hist: string[];
}

const legacySave = (page: Page): Promise<LegacySave> => page.evaluate(() => JSON.parse(localStorage.getItem('klondike.game') ?? 'null') as LegacySave);

/** Taps a legacy card (top strip). */
async function legacyTap(page: Page, c: number): Promise<void> {
  const box = await page.locator(`.card[data-c="${c}"]`).boundingBox();
  if (!box) throw new Error(`legacy card ${c} not visible`);
  await page.mouse.click(box.x + box.width / 2, box.y + Math.min(10, box.height / 4));
  await page.waitForTimeout(300);
}

/** Plays `n` moves in the legacy Klondike: tap a card that can move, else draw (space). */
async function legacyPlay(page: Page, n: number): Promise<void> {
  const start = (await legacySave(page)).S.moves;
  for (let guard = 0; guard < n * 6 && (await legacySave(page)).S.moves < start + n; guard++) {
    const S = (await legacySave(page)).S as unknown as { waste: number[]; t: number[][]; up: boolean[]; moves: number };
    const cands: number[] = [];
    if (S.waste.length) cands.push(S.waste[S.waste.length - 1] as number);
    for (const p of S.t) {
      const u = p.findIndex((c) => S.up[c]);
      if (u >= 0) cands.push(p[u] as number);
    }
    let moved = false;
    for (const c of cands) {
      await legacyTap(page, c);
      if ((await legacySave(page)).S.moves > S.moves) {
        moved = true;
        break;
      }
    }
    if (!moved) {
      await page.keyboard.press(' ');
      await page.waitForTimeout(250);
    }
  }
  expect((await legacySave(page)).S.moves).toBeGreaterThanOrEqual(start + n);
}

/* ---------------------------------------------------------------- browser helpers */

const appId = async (page: Page): Promise<string> => {
  const cdp = await page.context().newCDPSession(page);
  const r = (await cdp.send('Page.getAppId')) as { appId?: string };
  await cdp.detach();
  return r.appId ?? '';
};

const cacheNames = (page: Page): Promise<string[]> => page.evaluate(() => caches.keys());
const registrations = (page: Page): Promise<string[]> =>
  page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope));
const controlled = (page: Page): Promise<boolean> => page.evaluate(() => !!navigator.serviceWorker.controller);
const storageJSON = (page: Page, key: string): Promise<unknown> => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as unknown, key);
/**
 * What the legacy pages do when the app comes back to the foreground (visibilitychange →
 * reg.update()). Not awaited in the page: the takeover may navigate it away meanwhile.
 */
const checkForUpdate = (page: Page): Promise<void> =>
  page.evaluate(() => {
    void navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => undefined);
  });

type Hooks = { __solitaire: { state(): SerializedState; ready(): Promise<void>; idle(): boolean } };
const newState = (page: Page): Promise<SerializedState> => page.evaluate(() => (window as unknown as Hooks).__solitaire.state());

const expected = (board: unknown): Pick<SerializedState, 'piles' | 'faceUp'> => {
  const s = legacyBoardToState(board);
  if (!s) throw new Error('legacy board did not convert');
  const ser = serializeState(s);
  return { piles: ser.piles, faceUp: ser.faceUp };
};

test.describe.configure({ mode: 'serial' });

test('the installed legacy app becomes the new app: game, stats, draw preference, beta data; deep links, /next/, offline', async ({ context, page }) => {
  test.setTimeout(180_000);
  const site = new Site(OLD);
  await site.start();
  const base = site.base;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    // ---- before: the legacy app, its worker installed and controlling
    await page.goto(base);
    await expect(page.locator('h1')).toHaveText('Solitär Kollektion');
    await expect.poll(() => controlled(page), { timeout: 15_000 }).toBe(true);
    expect(await cacheNames(page)).toEqual(['solitaer-v3']);
    const idBefore = await appId(page);
    expect(idBefore).toBe(base);

    // earlier Klondike results (as the legacy page writes them), then into Klondike: draw 3, play
    await page.evaluate(() => localStorage.setItem('klondike.stats', JSON.stringify({ played: 12, won: 5, best: 190, streak: 2, bestStreak: 3 })));
    await page.click('a.game');
    await page.waitForURL(/klondike\/$/);
    await page.waitForSelector('.card');
    await page.click('#bMenu');
    await page.click('#d3');
    await page.click('#mClose');
    await legacyPlay(page, 4);
    const legacy = await legacySave(page);
    expect(legacy.v).toBe(1);
    expect(legacy.S.draw).toBe(3);
    expect(await storageJSON(page, 'klondike.pref')).toEqual({ draw: 3 });
    expect(await storageJSON(page, 'klondike.stats')).toMatchObject({ played: 13, won: 5 });

    // the /next/ beta was opened once in this browser: its worker exists and it imported the
    // legacy Klondike into solitaire-beta/ (the trap for double counting); dark → light there
    const beta = await context.newPage();
    await beta.goto(base + 'next/?test=1#/');
    await expect(beta.locator('[data-screen=launcher]')).toBeVisible();
    await expect.poll(() => registrations(beta), { timeout: 15_000 }).toContain(base + 'next/');
    await expect.poll(async () => (await cacheNames(beta)).some((n) => n.startsWith('solitaire-next'))).toBe(true);
    await beta.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('solitaire-beta/settings') ?? '{"v":1,"global":{},"games":{}}') as { global: Record<string, unknown> };
      s.global.scheme = 'light';
      localStorage.setItem('solitaire-beta/settings', JSON.stringify(s));
    });
    expect(totals(validateStats(await storageJSON(beta, 'solitaire-beta/stats'))!, 'klondike').played).toBe(13);
    await beta.close();

    // ---- deploy: the new artifact replaces the old one
    site.root = NEW;
    // the legacy page checks for an update (as it does whenever the app comes back to the front)
    await checkForUpdate(page);
    // the new worker takes over without a prompt and moves the page into the new Klondike
    await page.waitForURL(/#\/play\/klondike$/, { timeout: 30_000 });
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    expect(await controlled(page)).toBe(true);
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(base + 'sw.js');
    const caches1 = await cacheNames(page);
    expect(caches1.filter((n) => n.startsWith('solitaer-'))).toEqual([]);
    expect(caches1.some((n) => n.startsWith('solitaire-precache-'))).toBe(true);
    expect(await page.title()).toBe('Klondike · Solitär Kollektion'); // the stable title, not "(Test)"

    // same installed-app identity (no manifest id → start_url, like the legacy manifest)
    expect(await appId(page)).toBe(idBefore);
    const manifest = (await (await page.request.get(base + 'manifest.webmanifest')).json()) as Record<string, unknown>;
    expect(manifest.id).toBeUndefined();
    expect(manifest).toMatchObject({ start_url: './', scope: './', name: 'Solitär Kollektion', short_name: 'Solitär' });

    // the game continues with the same cards; undo goes back into the legacy history
    const saved = (await storageJSON(page, 'solitaire/game/klondike')) as { seed: number; opts: { draw: number }; snapshot: SerializedState };
    expect(saved.seed).toBe(legacy.S.seed);
    expect(saved.opts.draw).toBe(3);
    expect({ piles: saved.snapshot.piles, faceUp: saved.snapshot.faceUp }).toEqual(expected(legacy.S));
    await page.goto(base + '?test=1#/play/klondike');
    await page.waitForFunction(() => !!(window as unknown as Partial<Hooks>).__solitaire);
    await page.evaluate(() => (window as unknown as Hooks).__solitaire.ready());
    await page.waitForFunction(() => (window as unknown as Hooks).__solitaire.idle());
    const now = await newState(page);
    expect({ piles: now.piles, faceUp: now.faceUp }).toEqual(expected(legacy.S));
    expect(now.moves).toBe(legacy.S.moves);
    await expect(page.locator('[data-action=undo]')).toBeEnabled();
    await page.locator('[data-action=undo]').click();
    await page.waitForFunction(() => (window as unknown as Hooks).__solitaire.idle());
    const undone = await newState(page);
    expect({ piles: undone.piles, faceUp: undone.faceUp }).toEqual(expected(JSON.parse(legacy.hist[legacy.hist.length - 1] as string)));

    // stats include the legacy totals exactly once (not again through the beta), draw 3 kept,
    // the beta's design choice came over
    const stats = validateStats(await storageJSON(page, 'solitaire/stats'));
    expect(stats).not.toBeNull();
    expect(totals(stats!, 'klondike')).toMatchObject({ played: 13, won: 5, bestStreak: 3, bestTimeMs: 190_000 });
    const settings = (await storageJSON(page, 'solitaire/settings')) as { global: { scheme: string }; games: { klondike?: { draw?: number } } };
    expect(settings.games.klondike?.draw).toBe(3);
    expect(settings.global.scheme).toBe('light');
    expect(await page.evaluate(() => document.documentElement.dataset.scheme)).toBe('light');
    // legacy keys are still there (rollback)
    expect(await storageJSON(page, 'klondike.stats')).toMatchObject({ played: 13, won: 5 });
    // Erfolge: what the migrated legacy stats prove (5 wins, best 3:10) is granted once, as
    // "from earlier games", and waits for the one calm summary; Klondike was played before, so
    // its short introduction never opened (it counts as seen)
    const ach = (await storageJSON(page, 'solitaire/achievements')) as { unlocked: Record<string, number>; pending: string[]; retro: number };
    expect(ach).toMatchObject({ unlocked: { 'first-win': 0, 'klondike-win': 0 }, pending: ['first-win', 'klondike-win'], retro: 1 });
    expect(Object.keys(ach.unlocked)).toHaveLength(2);
    expect(await storageJSON(page, 'solitaire/intro')).toEqual({ v: 1, seen: ['klondike'] });
    await expect(page.locator('dialog[data-dialog=intro]')).toHaveCount(0);

    // the old deep link klondike/ lands in Klondike (from the service worker: works offline too)
    const deep = await page.goto(base + 'klondike/');
    expect(deep?.fromServiceWorker()).toBe(true);
    await page.waitForURL(/#\/play\/klondike$/);
    await expect(page.locator('[data-screen=game]')).toBeVisible();

    // /next/: the beta's worker is replaced by the retiring one, which removes itself and its caches
    const next = await context.newPage();
    await next.goto(base + 'next/');
    await next.waitForURL(base, { timeout: 30_000 });
    await expect(next.locator('[data-screen=launcher]')).toBeVisible();
    await expect.poll(() => registrations(next), { timeout: 15_000 }).toEqual([base]);
    await expect.poll(async () => (await cacheNames(next)).filter((n) => n.startsWith('solitaire-next'))).toEqual([]);
    expect(await storageJSON(next, 'solitaire-beta/settings')).not.toBeNull(); // beta data stays
    await next.close();

    // offline afterwards: start page, Klondike and the old deep link come from the cache
    await context.setOffline(true);
    await page.goto(base);
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await page.goto(base + 'klondike/');
    await page.waitForURL(/#\/play\/klondike$/);
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    // not precached: the old deep link without slash (GitHub Pages redirects it only online) and
    // the retired next/ → Klondike / the start page instead of the browser's error page
    await page.goto(base + 'klondike');
    await page.waitForURL(/#\/play\/klondike$/);
    await expect(page.locator('[data-screen=game]')).toBeVisible();
    await page.goto(base + 'next/');
    await page.waitForURL(base + '#/');
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await context.setOffline(false);

    // ---- a later release keeps the normal prompt flow (no takeover, no forced reload)
    site.root = NEW2;
    await page.goto(base + '?test=1#/');
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await checkForUpdate(page);
    await expect(page.locator('#update-now')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    await page.locator('#update-now').click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { marker?: number }).marker ?? 0).catch(() => -1), { timeout: 20_000 })
      .toBe(0); // reloaded
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await site.stop();
  }
});

test('a new-app page already open under the legacy worker is not reloaded; the legacy page next to it is moved', async ({ context, page }) => {
  test.setTimeout(120_000);
  const site = new Site(OLD);
  await site.start();
  const base = site.base;
  try {
    await page.goto(base);
    await expect.poll(() => controlled(page), { timeout: 15_000 }).toBe(true);

    // deployed, but the new worker is not installed yet (its sw.js not reachable for the moment)
    site.root = NEW;
    site.hideSw = true;
    const other = await context.newPage();
    await other.goto(base); // legacy worker: answers from its cache and refreshes it in the background
    await expect(other.locator('h1')).toHaveText('Solitär Kollektion');
    await expect
      .poll(() => other.evaluate(async () => (await (await caches.match(location.href))?.text())?.includes('id="app"') ?? false), { timeout: 15_000 })
      .toBe(true);
    await other.goto(base + '?test=1#/'); // now the NEW start page, served by the legacy worker
    await expect(other.locator('[data-screen=launcher]')).toBeVisible();
    await other.evaluate(() => ((window as unknown as { marker: number }).marker = 1));

    site.hideSw = false;
    await checkForUpdate(page); // the legacy page finds the new worker
    // moved: the legacy start page became the new one (same URL)
    await expect(page.locator('[data-screen=launcher]')).toBeVisible({ timeout: 30_000 });
    // the new-app page answered the worker's question and was left alone, now controlled by the new worker
    expect(await other.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    await expect.poll(() => other.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
    await expect(other.locator('#update-now')).toHaveCount(0);
    expect((await cacheNames(other)).filter((n) => n.startsWith('solitaer-'))).toEqual([]);
  } finally {
    await site.stop();
  }
});

test('an interrupted switch is never a white page offline: the old start page from the legacy cache, else a message; online it heals', async ({ context, page }) => {
  test.setTimeout(120_000);
  const site = new Site(OLD);
  await site.start();
  const base = site.base;
  const legacyCached = (p: Page, path: string): Promise<string> =>
    p.evaluate(async (u) => (await (await caches.open('solitaer-v3')).match(u))?.text() ?? '', base + path);
  try {
    await page.goto(base);
    await expect.poll(() => controlled(page), { timeout: 15_000 }).toBe(true);

    // deployed; the legacy worker serves the old start page and puts the NEW index.html into its
    // cache in the background, but the new worker does not get installed (connection lost)
    site.root = NEW;
    site.hideSw = true;
    await page.goto(base);
    await expect.poll(async () => (await legacyCached(page, '')).includes('id="app"'), { timeout: 15_000 }).toBe(true);

    // offline start: the new index.html without its scripts → back to the old start page
    site.offline = true;
    await page.goto(base);
    await page.waitForURL(base + 'index.html', { timeout: 15_000 });
    await expect(page.locator('h1')).toHaveText('Solitär Kollektion');
    await expect(page.locator('a.game').first()).toBeVisible();
    await expect(page.locator('#boot-fail')).toHaveCount(0); // the legacy page

    // the legacy cache has the new page under index.html too (refreshed online): no old page
    // left to go to → the German message on the table colour, never a white page
    site.offline = false;
    await page.reload();
    await expect.poll(async () => (await legacyCached(page, 'index.html')).includes('boot-fail'), { timeout: 15_000 }).toBe(true);
    site.offline = true;
    const other = await context.newPage();
    await other.goto(base);
    await expect(other.locator('#boot-fail')).toBeVisible({ timeout: 15_000 });
    await expect(other.locator('#boot-fail p')).toHaveText('Die neue Version ist noch nicht vollständig geladen. Bitte die App einmal mit Internetverbindung öffnen.');
    await expect(other.locator('#boot-fail button')).toHaveText('Neu laden');
    expect(other.url()).toBe(base);
    expect(await other.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');

    // online again: the new worker installs, takes over and moves both pages into the new app
    site.offline = false;
    site.hideSw = false;
    await checkForUpdate(page);
    await page.waitForURL(base + '#/', { timeout: 30_000 });
    await expect(page.locator('[data-screen=launcher]')).toBeVisible();
    await expect(other.locator('[data-screen=launcher]')).toBeVisible({ timeout: 30_000 });
    await expect(other.locator('#boot-fail')).toBeHidden();
    expect((await cacheNames(other)).filter((n) => n.startsWith('solitaer-'))).toEqual([]);
  } finally {
    await site.stop();
  }
});

test('rollback (fassung = alt): an open new-app page reloads into the legacy app', async ({ page }) => {
  test.setTimeout(120_000);
  const site = new Site(OLD);
  await site.start();
  const base = site.base;
  try {
    await page.goto(base);
    await expect.poll(() => controlled(page), { timeout: 15_000 }).toBe(true);
    site.root = NEW;
    await checkForUpdate(page);
    await expect(page.locator('[data-screen=launcher]')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));

    // rollback: the legacy worker installs, skips waiting and claims the page (no prompt)
    site.root = ROLLBACK;
    await checkForUpdate(page);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { marker?: number }).marker ?? 0).catch(() => -1), { timeout: 30_000 })
      .toBe(0); // reloaded
    await expect(page.locator('h1')).toHaveText('Solitär Kollektion');
    await expect(page.locator('a.game').first()).toBeVisible();
    await expect(page.locator('[data-screen=launcher]')).toHaveCount(0);
    expect(await cacheNames(page)).toContain('solitaer-v3');
  } finally {
    await site.stop();
  }
});

