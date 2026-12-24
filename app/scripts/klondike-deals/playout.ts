/**
 * How hard is a deal for a person? The solver's effort says little about that (it sees every card),
 * so the daily deals and the levels are measured with a simple BLIND player instead: it decides only
 * by the open cards and the top of the waste, plays the obvious move first (turn a card over, make
 * room for a waiting King, up to the foundation …), sometimes another one, never takes anything back
 * and gives up when a whole pass through the stock brought no move. The share of its games that it
 * wins is the measure: 0 = nobody finds this by simply playing on, 0.3 = goes well more often than
 * most deals.
 */

import type { KlondikeOptions } from '../../src/games/klondike/rules';
import type { Deal } from './solver';

type Rules = Pick<KlondikeOptions, 'draw' | 'passes'>;

const suit = (c: number): number => (c / 13) | 0;
const rank = (c: number): number => c % 13;
const red = (c: number): boolean => c >= 13 && c < 39;
const fits = (c: number, on: number): boolean => rank(on) === rank(c) + 1 && red(on) !== red(c);
const KING = 12;

/** Chance of playing another possible move than the best-looking one. */
const WANDER = 0.12;

/** What can be played, as numbers (the generators play millions of these games): value and 1000 · to + 100 · from + index. */
const values = new Int32Array(64);
const codes = new Int32Array(64);
/** Places besides the columns 0 … 6: the foundations (to) and the waste (from). */
const UP = 7;
const WASTE = 7;

/** Plays one game; the cards that did not get to the foundations (0 = won). */
export function playBlind(deal: Deal, { draw, passes }: Rules, random: () => number): number {
  const cols = deal.columns.map((c) => c.slice());
  const down = cols.map((c) => c.length - 1);
  const up = [0, 0, 0, 0];
  let home = 0;
  const talon = deal.stock.slice(); // waste = talon[0 … at-1], next card talon[at]
  let at = 0;
  let recycles = passes === 'unlimited' ? Infinity : passes - 1;
  let idle = 0; // draws since the last move
  let n = 0;
  const isUp = (c: number): boolean => up[suit(c)] === rank(c);
  const add = (v: number, from: number, index: number, to: number): void => {
    values[n] = v;
    codes[n++] = 1000 * to + 100 * from + index;
  };
  for (let guard = 0; guard < 1000 && home < 52; guard++) {
    n = 0;
    const wasteTop = at ? (talon[at - 1] as number) : -1;
    const empty = cols.findIndex((c) => !c.length);
    let kingWaits = wasteTop >= 0 && rank(wasteTop) === KING;
    for (let t = 0; t < 7; t++) if ((down[t] as number) > 0 && rank((cols[t] as number[])[down[t] as number] as number) === KING) kingWaits = true;
    for (let t = 0; t < 7; t++) {
      const p = cols[t] as number[];
      if (!p.length) continue;
      const d = down[t] as number;
      const last = p.length - 1;
      const c = p[last] as number;
      if (isUp(c)) add(d > 0 && d === last ? 90 + d : rank(c) < 2 ? 100 : 40, t, last, UP);
      if (rank(p[d] as number) === KING && d > 0 && empty >= 0) add(85 + d, t, d, empty);
      for (let to = 0; to < 7; to++) {
        const q = cols[to] as number[];
        if (to === t || !q.length) continue;
        const top = q[q.length - 1] as number;
        let j = d;
        while (j <= last && !fits(p[j] as number, top)) j++;
        if (j > last) continue;
        if (j === d) {
          if (d > 0) add(80 + d, t, j, to);
          else if (kingWaits) add(60, t, j, to);
        } else if (isUp(p[j - 1] as number)) add(45, t, j, to);
      }
    }
    if (wasteTop >= 0) {
      if (isUp(wasteTop)) add(70, WASTE, at - 1, UP);
      for (let to = 0; to < 7; to++) {
        const q = cols[to] as number[];
        if (q.length ? fits(wasteTop, q[q.length - 1] as number) : to === empty && rank(wasteTop) === KING) add(50, WASTE, at - 1, to);
      }
    }
    const canDraw = talon.length > 0 && (at < talon.length || recycles > 0);
    // the only move is overlooked now and then, but not when there is nothing left to draw
    if (n && !(random() < WANDER && n === 1 && canDraw)) {
      let pick = 0;
      if (random() < WANDER) pick = Math.floor(random() * n);
      else for (let i = 0; i < n; i++) if ((values[i] as number) > (values[pick] as number) || (values[i] === values[pick] && random() < 0.5)) pick = i;
      const code = codes[pick] as number;
      const from = Math.floor(code / 100) % 10;
      const cards = from === WASTE ? talon.splice(code % 100, 1) : (cols[from] as number[]).splice(code % 100);
      if (from === WASTE) at--;
      else {
        // what lies open now is turned over
        const rest = (cols[from] as number[]).length;
        if (rest && down[from] === rest) down[from] = rest - 1;
      }
      if (code >= 1000 * UP) {
        (up[suit(cards[0] as number)] as number)++;
        home++;
      } else (cols[Math.floor(code / 1000)] as number[]).push(...cards);
      idle = 0;
      continue;
    }
    if (!canDraw || idle > 2 * Math.ceil(talon.length / draw) + 2) break;
    if (at >= talon.length) {
      at = 0;
      recycles--;
    } else at = Math.min(at + draw, talon.length);
    idle++;
  }
  return 52 - home;
}

/** Share of `games` blind games that are won. */
export function blindWinRate(deal: Deal, o: Rules, games: number, random: () => number): number {
  let won = 0;
  for (let i = 0; i < games; i++) if (!playBlind(deal, o, random)) won++;
  return won / games;
}
