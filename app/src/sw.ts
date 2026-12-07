/// <reference lib="webworker" />
/**
 * Service worker (vite-plugin-pwa, strategy injectManifest).
 *
 * - Precaches every build file (all game chunks too, so every game works offline).
 * - Navigations to the scope root / index.html are answered with the precached
 *   index.html; klondike/ is the precached redirect stub (public/klondike/); other paths in
 *   the scope (next/, …) go to the network, and offline to the start page (`klondike`
 *   without slash: to Klondike).
 * - Update flow is "prompt": the new worker waits until the page sends SKIP_WAITING
 *   (after the player tapped "Aktualisieren"); no clients.claim, no auto reload.
 * - Exception, the takeover of the legacy app (src/pwa/takeover.ts): when the active worker
 *   is the legacy one, this worker skips waiting, claims the pages, deletes this app's legacy
 *   'solitaer-*' caches and moves the open legacy pages into the new app. Permanent: never
 *   remove it (phones that skip releases still run the legacy worker).
 * - Cache names carry their own prefix ('solitaire-…'; 'solitaire-next-…' for the old
 *   /next/ beta build).
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { cacheNames, setCacheNameDetails } from 'workbox-core';
import { PING, PONG, legacyCaches, offlineNavigationTarget, shouldTakeOver, takeoverTarget } from './pwa/takeover';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };
declare const __CACHE_PREFIX__: string;

setCacheNameDetails({ prefix: __CACHE_PREFIX__, suffix: 'v1' });

self.addEventListener('message', (event: ExtendableMessageEvent) => {
  const data = event.data as { type?: string } | null;
  if (data && data.type === 'SKIP_WAITING') void self.skipWaiting();
});

// ---- Takeover of the legacy app (architektur.md §8) ----
// NEVER remove this block: it is not a one-release switch. A phone that skips releases (the
// installed legacy app not opened for months) still runs the legacy worker when it meets
// whatever release is live then, and the legacy pages have no "Aktualisieren" button.
// The cache list is read when the script starts, i.e. before workbox's install handler
// creates this version's precache (an update reuses the same precache name, so its presence
// says "a worker of this app was here before").
const scope = self.registration.scope;
const startupCaches: Promise<string[]> = caches.keys().catch(() => []);
let takingOver = false;

self.addEventListener('install', (event: ExtendableEvent) => {
  event.waitUntil(
    startupCaches.then(async (names) => {
      const legacy = await legacyCaches(caches, scope, names);
      takingOver = shouldTakeOver({ hasActive: !!self.registration.active, cacheNames: names, legacyCacheNames: legacy, ownPrecache: cacheNames.precache });
      // The legacy pages have no "Aktualisieren" button: do not wait for one.
      if (takingOver) return self.skipWaiting();
      return undefined;
    }),
  );
});

/** Asks a window whether it runs this app (it answers PONG); legacy pages never answer. */
function isAppWindow(client: WindowClient): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 1500);
    channel.port1.onmessage = (e: MessageEvent) => {
      clearTimeout(timer);
      resolve(e.data === PONG);
    };
    try {
      client.postMessage({ type: PING }, [channel.port2]);
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

/** Navigates the legacy pages that are still open into the new app (start page or Klondike). */
async function moveLegacyWindows(): Promise<void> {
  const windows = await self.clients.matchAll({ type: 'window' });
  await Promise.all(
    windows.map(async (client) => {
      const target = takeoverTarget(client.url, scope);
      if (!target || (await isAppWindow(client))) return;
      // The legacy Klondike page saves its game on pagehide; migration 001 then imports it.
      await client.navigate(target).catch(() => null);
    }),
  );
}

self.addEventListener('activate', (event: ExtendableEvent) => {
  const done = legacyCaches(caches, scope).then(async (legacy) => {
    // takingOver is lost if the browser stopped the worker between install and activate;
    // the legacy caches still tell.
    if (!takingOver && legacy.length === 0) return false;
    await Promise.all(legacy.map((n) => caches.delete(n)));
    await self.clients.claim();
    return true;
  });
  event.waitUntil(done);
  // Navigate only after activation has finished (navigations wait for an activating worker).
  void done.then((took) => (took ? moveLegacyWindows() : undefined)).catch(() => undefined);
});

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// Only the app's own entry URL (scope root or index.html, any query) is answered with the
// app shell. Every other navigation in scope goes to the network: e.g. the old
// klondike/index.html redirect stub or /next/ below a root install would otherwise get
// this index.html, whose relative asset URLs do not resolve there (blank page).
const scopePath = new URL(self.registration.scope).pathname;
const escapeRe = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    allowlist: [new RegExp(`^${escapeRe(scopePath)}(?:index\\.html)?(?:\\?.*)?$`)],
  }),
);
// Every other navigation in the scope goes to the network. Offline, instead of the browser's
// error page (the legacy worker answered failed navigations with its start page): the old
// deep link without slash (`klondike`) → Klondike, anything else → the start page.
registerRoute(
  ({ request, url }) => request.mode === 'navigate' && url.href.startsWith(scope),
  async ({ request, url }) => {
    try {
      return await fetch(request);
    } catch (err) {
      const to = offlineNavigationTarget(url.href, scope);
      if (!to) throw err;
      return Response.redirect(to, 302);
    }
  },
);
