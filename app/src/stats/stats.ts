/**
 * Statistics per game AND variant (e.g. klondike/draw1 vs klondike/draw3).
 *
 * Stored under 'stats' (namespaced by Kv). Legacy Klondike stats could not be split by
 * draw mode, so migration puts them into the 'legacy' bucket; totals include it and the
 * UI labels them "inkl. frühere Spiele".
 */

import type { Kv } from '../persist/kv';

export const STATS_KEY = 'stats';
export const LEGACY_VARIANT = 'legacy';

export interface VariantStats {
  played: number;
  won: number;
  /** Current winning streak. */
  streak: number;
  bestStreak: number;
  bestTimeMs: number | null;
  fewestMoves: number | null;
  bestScore: number | null;
  /** Sum of the play time of wins that had a time (for the average). */
  totalWinTimeMs: number;
  /** Number of wins included in totalWinTimeMs. */
  timedWins: number;
  lastPlayedAt: number | null;
}

export interface StatsData {
  v: 1;
  games: Record<string, Record<string, VariantStats>>;
}

export function emptyStats(): StatsData {
  return { v: 1, games: {} };
}

export function emptyVariant(): VariantStats {
  return { played: 0, won: 0, streak: 0, bestStreak: 0, bestTimeMs: null, fewestMoves: null, bestScore: null, totalWinTimeMs: 0, timedWins: 0, lastPlayedAt: null };
}

const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
const optCount = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : null);
const optNum = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Repairs a single bucket; keeps the invariants won ≤ played, streak ≤ bestStreak. */
export function normalizeVariant(raw: unknown): VariantStats {
  const r = isObj(raw) ? raw : {};
  const v = emptyVariant();
  v.played = count(r.played);
  v.won = count(r.won);
  v.played = Math.max(v.played, v.won);
  v.streak = count(r.streak);
  v.bestStreak = Math.max(count(r.bestStreak), v.streak);
  v.bestTimeMs = optCount(r.bestTimeMs);
  if (v.bestTimeMs === 0) v.bestTimeMs = null;
  v.fewestMoves = optCount(r.fewestMoves);
  if (v.fewestMoves === 0) v.fewestMoves = null;
  v.bestScore = optNum(r.bestScore);
  v.totalWinTimeMs = count(r.totalWinTimeMs);
  v.timedWins = Math.min(count(r.timedWins), v.won);
  v.lastPlayedAt = optCount(r.lastPlayedAt);
  return v;
}

/** Validator for Kv: returns null only if the top-level shape is unusable. */
export function validateStats(raw: unknown): StatsData | null {
  if (!isObj(raw) || raw.v !== 1 || !isObj(raw.games)) return null;
  const out = emptyStats();
  for (const [game, variants] of Object.entries(raw.games)) {
    if (!isObj(variants)) continue;
    const g: Record<string, VariantStats> = {};
    for (const [variant, v] of Object.entries(variants)) g[variant] = normalizeVariant(v);
    out.games[game] = g;
  }
  return out;
}

export function loadStats(kv: Kv): StatsData {
  return kv.get(STATS_KEY, validateStats, { version: 1 }) ?? emptyStats();
}

export function saveStats(kv: Kv, data: StatsData): boolean {
  return kv.set(STATS_KEY, data);
}

export function bucket(data: StatsData, game: string, variant: string): VariantStats {
  const g = (data.games[game] ??= {});
  return (g[variant] ??= emptyVariant());
}

/** First move of a game was made: it now counts as played. */
export function recordStarted(data: StatsData, game: string, variant: string, now = Date.now()): void {
  const b = bucket(data, game, variant);
  b.played++;
  b.lastPlayedAt = now;
}

/** A started game was left unfinished (new deal / restart): breaks the streak. */
export function recordAbandoned(data: StatsData, game: string, variant: string): void {
  bucket(data, game, variant).streak = 0;
}

export interface WinInfo {
  timeMs: number;
  moves: number;
  score?: number | null;
  /** False for restarted deals: they count as wins but not for best time / moves / score. */
  countsForRecords?: boolean;
}

export interface WinRecords {
  newBestTime: boolean;
  newFewestMoves: boolean;
  newBestScore: boolean;
}

export function recordWin(data: StatsData, game: string, variant: string, info: WinInfo): WinRecords {
  const b = bucket(data, game, variant);
  b.won++;
  b.played = Math.max(b.played, b.won);
  b.streak++;
  b.bestStreak = Math.max(b.bestStreak, b.streak);
  const rec: WinRecords = { newBestTime: false, newFewestMoves: false, newBestScore: false };
  if (info.timeMs > 0) {
    b.totalWinTimeMs += info.timeMs;
    b.timedWins++;
  }
  if (info.countsForRecords === false) return rec;
  if (info.timeMs > 0 && (b.bestTimeMs === null || info.timeMs < b.bestTimeMs)) {
    b.bestTimeMs = info.timeMs;
    rec.newBestTime = true;
  }
  if (info.moves > 0 && (b.fewestMoves === null || info.moves < b.fewestMoves)) {
    b.fewestMoves = info.moves;
    rec.newFewestMoves = true;
  }
  if (typeof info.score === 'number' && (b.bestScore === null || info.score > b.bestScore)) {
    b.bestScore = info.score;
    rec.newBestScore = true;
  }
  return rec;
}

export function winRate(v: VariantStats): number {
  return v.played ? v.won / v.played : 0;
}

export function averageWinTimeMs(v: VariantStats): number | null {
  return v.timedWins ? Math.round(v.totalWinTimeMs / v.timedWins) : null;
}

/**
 * Sum over all variants of a game (incl. the legacy bucket). `streak` is the largest
 * current streak of any variant.
 */
export function totals(data: StatsData, game: string): VariantStats & { includesLegacy: boolean } {
  const t = emptyVariant();
  const variants = data.games[game] ?? {};
  const minN = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));
  const maxN = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
  for (const v of Object.values(variants)) {
    t.played += v.played;
    t.won += v.won;
    t.streak = Math.max(t.streak, v.streak);
    t.bestStreak = Math.max(t.bestStreak, v.bestStreak);
    t.bestTimeMs = minN(t.bestTimeMs, v.bestTimeMs);
    t.fewestMoves = minN(t.fewestMoves, v.fewestMoves);
    t.bestScore = maxN(t.bestScore, v.bestScore);
    t.totalWinTimeMs += v.totalWinTimeMs;
    t.timedWins += v.timedWins;
    t.lastPlayedAt = maxN(t.lastPlayedAt, v.lastPlayedAt);
  }
  const legacy = variants[LEGACY_VARIANT];
  return { ...t, includesLegacy: !!legacy && legacy.played > 0 };
}
