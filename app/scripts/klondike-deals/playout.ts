/**
 * How hard is a deal for a person? The solver's effort says little about that (it sees every card),
 * so the daily deals are measured with a simple BLIND player instead: it decides only by the open
 * cards and the top of the waste, plays the obvious move first (turn a card over, make room for a
 * waiting King, up to the foundation …), sometimes another one, never takes anything back and gives
 * up when a whole pass through the stock brought no move. The share of its games that it wins is the
 * measure: 0 = nobody finds this by simply playing on, 0.3 = goes well more often than most deals.
 */

import type { Deal } from './solver';

const suit = (c: number): number => Math.floor(c / 13);
const rank = (c: number): number => c % 13;
const red = (c: number): boolean => suit(c) === 1 || suit(c) === 2;
const fits = (c: number, on: number): boolean => rank(on) === rank(c) + 1 && red(on) !== red(c);
const KING = 12;

/** Chance of playing another possible move than the best-looking one. */
const WANDER = 0.12;

type Play = { v: number; run: () => void };

/** Plays one game with unlimited passes; true if it was won. */
export function playBlind(deal: Deal, draw: 1 | 3, random: () => number): boolean {
  const cols = deal.columns.map((c) => c.slice());
  const down = cols.map((c) => c.length - 1);
  const up = [0, 0, 0, 0];
  const talon = deal.stock.slice(); // waste = talon[0 … at-1], next card talon[at]
  let at = 0;
  let idle = 0; // draws since the last move
  const isUp = (c: number): boolean => up[suit(c)] === rank(c);
  const turn = (t: number): void => {
    const n = (cols[t] as number[]).length;
    if (n && down[t] === n) down[t] = n - 1;
  };
  for (let guard = 0; guard < 1000; guard++) {
    if ((up[0] as number) + (up[1] as number) + (up[2] as number) + (up[3] as number) === 52) return true;
    const plays: Play[] = [];
    const wasteTop = at ? (talon[at - 1] as number) : -1;
    const empty = cols.findIndex((c) => !c.length);
    const kingWaits = (wasteTop >= 0 && rank(wasteTop) === KING) || cols.some((c, t) => (down[t] as number) > 0 && rank(c[down[t] as number] as number) === KING);
    cols.forEach((p, t) => {
      if (!p.length) return;
      const d = down[t] as number;
      const c = p[p.length - 1] as number;
      if (isUp(c)) {
        const turns = d > 0 && d === p.length - 1;
        plays.push({
          v: turns ? 90 + d : rank(c) < 2 ? 100 : 40,
          run: () => {
            p.pop();
            (up[suit(c)] as number)++;
            turn(t);
          },
        });
      }
      const base = p[d] as number;
      const run = (j: number, to: number) => (): void => {
        (cols[to] as number[]).push(...p.splice(j));
        turn(t);
      };
      if (rank(base) === KING && d > 0 && empty >= 0) plays.push({ v: 85 + d, run: run(d, empty) });
      cols.forEach((q, to) => {
        const top = q[q.length - 1];
        if (to === t || top === undefined) return;
        const j = p.findIndex((x, i) => i >= d && fits(x, top));
        if (j < 0) return;
        if (j === d) {
          if (d > 0) plays.push({ v: 80 + d, run: run(j, to) });
          else if (kingWaits) plays.push({ v: 60, run: run(j, to) });
        } else if (isUp(p[j - 1] as number)) plays.push({ v: 45, run: run(j, to) });
      });
    });
    if (wasteTop >= 0) {
      const take = (): void => {
        talon.splice(at - 1, 1);
        at--;
      };
      if (isUp(wasteTop))
        plays.push({
          v: 70,
          run: () => {
            take();
            (up[suit(wasteTop)] as number)++;
          },
        });
      cols.forEach((q, to) => {
        const top = q[q.length - 1];
        if (top === undefined ? to !== empty || rank(wasteTop) !== KING : !fits(wasteTop, top)) return;
        plays.push({
          v: 50,
          run: () => {
            take();
            q.push(wasteTop);
          },
        });
      });
    }
    if (plays.length && !(random() < WANDER && plays.length === 1)) {
      let pick = plays[0] as Play;
      if (random() < WANDER) pick = plays[Math.floor(random() * plays.length)] as Play;
      else for (const p of plays) if (p.v > pick.v || (p.v === pick.v && random() < 0.5)) pick = p;
      pick.run();
      idle = 0;
      continue;
    }
    if (!talon.length || idle > 2 * Math.ceil(talon.length / draw) + 2) return false;
    at = at >= talon.length ? 0 : Math.min(at + draw, talon.length);
    idle++;
  }
  return false;
}

/** Share of `games` blind games that are won. */
export function blindWinRate(deal: Deal, draw: 1 | 3, games: number, random: () => number): number {
  let won = 0;
  for (let i = 0; i < games; i++) if (playBlind(deal, draw, random)) won++;
  return won / games;
}
