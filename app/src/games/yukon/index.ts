/**
 * Yukon as a GameModule (docs/analyse/yukon-erfolge.md §2–§12).
 *
 * One deck, seven columns, no stock: column 1 holds one face-up card, columns 2–7 hold 1…6
 * face-down cards plus 5 face-up. Any face-up card moves together with everything on it, ordered
 * or not, onto a card one rank higher of the other colour (Russisch: of the same suit); only a
 * King goes to an empty column; foundations Ace to King by suit (any empty slot takes any Ace);
 * cards may come back from the foundations; a face-down card turns over when it becomes the top.
 * Numbered deals 1…1 000 000; hints never read face-down cards.
 */

import type { Orientation } from '../../engine/pile';
import type { GameModule } from '../types';
import {
  autoCompleteStep,
  autoMove,
  canAutoComplete,
  hintPlan,
  hintScore,
  isStuck,
  legalMoves,
  tapAction,
  whyNot,
} from './analysis';
import { DEAL_MAX, DEAL_MIN, deal, randomDeal } from './deal';
import { yukonLayout } from './layout';
import { DEFAULT_OPTIONS, OPTIONS, YUKON_DESCRIPTION, normalizeOptions, variantKey, variantLabel, type YukonOptions } from './options';
import { N_CARDS, PILE_IDS, apply, canDrop, canPickUp, isLegal, isWon, validateState } from './rules';
import { solve } from './search';
import { wayBack } from './way-back';

export type { YukonOptions } from './options';
export { DEFAULT_OPTIONS, normalizeOptions, variantKey, variantLabel } from './options';
export { deal, randomDeal } from './deal';
export { lookahead, openSolve, openPlan, solve } from './search';
export { autoCompleteStep, autoMove, canAutoComplete, hintPlan, hintScore, isSafeToFoundation, isStuck, legalMoves, tapAction, whyNot } from './analysis';
export { apply, canDrop, canPickUp, isLegal, isWon, validateState } from './rules';

/** (`tapAction` keeps its narrower type: Yukon never answers 'select'.) */
export const yukon: { tapAction: typeof tapAction } & GameModule<YukonOptions> = {
  id: 'yukon',
  rulesVersion: 1,
  dealVersion: 1,
  meta: {
    title: 'Yukon',
    description: YUKON_DESCRIPTION,
    decks: 1,
    category: 'build',
    difficulty: 3,
    minutes: 8,
  },
  options: OPTIONS,
  defaultOptions: DEFAULT_OPTIONS,
  normalizeOptions,
  variantKey,
  variantLabel,
  nCards: N_CARDS,
  pileIds: () => PILE_IDS.slice(),
  layout: (o: YukonOptions, orientation: Orientation) => yukonLayout(o, orientation),
  deal,
  dealRange: { min: DEAL_MIN, max: DEAL_MAX },
  randomSeed: randomDeal,
  canPickUp: (s, pile, index) => canPickUp(s, pile, index),
  canDrop,
  isLegal,
  apply: (s, m, o) => apply(s, m, o),
  legalMoves,
  tapAction,
  whyNot,
  autoMove,
  canAutoComplete,
  autoCompleteStep,
  hintScore,
  hintPlan,
  isWon,
  isStuck: (s, o, thorough) => isStuck(s, o, thorough === true),
  wayBack,
  validateState: (s) => validateState(s),
  solve,
};

export default yukon;
