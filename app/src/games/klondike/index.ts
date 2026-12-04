/**
 * Klondike as a GameModule.
 *
 * Rules (unchanged from the legacy app): build down in alternating colours, only kings
 * on empty columns, foundations up by suit from the ace (any foundation slot takes any
 * ace), foundation cards may come back to the tableau, the hidden top card of a column
 * turns over automatically. New: configurable passes (1 / 3 / unlimited) and optional
 * scoring. Deal version 1 is bit-identical to the legacy deal.
 */

import { newDeck, rankOf, type CardId } from '../../engine/card';
import { flipCard, moveCards, push, setCounter, type Effect, type Move } from '../../engine/moves';
import type { Orientation } from '../../engine/pile';
import { shuffledDeckV1 } from '../../engine/rng';
import { SCORE, addScore, getScore } from '../../engine/scoring';
import { createState, type GameState, type PileId } from '../../engine/state';
import type { GameModule, OptionSpec } from '../types';
import { allTableauFaceUp, autoCompleteStep, autoMoveForPolicy, hintPlan, isStuck, legalMoves, moveValue } from './analysis';
import { klondikeLayout } from './layout';
import {
  FOUNDATIONS,
  HOLD,
  PILE_IDS,
  RECYCLES,
  STOCK,
  TABLEAU,
  WASTE,
  buildsOn,
  canRecycle,
  fitsFoundation,
  fitsTableau,
  foundationFor,
  heldCard,
  isFoundation,
  isRun,
  isTableau,
  piles,
  up,
  type KlondikeOptions,
} from './rules';
import { planAutoComplete } from '../../engine/autoplay';

export type { KlondikeOptions } from './rules';

export const DEFAULT_OPTIONS: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };

const OPTIONS: OptionSpec[] = [
  {
    key: 'draw',
    label: 'Vom Stapel ziehen',
    choices: [
      { value: 1, label: '1 Karte' },
      { value: 3, label: '3 Karten' },
    ],
  },
  {
    key: 'passes',
    label: 'Durchgänge durch den Stapel',
    choices: [
      { value: 'unlimited', label: 'Unbegrenzt' },
      { value: 3, label: '3' },
      { value: 1, label: '1' },
    ],
  },
  {
    key: 'scoring',
    label: 'Punkte',
    choices: [
      { value: 'none', label: 'Aus' },
      { value: 'standard', label: 'Standard' },
      { value: 'cash', label: 'Kasse' },
    ],
    note: 'Standard: +10 je Karte auf einer Ablage, +5 je aufgedeckte Karte. Kasse: Einsatz 52, +5 je Karte auf einer Ablage.',
  },
];

export function normalizeOptions(raw: unknown): KlondikeOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    draw: r.draw === 3 ? 3 : r.draw === 1 ? 1 : DEFAULT_OPTIONS.draw,
    passes: r.passes === 1 || r.passes === 3 || r.passes === 'unlimited' ? r.passes : DEFAULT_OPTIONS.passes,
    scoring: r.scoring === 'standard' || r.scoring === 'cash' || r.scoring === 'none' ? r.scoring : DEFAULT_OPTIONS.scoring,
  };
}

/* ------------------------------------------------------------------ deal */

/**
 * Deal version 1 (legacy): shuffle 0…51 with mulberry32(seed) + Fisher–Yates, then pop
 * from the END row by row into the 7 columns (row i fills columns i…6, the first card
 * of each row is face up); the rest, in order, is the stock (top = last element).
 */
export function deal(seed: number, o: KlondikeOptions): GameState {
  const d = shuffledDeckV1(seed, newDeck(1));
  const s = createState(52, PILE_IDS);
  for (let i = 0; i < 7; i++) {
    for (let j = i; j < 7; j++) {
      const c = d.pop() as CardId;
      (s.piles[TABLEAU[j] as string] as CardId[]).push(c);
      if (j === i) s.faceUp[c] = 1;
    }
  }
  s.piles[STOCK] = d;
  s.counters[RECYCLES] = 0;
  if (o.scoring === 'cash') s.counters[SCORE] = -52;
  else if (o.scoring === 'standard') s.counters[SCORE] = 0;
  return s;
}

/* ------------------------------------------------------------------ rules */

export function canPickUp(s: GameState, pile: PileId, index: number): boolean {
  const p = s.piles[pile];
  if (!p || index < 0 || index >= p.length) return false;
  if (pile === STOCK) return false;
  if (pile === WASTE || isFoundation(pile)) return index === p.length - 1;
  if (isTableau(pile)) return isRun(s, p, index);
  return false;
}

