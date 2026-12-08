/**
 * TEMPORARY (Phase 7 parallel build, docs/analyse/yukon-erfolge.md §19.2): Yukon's two refusal
 * codes and the module type before `MoveRefusal` in games/types.ts knows them. The integration
 * stage deletes this file: `whyNot` then returns `MoveRefusal` and the module is
 * `GameModule<YukonOptions>`.
 */

import type { GameState, PileId } from '../../engine/state';
import type { GameModule } from '../types';
import type { YukonOptions } from './options';

export type YukonRefusal = { code: 'kingOnly' } | { code: 'sameSuit' };

export type YukonModule = Omit<GameModule<YukonOptions>, 'whyNot'> & {
  whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: YukonOptions): YukonRefusal | null;
};
