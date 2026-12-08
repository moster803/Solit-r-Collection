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
  /** Distinct days with a win (a day counts once). */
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
  /** Retroactively granted ids for the one-time launcher card "Neu: Erfolge" ([] = no card). */
  pending: string[];
  /** App starts on which that card appeared (it shows on at most SUMMARY_SHOWS starts). */
  shown: number;
}

/** The card "Neu: Erfolge" appears on at most this many app starts, unless it is answered sooner. */
export const SUMMARY_SHOWS = 2;

export function emptyAchievements(): AchievementStore {
  return { v: 1, unlocked: {}, days: { last: null, count: 0 }, bestChain: {}, retro: 0, pending: [], shown: 0 };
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
  out.days.count = Math.max(count(d.count), out.days.last ? 1 : 0);
  if (isObj(raw.bestChain)) for (const [g, n] of Object.entries(raw.bestChain)) if (count(n) > 0) out.bestChain[g] = count(n);
  out.retro = count(raw.retro);
  if (Array.isArray(raw.pending)) out.pending = [...new Set(raw.pending.filter((x): x is string => typeof x === 'string'))];
  out.shown = count(raw.shown);
  return out;
}

/** Whether the card "Neu: Erfolge" may appear at this app start. */
export function summaryDue(store: AchievementStore): boolean {
  return store.pending.length > 0 && store.shown < SUMMARY_SHOWS;
}

/** The card appeared at this app start: counted; on its last allowed start `pending` is cleared (never again). */
export function noteSummaryShown(store: AchievementStore): AchievementStore {
  const shown = store.shown + 1;
  return { ...store, shown, pending: shown >= SUMMARY_SHOWS ? [] : [...store.pending] };
}

/** The card was answered ("Ansehen" or "Schließen"): never again. */
export function answerSummary(store: AchievementStore): AchievementStore {
  return { ...store, pending: [] };
}

/**
 * Two tabs (or windows) of the app each keep the store in memory: before one saves, it merges what
 * the other saved meanwhile, so no unlock is lost. Unlocks: union, the earlier time (0 = from
 * earlier games). Chains and `retro`: the larger. Win days: the later `last` with its count (a day
 * never counts twice). The card: pending only while both still have it, `shown` the larger.
 */
export function mergeAchievements(stored: AchievementStore, mine: AchievementStore): AchievementStore {
  const unlocked = { ...stored.unlocked };
  for (const [id, at] of Object.entries(mine.unlocked)) unlocked[id] = Math.min(at, unlocked[id] ?? at);
  const bestChain = { ...stored.bestChain };
  for (const [g, n] of Object.entries(mine.bestChain)) bestChain[g] = Math.max(n, bestChain[g] ?? 0);
  const later = (a: AchievementStore['days'], b: AchievementStore['days']): boolean => (a.last ?? '') > (b.last ?? '') || (a.last === b.last && a.count > b.count);
  const days = later(stored.days, mine.days) ? { ...stored.days } : { ...mine.days };
  const pending = mine.pending.filter((id) => stored.pending.includes(id));
  return { v: 1, unlocked, days, bestChain, retro: Math.max(stored.retro, mine.retro), pending, shown: Math.max(stored.shown, mine.shown) };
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
