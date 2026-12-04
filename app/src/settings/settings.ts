/**
 * Typed settings with defaults. Stored under 'settings' (namespaced by Kv).
 *
 * `games[<id>]` holds the options for the NEXT game of that type (validated by the game
 * module's `normalizeOptions` when used). Unknown/invalid values fall back to defaults,
 * so a damaged or older settings object never breaks the app.
 */

import type { AutoPlayPolicy } from '../engine/autoplay';
import type { Kv } from '../persist/kv';

export const SETTINGS_KEY = 'settings';

export interface GlobalSettings {
  /** Automatic moves to the foundations. */
  autoPlay: AutoPlayPolicy;
  /** Offer the auto-complete button when the game is certainly won. */
  autoComplete: boolean;
  /** Single tap moves a card to its best target (else: tap to select, tap the target). */
  tapToMove: boolean;
  leftHanded: boolean;
  animation: 'normal' | 'fast' | 'off';
  sound: boolean;
  haptics: boolean;
  showTimer: boolean;
  theme: 'system' | 'light' | 'dark';
  largeIndices: boolean;
}

export interface Settings {
  v: 1;
  global: GlobalSettings;
  games: Record<string, Record<string, unknown>>;
}

export const DEFAULT_GLOBAL: GlobalSettings = {
  autoPlay: 'safe',
  autoComplete: true,
  tapToMove: true,
  leftHanded: false,
  animation: 'normal',
  sound: false,
  haptics: true,
  showTimer: true,
  theme: 'system',
  largeIndices: false,
};

export function defaultSettings(): Settings {
  return { v: 1, global: { ...DEFAULT_GLOBAL }, games: {} };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function validateSettings(raw: unknown): Settings | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const g = isObj(raw.global) ? raw.global : {};
  const d = DEFAULT_GLOBAL;
  const bool = (k: keyof GlobalSettings): boolean => (typeof g[k] === 'boolean' ? (g[k] as boolean) : (d[k] as boolean));
  const out: Settings = {
    v: 1,
    global: {
      autoPlay: pick(g.autoPlay, ['off', 'safe', 'always'] as const, d.autoPlay),
      autoComplete: bool('autoComplete'),
      tapToMove: bool('tapToMove'),
      leftHanded: bool('leftHanded'),
      animation: pick(g.animation, ['normal', 'fast', 'off'] as const, d.animation),
      sound: bool('sound'),
      haptics: bool('haptics'),
      showTimer: bool('showTimer'),
      theme: pick(g.theme, ['system', 'light', 'dark'] as const, d.theme),
      largeIndices: bool('largeIndices'),
    },
    games: {},
  };
  if (isObj(raw.games)) for (const [id, o] of Object.entries(raw.games)) if (isObj(o)) out.games[id] = { ...o };
  return out;
}

export function loadSettings(kv: Kv): Settings {
  // Settings from a newer app version are left in place (defaults are used meanwhile).
  return kv.get(SETTINGS_KEY, validateSettings, { version: 1 }) ?? defaultSettings();
}

export function saveSettings(kv: Kv, s: Settings): boolean {
  return kv.set(SETTINGS_KEY, s);
}
