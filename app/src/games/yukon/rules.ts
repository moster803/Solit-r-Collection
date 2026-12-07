/**
 * Yukon rules as pure predicates over the generic GameState (docs/analyse/yukon-erfolge.md §2).
 *
 * Piles: 'f0'…'f3' (foundations, any suit, Ace first, like Klondike), 't0'…'t6' (columns). No
 * stock, no waste. Any face-up card moves together with every card on top of it, ordered or not,
 * onto a face-up card one rank higher of the opposite colour (Russisch: of the same suit); only a
 * King (with what lies on it) goes to an empty column; only a column's top card goes up; a
 * foundation's top card may come back (Klondike's HOLD); a face-down card turns over when it
 * becomes the top.
 */

import { isRed, rankOf, suitOf, type CardId, type Suit } from '../../engine/card';
import { flipCard, moveCards, push, setCounter, type Effect, type Move } from '../../engine/moves';
import type { GameState, PileId } from '../../engine/state';
import type { YukonOptions } from './options';

export type { YukonOptions } from './options';

export const FOUNDATIONS = ['f0', 'f1', 'f2', 'f3'] as const;
export const TABLEAU = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'] as const;
export const PILE_IDS: readonly PileId[] = [...FOUNDATIONS, ...TABLEAU];
export const N_CARDS = 52;

/**
 * Counter: card id + 1 of the card the player last took back from a foundation (0 = none).
 * Autoplay leaves that card alone until it is covered or goes back up by hand (as Klondike).
 */
export const HOLD = 'hold';

/** The card autoplay must not send up (see HOLD), or null. */
export function heldCard(s: GameState): CardId | null {
  const h = s.counters[HOLD] ?? 0;
  return Number.isInteger(h) && h > 0 ? h - 1 : null;
}

export const isFoundation = (p: PileId): boolean => (FOUNDATIONS as readonly string[]).includes(p);
export const isTableau = (p: PileId): boolean => (TABLEAU as readonly string[]).includes(p);

export function piles(s: GameState, id: PileId): CardId[] {
  return s.piles[id] ?? [];
}

export function top(s: GameState, id: PileId): CardId | undefined {
  const p = piles(s, id);
  return p[p.length - 1];
}

export const up = (s: GameState, c: CardId): boolean => s.faceUp[c] === 1;

/** Card `b` may lie on card `a`: one rank lower and (classic) the other colour / (Russisch) the same suit. */
export function builds(a: CardId, b: CardId, o: YukonOptions): boolean {
  if (rankOf(b) !== rankOf(a) - 1) return false;
  return o.variant === 'russian' ? suitOf(a) === suitOf(b) : isRed(a) !== isRed(b);
}

/** Can card `c` go onto foundation `f`? */
export function fitsFoundation(s: GameState, c: CardId, f: PileId): boolean {
  const t = top(s, f);
  if (t === undefined) return rankOf(c) === 1;
  return suitOf(t) === suitOf(c) && rankOf(c) === rankOf(t) + 1;
}

/** Foundation that accepts `c`: the matching suit pile, else (for an Ace) the first empty one. */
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

/** Index of the first face-up card of a column (its length if none). */
export function firstFaceUp(s: GameState, t: PileId): number {
  const p = piles(s, t);
  let i = 0;
  while (i < p.length && !up(s, p[i] as CardId)) i++;
  return i;
}

/** Face-down cards on the board (the sum of the columns' face-down prefixes). */
export function hiddenCount(s: GameState): number {
  let n = 0;
  for (const t of TABLEAU) n += firstFaceUp(s, t);
  return n;
}

/** The first empty column, or undefined. */
export function firstEmptyColumn(s: GameState): PileId | undefined {
  return TABLEAU.find((t) => piles(s, t).length === 0);
}

/**
 * A King that could use an empty column: face up at index > 0 of a column, or on top of a
 * foundation (the latter only matters for take-backs). Face-down cards are never read.
 */
export function kingWaiting(s: GameState): boolean {
  return columnKingWaiting(s) || FOUNDATIONS.some((f) => {
    const c = top(s, f);
    return c !== undefined && rankOf(c) === 13;
  });
}

