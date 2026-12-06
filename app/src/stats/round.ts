/**
 * Golf round ("Runde über 9 Löcher", docs/analyse/schnelle-spiele.md §8.4), DOM-free.
 *
 * A round is a few finished games ("holes") of one variant; each hole's result goes onto a
 * scorecard and the total is the round's score (lower is better). The round lives in its own
 * small record (`round/<game>` in the namespaced Kv), not in the save: every hole is a normal
 * game with its own save and stats entry, and the round survives app restarts. Abandoned holes
 * add nothing (the same hole is dealt again).
 */

import type { Kv } from '../persist/kv';

export interface RoundData {
  v: 1;
  /** variantKey of the holes (a hole of another variant starts a new round). */
  variant: string;
  /** Holes of a complete round (9). */
  holes: number;
  /** Finished holes in order: the deal number and its result. */
  results: { seed: number; score: number }[];
  /**
   * A hole of this round was a restarted deal ("Partie neu starten", a retried hole): the round
   * still counts, but never for "Beste Runde" (like a restarted deal never sets a record).
   * Absent in older records (= false).
   */
  retried?: true;
}

export const roundKey = (gameId: string): string => `round/${gameId}`;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Validator: a well-formed round, else null. */
export function validateRound(raw: unknown): RoundData | null {
  if (!isObj(raw) || raw.v !== 1 || typeof raw.variant !== 'string') return null;
  const holes = raw.holes;
  if (typeof holes !== 'number' || !Number.isInteger(holes) || holes < 1 || holes > 99) return null;
  if (!Array.isArray(raw.results) || raw.results.length > holes) return null;
  const results: RoundData['results'] = [];
  for (const r of raw.results as unknown[]) {
    if (!isObj(r) || typeof r.seed !== 'number' || !Number.isInteger(r.seed) || typeof r.score !== 'number' || !Number.isFinite(r.score)) return null;
    results.push({ seed: r.seed, score: r.score });
  }
  return { v: 1, variant: raw.variant, holes, results, ...(raw.retried === true ? { retried: true as const } : {}) };
}

/** The stored round of a game (invalid → null). */
export function loadRound(kv: Kv, gameId: string): RoundData | null {
  return kv.get(roundKey(gameId), validateRound, { version: 1 });
}

export function saveRound(kv: Kv, gameId: string, r: RoundData): void {
  kv.set(roundKey(gameId), r);
}

export function clearRound(kv: Kv, gameId: string): void {
  kv.remove(roundKey(gameId));
}

export const roundTotal = (r: RoundData): number => r.results.reduce((a, x) => a + x.score, 0);
export const roundComplete = (r: RoundData): boolean => r.results.length >= r.holes;

/** True when `r` is a running (incomplete) round of this variant and length. */
function continues(r: RoundData | null, variant: string, holes: number): r is RoundData {
  return !!r && r.variant === variant && r.holes === holes && !roundComplete(r);
}

/** Hole number (1-based) the next finished game will be, for these options. */
export function currentHole(r: RoundData | null, variant: string, holes: number): number {
  return continues(r, variant, holes) ? r.results.length + 1 : 1;
}

/**
 * Adds a finished hole; starts a new round when r is null, complete, or of another variant/length.
 * `retried`: the hole was a restarted deal (the round then never counts for "Beste Runde").
 */
export function addHole(r: RoundData | null, variant: string, holes: number, seed: number, score: number, retried = false): RoundData {
  const go = continues(r, variant, holes);
  const base = go ? r.results : [];
  const mark = retried || (go && r.retried === true);
  return { v: 1, variant, holes, results: [...base, { seed, score }], ...(mark ? { retried: true as const } : {}) };
}

/**
 * "Partie neu starten" on the sheet of a finished hole retries that hole: its result comes off the
 * scorecard again (the same deal is then dealt as the same hole). Only for a running round (a
 * complete round is already counted in the stats, its sheet offers no retry).
 */
export function removeLastHole(r: RoundData): RoundData {
  return { ...r, results: r.results.slice(0, -1) };
}
