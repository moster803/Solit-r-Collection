/**
 * Klondike rules as pure predicates over the generic GameState.
 *
 * Piles: 'stock', 'waste', 'f0'…'f3' (foundations, any suit, ace first — like the legacy
 * app), 't0'…'t6' (tableau). Card ids/encoding are the engine's (see engine/card.ts).
 */

import { isRed, rankOf, suitOf, type CardId, type Suit } from '../../engine/card';
import type { GameState, PileId } from '../../engine/state';
import type { LevelOption } from '../level';

export interface KlondikeOptions extends LevelOption {
  /** Cards turned per draw. */
  draw: 1 | 3;
  /** Passes through the stock (1 = no recycle). */
  passes: 1 | 3 | 'unlimited';
  /** Score display: off, standard points, or "Kasse" (stake −52, +5 per foundation card). */
  scoring: 'none' | 'standard' | 'cash';
  /**
   * "Nur lösbare Spiele": random games come from the list of proven solvable deals (deals/solvable.ts).
   * Not a rule: no part of the variant key, and left out when off (saves and settings then look as
   * they always did; an older build drops it).
   */
  solvable?: true;
}

export const STOCK = 'stock';
export const WASTE = 'waste';
export const FOUNDATIONS = ['f0', 'f1', 'f2', 'f3'] as const;
export const TABLEAU = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'] as const;
export const PILE_IDS: readonly PileId[] = [STOCK, WASTE, ...FOUNDATIONS, ...TABLEAU];

/** Counter: number of recycles done so far (passes used = recycles + 1). */
export const RECYCLES = 'recycles';

/**
 * Counter: card id + 1 of the card the player last took back from a foundation (0 = none).
 * Autoplay leaves that card alone until it is covered or goes back up by hand, so a
 * deliberate "take back" is never undone automatically.
 */
export const HOLD = 'hold';

/** The card autoplay must not send up (see HOLD), or null. */
export function heldCard(s: GameState): CardId | null {
  const h = s.counters[HOLD] ?? 0;
  return Number.isInteger(h) && h > 0 ? h - 1 : null;
}

export const isFoundation = (p: PileId): boolean => p.length === 2 && p[0] === 'f';
export const isTableau = (p: PileId): boolean => p.length === 2 && p[0] === 't';

export function piles(s: GameState, id: PileId): CardId[] {
  return s.piles[id] ?? [];
}

export function top(s: GameState, id: PileId): CardId | undefined {
  const p = piles(s, id);
  return p[p.length - 1];
}

export const up = (s: GameState, c: CardId): boolean => s.faceUp[c] === 1;

/** Allowed recycles for the options (Infinity for unlimited). */
export function maxRecycles(o: KlondikeOptions): number {
  return o.passes === 'unlimited' ? Infinity : o.passes - 1;
}

export function canRecycle(s: GameState, o: KlondikeOptions): boolean {
  return piles(s, STOCK).length === 0 && piles(s, WASTE).length > 0 && (s.counters[RECYCLES] ?? 0) < maxRecycles(o);
}

/** Can card `c` go onto foundation `f`? */
export function fitsFoundation(s: GameState, c: CardId, f: PileId): boolean {
  const t = top(s, f);
  if (t === undefined) return rankOf(c) === 1;
  return suitOf(t) === suitOf(c) && rankOf(c) === rankOf(t) + 1;
}

/** Can card `c` (bottom of a run) go onto tableau column `t`? */
export function fitsTableau(s: GameState, c: CardId, t: PileId): boolean {
  const tc = top(s, t);
  if (tc === undefined) return rankOf(c) === 13;
  return up(s, tc) && isRed(tc) !== isRed(c) && rankOf(c) === rankOf(tc) - 1;
}

/** Card `b` may lie directly on card `a` in a tableau run. */
export function buildsOn(a: CardId, b: CardId): boolean {
  return isRed(a) !== isRed(b) && rankOf(b) === rankOf(a) - 1;
}

/** Foundation that accepts `c`: the matching suit pile, else (for aces) the first empty one. */
export function foundationFor(s: GameState, c: CardId): PileId | null {
  let empty: PileId | null = null;
  for (const f of FOUNDATIONS) {
    if (piles(s, f).length) {
      if (fitsFoundation(s, c, f)) return f;
    } else if (empty === null) empty = f;
  }
  return empty !== null && rankOf(c) === 1 ? empty : null;
}

/** Number of cards of `suit` already on the foundations. */
export function foundationHeight(s: GameState, suit: Suit): number {
  for (const f of FOUNDATIONS) {
    const p = piles(s, f);
    if (p.length && suitOf(p[0] as CardId) === suit) return p.length;
  }
  return 0;
}

/** Index of the first face-up card in a tableau column (length if none). */
export function firstFaceUp(s: GameState, t: PileId): number {
  const p = piles(s, t);
  let i = 0;
  while (i < p.length && !up(s, p[i] as CardId)) i++;
  return i;
}

/** Are p[index…] all face up and a valid alternating descending run? */
export function isRun(s: GameState, p: readonly CardId[], index: number): boolean {
  if (index < 0 || index >= p.length) return false;
  for (let i = index; i < p.length; i++) {
    const c = p[i] as CardId;
    if (!up(s, c)) return false;
    if (i > index && !buildsOn(p[i - 1] as CardId, c)) return false;
  }
  return true;
}

/** Is there a king that could use an empty column (not already at the bottom of a column)? */
export function kingWaiting(s: GameState): boolean {
  for (const id of [STOCK, WASTE]) if (piles(s, id).some((c) => rankOf(c) === 13)) return true;
  for (const t of TABLEAU) {
    const p = piles(s, t);
    for (let i = 1; i < p.length; i++) if (rankOf(p[i] as CardId) === 13) return true;
  }
  return false;
}
