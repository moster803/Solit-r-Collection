/**
 * The deals of the levels Leicht / Mittel / Schwer, found beforehand (scripts/deals/, app/README.md
 * "Levels"): per variant and level the numbers of deals that were each won through the real rules of
 * exactly that variant. Only numbers are shipped, never a solution.
 *
 * Lazy code only: a game gets its lists in its `play.ts` (`withLevels`), the chunk that
 * app/game/load.ts loads with the game screen.
 */

import { gapPool, type DealPool } from '../engine/deal-list';
import { DEAL_LEVELS, type DealLevel, type LevelOption } from './level';
import type { GameModule } from './types';

/** Per `variantKey` and level the deal numbers as text (engine/deal-list.ts `packGaps`). `{}` = no lists yet. */
export type LevelLists = Readonly<Record<string, Readonly<Record<DealLevel, string>>>>;

/** The game with the hooks `dealPool` (a level wins over the game's own pool) and `dealLevel`. */
export function withLevels<O extends LevelOption>(rules: GameModule<O>, lists: LevelLists): GameModule<O> {
  const pools = new Map<string, DealPool>();
  const pool = (o: O, level: DealLevel): DealPool | null => {
    const variant = rules.variantKey(o);
    const text = Object.hasOwn(lists, variant) ? lists[variant]?.[level] : undefined;
    if (!text) return null;
    const key = `${variant} ${level}`;
    let p = pools.get(key);
    if (!p) pools.set(key, (p = gapPool(text)));
    return p;
  };
  return {
    ...rules,
    dealPool: (o) => (o.level ? pool(o, o.level) : (rules.dealPool?.(o) ?? null)),
    dealLevel: (seed, o) => DEAL_LEVELS.find((level) => pool(o, level)?.has(seed)) ?? null,
  };
}
