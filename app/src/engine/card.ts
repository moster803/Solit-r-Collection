/**
 * Card model.
 *
 * A card is a plain integer so that states are cheap to clone, hash and store:
 *
 *   CardId = deck * 52 + suit * 13 + (rank - 1)
 *
 * Suit order is 0 ♠ Pik, 1 ♥ Herz, 2 ♦ Karo, 3 ♣ Kreuz — identical to the legacy
 * `klondike/index.html` encoding (`c = suit*13 + rank-1`), so saved legacy games and
 * seeds keep their meaning. `deck` is 0 for one-deck games; two-deck games (Spider,
 * Forty Thieves) use 0..1 and may build suits by repeating suit ids.
 */

export type CardId = number;
/** 0 ♠, 1 ♥, 2 ♦, 3 ♣ */
export type Suit = 0 | 1 | 2 | 3;
/** 1 = Ass … 11 = Bube, 12 = Dame, 13 = König */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
export type Color = 'black' | 'red';

export const CARDS_PER_DECK = 52;
export const SPADES: Suit = 0;
export const HEARTS: Suit = 1;
export const DIAMONDS: Suit = 2;
export const CLUBS: Suit = 3;
export const SUITS: readonly Suit[] = [0, 1, 2, 3];

export const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'] as const;
export const SUIT_NAMES_DE = ['Pik', 'Herz', 'Karo', 'Kreuz'] as const;

/** Index labels as used today (A, 2–10, B, D, K). Index 0 is unused. */
export const RANK_LABELS_DE = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K'] as const;
/** International index labels (A, 2–10, J, Q, K), Settings → Karten → Beschriftung. */
export const RANK_LABELS_INTL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;

/** Index labels for the "Beschriftung" setting. */
export function rankLabels(kind: 'de' | 'intl'): readonly string[] {
  return kind === 'intl' ? RANK_LABELS_INTL : RANK_LABELS_DE;
}

export const RANK_NAMES_DE = ['', 'Ass', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun', 'Zehn', 'Bube', 'Dame', 'König'] as const;

export function cardId(suit: Suit, rank: Rank, deck = 0): CardId {
  return deck * CARDS_PER_DECK + suit * 13 + (rank - 1);
}

export function suitOf(c: CardId): Suit {
  return (Math.floor(c / 13) % 4) as Suit;
}

export function rankOf(c: CardId): Rank {
  return ((c % 13) + 1) as Rank;
}

export function deckOf(c: CardId): number {
  return Math.floor(c / CARDS_PER_DECK);
}

export function isRed(c: CardId): boolean {
  const s = suitOf(c);
  return s === HEARTS || s === DIAMONDS;
}

export function colorOf(c: CardId): Color {
  return isRed(c) ? 'red' : 'black';
}

export function suitColor(s: Suit): Color {
  return s === HEARTS || s === DIAMONDS ? 'red' : 'black';
}

/** Short label, e.g. "♥D" (Herz-Dame). `labels` allows other index sets later (e.g. J/Q/K). */
export function cardLabel(c: CardId, labels: readonly string[] = RANK_LABELS_DE): string {
  return SUIT_SYMBOLS[suitOf(c)] + (labels[rankOf(c)] ?? '?');
}

/** Spoken German name for ARIA labels, e.g. "Herz Dame". */
export function cardName(c: CardId): string {
  return `${SUIT_NAMES_DE[suitOf(c)]} ${RANK_NAMES_DE[rankOf(c)]}`;
}

/**
 * Displayed face per card id (index = CardId, value = a one-deck face 0…51). Lets a game show
 * other suits than the ids encode (1- and 2-suit Spider) while ids stay unique. Rules,
 * rendering, the mini-board and ARIA names use the face; state, undo, saves and animation keep
 * the id. No table means every card shows its own id.
 */
export type FaceTable = readonly CardId[];

/** Face of every card id: suits[floor(c/13) % suits.length]·13 + c % 13 (4 suits = c % 52). */
export function suitFaces(nCards: number, suits: readonly Suit[]): FaceTable {
  if (!suits.length) throw new Error('suitFaces: no suits');
  return Array.from({ length: nCards }, (_, c) => (suits[Math.floor(c / 13) % suits.length] as Suit) * 13 + (c % 13));
}

/** The displayed face of `c` (no table: the id itself). */
export function faceOf(faces: FaceTable | null | undefined, c: CardId): CardId {
  return faces ? (faces[c] ?? c) : c;
}

/** Fresh ordered deck(s): [0, 1, …, decks*52-1]. */
export function newDeck(decks = 1): CardId[] {
  return Array.from({ length: decks * CARDS_PER_DECK }, (_, i) => i);
}
