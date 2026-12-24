/**
 * The deals dealt last from a list (a level, or "Nur lösbare Spiele"), so that a random game from the
 * (finite) list does not bring one of them back soon. One small record per game, `recent/<game>`: { v: 1, deals } with the
 * newest last. Additive: older builds ignore it, and losing it costs at most a repeated deal.
 */

import { isValidSeed } from '../engine/rng';
import type { Kv } from './kv';

/** Deals remembered, over all lists of the game (the shortest list of a level has at least 300, scripts/deals/frame.ts). */
export const RECENT_DEALS = 200;

const key = (gameId: string): string => `recent/${gameId}`;

export function loadRecentDeals(kv: Kv, gameId: string): number[] {
  const valid = (raw: unknown): number[] | null => {
    const deals = (raw as { deals?: unknown } | null)?.deals;
    return Array.isArray(deals) ? deals.filter(isValidSeed).slice(-RECENT_DEALS) : null;
  };
  return kv.get(key(gameId), valid, { version: 1 }) ?? [];
}

export function rememberDeal(kv: Kv, gameId: string, seed: number): void {
  const deals = loadRecentDeals(kv, gameId).filter((n) => n !== seed);
  kv.set(key(gameId), { v: 1, deals: [...deals, seed].slice(-RECENT_DEALS) });
}
