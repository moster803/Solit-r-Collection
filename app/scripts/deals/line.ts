/**
 * The proof behind every listed deal, for any game: a winning line is played move by move through the
 * app's real module (`deal`, `isLegal`, `apply` via `applyMove`, forced follow-ups, `isWon`) under the
 * exact rules it is claimed for. Used by the generator for every deal and by the unit tests for the
 * stored sample (tests/fixtures/levels-<game>.json).
 */

import { drainFollowUps } from '../../src/engine/autoplay';
import { applyMove, type Move } from '../../src/engine/moves';
import type { GameState } from '../../src/engine/state';
import type { GameModule } from '../../src/games/types';

/** Plays one move the way the app does, or changes nothing and says false when it is not legal. */
function play<O extends object>(game: GameModule<O>, s: GameState, m: Move, o: O): boolean {
  if (game.isWon(s) || !game.isLegal(s, m, o)) return false;
  applyMove(game, s, m, o);
  drainFollowUps(game, s, o);
  return true;
}

/** Does this line win the deal under the rules `o`? */
export function wins<O extends object>(game: GameModule<O>, seed: number, o: O, moves: readonly Move[]): boolean {
  const s = game.deal(seed, o);
  return moves.every((m) => play(game, s, m, o)) && game.isWon(s);
}

/* ------------------------------------------------------------------ text form (test fixtures) */

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Moves as text: '.' = draw, '/' = recycle, ',' = dealRow, else three characters: from, to (place in `pileIds`), number of cards. */
export function encodeLine<O extends object>(game: GameModule<O>, seed: number, o: O, moves: readonly Move[]): string {
  const s = game.deal(seed, o);
  const ids = game.pileIds(o);
  let out = '';
  for (const m of moves) {
    if (m.t === 'move') out += [ids.indexOf(m.from), ids.indexOf(m.to), (s.piles[m.from] as number[]).length - m.index].map((n) => DIGITS[n]).join('');
    else if (m.t === 'draw' || m.t === 'recycle' || m.t === 'dealRow') out += { draw: '.', recycle: '/', dealRow: ',' }[m.t];
    else throw new Error(`no text form for ${JSON.stringify(m)}`);
    if (!play(game, s, m, o)) throw new Error(`deal ${seed}: illegal move ${JSON.stringify(m)}`);
  }
  return out;
}

/** Plays a text form through the real module; true if every move is legal and the game is won. */
export function textWins<O extends object>(game: GameModule<O>, seed: number, o: O, text: string): boolean {
  const s = game.deal(seed, o);
  const ids = game.pileIds(o);
  for (let i = 0; i < text.length; ) {
    let m: Move;
    const c = text[i] as string;
    if (c === '.' || c === '/' || c === ',') {
      m = { t: c === '.' ? 'draw' : c === '/' ? 'recycle' : 'dealRow' };
      i++;
    } else {
      const [from, to, cards] = [0, 1, 2].map((k) => DIGITS.indexOf(text[i + k] ?? ' ')) as [number, number, number];
      if (cards < 1 || !ids[from] || !ids[to]) return false;
      m = { t: 'move', from: ids[from], index: (s.piles[ids[from]] as number[]).length - cards, to: ids[to] };
      i += 3;
    }
    if (!play(game, s, m, o)) return false;
  }
  return game.isWon(s);
}
