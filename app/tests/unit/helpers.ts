/** Test helpers: readable card notation and board builders for Klondike states. */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardId, type CardId, type Rank, type Suit } from '../../src/engine/card';
import { createState, allCards, type GameState } from '../../src/engine/state';
import { PILE_IDS, RECYCLES } from '../../src/games/klondike/rules';
import { mulberry32 } from '../../src/engine/rng';

export const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '../../..');

export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(resolve(here, '../fixtures', name), 'utf8')) as T;
}

const RANKS: Record<string, Rank> = { A: 1, J: 11, B: 11, Q: 12, D: 12, K: 13 };
const SUITS: Record<string, Suit> = { s: 0, h: 1, d: 2, c: 3 };

/** 'Ks' = Pik König, '10h' = Herz 10, 'Ad' = Karo Ass, '7c' = Kreuz 7. */
export function c(spec: string): CardId {
  const m = /^(A|K|Q|J|B|D|10|[2-9])([shdc])$/.exec(spec);
  if (!m) throw new Error(`bad card ${spec}`);
  const r = (RANKS[m[1] as string] ?? Number(m[1])) as Rank;
  return cardId(SUITS[m[2] as string] as Suit, r);
}

/**
 * Builds a Klondike state. Tableau cards prefixed with '#' are face down, all other
 * tableau/waste/foundation cards face up, stock face down. With `fill`, every card not
 * mentioned goes face down into the stock (bottom) so the state holds all 52.
 */
export function board(spec: Partial<Record<string, string[]>>, opts: { fill?: boolean; recycles?: number } = {}): GameState {
  const s = createState(52, PILE_IDS);
  const used = new Set<CardId>();
  for (const [pile, cards] of Object.entries(spec)) {
    if (!cards) continue;
    for (const raw of cards) {
      const down = raw.startsWith('#');
      const id = c(down ? raw.slice(1) : raw);
      if (used.has(id)) throw new Error(`duplicate ${raw}`);
      used.add(id);
      (s.piles[pile] as CardId[]).push(id);
      s.faceUp[id] = pile === 'stock' || down ? 0 : 1;
    }
  }
  if (opts.fill) {
    const rest: CardId[] = [];
    for (let i = 0; i < 52; i++) if (!used.has(i)) rest.push(i);
    (s.piles.stock as CardId[]).unshift(...rest);
  }
  s.counters[RECYCLES] = opts.recycles ?? 0;
  return s;
}

/** Asserts the conservation invariant: every card exactly once. */
export function cardsConserved(s: GameState, n = 52): boolean {
  const all = allCards(s);
  return all.length === n && new Set(all).size === n && all.every((x) => x >= 0 && x < n);
}

/** Deterministic random helper for property-style tests. */
export function testRng(seed: number): { next: () => number; int: (n: number) => number; pick: <T>(xs: readonly T[]) => T } {
  const r = mulberry32(seed ^ 0x5eed);
  return {
    next: r,
    int: (n) => Math.floor(r() * n),
    pick: (xs) => xs[Math.floor(r() * xs.length)] as never,
  };
}
