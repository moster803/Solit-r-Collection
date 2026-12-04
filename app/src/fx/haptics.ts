/**
 * Vibration (design.md §3 "Haptics"): navigator.vibrate, feature-detected. Works in Chrome
 * and Samsung Internet on Android; iOS and desktops have none. The system may still
 * suppress it (battery saver, do not disturb), so it is never the only feedback.
 */

export function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/** Sends a pattern (ms, odd entries are pauses). Returns false if nothing was sent. */
export function vibrate(pattern: readonly number[]): boolean {
  if (!pattern.length || !canVibrate()) return false;
  try {
    return navigator.vibrate(pattern.length === 1 ? (pattern[0] as number) : [...pattern]);
  } catch {
    return false;
  }
}
