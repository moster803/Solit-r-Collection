/**
 * Typed settings with defaults. Stored under 'settings' (namespaced by Kv).
 *
 * `games[<id>]` holds the options for the NEXT game of that type (validated by the game
 * module's `normalizeOptions` when used). Unknown/invalid values fall back to defaults,
 * so a damaged or older settings object never breaks the app.
 */

import type { AutoPlayPolicy } from '../engine/autoplay';
import { DEFAULT_VOLUME, VIBRATION_LEVELS, type VibrationLevel } from '../fx/spec';
import { DEAL_LEVELS, type DealLevel } from '../games/level';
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
  /** Settings → Animationen: Normal / Reduziert / Aus (design.md §3). */
  animation: AnimationChoice;
  /** Settings → Ton und Vibration: synthesised sounds (default off, design.md §3). */
  sound: boolean;
  /** Sound volume 0..1 (slider). */
  volume: number;
  /**
   * The start page asked once "Töne einschalten?" (design.md §3: sound is off by default and
   * asked once). Additive: an older build drops it, so after a rollback the question comes once more.
   */
  soundAsked: boolean;
  /**
   * "Kurze Einführung beim ersten Start" (Settings → Steuerung): a game's short introduction opens
   * on its first start. Additive (default on): an older build drops it.
   */
  intros: boolean;
  /**
   * Phase 1a flag, kept for rollback: always written as `vibration !== 'off'` (an older
   * build that rewrites the settings keeps "Aus" this way).
   */
  haptics: boolean;
  /** Vibration strength: Aus / Leicht / Normal / Stark. */
  vibration: VibrationLevel;
  showTimer: boolean;
  /** Visual theme (registry: src/app/theme.ts). Only 'kiefer' exists so far. */
  theme: ThemeId;
  /** Light/dark: follow the system (default) or fixed. */
  scheme: ColorScheme;
  /** Card index letters: German A/B/D/K or international A/J/Q/K. */
  cardLabels: CardLabels;
  /** "Großdruck": bigger, bolder indices, one large suit symbol, wider face-up steps. */
  largePrint: boolean;
  /** Suit colours: classic 2 colours or one of the 4-colour presets. */
  suitColors: SuitColors;
  /** The level the "Tagesaufgabe" was played in last: one tap on the start page starts the next one there. Additive. */
  dailyLevel: DealLevel;
}

export const THEME_IDS = ['kiefer'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export type ColorScheme = 'system' | 'light' | 'dark';
export type AnimationChoice = 'normal' | 'reduced' | 'off';
export type CardLabels = 'de' | 'intl';
export type SuitColors = 'two' | 'international' | 'tournament';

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
  volume: DEFAULT_VOLUME,
  soundAsked: false,
  intros: true,
  haptics: true,
  vibration: 'normal',
  showTimer: true,
  theme: 'kiefer',
  scheme: 'system',
  cardLabels: 'de',
  largePrint: false,
  suitColors: 'two',
  dailyLevel: 'easy',
};

export function defaultSettings(): Settings {
  return { v: 1, global: { ...DEFAULT_GLOBAL }, games: {} };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

const SCHEMES = ['system', 'light', 'dark'] as const;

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
      // Phase 1a had an unused 'fast' value (never offered in the UI): it becomes 'normal'.
      animation: pick(g.animation, ['normal', 'reduced', 'off'] as const, d.animation),
      sound: bool('sound'),
      volume: typeof g.volume === 'number' && Number.isFinite(g.volume) ? Math.min(1, Math.max(0, g.volume)) : d.volume,
      soundAsked: bool('soundAsked'),
      intros: bool('intros'),
      haptics: bool('haptics'),
      // older settings only had the on/off flag: off stays off
      vibration: pick(g.vibration, VIBRATION_LEVELS, g.haptics === false ? 'off' : d.vibration),
      showTimer: bool('showTimer'),
      theme: pick(g.theme, THEME_IDS, d.theme),
      // Phase 1a stored the light/dark choice as `theme` ('system'|'light'|'dark').
      scheme: pick(g.scheme, SCHEMES, pick(g.theme, SCHEMES, d.scheme)),
      cardLabels: pick(g.cardLabels, ['de', 'intl'] as const, d.cardLabels),
      // Phase 1a had an unused `largeIndices` flag; it means the same.
      largePrint: typeof g.largePrint === 'boolean' ? g.largePrint : typeof g.largeIndices === 'boolean' ? g.largeIndices : d.largePrint,
      suitColors: pick(g.suitColors, ['two', 'international', 'tournament'] as const, d.suitColors),
      dailyLevel: pick(g.dailyLevel, DEAL_LEVELS, d.dailyLevel),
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
  // Rollback help: Phase 1a only knows `largeIndices` (and rebuilds the object on its first
  // save, dropping `largePrint`), so Großdruck is also written under the old name.
  return kv.set(SETTINGS_KEY, { ...s, global: { ...s.global, largeIndices: s.global.largePrint, haptics: s.global.vibration !== 'off' } });
}
