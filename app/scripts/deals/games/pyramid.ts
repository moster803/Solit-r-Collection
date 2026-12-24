/** Pyramide for the level generator (../frame.ts): a solver and a blind player. */

import { rankOf } from '../../../src/engine/card';
import { applyMove, type Move } from '../../../src/engine/moves';
import type { PileId } from '../../../src/engine/state';
import { LEVELS } from '../../../src/games/pyramid/deals/levels-list';
import { normalizeOptions, pyramid, type PyramidOptions } from '../../../src/games/pyramid';
import { COVERED_BY, N_POS, OPEN, OUT, POSITIONS, STOCK, WASTE, freeCard, piles, pyramidCount, top, topIndex } from '../../../src/games/pyramid/rules';
import type { BlindGame, LevelGame, Line } from '../frame';

const KING = 13;

/** Ranks of a deal: the 28 places and the talon in drawing order (its first card is open at the start). */
function read(seed: number, o: PyramidOptions): { at: number[]; talon: number[] } {
  const s = pyramid.deal(seed, o);
  const ranks = (id: string): number[] => piles(s, id).map(rankOf);
  return { at: POSITIONS.map((p) => ranks(p)[0] as number), talon: [...ranks(OPEN), ...ranks(STOCK).reverse()] };
}

const freeIn = (gone: number, p: number): boolean => (COVERED_BY[p] as readonly number[]).every((j) => (gone >> j) & 1);

/* ------------------------------------------------------------------ solver */

/** Boards looked at per deal; with one or three passes a few deals stay 'unknown'. */
const BUDGET = 600_000;

/** Places above place p (all cards that p's removal waits for or that wait for p): such two never leave together. */
const BELOW: number[] = [];
for (let p = N_POS - 1; p >= 0; p--) BELOW[p] = (COVERED_BY[p] as readonly number[]).reduce((m, j) => m | (1 << j) | (BELOW[j] as number), 0);

/** One removal of the plan: a pyramid pair, a place with a talon card, or two neighbouring talon cards. */
interface Pair {
  a: number;
  /** Place 0 … 27, or 32 + index of a talon card. */
  b: number;
}
const TALON = 32;

/**
 * Depth-first over what is left of the pyramid and of the talon. Draws are no steps of their own: a
 * card of the talon is taken at the earliest moment it can be had, because every later one can still be
 * reached from there. So a board (pyramid, talon) that was already looked at no later than now is done.
 * Kings leave as soon as they are free (they never help anybody by staying).
 */
