/**
 * Klondike as the app plays it: the rules plus the lists of solvable deals ("Nur lösbare Spiele") and
 * the deals of the levels ("Schwierigkeit", which wins over it). A chunk of its own, loaded when
 * Klondike is opened: `./index` is part of the start bundle (the legacy migration needs it), and the
 * start page must not pay for the lists.
 */

import { withLevels } from '../level-lists';
import type { GameModule } from '../types';
import { LEVELS } from './deals/levels-list';
import { solvableDeals } from './deals/solvable';
import { klondike as rules, type KlondikeOptions } from './index';
import { variantKey } from './options';

export const klondike: GameModule<KlondikeOptions> = withLevels(
  { ...rules, dealPool: (o) => (o.solvable ? solvableDeals(variantKey(o)) : null) },
  LEVELS,
);
