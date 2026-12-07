/**
 * Service-worker registration and update UX (architektur.md §7).
 *
 * - registerType 'prompt': a new version waits until the player taps "Aktualisieren".
 * - The reload never happens mid-move: we wait until no drag/animation is running and
 *   save the game first.
 * - An installed PWA can stay resident for days without navigating, so we also ask the
 *   browser to check for a new service worker whenever the app becomes visible again
 *   (at most every 5 minutes).
 */

import { registerSW } from 'virtual:pwa-register';
import { PING, PONG, legacyCaches } from '../pwa/takeover';
import { t } from './i18n';
import { actionToast, toast, type ToastHandle } from './shell/toast';
import type { App } from './app';

const CHECK_EVERY_MS = 5 * 60 * 1000;

export function setupUpdates(app: App): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV || !location.protocol.startsWith('http')) return;
  // The one-time takeover of the legacy app (src/pwa/takeover.ts) moves every open page that
  // does not answer this into the new app; pages of this app answer, so they are left alone.
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const data = e.data as { type?: unknown } | null;
    if (data && data.type === PING) e.ports[0]?.postMessage(PONG);
  });
  navigator.serviceWorker.startMessages();
  let prompt: ToastHandle | null = null;
  let lastCheck = Date.now();
  let offlineShown = false;
  const offlineReady = (): void => {
    if (offlineShown) return;
    offlineShown = true;
    toast(t.toast.offlineReady, 3000);
  };

  const reloadWhenIdle = async (): Promise<void> => {
    await app.whenIdle();
    app.flushSave();
    location.reload();
  };

  // A worker took control without the player asking ("Aktualisieren" sets `asked`). Either the
  // takeover of the legacy app (our worker; it deleted the legacy caches before claiming: nothing
  // to do, this page is already the new app), or a ROLLBACK: the legacy worker (deploy.yml
  // fassung = alt) installs, skips waiting and claims every page itself, so workbox never sees a
  // waiting worker and shows no prompt. Under it this page's game chunks are gone (404), so
  // reload into the legacy app, at a quiet moment and with the game saved.
  // The controller changes at the START of the new worker's activation; ours deletes the legacy
  // caches in its activate handler, so look only once it is 'activated'.
  let asked = false;
  const activated = (w: ServiceWorker): Promise<void> =>
    new Promise((resolve) => {
      if (w.state === 'activated' || w.state === 'redundant') return resolve();
      const on = (): void => {
        if (w.state !== 'activated' && w.state !== 'redundant') return;
        w.removeEventListener('statechange', on);
        resolve();
      };
      w.addEventListener('statechange', on);
    });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const controller = navigator.serviceWorker.controller;
    if (asked || !controller || !('caches' in window)) return;
    void activated(controller)
      .then(() => legacyCaches(caches, new URL('./', location.href).href))
      .then((legacy) => {
        if (legacy.length && !asked) void reloadWhenIdle();
      })
      .catch(() => undefined);
  });

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (prompt) return;
      prompt = actionToast(
        t.toast.updateAvailable,
        [
          {
            label: t.toast.update,
            primary: true,
            id: 'update-now',
            onClick: () => {
              prompt?.close();
              prompt = null;
              asked = true;
              void app.whenIdle().then(() => {
                app.flushSave();
                void updateSW(true);
              });
            },
          },
          {
            label: t.toast.later,
            id: 'update-later',
            onClick: () => {
              prompt?.close();
              prompt = null;
            },
          },
        ],
        'update',
      );
    },
    onOfflineReady() {
      offlineReady();
    },
    onNeedReload() {
      void reloadWhenIdle();
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // A service worker of another scope can control this page (the legacy app's at the
      // site root controls /next/). workbox then takes our FIRST install for an update and
      // never reports "offline ready", so watch the first install ourselves.
      const controller = navigator.serviceWorker.controller;
      const first = reg.installing ?? reg.waiting;
      if (!reg.active && first && controller && controller.scriptURL !== first.scriptURL) {
        first.addEventListener('statechange', () => {
          if (first.state === 'activated') offlineReady();
        });
      }
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - lastCheck < CHECK_EVERY_MS) return;
        lastCheck = Date.now();
        reg.update().catch(() => undefined);
      });
    },
  });
}
