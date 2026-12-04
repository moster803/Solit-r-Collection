/// <reference lib="webworker" />
/**
 * Service worker (vite-plugin-pwa, strategy injectManifest).
 *
 * - Precaches every build file (all game chunks too, so every game works offline).
 * - Navigations to the scope root / index.html are answered with the precached
 *   index.html; other paths inside the scope (klondike/, next/, …) go to the network.
 * - Update flow is "prompt": the new worker waits until the page sends SKIP_WAITING
 *   (after the player tapped "Aktualisieren"); no clients.claim, no auto reload.
 * - Cache names carry their own prefix ('solitaire-next-…' for the /next/ beta) and the
 *   beta never touches the legacy app's 'solitaer-*' caches.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { setCacheNameDetails } from 'workbox-core';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };
declare const __CACHE_PREFIX__: string;

setCacheNameDetails({ prefix: __CACHE_PREFIX__, suffix: 'v1' });

self.addEventListener('message', (event: ExtendableMessageEvent) => {
  const data = event.data as { type?: string } | null;
  if (data && data.type === 'SKIP_WAITING') void self.skipWaiting();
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
