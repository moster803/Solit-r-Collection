/**
 * Klondike as the app plays it: the rules plus the lists of solvable deals ("Nur lösbare Spiele").
 * A chunk of its own, loaded when Klondike is opened: `./index` is part of the start bundle (the
 * legacy migration needs it), and the start page must not pay for the lists.
 */

import type { GameModule } from '../types';
import { solvableDeals } from './deals/solvable';
import { klondike as rules, type KlondikeOptions } from './index';
import { variantKey } from './options';

export const klondike: GameModule<KlondikeOptions> = {
  ...rules,
  dealPool: (o) => (o.solvable ? solvableDeals(variantKey(o)) : null),
};
