/**
 * FreeCell as a GameModule (docs/analyse/freecell.md).
 *
 * Classic rules: 8 columns (4 × 7, 4 × 6), all cards face up, n free cells (4 / 3 / 2),
 * 4 foundations with fixed suits (♠ ♥ ♣ ♦), build down in alternating colours, any card or
 * run on an empty column, supermoves up to (free cells + 1) · 2^(empty columns). Cards never
 * leave a foundation. Deals are the classic game numbers 1…1 000 000. No score.
 */

import { planAutoComplete } from '../../engine/autoplay';
import type { Orientation } from '../../engine/pile';
import type { GameModule } from '../types';
import {
  apply,
  autoCompleteStep,
  autoMove,
  canDrop,
  canPickUp,
  columnsDescending,
  hintScore,
  isLegal,
  isStuck,
  isWon,
  legalMoves,
  tapAction,
  validateState,
  whyNot,
} from './analysis';
import { DEAL_MAX, DEAL_MIN, UNSOLVABLE_4, deal, randomDeal } from './deal';
import { freecellLayout } from './layout';
import { DEFAULT_OPTIONS, OPTIONS, normalizeOptions, variantKey, variantLabel } from './options';
import { pileIds, type FreeCellOptions } from './rules';
import { solveNatural } from './solver';

export type { FreeCellOptions } from './rules';
export type { DealRange, MoveRefusal, SolveBudget, SolveResult } from '../types';
export { DEFAULT_OPTIONS, normalizeOptions, variantKey, variantLabel };
export { UNSOLVABLE_4, deal, msDeal, randomDeal } from './deal';
export { solve, solveNatural } from './solver';
export {
  apply,
  autoCompleteStep,
  autoMove,
  canDrop,
  canPickUp,
  columnsDescending,
  hintScore,
  isLegal,
  isSafeToFoundation,
  isStuck,
  isWon,
  legalMoves,
  tapAction,
  validateState,
  whyNot,
} from './analysis';

export const freecell: GameModule<FreeCellOptions> = {
  id: 'freecell',
  rulesVersion: 1,
  dealVersion: 1,
  meta: {
    title: 'FreeCell',
    description: 'Alle Karten offen, vier freie Zellen: Fast jede Partie ist lösbar.',
    decks: 1,
    category: 'freecell',
    difficulty: 2,
    minutes: 7,
  },
  options: OPTIONS,
  defaultOptions: DEFAULT_OPTIONS,
  normalizeOptions,
  variantKey,
  variantLabel,
  nCards: 52,
  pileIds,
  layout: (o: FreeCellOptions, orientation: Orientation) => freecellLayout(o, orientation),
  deal,
  dealRange: { min: DEAL_MIN, max: DEAL_MAX },
  randomSeed: randomDeal,
  knownUnsolvable: (seed, o) => o.cells === 4 && UNSOLVABLE_4.includes(seed),
  canPickUp,
  canDrop,
  isLegal,
  apply: (s, m) => apply(s, m),
  legalMoves,
  tapAction,
  whyNot,
  autoMove,
  // Quick filter first, then a full simulation (§8.2).
  canAutoComplete: (s, o) => columnsDescending(s) && planAutoComplete(freecell, s, o) !== null,
  autoCompleteStep,
  hintScore,
  isWon,
  isStuck: (s, o) => isStuck(s, o),
  validateState,
  // hints: a complete solution whose first moves read like a person's (§20)
  solve: solveNatural,
};

export default freecell;