export function canDrop(s: GameState, from: PileId, index: number, to: PileId): boolean {
  if (from === to || !canPickUp(s, from, index)) return false;
  const p = piles(s, from);
  const c = p[index] as CardId;
  // Foundation → foundation is never a move (it would only shuffle an ace between empty slots).
  if (isFoundation(to)) return !isFoundation(from) && index === p.length - 1 && FOUNDATIONS.includes(to as never) && fitsFoundation(s, c, to);
  if (isTableau(to)) return TABLEAU.includes(to as never) && fitsTableau(s, c, to);
  return false;
}

export function isLegal(s: GameState, m: Move, o: KlondikeOptions): boolean {
  if (s.won) return false;
  switch (m.t) {
    case 'move':
      return canDrop(s, m.from, m.index, m.to);
    case 'draw':
      return piles(s, STOCK).length > 0;
    case 'recycle':
      return canRecycle(s, o);
    default:
      return false;
  }
}

/* ------------------------------------------------------------------ apply */

function scoreMove(s: GameState, o: KlondikeOptions, from: PileId, to: PileId, revealed: boolean): (Effect | null)[] {
  if (o.scoring === 'none') return [];
  if (o.scoring === 'cash') {
    if (isFoundation(to) && !isFoundation(from)) return [addScore(s, 5)];
    if (isFoundation(from) && !isFoundation(to)) return [addScore(s, -5)];
    return [];
  }
  let d = 0;
  if (isFoundation(to) && !isFoundation(from)) d += 10;
  else if (from === WASTE && isTableau(to)) d += 5;
  else if (isFoundation(from) && isTableau(to)) d -= 15;
  if (revealed) d += 5;
  return [addScore(s, d, 0)];
}

export function apply(s: GameState, m: Move, o: KlondikeOptions): Effect[] {
  const out: Effect[] = [];
  switch (m.t) {
    case 'move': {
      const held = heldCard(s);
      const moved = piles(s, m.from)[m.index] as CardId;
      const covers = held !== null && piles(s, m.to)[piles(s, m.to).length - 1] === held;
      out.push(moveCards(s, m.from, m.index, m.to));
      // Remember a card taken back from a foundation so autoplay does not send it straight
      // back up; forget it once something is built on it or it goes back up by hand.
      if (isFoundation(m.from) && isTableau(m.to)) push(out, setCounter(s, HOLD, moved + 1));
      else if (covers || (held === moved && isFoundation(m.to))) push(out, setCounter(s, HOLD, 0));
      let revealed = false;
      if (isTableau(m.from)) {
        const p = piles(s, m.from);
        const t = p[p.length - 1];
        if (t !== undefined && !up(s, t)) {
          push(out, flipCard(s, t, true));
          revealed = true;
        }
      }
      push(out, ...scoreMove(s, o, m.from, m.to, revealed));
      return out;
    }
    case 'draw': {
      const stock = piles(s, STOCK);
      const n = Math.min(o.draw, stock.length);
      const drawn = stock.slice(stock.length - n);
      out.push(moveCards(s, STOCK, stock.length - n, WASTE, { reversed: true }));
      for (let i = drawn.length - 1; i >= 0; i--) push(out, flipCard(s, drawn[i] as CardId, true));
      return out;
    }
    case 'recycle': {
      const waste = piles(s, WASTE).slice();
      out.push(moveCards(s, WASTE, 0, STOCK, { reversed: true }));
      for (const c of waste) push(out, flipCard(s, c, false));
      push(out, setCounter(s, RECYCLES, (s.counters[RECYCLES] ?? 0) + 1));
      if (o.scoring === 'standard') push(out, addScore(s, o.draw === 1 ? -100 : -20, 0));
      return out;
    }
    default:
      throw new Error(`Klondike cannot apply ${m.t}`);
  }
}

/* ------------------------------------------------------------------ tap */

/**
 * Single tap (legacy behaviour): stock → draw / recycle; a single top card goes to its
 * foundation if possible; otherwise the run goes to the first fitting column, preferring
 * non-empty columns; a king at the bottom of a column is never moved to another empty one.
 */
