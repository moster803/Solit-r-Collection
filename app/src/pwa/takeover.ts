/**
 * Takeover of the legacy app (architektur.md §8, Phase 2 "Umstieg"). Needed in every release,
 * not only the first one after the switch: never remove it (see shouldTakeOver).
 *
 * The legacy app (legacy/ in the repo) registered `sw.js` with scope './' at the same URL as
 * this app's service worker. Its pages have no update prompt, so a new worker that waits for
 * "Aktualisieren" would wait forever. When the new worker replaces the LEGACY worker it
 * therefore takes over at once: skipWaiting() at install, clients.claim() and deleting the
 * legacy caches at activate, then the old pages still open are navigated into the new app
 * (the legacy Klondike page saves its game on `pagehide`, so nothing is lost). Every later
 * release, where a worker of this app is active, keeps the normal prompt flow.
 *
 * DOM-free and free of service-worker globals, so the decisions are unit-tested in node
 * (tests/unit/takeover.test.ts); src/sw.ts wires them up.
 */

/** Cache names of the legacy worker: 'solitaer-' + VERSION ('solitaer-v3' was the last one). */
export const LEGACY_CACHE_PREFIX = 'solitaer-';

export const isLegacyCache = (name: string): boolean => name.startsWith(LEGACY_CACHE_PREFIX);

/** The part of CacheStorage that legacyCaches() needs (window.caches and self.caches both fit). */
export interface CacheStorageLike {
  keys(): Promise<string[]>;
  open(name: string): Promise<{ match(request: string): Promise<unknown> }>;
}

/**
 * The legacy caches of THIS app: 'solitaer-*' caches that hold an entry for `url` (the scope
 * URL = the legacy start page, which the legacy worker always caches; the page side asks for
 * its index.html). The origin moster803.github.io is shared by all Pages sites of the owner,
 * and CacheStorage is per origin, so the name alone could match another site's cache: such a
 * cache must neither force a takeover nor be deleted.
 */
export async function legacyCaches(storage: CacheStorageLike, url: string, names?: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  let list: readonly string[];
  try {
    list = names ?? (await storage.keys());
  } catch {
    return out;
  }
  for (const name of list) {
    if (!isLegacyCache(name)) continue;
    try {
      if (await (await storage.open(name)).match(url)) out.push(name);
    } catch {
      /* unreadable: not ours to judge */
    }
  }
  return out;
}

export interface TakeoverInput {
  /** The registration already has an active worker (else this is a first install). */
  hasActive: boolean;
  /** Cache names that existed when this worker started (before it precached anything). */
  cacheNames: readonly string[];
  /** Of those, the legacy caches of this app (legacyCaches()). */
  legacyCacheNames: readonly string[];
  /**
   * This app's precache name (workbox `cacheNames.precache`: 'solitaire-precache-v2-v1'; the
   * suffix 'v1' set in sw.ts replaces workbox's default scope suffix, so it is NOT scope-specific).
   */
  ownPrecache: string;
}

/**
 * True when the new worker must take over without a prompt: an active worker exists and it
 * is not one of ours. "Not ours" = legacy caches of this app exist (the legacy worker always
 * has one), or our own precache is missing (every worker of this app has filled it before it
 * became active). A first install (no active worker) needs no takeover: nothing controls the page.
 *
 * This is a permanent condition, not a one-release switch: a phone that skips releases still
 * runs the legacy worker when it meets a later one. Never remove it.
 */
export function shouldTakeOver(i: TakeoverInput): boolean {
  if (!i.hasActive) return false;
  return i.legacyCacheNames.length > 0 || !i.cacheNames.includes(i.ownPrecache);
}

/** Message the worker sends to a window to ask "are you the new app?" (it answers on the port). */
export const PING = 'SOLITAIRE_PING';
export const PONG = 'SOLITAIRE_PONG';

/**
 * Where a window of the legacy app goes after the takeover, or null to leave it alone.
 * - the legacy Klondike page (`klondike/`, `klondike/index.html`) → the new Klondike route
 *   (its game was saved on pagehide and is imported by migration 001);
 * - the legacy start page (scope root or index.html) → the same address in the new app;
 * - anything else (e.g. a /next/ page) is not ours to move.
 */
export function takeoverTarget(clientUrl: string, scope: string): string | null {
  let url: URL;
  let base: URL;
  try {
    url = new URL(clientUrl);
    base = new URL(scope);
  } catch {
    return null;
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null;
  const rest = url.pathname.slice(base.pathname.length);
  if (rest === 'klondike' || rest === 'klondike/' || rest === 'klondike/index.html') return new URL('./#/play/klondike', base).href;
  // keep query and hash: a page that came through the new klondike/ stub while the legacy
  // worker still answered is the legacy start page at './#/play/klondike'
  if (rest === '' || rest === 'index.html') return new URL('./' + url.search + url.hash, base).href;
  return null;
}

/**
 * Offline fallback for a navigation in the scope that the precache does not answer (the
 * legacy worker sent every failed navigation to its cached start page). The old deep link
 * without the trailing slash (`klondike`, which GitHub Pages only redirects online) goes to
 * Klondike, anything else in the scope to the start page; null outside the scope.
 */
export function offlineNavigationTarget(requestUrl: string, scope: string): string | null {
  let url: URL;
  let base: URL;
  try {
    url = new URL(requestUrl);
    base = new URL(scope);
  } catch {
    return null;
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null;
  const rest = url.pathname.slice(base.pathname.length);
  if (/^klondike(?:\/(?:index\.html)?)?$/.test(rest)) return new URL('./' + url.search + '#/play/klondike', base).href;
  return base.href;
}
