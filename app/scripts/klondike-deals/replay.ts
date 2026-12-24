/**
 * The proof behind "lösbar": plays a solution move by move through the app's real Klondike module
 * (`deal`, `isLegal`, `apply` via `applyMove`, `isWon`) under the exact rules it is claimed for.
 * Used by the generator for every listed deal and by the unit tests for the stored sample.
 */

import { applyMove, type Move } from '../../src/engine/moves';
import type { GameState } from '../../src/engine/state';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { FOUNDATIONS, STOCK, TABLEAU, WASTE, foundationFor, foundationHeight, piles } from '../../src/games/klondike/rules';
import type { Suit } from '../../src/engine/card';
import type { Deal, Step } from './solver';

/** What the solver needs to know of a deal, taken from the real `deal()` (the solver has no shuffle of its own). */
export function dealOf(seed: number, o: KlondikeOptions): Deal {
  const s = klondike.deal(seed, o);
  return { columns: TABLEAU.map((t) => piles(s, t).slice()), stock: piles(s, STOCK).slice().reverse() };
}

/**
 * Plays the solver's steps under the rules `o` and returns the real moves, or null if any of them is
 * not legal there or the game is not won at the end. The rules may be looser than those the solution
 * was found for (more passes, one card instead of three): the draws are worked out anew.
 */
export function replaySteps(seed: number, o: KlondikeOptions, steps: readonly Step[]): Move[] | null {
  const s = klondike.deal(seed, o);
  const moves: Move[] = [];
  const play = (m: Move): boolean => {
    if (!klondike.isLegal(s, m, o)) return false;
    applyMove(klondike, s, m, o);
    moves.push(m);
    return true;
  };
  for (const x of steps) {
    if (x.t === 'stockUp' || x.t === 'stockDown') {
      for (let guard = 0; piles(s, WASTE).length !== x.at; guard++) {
        if (guard > 60 || !play(piles(s, STOCK).length ? { t: 'draw' } : { t: 'recycle' })) return null;
      }
    }
    const m = realMove(s, x);
    if (!m || !play(m)) return null;
  }
  return klondike.isWon(s) ? moves : null;
}

function realMove(s: GameState, x: Step): Move | null {
  const last = (p: string): number => piles(s, p).length - 1;
  const up = (from: string): Move | null => {
    const c = piles(s, from)[last(from)];
    const to = c === undefined ? null : foundationFor(s, c);
    return to ? { t: 'move', from, index: last(from), to } : null;
  };
  switch (x.t) {
    case 'column':
      return { t: 'move', from: TABLEAU[x.from] as string, index: last(TABLEAU[x.from] as string) + 1 - x.cards, to: TABLEAU[x.to] as string };
    case 'up':
      return up(TABLEAU[x.from] as string);
    case 'stockUp':
      return up(WASTE);
    case 'stockDown':
      return { t: 'move', from: WASTE, index: last(WASTE), to: TABLEAU[x.to] as string };
    case 'down': {
      const f = FOUNDATIONS.find((id) => piles(s, id).length > 0 && Math.floor((piles(s, id)[0] as number) / 13) === x.suit);
      return f && foundationHeight(s, x.suit as Suit) ? { t: 'move', from: f, index: last(f), to: TABLEAU[x.to] as string } : null;
    }
  }
}

/* ------------------------------------------------------------------ text form (test fixtures) */

const PILES = [WASTE, ...FOUNDATIONS, ...TABLEAU];
const LETTERS = 'wabcd1234567';

/** Moves as text: '.' = draw, '/' = recycle, else three characters: from, to, number of cards (base 36). */
export function encodeMoves(seed: number, o: KlondikeOptions, moves: readonly Move[]): string {
  const s = klondike.deal(seed, o);
  let out = '';
  for (const m of moves) {
    if (m.t === 'draw') out += '.';
    else if (m.t === 'recycle') out += '/';
    else if (m.t === 'move') out += `${LETTERS[PILES.indexOf(m.from)]}${LETTERS[PILES.indexOf(m.to)]}${(piles(s, m.from).length - m.index).toString(36)}`;
    else throw new Error(`no text form for ${m.t}`);
    applyMove(klondike, s, m, o);
  }
  return out;
}

/** Plays a text form through the real module; true if every move is legal and the game is won. */
export function textWins(seed: number, o: KlondikeOptions, text: string): boolean {
  const s = klondike.deal(seed, o);
  for (let i = 0; i < text.length; ) {
    let m: Move;
    if (text[i] === '.' || text[i] === '/') m = { t: text[i++] === '.' ? 'draw' : 'recycle' };
    else {
      const from = PILES[LETTERS.indexOf(text[i] as string)];
      const to = PILES[LETTERS.indexOf(text[i + 1] as string)];
      const cards = parseInt(text[i + 2] ?? '', 36);
      if (!from || !to || !(cards > 0)) return false;
      m = { t: 'move', from, index: piles(s, from).length - cards, to };
      i += 3;
    }
    if (!klondike.isLegal(s, m, o)) return false;
    klondike.apply(s, m, o);
  }
  return klondike.isWon(s);
}
