/** Is a Klondike deal winnable under some rules? The solver with its budget, every answer replayed through the real rules. */

import type { Move } from '../../src/engine/moves';
import { normalizeOptions, variantKey } from '../../src/games/klondike/options';
import type { KlondikeOptions } from '../../src/games/klondike/rules';
import { dealOf, replaySteps } from './replay';
import { KlondikeSolver, PORTFOLIO, type SolverStatus, type Step } from './solver';

/** Stricter rules first: their solutions usually also win the looser variants. */
export const VARIANTS: readonly KlondikeOptions[] = [
  { draw: 3, passes: 1 },
  { draw: 3, passes: 3 },
  { draw: 1, passes: 1 },
  { draw: 3, passes: 'unlimited' },
  { draw: 1, passes: 3 },
  { draw: 1, passes: 'unlimited' },
].map(normalizeOptions);

/** Boards per try; a deal gets one try per set of weights. */
const BUDGET = 150_000;

let solver: KlondikeSolver | null = null;

export function solveDeal(seed: number, o: KlondikeOptions): { status: SolverStatus; steps: Step[] } {
  solver ??= new KlondikeSolver(BUDGET);
  const deal = dealOf(seed, o);
  for (const w of PORTFOLIO) {
    const r = solver.solve(deal, o, w, BUDGET);
    if (r.status === 'solved' && !replaySteps(seed, o, r.steps)) throw new Error(`deal ${seed} ${variantKey(o)}: the solution does not replay`);
    if (r.status !== 'unknown') return r;
  }
  return { status: 'unknown', steps: [] };
}

/** A winning line as real moves: solved directly, or with a solution for stricter rules that wins here too. */
export function winningLine(seed: number, o: KlondikeOptions): { status: 'solved'; moves: Move[] } | { status: 'unsolvable' | 'unknown' } {
  for (const x of [o, ...VARIANTS.slice(0, VARIANTS.findIndex((v) => variantKey(v) === variantKey(o)))]) {
    const r = solveDeal(seed, x);
    if (r.status === 'unsolvable' && x === o) return { status: 'unsolvable' };
    const moves = r.status === 'solved' ? replaySteps(seed, o, r.steps) : null;
    if (moves) return { status: 'solved', moves };
  }
  return { status: 'unknown' };
}