export function solvePyramid(seed: number, o: PyramidOptions, budget = BUDGET): Line {
  const { at, talon: all } = read(seed, o);
  const talon = all.filter((r) => r !== KING);
  const n = talon.length;
  const passes = o.passes;
  const full = 2 ** N_POS - 1;
  const best = new Map<number, number>(); // (pyramid, talon) → earliest time
  const ids = new Map<number, number>(); // pyramid shapes, numbered
  const path: Pair[] = [];
  let boards = 0;

  const freeKings = (gone: number): number => {
    for (let again = true; again; ) {
      again = false;
      for (let p = 0; p < N_POS; p++) {
        if (at[p] !== KING || (gone >> p) & 1 || !freeIn(gone, p)) continue;
        gone |= 1 << p;
        again = true;
      }
    }
    return gone;
  };
  /** Every card left in the pyramid still has a partner, and there are enough of them. */
  const hopeless = (gone: number, used: number): boolean => {
    const inPyramid = new Uint8Array(14);
    const inTalon = new Uint8Array(14);
    for (let p = 0; p < N_POS; p++) if (!((gone >> p) & 1)) inPyramid[at[p] as number]!++;
    for (let j = 0; j < n; j++) if (!((used >> j) & 1)) inTalon[talon[j] as number]!++;
    for (let r = 1; r < KING; r++) if ((inPyramid[r] as number) > (inPyramid[KING - r] as number) + (inTalon[KING - r] as number)) return true;
    for (let p = 0; p < N_POS; p++) {
      const r = at[p] as number;
      if ((gone >> p) & 1 || r === KING || inTalon[KING - r]) continue;
      let partner = false;
      for (let q = 0; q < N_POS && !partner; q++) partner = !((gone >> q) & 1) && at[q] === KING - r && !(((BELOW[p] as number) >> q) & 1) && !(((BELOW[q] as number) >> p) & 1);
      if (!partner) return true;
    }
    return false;
  };

  /** 1 = cleared, 0 = no way, -1 = budget used up. Time = pass · 32 + index of the open card. */
  const search = (gone: number, used: number, time: number): 1 | 0 | -1 => {
    if (gone === full) return 1;
    let id = ids.get(gone);
    if (id === undefined) ids.set(gone, (id = ids.size));
    const key = id * 2 ** 24 + used;
    if ((best.get(key) ?? Infinity) <= time) return 0;
    if (++boards > budget) return -1;
    best.set(key, time);
    if (hopeless(gone, used)) return 0;

    const pass = time >> 5;
    const open = time & 31;
    let below = open - 1; // top of the waste
    while (below >= 0 && (used >> below) & 1) below--;
    /** When talon card j can be taken, or -1. Without a limit of passes always at once. */
    const when = (j: number): number => {
      if (!passes || j === open || j === below) return time;
      if (j > open) return (pass << 5) + j;
      return pass + 1 < passes ? ((pass + 1) << 5) + j : -1;
    };
    const steps: { pair: Pair; gone: number; used: number; time: number; order: number }[] = [];
    const free: number[] = [];
    for (let p = 0; p < N_POS; p++) if (!((gone >> p) & 1) && freeIn(gone, p)) free.push(p);
    free.forEach((p, i) => {
      const need = KING - (at[p] as number);
      for (const q of free.slice(i + 1)) if (at[q] === need) steps.push({ pair: { a: p, b: q }, gone: gone | (1 << p) | (1 << q), used, time, order: 0 });
      for (let j = 0; j < n; j++) {
        if ((used >> j) & 1 || talon[j] !== need) continue;
        const t = when(j);
        if (t >= 0) steps.push({ pair: { a: p, b: TALON + j }, gone: gone | (1 << p), used: used | (1 << j), time: passes ? t : 0, order: 1 + t - time });
        if (!passes) break; // equal cards, all within reach
      }
    });
    // two talon cards only clear the way to a card below them: no use when every card comes round again
    if (passes)
      for (let j = 1, i = 0; j < n; j++) {
        if ((used >> j) & 1) continue;
        while (i < j && (used >> i) & 1) i++;
        let k = j - 1;
        while (k >= 0 && (used >> k) & 1) k--;
        if (k < 0 || (talon[k] as number) + (talon[j] as number) !== KING) continue;
        const t = j >= open ? (pass << 5) + j : pass + 1 < passes ? ((pass + 1) << 5) + j : -1;
        if (t >= 0) steps.push({ pair: { a: TALON + k, b: TALON + j }, gone, used: used | (1 << j) | (1 << k), time: t, order: 40 + t - time });
      }
    steps.sort((x, y) => x.order - y.order);
    let out: 0 | -1 = 0;
    for (const s of steps) {
      path.push(s.pair);
      const r = search(freeKings(s.gone), s.used, s.time);
      if (r === 1) return 1;
      path.pop();
      if (r === -1) {
        out = -1;
        break;
      }
    }
    return out;
  };
  const r = search(freeKings(0), 0, 0);
  if (r !== 1) return { status: r ? 'unknown' : 'unsolvable' };
  return { status: 'solved', moves: realMoves(seed, o, path) };
}

/** The plan as real moves: draws until the wanted talon cards lie open, every free King at once. */
function realMoves(seed: number, o: PyramidOptions, plan: readonly Pair[]): Move[] {
  const s = pyramid.deal(seed, o);
  const ids = [...piles(s, OPEN), ...piles(s, STOCK).slice().reverse()].filter((c) => rankOf(c) !== KING);
  const moves: Move[] = [];
  const play = (m: Move): void => {
    applyMove(pyramid, s, m, o);
    moves.push(m);
  };
  const kings = (): void => {
    for (let again = true; again; ) {
      again = false;
      for (const id of [...POSITIONS, OPEN]) {
        const c = freeCard(s, id);
        if (c === undefined || rankOf(c) !== KING) continue;
        play({ t: 'move', from: id, index: topIndex(s, id), to: OUT });
        again = true;
      }
    }
  };
  /** The pile where the card lies free now, or null. */
  const pileOf = (x: number): PileId | null => (x < TALON ? (POSITIONS[x] as PileId) : ([OPEN, WASTE].find((id) => top(s, id) === ids[x - TALON]) ?? null));
  kings();
  for (const { a, b } of plan) {
    for (let guard = 0; pyramid.isWon(s) === false && (!pileOf(a) || !pileOf(b)); guard++) {
      if (guard > 200) return [];
      play({ t: piles(s, STOCK).length ? 'draw' : 'recycle' });
      kings();
    }
    const from = pileOf(a) as PileId;
    play({ t: 'move', from, index: topIndex(s, from), to: pileOf(b) as PileId });
    if (!pyramid.isWon(s)) kings();
  }
  return moves;
}

