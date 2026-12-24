/**
 * Golf for the level generator (../frame.ts): an exact solver and a blind player.
 *
 * What a level means here: a normal player almost never clears the board, so the deals are ranked by
 * the result the game itself shows, the cards left (a cleared board counts the stock cards left as
 * minus). "Schwer" = many cards stay, "Leicht" = few or none. Every listed deal can be cleared all the same.
 */

import { rankOf } from '../../../src/engine/card';
import type { Move } from '../../../src/engine/moves';
import { LEVELS } from '../../../src/games/golf/deals/levels-list';
import { golf, normalizeOptions, type GolfOptions } from '../../../src/games/golf';
import { STOCK, TABLEAU, WASTE, fits, piles, score } from '../../../src/games/golf/rules';
import type { BlindGame, LevelGame, Line } from '../frame';

/** Ranks of a deal: the columns (last = free), the first waste card, the stock in drawing order. */
function read(seed: number, o: GolfOptions): { cols: number[][]; waste: number; stock: number[] } {
  const s = golf.deal(seed, o);
  const ranks = (id: string): number[] => piles(s, id).map(rankOf);
  return { cols: TABLEAU.map(ranks), waste: ranks(WASTE)[0] as number, stock: ranks(STOCK).reverse() };
}

/* ------------------------------------------------------------------ solver */

const HEIGHTS = 6 ** 7;
const POW = [1, 6, 36, 216, 1296, 7776, 46656];
/** One bit per board (column heights, stock cards drawn, waste rank): small enough to look at every board. */
const seen = new Uint32Array(Math.ceil((HEIGHTS * 17 * 13) / 32));

/** Depth-first over all boards, each once: always an answer, never 'unknown'. */
export function solveGolf(seed: number, o: GolfOptions): Line {
  const { cols, waste, stock } = read(seed, o);
  seen.fill(0);
  const h = cols.map((c) => c.length);
  const path: number[] = []; // column 0 … 6, or -1 = draw
  const search = (heights: number, drawn: number, rank: number): boolean => {
    if (!heights) return true;
    const key = (heights * 17 + drawn) * 13 + rank - 1;
    const bit = 1 << (key & 31);
    if ((seen[key >>> 5] as number) & bit) return false;
    seen[key >>> 5] = (seen[key >>> 5] as number) | bit;
    for (let c = 0; c < 7; c++) {
      const n = h[c] as number;
      const r = n ? ((cols[c] as number[])[n - 1] as number) : 0;
      if (!n || !fits(r, rank, o.kings)) continue;
      h[c] = n - 1;
      path.push(c);
      if (search(heights - (POW[c] as number), drawn, r)) return true;
      path.pop();
      h[c] = n;
    }
    if (drawn === stock.length) return false;
    path.push(-1);
    if (search(heights, drawn + 1, stock[drawn] as number)) return true;
    path.pop();
    return false;
  };
  if (!search(HEIGHTS - 1, 0, waste)) return { status: 'unsolvable' };
  const left = cols.map((c) => c.length);
  return {
    status: 'solved',
    moves: path.map((c): Move => (c < 0 ? { t: 'draw' } : { t: 'move', from: TABLEAU[c] as string, index: --(left as number[])[c]!, to: WASTE })),
  };
}

/* ------------------------------------------------------------------ blind player */

/** Chance of another possible card than the best-looking one, and of overlooking the only one (as in klondike-deals/playout.ts). */
const WANDER = 0.12;

/**
 * A person who looks one card ahead: takes a free card, best one after which another card fits again,
 * rather from a high column; never looks at the stock (hidden) and never takes anything back.
 */
export function blindGolf(seed: number, o: GolfOptions): (random: () => number) => BlindGame {
  const { cols, waste, stock } = read(seed, o);
  return (random) => {
    const h = cols.map((c) => c.length);
    const top = (c: number): number => ((cols[c] as number[])[(h[c] as number) - 1] as number | undefined) ?? 0;
    let left = 35;
    let rank = waste;
    let drawn = 0;
    for (;;) {
      if (!left) return { won: true, left: drawn - stock.length };
      let pick = -1;
      let best = -1;
      let n = 0;
      for (let c = 0; c < 7; c++) {
        const r = top(c);
        if (!r || !fits(r, rank, o.kings)) continue;
        n++;
        h[c] = (h[c] as number) - 1;
        let go = 0; // cards that fit on this one afterwards
        for (let d = 0; d < 7; d++) if (top(d) && fits(top(d), r, o.kings)) go++;
        h[c] = (h[c] as number) + 1;
        const v = (go ? 100 : 0) + go * 5 + (h[c] as number) * 6 + random();
        if (v > best) {
          best = v;
          pick = c;
        }
      }
      const wander = n > 0 && random() < WANDER;
      if (wander && n > 1) {
        let k = Math.floor(random() * n);
        for (pick = 0; ; pick++) if (top(pick) && fits(top(pick), rank, o.kings) && k-- === 0) break;
      } else if (wander) pick = -1;
      if (pick < 0) {
        if (drawn === stock.length) {
          // nothing left to draw: now a card that fits is not overlooked
          if (!n) return { won: false, left };
          continue;
        }
        rank = stock[drawn++] as number;
        continue;
      }
      rank = top(pick);
      h[pick] = (h[pick] as number) - 1;
      left--;
    }
  };
}

const variant = (kings: GolfOptions['kings'], deals: number): LevelGame<GolfOptions>['variants'][number] => ({ options: normalizeOptions({ kings }), deals });

const plug: LevelGame<GolfOptions> = {
  version: 1,
  game: golf,
  lists: LEVELS,
  variants: [variant('wrap', 5_500), variant('queen', 11_000), variant('stop', 19_000)],
  solve: solveGolf,
  blind: blindGolf,
  ease: (b) => -b.left,
  left: (s) => score(s),
};
export default plug;
