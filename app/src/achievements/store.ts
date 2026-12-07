/**
 * "Erfolge" storage: Kv key 'achievements' (namespaced: 'solitaire/' or 'solitaire-beta/'),
 * value version 1, additive (CURRENT_SCHEMA unchanged). DOM-free.
 *
 * - The validator repairs field by field (a damaged field falls back to its default) and keeps
 *   ids it does not know (a newer build's achievements survive a rollback).
 * - A value with `v` > 1 (newer build) is left alone: it is never quarantined or overwritten;
 *   this build then keeps its achievements in memory only (`locked`).
 * - A read-only Kv (rollback, `Kv.readOnly`) is never written.
 */

import { isNewerValue, type Kv } from '../persist/kv';

export const ACHIEVEMENTS_KEY = 'achievements';
export const ACHIEVEMENTS_VERSION = 1;

export interface WinDays {
  /** Last local day with a win ('YYYY-MM-DD'), or null. */
  last: string | null;
  /** Current run of consecutive win days (as of `last`). */
  run: number;
  /** Longest run so far. */
  best: number;
  /** Distinct days with a win. */
  count: number;
}

export interface AchievementStore {
  v: 1;
  /** id → unlock time (ms). 0 = granted from earlier games (date unknown). Unknown ids are kept. */
  unlocked: Record<string, number>;
  days: WinDays;
  /** Longest chain per game (progress line, restarted deals excluded). */
  bestChain: Record<string, number>;
  /** Catalogue version whose retroactive grants were applied (0 = never). */
  retro: number;
  /** Retroactively granted ids not yet shown in the one-time launcher card ([] = no card). */
  pending: string[];
}

export function emptyAchievements(): AchievementStore {
  return { v: 1, unlocked: {}, days: { last: null, run: 0, best: 0, count: 0 }, bestChain: {}, retro: 0, pending: [] };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Kv validator: null only when the top level is unusable; every field is repaired on its own. */
export function validateAchievements(raw: unknown): AchievementStore | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const out = emptyAchievements();
  if (isObj(raw.unlocked)) {
    for (const [id, at] of Object.entries(raw.unlocked)) if (typeof at === 'number' && Number.isFinite(at) && at >= 0) out.unlocked[id] = Math.floor(at);
  }
  const d = isObj(raw.days) ? raw.days : {};
  out.days.last = typeof d.last === 'string' && DAY.test(d.last) ? d.last : null;
  out.days.run = out.days.last ? count(d.run) : 0;
  out.days.best = Math.max(count(d.best), out.days.run);
  out.days.count = Math.max(count(d.count), out.days.run, out.days.last ? 1 : 0);
  if (isObj(raw.bestChain)) for (const [g, n] of Object.entries(raw.bestChain)) if (count(n) > 0) out.bestChain[g] = count(n);
  out.retro = count(raw.retro);
  if (Array.isArray(raw.pending)) out.pending = [...new Set(raw.pending.filter((x): x is string => typeof x === 'string'))];
  return out;
}

export interface LoadedAchievements {
  store: AchievementStore;
  /** Nothing was stored before: this is the store's first creation (the one-time launcher card may show). */
  created: boolean;
  /** A newer build's value is stored: keep it in place and never write (in-memory only). */
  locked: boolean;
}

export function loadAchievements(kv: Kv): LoadedAchievements {
  const raw = kv.getRaw(ACHIEVEMENTS_KEY);
  if (raw === null) return { store: emptyAchievements(), created: true, locked: false };
  try {
    if (isNewerValue(JSON.parse(raw), ACHIEVEMENTS_VERSION)) return { store: emptyAchievements(), created: false, locked: true };
  } catch {
    /* invalid JSON: kv.get quarantines it below */
  }
  // a damaged value is quarantined (copied to '.corrupt') and starts empty, without the card
  const store = kv.get(ACHIEVEMENTS_KEY, validateAchievements, { version: ACHIEVEMENTS_VERSION });
  return { store: store ?? emptyAchievements(), created: false, locked: false };
}

/** False (nothing written) for a read-only Kv or missing storage. */
export function saveAchievements(kv: Kv, store: AchievementStore): boolean {
  if (kv.readOnly) return false;
  return kv.set(ACHIEVEMENTS_KEY, store);
}