/* ------------------------------------------------------------------ blind player */

/** Chance of another possible pair than the best-looking one, and of overlooking the only one (as in klondike-deals/playout.ts). */
const WANDER = 0.12;

/**
 * A person who takes what goes: Kings first, then the pair that takes the most out of the pyramid and
 * frees the most cards; two talon cards together rarely. Remembers no card of the talon, plans nothing
 * and never takes anything back.
 */
export function blindPyramid(seed: number, o: PyramidOptions): (random: () => number) => BlindGame {
  const { at, talon } = read(seed, o);
  const full = 2 ** N_POS - 1;
  return (random) => {
    let gone = 0;
    let left = N_POS;
    const stock = talon.slice().reverse();
    let waste: number[] = [];
    let open = stock.pop() as number;
    let pass = 1;
    let idle = 0; // cards drawn since the last pair
    for (;;) {
      if (gone === full) return { won: true, left: 0 };
      const free: number[] = [];
      for (let p = 0; p < N_POS; p++) if (!((gone >> p) & 1) && freeIn(gone, p)) free.push(p);
      const w = waste[waste.length - 1] ?? 0;
      const plays: { v: number; places: number[]; open?: true; waste?: true }[] = [];
      const frees = (places: number[]): number => {
        const after = places.reduce((m, p) => m | (1 << p), gone);
        let c = 0;
        for (let p = 0; p < N_POS; p++) if (!((after >> p) & 1) && freeIn(after, p) && !freeIn(gone, p)) c++;
        return c;
      };
      const add = (places: number[], x?: { open?: true; waste?: true }): void => {
        plays.push({ v: 10 * places.length + 6 * frees(places) + random(), places, ...x });
      };
      free.forEach((p, i) => {
        const r = at[p] as number;
        if (r === KING) add([p]);
        for (const q of free.slice(i + 1)) if (r + (at[q] as number) === KING) add([p, q]);
        if (r + open === KING && open) add([p], { open: true });
        if (r + w === KING && w) add([p], { waste: true });
      });
      if (open === KING) add([], { open: true });
      if (w === KING) add([], { waste: true });
      if (open && w && open + w === KING) add([], { open: true, waste: true });
      let pick = plays.reduce<(typeof plays)[number] | null>((a, x) => (!a || x.v > a.v ? x : a), null);
      if (pick && random() < WANDER) pick = plays.length > 1 ? (plays[Math.floor(random() * plays.length)] as (typeof plays)[number]) : null;
      if (pick) {
        for (const p of pick.places) gone |= 1 << p;
        left -= pick.places.length;
        if (pick.open) open = 0;
        if (pick.waste) waste.pop();
        idle = 0;
        continue;
      }
      const talonLeft = stock.length + waste.length + (open ? 1 : 0);
      if (!stock.length && (!talonLeft || (o.passes && pass >= o.passes))) {
        if (!plays.length) return { won: false, left };
        continue; // nothing left to draw: now a pair is not overlooked
      }
      if (idle > 2 * talonLeft + 2) return { won: false, left };
      if (open) waste.push(open);
      if (!stock.length) {
        stock.push(...waste.reverse());
        waste = [];
        pass++;
      }
      open = stock.pop() as number;
      idle++;
    }
  };
}

const plug: LevelGame<PyramidOptions> = {
  version: 1,
  game: pyramid,
  lists: LEVELS,
  variants: [
    { options: normalizeOptions({ passes: 1 }), deals: 100_000 },
    { options: normalizeOptions({ passes: 3 }), deals: 8_000 },
    { options: normalizeOptions({ passes: 0 }), deals: 8_000 },
  ],
  solve: solvePyramid,
  blind: blindPyramid,
  left: (s) => pyramidCount(s),
};
export default plug;
