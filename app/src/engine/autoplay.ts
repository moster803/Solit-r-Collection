/**
 * Automatic moves.
 *
 * - Auto-to-foundation policy (setting): 'off' | 'safe' | 'always'. The game decides
 *   what "safe" means (Klondike: no tableau card could still need it as a base).
 * - Auto-complete: `planAutoComplete` simulates the game's `autoCompleteStep` on a copy
 *   and returns the full move list only if it ends in a win. The session applies the
 *   list as ONE undo step; the renderer animates the returned steps one after another.
 * - Forced follow-ups (`GameModule.followUp`, independent of the setting): `drainFollowUps`
 *   runs after EVERY applied move (player, autoplay, auto-complete, plan simulation, replay).
 */

import type { AutoMoveMode, GameModule } from '../games/types';
import type { Step } from './history';
import { applyMove, type Move } from './moves';
import { cloneState, type GameState } from './state';

export type AutoPlayPolicy = 'off' | AutoMoveMode;

export const AUTO_PLAY_POLICIES: readonly AutoPlayPolicy[] = ['off', 'safe', 'always'];

export function nextAutoMove<O extends object>(game: GameModule<O>, s: GameState, o: O, policy: AutoPlayPolicy): Move | null {
  if (policy === 'off' || s.won || !game.autoMove) return null;
  return game.autoMove(s, o, policy);
}

/** Safety cap for forced follow-ups after one move (Spider: at most 8 runs can ever finish). */
export const MAX_FOLLOW_UPS = 16;

/**
 * Applies the game's forced follow-ups (`followUp`) until there is none, one is illegal, the
 * game is won or MAX_FOLLOW_UPS is reached. Each is its own uncounted Step marked `follow`.
 * Games without the hook: always [] (Klondike, FreeCell).
 */
export function drainFollowUps<O extends object>(game: GameModule<O>, s: GameState, o: O): Step[] {
  const out: Step[] = [];
  if (!game.followUp) return out;
  while (out.length < MAX_FOLLOW_UPS && !game.isWon(s)) {
    const m = game.followUp(s, o);
    if (!m || !game.isLegal(s, m, o)) break;
    out.push({ ...applyMove(game, s, m, o, { count: false }), follow: true });
  }
  return out;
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
    drainFollowUps(game, sim, o);
    plan.push(m);
    const k = boardKey(sim);
    if (seen.has(k)) return null;
    seen.add(k);
  }
  return plan;
}
