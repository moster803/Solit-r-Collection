/**
 * "Kurze Einführung" (docs/analyse/yukon-erfolge.md §16.3): when a game's short introduction opens
 * by itself, and which games the player has already seen it for. DOM-free.
 *
 * Kv key 'intro' (namespaced, additive): { v: 1, seen: string[] }. A newer value (`v` > 1) is
 * left alone and read as "nothing seen" for this session (nothing is written then).
 */

import { isNewerValue, type Kv } from '../../persist/kv';

export const INTRO_KEY = 'intro';

export interface IntroStore {
  v: 1;
  /** Game ids whose introduction opened once (or that needed none: stats or a save existed). */
  seen: string[];
}

export interface IntroDecision {
  game: string;
  /** Settings → Steuerung → "Kurze Einführung beim ersten Start". */
  enabled: boolean;
  seen: readonly string[];
  /** Games of this id counted in the stats (all variants). */
  played: number;
  /** A save of this game existed when it was opened. */
  hasSave: boolean;
  /** The saved game is being continued. */
  resumed: boolean;
  /** ?test=1: never by itself … */
  testMode: boolean;
  /** … unless the URL asks for it (&intro=1). */
  forced: boolean;
}

/** Only a fresh deal of a game the player has never touched, with the setting on (tests: only when forced). */
export function shouldShowIntro(x: IntroDecision): boolean {
  return !x.resumed && x.enabled && !x.seen.includes(x.game) && x.played === 0 && !x.hasSave && (!x.testMode || x.forced);
}

/**
 * The game needs no introduction any more and is marked seen without a sheet: the player already
 * has stats or a save for it (an existing player is never shown one).
 */
export function seenSilently(x: Pick<IntroDecision, 'game' | 'seen' | 'played' | 'hasSave'>): boolean {
  return !x.seen.includes(x.game) && (x.played > 0 || x.hasSave);
}

export function validateIntro(raw: unknown): IntroStore | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || (raw as { v?: unknown }).v !== 1) return null;
  const seen = (raw as { seen?: unknown }).seen;
  return { v: 1, seen: Array.isArray(seen) ? [...new Set(seen.filter((x): x is string => typeof x === 'string'))] : [] };
}

/** The stored store; `locked` = a newer build's value is stored (never overwrite it). */
export function loadIntro(kv: Kv): { store: IntroStore; locked: boolean } {
  const raw = kv.getRaw(INTRO_KEY);
  if (raw !== null) {
    try {
      if (isNewerValue(JSON.parse(raw), 1)) return { store: { v: 1, seen: [] }, locked: true };
    } catch {
      /* quarantined by kv.get */
    }
  }
  return { store: kv.get(INTRO_KEY, validateIntro, { version: 1 }) ?? { v: 1, seen: [] }, locked: false };
}

/** Adds `game` to `seen` and saves (no-op when already there, locked or read-only). */
export function markIntroSeen(kv: Kv, game: string): void {
  const { store, locked } = loadIntro(kv);
  if (locked || store.seen.includes(game)) return;
  kv.set(INTRO_KEY, { v: 1, seen: [...store.seen, game] } satisfies IntroStore);
}