/** A face-up King at index > 0 of a column. */
export function columnKingWaiting(s: GameState): boolean {
  for (const t of TABLEAU) {
    const p = piles(s, t);
    for (let i = Math.max(1, firstFaceUp(s, t)); i < p.length; i++) if (rankOf(p[i] as CardId) === 13) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ predicates */

/** Column: any face-up card (everything on it comes along, ordered or not). Foundation: the top card. */
export function canPickUp(s: GameState, pile: PileId, index: number): boolean {
  const p = s.piles[pile];
  if (!p || !Number.isInteger(index) || index < 0 || index >= p.length) return false;
  if (isTableau(pile)) return up(s, p[index] as CardId);
  if (isFoundation(pile)) return index === p.length - 1;
  return false;
}

export function canDrop(s: GameState, from: PileId, index: number, to: PileId, o: YukonOptions): boolean {
  if (from === to || !canPickUp(s, from, index)) return false;
  const p = piles(s, from);
  const c = p[index] as CardId;
  // only a column's top card goes up; foundation → foundation is never a move
  if (isFoundation(to)) return isTableau(from) && index === p.length - 1 && fitsFoundation(s, c, to);
  if (!isTableau(to)) return false;
  const tc = top(s, to);
  if (tc === undefined) return rankOf(c) === 13;
  return up(s, tc) && builds(tc, c, o);
}

/** Only pile moves exist (no stock, no deal). */
export function isLegal(s: GameState, m: Move, o: YukonOptions): boolean {
  if (s.won || m.t !== 'move') return false;
  return canDrop(s, m.from, m.index, m.to, o);
}

/* ------------------------------------------------------------------ apply */

export function apply(s: GameState, m: Move, _o?: YukonOptions): Effect[] {
  if (m.t !== 'move') throw new Error(`Yukon cannot apply ${m.t}`);
  const out: Effect[] = [];
  const held = heldCard(s);
  const moved = piles(s, m.from)[m.index] as CardId;
  const covers = held !== null && top(s, m.to) === held;
  out.push(moveCards(s, m.from, m.index, m.to));
  // Remember a card taken back from a foundation so autoplay does not send it straight back up;
  // forget it once something is built on it or it goes back up by hand (Klondike's rule).
  if (isFoundation(m.from) && isTableau(m.to)) push(out, setCounter(s, HOLD, moved + 1));
  else if (covers || (held === moved && isFoundation(m.to))) push(out, setCounter(s, HOLD, 0));
  if (isTableau(m.from)) {
    const t = top(s, m.from);
    if (t !== undefined && !up(s, t)) push(out, flipCard(s, t, true));
  }
  return out;
}

/* ------------------------------------------------------------------ status */

export function isWon(s: GameState): boolean {
  return FOUNDATIONS.every((f) => piles(s, f).length === 13);
}

/**
 * Structural invariants for loaded states: foundations Ace-up by suit and face up; every column a
 * (possibly empty) face-down prefix, then only face-up cards, in any order (Yukon stacks are
 * unordered); a non-empty column shows its top card; HOLD is 0 or a card id + 1.
 */
export function validateState(s: GameState, _o?: YukonOptions): boolean {
  for (const f of FOUNDATIONS) {
    const p = piles(s, f);
    for (let i = 0; i < p.length; i++) {
      const c = p[i] as CardId;
      if (!up(s, c) || rankOf(c) !== i + 1) return false;
      if (i > 0 && suitOf(c) !== suitOf(p[0] as CardId)) return false;
    }
  }
  for (const t of TABLEAU) {
    const p = piles(s, t);
    const i = firstFaceUp(s, t);
    if (p.length && i === p.length) return false;
    for (let k = i + 1; k < p.length; k++) if (!up(s, p[k] as CardId)) return false;
  }
  const h = s.counters[HOLD] ?? 0;
  if (!Number.isInteger(h) || h < 0 || h > N_CARDS) return false;
  return true;
}