export function tapAction(s: GameState, pile: PileId, index: number, o: KlondikeOptions): Move | null {
  if (pile === STOCK) {
    if (piles(s, STOCK).length) return { t: 'draw' };
    return canRecycle(s, o) ? { t: 'recycle' } : null;
  }
  if (!canPickUp(s, pile, index)) return null;
  const p = piles(s, pile);
  const c = p[index] as CardId;
  if (index === p.length - 1 && !isFoundation(pile)) {
    const f = foundationFor(s, c);
    if (f) return { t: 'move', from: pile, index, to: f };
  }
  const targets = TABLEAU.filter((t) => t !== pile).sort((a, b) => (piles(s, a).length ? 0 : 1) - (piles(s, b).length ? 0 : 1));
  for (const t of targets) {
    if (!fitsTableau(s, c, t)) continue;
    if (!piles(s, t).length && isTableau(pile) && index === 0) continue;
    return { t: 'move', from: pile, index, to: t };
  }
  return null;
}

/* ------------------------------------------------------------------ status */

export function isWon(s: GameState): boolean {
  return FOUNDATIONS.every((f) => piles(s, f).length === 13);
}

/** Standard scoring adds a time bonus on a win (700 000 / seconds, only for games over 30 s). */
export function score(s: GameState, o: KlondikeOptions, timeMs = s.timeMs): number | null {
  if (o.scoring === 'none') return null;
  const base = getScore(s);
  if (o.scoring === 'standard' && s.won && timeMs >= 30_000) return base + Math.round(700_000 / (timeMs / 1000));
  return base;
}

/**
 * Structural Klondike invariants for loaded/migrated states: stock face down, waste face
 * up, foundations ace-up by suit, each column = face-down cards then one face-up run
 * (a non-empty column always shows its top card).
 */
export function validateState(s: GameState, o: KlondikeOptions): boolean {
  if (!piles(s, STOCK).every((c) => !up(s, c))) return false;
  if (!piles(s, WASTE).every((c) => up(s, c))) return false;
  for (const f of FOUNDATIONS) {
    const p = piles(s, f);
    for (let i = 0; i < p.length; i++) {
      const c = p[i] as CardId;
      if (!up(s, c) || rankOf(c) !== i + 1) return false;
      if (i > 0 && Math.floor(c / 13) !== Math.floor((p[0] as CardId) / 13)) return false;
    }
  }
  for (const t of TABLEAU) {
    const p = piles(s, t);
    let i = 0;
    while (i < p.length && !up(s, p[i] as CardId)) i++;
    if (p.length && i === p.length) return false;
    for (let k = i + 1; k < p.length; k++) if (!up(s, p[k] as CardId) || !buildsOn(p[k - 1] as CardId, p[k] as CardId)) return false;
  }
  const rec = s.counters[RECYCLES] ?? 0;
  if (!Number.isInteger(rec) || rec < 0) return false;
  if (o.passes !== 'unlimited' && rec > o.passes - 1) return false;
  return true;
}

/* ------------------------------------------------------------------ module */

export const klondike: GameModule<KlondikeOptions> = {
  id: 'klondike',
  rulesVersion: 1,
  dealVersion: 1,
  meta: {
    title: 'Klondike',
    description: 'Der Klassiker: Baue vier Ablagen von Ass bis König.',
    decks: 1,
    category: 'build',
    difficulty: 2,
    minutes: 6,
  },
  options: OPTIONS,
  defaultOptions: DEFAULT_OPTIONS,
  normalizeOptions,
  variantKey: (o) => `draw${o.draw}` + (o.passes === 'unlimited' ? '' : `-p${o.passes}`),
  variantLabel: (o) =>
    (o.draw === 3 ? '3 Karten' : '1 Karte') + (o.passes === 'unlimited' ? '' : o.passes === 1 ? ' · 1 Durchgang' : ` · ${o.passes} Durchgänge`),
  nCards: 52,
  pileIds: () => PILE_IDS.slice(),
  layout: (o: KlondikeOptions, orientation: Orientation) => klondikeLayout(o, orientation),
  deal,
  canPickUp: (s, pile, index) => canPickUp(s, pile, index),
  canDrop: (s, from, index, to) => canDrop(s, from, index, to),
  isLegal,
  apply,
  legalMoves,
  tapAction,
  autoMove: (s, _o, mode) => autoMoveForPolicy(s, mode),
  hintPlan,
  canAutoComplete: (s, o) => allTableauFaceUp(s) && planAutoComplete(klondike, s, o) !== null,
  autoCompleteStep,
  hintScore: moveValue,
  isWon,
  isStuck,
  score,
  validateState,
};

export default klondike;
