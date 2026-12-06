/**
 * Golf as a GameModule (docs/analyse/schnelle-spiele.md §4).
 *
 * Seven face-up columns of five, one waste card, 16 in the stock, no recycle. The top card of a
 * column goes onto the waste when it is one rank higher or lower, any suit; what may go on a King
 * is an option (Rundlauf / only a Queen / nothing). Result = cards left (lower is better), −stock
 * left when cleared. Optional round of 9 holes (`holes`). Numbered deals 1…1 000 000; blind hints;
 * an exact end test (`isOver`); tap first (`ownTap`).
 */

import type { Orientation } from '../../engine/pile';
import type { GameModule } from '../types';
import { hintPlan, hintScore, tapAction, whyNot } from './analysis';
import { golfLayout } from './layout';
import { DEFAULT_OPTIONS, OPTIONS, holes, normalizeOptions, variantKey, variantLabel, type GolfOptions } from './options';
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
import { GOLF_DESCRIPTION } from './shelf';

export type { GolfOptions, KingRule } from './options';
export { DEFAULT_OPTIONS, holes, normalizeOptions, variantKey, variantLabel } from './options';
export { apply, canDrop, canPickUp, deal, isLegal, isOver, isWon, legalMoves, randomDeal, score, validateState } from './rules';
export { hintPlan, hintScore, tapAction, whyNot } from './analysis';

export const golf: GameModule<GolfOptions> = {
  id: 'golf',
  rulesVersion: 1,
  dealVersion: 1,
  meta: {
    title: 'Golf',
    description: GOLF_DESCRIPTION,
    decks: 1,
    category: 'chain',
    difficulty: 2,
    minutes: 3,
  },
  options: OPTIONS,
  defaultOptions: DEFAULT_OPTIONS,
  normalizeOptions,
  variantKey,
  variantLabel,
  nCards: 52,
  pileIds,
  layout: (o: GolfOptions, orientation: Orientation) => golfLayout(o, orientation),
  deal,
  dealRange: { min: DEAL_MIN, max: DEAL_MAX },
  randomSeed: randomDeal,
  canPickUp,
  canDrop,
  isLegal,
  apply: (s, m, o) => apply(s, m, o),
  legalMoves,
  ownTap: true,
  result: 'left',
  tapAction,
  whyNot,
  isOver,
  chain: (s) => chainOf(s),
  holes,
  hintScore: () => hintScore(),
  hintPlan: (s, o) => hintPlan(s, o),
  isWon,
  score: (s) => score(s),
  validateState,
};

export default golf;
