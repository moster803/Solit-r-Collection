/** FreeCell as the game screen loads it (app/game/load.ts): the rules plus the deals of the levels, a chunk of its own. */

import { withLevels } from '../level-lists';
import { LEVELS } from './deals/levels-list';
import { freecell as rules } from './index';

export const freecell = withLevels(rules, LEVELS);
