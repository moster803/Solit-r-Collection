/**
 * Facts about a finished game's line that the stats do not keep (DOM-free).
 */

import type { HistoryEntry } from '../engine/history';
import { applyMove } from '../engine/moves';
import type { GameState } from '../engine/state';
import type { GameModule } from '../games/types';

/**
 * The longest chain (`GameModule.chain`, TriPeaks) of the game's line: replays the undo entries
 * (`session.history.undoEntries()`) from `game.deal(seed, opts)` with `applyMove` (follow-up steps
 * uncounted) and takes the max of `chain` after each step. Stops at a migrated legacy entry or an
 * illegal step (a board loaded for tests, changed rules) with what it has; `final` (the game's
 * last board) always counts. 0 for games without `chain`. Taken-back moves are not in the line.
 */
export function lineMaxChain<O extends object>(game: GameModule<O>, seed: number, opts: O, entries: readonly HistoryEntry[], final?: GameState): number {
  if (!game.chain) return 0;
  let max = final ? game.chain(final, opts) : 0;
  let s: GameState;
  try {
    s = game.deal(seed, opts);
  } catch {
    return max;
  }
  max = Math.max(max, game.chain(s, opts));
  for (const e of entries) {
    if (e.kind === 'legacy') break;
    for (const st of e.steps) {
      if (!game.isLegal(s, st.move, opts)) return max;
      try {
        applyMove(game, s, st.move, opts, { count: !st.follow });
      } catch {
        return max;
      }
      max = Math.max(max, game.chain(s, opts));
    }
  }
  return max;
}
