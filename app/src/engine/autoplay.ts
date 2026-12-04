/**
 * Automatic moves.
 *
 * - Auto-to-foundation policy (setting): 'off' | 'safe' | 'always'. The game decides
 *   what "safe" means (Klondike: no tableau card could still need it as a base).
 * - Auto-complete: `planAutoComplete` simulates the game's `autoCompleteStep` on a copy
 *   and returns the full move list only if it ends in a win. The session applies the
 *   list as ONE undo step; the renderer animates the returned steps one after another.
 */

import type { AutoMoveMode, GameModule } from '../games/types';
import { applyMove, type Move } from './moves';
import { cloneState, type GameState } from './state';

export type AutoPlayPolicy = 'off' | AutoMoveMode;

export const AUTO_PLAY_POLICIES: readonly AutoPlayPolicy[] = ['off', 'safe', 'always'];

export function nextAutoMove<O extends object>(game: GameModule<O>, s: GameState, o: O, policy: AutoPlayPolicy): Move | null {
  if (policy === 'off' || s.won || !game.autoMove) return null;
  return game.autoMove(s, o, policy);
}

/** Board key for cycle detection (counters such as passes/score are ignored on purpose). */
function boardKey(s: GameState): string {
  return JSON.stringify(s.piles);
}

/**
 * Simulates auto-complete from `s` (not modified). Returns the moves that win the game,
 * or null if the runner gets stuck, loops, or exceeds `maxSteps`.
 */
export function planAutoComplete<O extends object>(game: GameModule<O>, s: GameState, o: O, maxSteps = 2000): Move[] | null {
  if (!game.autoCompleteStep || s.won) return null;
  const sim = cloneState(s);
  const seen = new Set<string>([boardKey(sim)]);
  const plan: Move[] = [];
  while (!game.isWon(sim)) {
    if (plan.length >= maxSteps) return null;
    const m = game.autoCompleteStep(sim, o);
    if (!m || !game.isLegal(sim, m, o)) return null;
    applyMove(game, sim, m, o);
    plan.push(m);
    const k = boardKey(sim);
    if (seen.has(k)) return null;
    seen.add(k);
  }
  return plan;
}
