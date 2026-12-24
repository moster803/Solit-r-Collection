/**
 * "Nur lösbare Spiele": the precomputed solvable deals per variant (docs/analyse/architektur.md §5).
 * Solvable = with perfect play and all cards known; only the numbers are shipped, never a solution.
 */

import { bitPool, type DealPool } from '../../../engine/deal-list';
import { SOLVABLE, SOLVABLE_FIRST } from './solvable-list';

const pools = new Map<string, DealPool>();

/** The solvable deals of a variant (`variantKey`), or null when there is no list for it. */
export function solvableDeals(variant: string): DealPool | null {
  const text = Object.hasOwn(SOLVABLE, variant) ? SOLVABLE[variant] : undefined;
  if (!text) return null;
  let pool = pools.get(variant);
  if (!pool) pools.set(variant, (pool = bitPool(SOLVABLE_FIRST, text)));
  return pool;
}
