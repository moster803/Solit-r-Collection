/**
 * Spider as a GameModule (docs/analyse/spider.md).
 *
 * Classic two-deck Spider: 10 columns (4 × 6, 6 × 5, only the top card face up), a 50-card stock
 * that deals 5 rows of 10, build down in any suit, only a same-suit run moves as a unit, any
 * card or run on an empty column. A finished K→A run leaves for the first of 8 foundations by
 * itself (`followUp`). 1, 2 or 4 suits via the face table; numbered deals 1…1 000 000; optional
 * standard scoring. No autoplay and no auto-complete.
 */

import type { Orientation } from '../../engine/pile';
import type { GameModule } from '../types';
import { STUCK_THOROUGH_MS, STUCK_THOROUGH_NODES, hintPlan, hintScore, isStuck, tapAction, whyNot } from './analysis';
import { DEAL_MAX, DEAL_MIN, deal, randomDeal } from './deal';
import { spiderLayout } from './layout';
import { DEFAULT_OPTIONS, OPTIONS, faces, normalizeOptions, variantKey, variantLabel, type SpiderOptions } from './options';
import { apply, canDrop, canPickUp, followUp, isLegal, isWon, legalMoves, pileIds, score, validateState } from './rules';
import { solve } from './search';
import { SPIDER_DESCRIPTION } from './shelf';

export type { SpiderOptions } from './options';
export { DEFAULT_OPTIONS, faces, normalizeOptions, variantKey, variantLabel } from './options';
export { deal, randomDeal } from './deal';
export { lookahead, solve } from './search';
export { fillMove, hintPlan, hintScore, isStuck, tapAction, whyNot } from './analysis';
export { apply, canDrop, canPickUp, followUp, isLegal, isWon, legalMoves, score, validateState } from './rules';

/** (`tapAction` keeps its narrower type: Spider never answers 'select'.) */
export const spider: { tapAction: typeof tapAction } & GameModule<SpiderOptions> = {
  id: 'spider',
  rulesVersion: 1,
  dealVersion: 1,
  meta: {
    title: 'Spider',
    description: SPIDER_DESCRIPTION,
    decks: 2,
    category: 'spider',
    difficulty: 2,
    minutes: 12,
  },
  options: OPTIONS,
  defaultOptions: DEFAULT_OPTIONS,
  normalizeOptions,
  variantKey,
  variantLabel,
  nCards: 104,
  faces,
  pileIds,
  layout: (o: SpiderOptions, orientation: Orientation) => spiderLayout(o, orientation),
  deal,
  dealRange: { min: DEAL_MIN, max: DEAL_MAX },
  randomSeed: randomDeal,
  canPickUp,
  canDrop,
  isLegal,
  apply: (s, m, o) => apply(s, m, o),
  legalMoves,
  followUp,
  tapAction,
  whyNot,
  hintScore,
  hintPlan,
  isWon,
  isStuck: (s, o, thorough) => (thorough ? isStuck(s, o, STUCK_THOROUGH_NODES, STUCK_THOROUGH_MS) : isStuck(s, o)),
  score: (s, o) => score(s, o),
  validateState,
  solve,
};

export default spider;
