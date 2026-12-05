/**
 * Solver worker protocol and the request runner shared by the worker and the tests.
 * DOM-free apart from what the caller passes in (no Worker, no window).
 */

import { deserializeState, type SerializedState } from '../engine/state';
import type { AnyGameModule, SolveBudget, SolveResult } from '../games/types';

/** Main thread → worker. `opts` are the session's options (normalised again in the worker). */
export interface SolveRequest {
  id: number;
  /** Game id (registry). */
  game: string;
  opts: unknown;
  state: SerializedState;
  budget: SolveBudget;
}

/** Worker → main thread. Errors arrive as `{ status: 'unknown', nodes: 0 }`. */
export interface SolveResponse {
  id: number;
  result: SolveResult;
}

export const UNKNOWN: SolveResult = { status: 'unknown', nodes: 0 };

/**
 * Runs one request: load the game, normalise the options, restore and validate the state,
 * solve. Anything missing or invalid gives `unknown` (never a wrong "unsolvable").
 */
export async function runSolveRequest(req: SolveRequest, load: (id: string) => Promise<AnyGameModule>): Promise<SolveResult> {
  try {
    const game = await load(req.game);
    if (!game.solve) return UNKNOWN;
    const o: object = game.normalizeOptions(req.opts);
    const s = deserializeState(req.state, { nCards: game.nCards, pileIds: game.pileIds(o) });
    if (!s || (game.validateState && !game.validateState(s, o))) return UNKNOWN;
    return game.solve(s, o, req.budget);
  } catch {
    return UNKNOWN;
  }
}
