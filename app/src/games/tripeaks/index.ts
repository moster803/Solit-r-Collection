/**
 * TriPeaks as a GameModule (docs/analyse/schnelle-spiele.md §3).
 *
 * Three peaks of 28 cards (only the base row face up), one waste card, 23 in the stock, no
 * recycle. A free card goes onto the waste when it is one rank higher or lower, any suit (K↔A with
 * "Rundlauf", the default). Points for chains and peaks. Numbered deals 1…1 000 000; blind hints;
 * an exact end test (`isOver`); tap first (`ownTap`).
 */

import type { Orientation } from '../../engine/pile';
import type { GameModule } from '../types';
import { hintPlan, hintScore, tapAction, whyNot } from './analysis';
import { tripeaksLayout } from './layout';
import { DEFAULT_OPTIONS, OPTIONS, normalizeOptions, variantKey, variantLabel, type TriPeaksOptions } from './options';
import {
  DEAL_MAX,
  DEAL_MIN,
  apply,
  canDrop,
  canPickUp,
  chainOf,
  deal,
  isLegal,
  isOver,
  isWon,
  legalMoves,
  pileIds,
  randomDeal,
  score,
  validateState,
} from './rules';
import { TRIPEAKS_DESCRIPTION } from './shelf';

export type { TriPeaksOptions } from './options';
export { DEFAULT_OPTIONS, normalizeOptions, variantKey, variantLabel } from './options';
export { apply, canDrop, canPickUp, deal, isLegal, isOver, isWon, legalMoves, randomDeal, score, validateState } from './rules';
export { hintPlan, hintScore, tapAction, whyNot } from './analysis';

export const tripeaks: GameModule<TriPeaksOptions> = {
  id: 'tripeaks',
  rulesVersion: 1,
  dealVersion: 1,
  meta: {
    title: 'TriPeaks',
    description: TRIPEAKS_DESCRIPTION,
    decks: 1,
    category: 'chain',
    difficulty: 1,
    minutes: 3,
  },
  options: OPTIONS,
  defaultOptions: DEFAULT_OPTIONS,
  normalizeOptions,
  variantKey,
  variantLabel,
  nCards: 52,
  pileIds,
  layout: (o: TriPeaksOptions, orientation: Orientation) => tripeaksLayout(o, orientation),
  deal,
  dealRange: { min: DEAL_MIN, max: DEAL_MAX },
  randomSeed: randomDeal,
  canPickUp,
  canDrop,
  isLegal,
  apply: (s, m, o) => apply(s, m, o),
  legalMoves,
  ownTap: true,
  result: 'points',
  tapAction,
  whyNot,
  isOver,
  chain: (s) => chainOf(s),
  hintScore: () => hintScore(),
  hintPlan: (s, o) => hintPlan(s, o),
  isWon,
  score: (s) => score(s),
  validateState,
};

export default tripeaks;
