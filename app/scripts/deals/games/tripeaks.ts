/** TriPeaks for the level generator (../frame.ts): an exact solver and a blind player. */

import { rankOf } from '../../../src/engine/card';
import type { Move } from '../../../src/engine/moves';
import { LEVELS } from '../../../src/games/tripeaks/deals/levels-list';
import { normalizeOptions, tripeaks, type TriPeaksOptions } from '../../../src/games/tripeaks';
import { COVERED_BY, COVERS, N_POS, POSITIONS, STOCK, WASTE, adjacent, piles, tableauCount } from '../../../src/games/tripeaks/rules';
import type { BlindGame, LevelGame, Line } from '../frame';

/** Ranks of a deal: the 28 places, the first waste card, the stock in drawing order. */
function read(seed: number, o: TriPeaksOptions): { at: number[]; waste: number; stock: number[] } {
  const s = tripeaks.deal(seed, o);
  const ranks = (id: string): number[] => piles(s, id).map(rankOf);
  return { at: POSITIONS.map((p) => ranks(p)[0] as number), waste: ranks(WASTE)[0] as number, stock: ranks(STOCK).reverse() };
}

const freeIn = (gone: number, i: number): boolean => (COVERED_BY[i] as readonly number[]).every((j) => (gone >> j) & 1);

/* ------------------------------------------------------------------ solver */

/** The 22,932 shapes the peaks can have, numbered; NEXT[shape · 28 + place] = the shape without that card (0 = not free). */
const SHAPES: number[] = [0];
const NEXT: number[] = [];
{
  const ids = new Map([[0, 0]]);
  for (let id = 0; id < SHAPES.length; id++) {
    const gone = SHAPES[id] as number;
    for (let i = 0; i < N_POS; i++) {
      if ((gone >> i) & 1 || !freeIn(gone, i)) {
        NEXT.push(0);
        continue;
      }
      const next = gone | (1 << i);
      if (!ids.has(next)) {
        ids.set(next, SHAPES.length);
        SHAPES.push(next);
      }
      NEXT.push(ids.get(next) as number);
    }
  }
}
const CLEARED = SHAPES.indexOf(2 ** N_POS - 1);
/** One bit per board (shape, stock cards drawn, waste rank): small enough to look at every board. */
const seen = new Uint32Array(Math.ceil((SHAPES.length * 24 * 13) / 32));

/** Depth-first over all boards, each once: always an answer, never 'unknown'. */
export function solveTriPeaks(seed: number, o: TriPeaksOptions): Line {
  const { at, waste, stock } = read(seed, o);
  seen.fill(0);
  const path: number[] = []; // place 0 … 27, or -1 = draw
  const search = (shape: number, drawn: number, rank: number): boolean => {
    if (shape === CLEARED) return true;
    const key = (shape * 24 + drawn) * 13 + rank - 1;
    const bit = 1 << (key & 31);
    if ((seen[key >>> 5] as number) & bit) return false;
    seen[key >>> 5] = (seen[key >>> 5] as number) | bit;
    for (let i = 0; i < N_POS; i++) {
      const next = NEXT[shape * N_POS + i] as number;
      if (!next || !adjacent(at[i] as number, rank, o.wrap)) continue;
      path.push(i);
      if (search(next, drawn, at[i] as number)) return true;
      path.pop();
    }
    if (drawn === stock.length) return false;
    path.push(-1);
    if (search(shape, drawn + 1, stock[drawn] as number)) return true;
    path.pop();
    return false;
  };
  if (!search(0, 0, waste)) return { status: 'unsolvable' };
  return { status: 'solved', moves: path.map((i): Move => (i < 0 ? { t: 'draw' } : { t: 'move', from: POSITIONS[i] as string, index: 0, to: WASTE })) };
}

/* ------------------------------------------------------------------ blind player */

/** Chance of another possible card than the best-looking one, and of overlooking the only one (as in klondike-deals/playout.ts). */
const WANDER = 0.12;

/**
 * A person who looks one card ahead: takes a free card, best one after which another open card fits
 * again or that turns cards over; never knows a covered card or the stock and never takes anything back.
 */
export function blindTriPeaks(seed: number, o: TriPeaksOptions): (random: () => number) => BlindGame {
  const { at, waste, stock } = read(seed, o);
  return (random) => {
    let gone = 0;
    let left = N_POS;
    let rank = waste;
    let drawn = 0;
    const free: number[] = [];
    for (let i = 0; i < N_POS; i++) if (freeIn(0, i)) free.push(i);
    for (;;) {
      if (!left) return { won: true, left: 0 };
      const can = free.filter((i) => adjacent(at[i] as number, rank, o.wrap));
      let pick = -1;
      let best = -1;
      for (const i of can) {
        const r = at[i] as number;
        let go = 0; // open cards that fit on this one afterwards
        for (const j of free) if (j !== i && adjacent(at[j] as number, r, o.wrap)) go++;
        let turns = 0;
        for (const j of COVERS[i] as readonly number[]) if (freeIn(gone | (1 << i), j)) turns++;
        const v = (go ? 30 : 0) + go * 4 + turns * 25 + random();
        if (v > best) {
          best = v;
          pick = i;
        }
      }
      if (can.length && random() < WANDER) pick = can.length > 1 ? (can[Math.floor(random() * can.length)] as number) : -1;
      if (pick < 0) {
        if (drawn === stock.length) {
          // nothing left to draw: now a card that fits is not overlooked
          if (!can.length) return { won: false, left };
          continue;
        }
        rank = stock[drawn++] as number;
        continue;
      }
      rank = at[pick] as number;
      gone |= 1 << pick;
      left--;
      free.splice(free.indexOf(pick), 1);
      for (const j of COVERS[pick] as readonly number[]) if (freeIn(gone, j)) free.push(j);
    }
  };
}

const plug: LevelGame<TriPeaksOptions> = {
  version: 1,
  game: tripeaks,
  lists: LEVELS,
  variants: [
    { options: normalizeOptions({ wrap: true }), deals: 5_200 },
    { options: normalizeOptions({ wrap: false }), deals: 9_000 },
  ],
  solve: solveTriPeaks,
  blind: blindTriPeaks,
  left: (s) => tableauCount(s),
};
export default plug;
