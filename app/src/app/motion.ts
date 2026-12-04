/**
 * App-wide motion level (design.md §3 "Reduced motion"): Settings → Animationen
 * (Normal / Reduziert / Aus) combined with the system's prefers-reduced-motion, which is
 * followed live. The level is mirrored to <html data-motion="…"> so CSS (sheets, screen
 * changes) can follow it, and listeners (the board) are told about every change.
 */

import { resolveMotion, type AnimationSetting, type MotionLevel } from '../render/motion';
import { prefersReducedMotion } from './dom';

let setting: AnimationSetting = 'normal';
let level: MotionLevel = 'normal';
let watching = false;
const listeners = new Set<(l: MotionLevel) => void>();

function update(): void {
  const next = resolveMotion(setting, prefersReducedMotion());
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = next;
  if (next === level) return;
  level = next;
  for (const cb of listeners) cb(level);
}

/** Applies the setting (call at boot and whenever it changes). */
export function setAnimationSetting(s: AnimationSetting): void {
  setting = s;
  if (!watching && typeof matchMedia === 'function') {
    watching = true;
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', update);
  }
  update();
}

export function motionLevel(): MotionLevel {
  return level;
}

/** Subscribes to level changes; returns the unsubscribe function. */
export function onMotionChange(cb: (l: MotionLevel) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
