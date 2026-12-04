/**
 * Scoring hook.
 *
 * The running score lives in `state.counters[SCORE]` and is changed by the game through
 * `counter` effects inside `apply`, so undo/redo restore it for free. Games expose the
 * displayed value (incl. e.g. a time bonus at the end) via `GameModule.score()`.
 *
 * Modes (per game option): 'none' (no score shown), 'standard' (points), 'cash'
 * ("Kasse": start with a stake, earn per card on the foundations; classic casino-style
 * rules under our own name).
 */

import { setCounter, type Effect } from './moves';
import type { GameState } from './state';

export type ScoringMode = 'none' | 'standard' | 'cash';

export const SCORE = 'score';

export function getScore(s: GameState): number {
  return s.counters[SCORE] ?? 0;
}

/**
 * Adds `delta` to the score counter, optionally clamped at `min` (standard scoring never
 * goes below 0). Returns the counter effect, or null if nothing changed.
 */
export function addScore(s: GameState, delta: number, min = -Infinity): Effect | null {
  if (delta === 0) return null;
  return setCounter(s, SCORE, Math.max(min, getScore(s) + delta));
}
