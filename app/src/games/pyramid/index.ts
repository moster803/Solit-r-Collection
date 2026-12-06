/**
 * Pyramide as a GameModule (docs/analyse/schnelle-spiele.md §5).
 *
 * A pyramid of 28 face-up cards; talon of stock, one open card and a waste. Two free cards that
 * sum to 13 leave together, a King alone. 1, 3 (default) or unlimited passes. Points per card and
 * for clearing. Numbered deals 1…1 000 000; blind hints; an exact end test (`isOver`); tap first
 * (`ownTap`, 'select' when a card has several partners).
 */

import type { Orientation } from '../../engine/pile';
import type { GameModule } from '../types';
import { hintPlan, hintScore, tapAction, whyNot } from './analysis';
import { pyramidLayout } from './layout';
import { DEFAULT_OPTIONS, OPTIONS, normalizeOptions, variantKey, variantLabel, type PyramidOptions } from './options';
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
import { PYRAMID_DESCRIPTION } from './shelf';

export type { PyramidOptions, Passes } from './options';
export { DEFAULT_OPTIONS, normalizeOptions, variantKey, variantLabel } from './options';
export { apply, canDrop, canPickUp, deal, isLegal, isOver, isWon, legalMoves, randomDeal, score, validateState } from './rules';
export { hintPlan, hintScore, partners, tapAction, whyNot } from './analysis';

const category: GameModule['meta']['category'] = 'pair';

export const pyramid: GameModule<PyramidOptions> = {
  id: 'pyramid',
  rulesVersion: 1,
  dealVersion: 1,
  meta: {
    title: 'Pyramide',
    description: PYRAMID_DESCRIPTION,
    decks: 1,
    category,
    difficulty: 2,
    minutes: 4,
  },
  options: OPTIONS,
  defaultOptions: DEFAULT_OPTIONS,
  normalizeOptions,
  variantKey,
  variantLabel,
  nCards: 52,
  pileIds,
  layout: (o: PyramidOptions, orientation: Orientation) => pyramidLayout(o, orientation),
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

export default pyramid;
