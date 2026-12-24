/** The player's day: the device's own clock and time zone, asked anew every time. */

import { localDay } from '../../achievements';

export const today = (): string => localDay(new Date());

/** How often an open app looks whether the day has changed. */
const CHECK_MS = 20_000;

/**
 * Calls `cb` whenever the player's day changes while the app is open: midnight, a changed clock or
 * time zone, or coming back to an app that slept for days. No timer to midnight: it would be wrong
 * after a clock change, and phones stop timers in the background. Returns the function that ends it.
 */
export function onNewDay(cb: () => void): () => void {
  let day = today();
  const check = (): void => {
    const now = today();
    if (now === day) return;
    day = now;
    cb();
  };
  const timer = window.setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', check);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
  };
}
