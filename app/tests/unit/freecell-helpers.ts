/** Test helpers for FreeCell: a state builder and the classic deal notation. */

import { cardId, rankOf, suitOf, type CardId, type Rank, type Suit } from '../../src/engine/card';
import { createState, type GameState, type PileId } from '../../src/engine/state';
import { foundationOf, pileIds, type FreeCellOptions } from '../../src/games/freecell/rules';
import { c } from './helpers';

export { c };

export const opts = (cells: 2 | 3 | 4 = 4): FreeCellOptions => ({ cells });

const SUIT_LETTER: Record<string, Suit> = { s: 0, h: 1, d: 2, c: 3 };

export interface FcBoardOpts {
  cells?: 2 | 3 | 4;
  /** Cards home per suit letter, e.g. { s: 3 } puts ♠A–3 on f0. */
  home?: Partial<Record<'s' | 'h' | 'd' | 'c', number>>;
  /** Pile that receives every card not mentioned (at its bottom), so the state holds all 52. */
  rest?: PileId;
}

/**
 * Builds a FreeCell state from readable cards ('Ks', '10h' …, see helpers.c). All cards face
 * up. Without `rest` the state may hold fewer than 52 cards (fine for rule predicates).
 */
export function fc(spec: Partial<Record<PileId, string[]>>, o: FcBoardOpts = {}): GameState {
  const s = createState(52, pileIds(opts(o.cells ?? 4)));
  const used = new Set<CardId>();
  for (const [letter, h] of Object.entries(o.home ?? {})) {
    const suit = SUIT_LETTER[letter] as Suit;
    for (let r = 1; r <= (h ?? 0); r++) {
      const id = cardId(suit, r as Rank);
      used.add(id);
      (s.piles[foundationOf(id)] as CardId[]).push(id);
    }
  }
  for (const [pile, cards] of Object.entries(spec)) {
    if (!cards) continue;
    const p = s.piles[pile];
    if (!p) throw new Error(`no pile ${pile}`);
    for (const raw of cards) {
      const id = c(raw);
      if (used.has(id)) throw new Error(`duplicate ${raw}`);
      used.add(id);
      p.push(id);
    }
  }
  if (o.rest) {
    const rest: CardId[] = [];
    for (let i = 0; i < 52; i++) if (!used.has(i)) rest.push(i);
    (s.piles[o.rest] as CardId[]).unshift(...rest);
  }
  s.faceUp.fill(1);
  return s;
}

const MS_RANKS = 'A23456789TJQK';
const MS_SUITS: Record<string, Suit> = { S: 0, H: 1, D: 2, C: 3 };

/** Classic notation: 'JD', 'TC', 'AS' → card id. */
export function ms(spec: string): CardId {
  const r = MS_RANKS.indexOf(spec[0] as string) + 1;
  const suit = MS_SUITS[spec[1] as string];
  if (r < 1 || suit === undefined || spec.length !== 2) throw new Error(`bad card ${spec}`);
  return cardId(suit, r as Rank);
}

/** Card id → classic notation. */
export function msName(card: CardId): string {
  return (MS_RANKS[rankOf(card) - 1] as string) + 'SHDC'[suitOf(card)];
}
