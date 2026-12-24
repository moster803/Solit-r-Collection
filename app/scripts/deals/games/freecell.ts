/** FreeCell for the level generator (../frame.ts): the app's own solver and a short-sighted player. */

import { LEVELS } from '../../../src/games/freecell/deals/levels-list';
import { freecell, normalizeOptions, type FreeCellOptions } from '../../../src/games/freecell';
import { Pos, solve } from '../../../src/games/freecell/solver';
import type { Move } from '../../../src/engine/moves';
import type { GameState } from '../../../src/engine/state';
import { hintMove, type BlindGame, type LevelGame } from '../frame';

/** Boards the solver looks at per deal; with 2 and 3 cells a few deals stay 'unknown'. */
const BUDGET = 200_000;

/* ------------------------------------------------------------------ short-sighted player */

/** Chance of any other move than the best-looking one (as in klondike-deals/playout.ts). */
const WANDER = 0.12;
/** He thinks of this many moves on a board, and of the one that seems best after each of them. */
const IDEAS = 3;
const DONE = 1000;

/** How good a board looks to him: cards home, order in the columns, free cells and empty columns. */
function look(p: Pos, random: () => number): number {
  if (p.home === 52) return DONE;
  let v = p.home + random();
  for (let i = 0; i < 8; i++) {
    const n = p.len[i] as number;
    v += n ? 0.3 * (p.runLen(i) - 1) : 3;
    let lowest = 13;
    for (let k = i * 52; k < i * 52 + n; k++) {
      const rank = (p.col[k] as number) % 13;
      // a card on top of a lower one has to go away first
      if (rank > lowest) v--;
      else lowest = rank;
    }
  }
  return v - 3 * (p.n - p.freeCount());
}

/**
 * All cards are open in FreeCell, so "blind" means short-sighted here: a person who thinks two moves
 * ahead and takes what looks best then. He never sees that the cells will be full three moves later,
 * errs now and then, and takes nothing back; a board he has already had he does not make again.
 * Safe cards go home by themselves, as in the app.
 */
export function blindFreeCell(seed: number, o: FreeCellOptions): (random: () => number) => BlindGame {
  const p = Pos.from(freecell.deal(seed, o), o);
  p.autoplay(null);
  const start = new Uint8Array(68);
  p.encode(start, 0);
  const buffers = [new Int32Array(256), new Int32Array(256)] as const;

  return (random) => {
    p.decode(start, 0);
    const seen = new Set([p.hashA()]);
    /** The new boards one move away, each with its look; `then` may think on from it. */
    const ideas = (depth: 0 | 1): { move: number; v: number }[] => {
      const out: { move: number; v: number }[] = [];
      const n = p.gen(buffers[depth]);
      for (let i = 0; i < n; i++) {
        const move = buffers[depth][i] as number;
        const mark = p.sp;
        p.make(move);
        p.autoplay(null);
        if (!seen.has(p.hashA())) out.push({ move, v: look(p, random) });
        p.undoTo(mark);
      }
      return out;
    };
    const play = (move: number): void => {
      p.make(move);
      p.autoplay(null);
    };
    while (p.home < 52) {
      const moves = ideas(0).sort((a, b) => b.v - a.v);
      if (!moves.length) break;
      let pick = moves[Math.floor(random() * moves.length)] as { move: number };
      if (random() >= WANDER) {
        let best = -Infinity;
        for (const m of moves.slice(0, IDEAS)) {
          const mark = p.sp;
          play(m.move);
          const v = p.home === 52 ? DONE : ideas(1).reduce((a, x) => Math.max(a, x.v), m.v);
          p.undoTo(mark);
          if (v > best) [best, pick] = [v, m];
        }
      }
      play(pick.move);
      p.sp = 0;
      seen.add(p.hashA());
    }
    return { won: p.home === 52, left: 52 - p.home };
  };
}

/** The move whose board looks best to him, one move ahead. */
export function bestLooking(s: GameState, o: FreeCellOptions): Move | null {
  const p = Pos.from(s, o);
  const moves = new Int32Array(256);
  const n = p.gen(moves);
  let best = -Infinity;
  let pick: Move | null = null;
  for (let i = 0; i < n; i++) {
    const move = p.toMove(moves[i] as number);
    p.make(moves[i] as number);
    const v = look(p, () => 0);
    p.undoTo(0);
    if (v > best) [best, pick] = [v, move];
  }
  return pick;
}

const plug: LevelGame<FreeCellOptions> = {
  version: 1,
  game: freecell,
  lists: LEVELS,
  variants: [
    { options: normalizeOptions({ cells: 4 }), deals: 5_500, games: 200 },
    { options: normalizeOptions({ cells: 3 }), deals: 5_500, games: 200 },
    { options: normalizeOptions({ cells: 2 }), deals: 8_000, games: 200 },
  ],
  solve(seed, o) {
    const r = solve(freecell.deal(seed, o), o, { maxNodes: BUDGET });
    return r.status === 'solved' ? { status: 'solved', moves: r.moves } : { status: r.status };
  },
  blind: blindFreeCell,
  left: (s) => 52 - Object.entries(s.piles).reduce((a, [id, p]) => a + (id.startsWith('f') ? p.length : 0), 0),
  /**
   * The app's hints come from the solver and win every deal of every level, which says nothing about a
   * deal. So this player makes every third move without asking, the one whose board looks best to him:
   * how much does the deal forgive?
   */
  hint: (ses) => (ses.state.moves % 3 === 2 ? bestLooking(ses.state, ses.opts) : null) ?? hintMove(ses),
};
export default plug;
