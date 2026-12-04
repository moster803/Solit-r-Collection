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
import { t } from './i18n';
import { actionToast, toast, type ToastHandle } from './shell/toast';
import type { App } from './app';

const CHECK_EVERY_MS = 5 * 60 * 1000;

export function setupUpdates(app: App): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV || !location.protocol.startsWith('http')) return;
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
