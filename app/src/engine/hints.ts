/**
 * Hint selection and move queries for the UI.
 *
 * Games rank moves with `hintScore` (> 0 = worth suggesting). Later (Phase 3) the
 * solver's first move takes precedence when it is known.
 */

import type { GameModule } from '../games/types';
import { movesEqual, type Move } from './moves';
import type { GameState, PileId } from './state';

export interface RankedMove {
  move: Move;
  score: number;
}

/** Legal moves with a positive hint score, best first (stable for equal scores). */
export function rankedMoves<O extends object>(game: GameModule<O>, s: GameState, o: O): RankedMove[] {
  if (s.won) return [];
  const scored = game.legalMoves(s, o).map((move, i) => ({ move, score: game.hintScore ? game.hintScore(s, move, o) : 1, i }));
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ move, score }) => ({ move, score }));
}

/** The best move to suggest, or null when there is nothing useful (see `isStuck`). */
export function bestHint<O extends object>(game: GameModule<O>, s: GameState, o: O, skip: readonly Move[] = []): Move | null {
  for (const r of rankedMoves(game, s, o)) if (!skip.some((m) => movesEqual(m, r.move))) return r.move;
  return null;
}

/**
 * All legal targets for grabbing `pile[index]` (for tap-select-tap and for highlighting
 * drop targets during a drag).
 */
export function movesFrom<O extends object>(game: GameModule<O>, s: GameState, o: O, pile: PileId, index: number): Move[] {
  const out: Move[] = [];
  if (!game.canPickUp(s, pile, index, o)) return out;
  for (const to of Object.keys(s.piles)) {
    if (to !== pile && game.canDrop(s, pile, index, to, o)) out.push({ t: 'move', from: pile, index, to });
  }
  return out;
}
