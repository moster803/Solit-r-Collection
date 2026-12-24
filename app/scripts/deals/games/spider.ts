/**
 * Spider for the level generator (../frame.ts): a player who knows every card (the proof) and a blind one
 * (the measure). Both go through the moves with a beam and rate the boards with the weights of the app's
 * hints (src/games/spider/strategy.ts), but the blind one has UNKNOWN in the place of every face-down card.
 */

import type { Move } from '../../../src/engine/moves';
import { mulberry32 } from '../../../src/engine/rng';
import type { GameState } from '../../../src/engine/state';
import { faces, normalizeOptions, spider, type SpiderOptions } from '../../../src/games/spider';
import { LEVELS } from '../../../src/games/spider/deals/levels-list';
import type { SuitCount } from '../../../src/games/spider/options';
import { ROW, RUN, STOCK, TABLEAU, piles } from '../../../src/games/spider/rules';
import { nat, natStart } from '../../../src/games/spider/search';
import { WEIGHTS, type Weights } from '../../../src/games/spider/strategy';
import { Seen, TENTHS, UNKNOWN, hashColumn, highest, keyOf } from '../beam';
import type { BlindGame, LevelGame, Line } from '../frame';

const N = TABLEAU.length;
const RUNS = 8;
const ACE = 0;
const KING = 12;
const rank = (c: number): number => c % 13;

/* ------------------------------------------------------------------ the board */

/** A column. Its rating is `base` + rows left in the stock · `slope`. Every column is made once per deal. */
interface Column {
  id: number;
  /** Face-down cards, bottom first. */
  down: readonly number[];
  up: readonly number[];
  ha: number;
  hb: number;
  base: number;
  slope: number;
  /** Start of the run at the top that moves as one. */
  start: number;
  empty: 0 | 1;
  cuts: (Cut | undefined)[];
  joins: Map<number, Join>;
  seen?: Column;
}
/** What a move leaves behind … */
interface Cut {
  col: Column;
  turned: 0 | 1;
}
/** … and makes of the other column. */
interface Join extends Cut {
  run: 0 | 1;
}

/** The rating of strategy.ts, split into the two parts. */
function rate(W: Weights, down: number, up: readonly number[]): [base: number, slope: number] {
  if (!down && !up.length) return [0, 0];
  const h = down ? 0 : 1;
  let v = 0;
  let r = 0;
  if (down) {
    r -= W.downRow;
    for (let i = 0; i < down && i < W.down.length; i++) v -= W.down[i] as number;
  } else {
    const bottom = up[0] as number;
    v += W.open;
    r += W.openRow;
    if (bottom !== UNKNOWN && rank(bottom) === KING) {
      v += W.king;
      r += W.kingRow;
    } else if (bottom !== UNKNOWN) v += W.bottom * (rank(bottom) + 1);
  }
  let len = 0;
  for (let i = 0; i < up.length; i++) {
    const c = up[i] as number;
    if (i) {
      const a = up[i - 1] as number;
      if (nat(a, c)) {
        len++;
        v += W.link + W.longer * (2 * len - 1);
        r += W.linkRow;
        continue;
      }
      len = 0;
      v -= rank(c) === rank(a) - 1 ? W.mixed[h] : rank(c) > rank(a) ? W.up[h] : W.gap[h];
    }
    if (c !== UNKNOWN && rank(c) === KING && (i || down)) v -= W.kingOff;
  }
  const top = up[up.length - 1] as number;
  if (top === UNKNOWN) v += W.fresh;
  else if (rank(top) === ACE) v -= W.aceTop;
  return [v, r];
}

/** The columns of one deal, shared by all games played on it, and what a board is worth. */
class Columns {
  private made = new Map<number, Column>();

  constructor(private readonly w: Weights = WEIGHTS) {}

  /** The column of these cards (a finished run at its top is gone already). */
  of(down: readonly number[], up: readonly number[]): Column {
    const [ha, hb] = hashColumn(down, up);
    const key = keyOf(ha, hb);
    const known = this.made.get(key);
    if (known) return known;
    const [base, slope] = rate(this.w, down.length, up);
    const c: Column = { id: this.made.size, down, up, ha, hb, base, slope, start: up.length ? natStart(up) : 0, empty: up.length ? 0 : 1, cuts: [], joins: new Map() };
    this.made.set(key, c);
    return c;
  }

  /** Column `c` without its cards from `up[k]` on. */
  cut(c: Column, k: number): Cut {
    return (c.cuts[k] ??= this.left(c.down, c.up.slice(0, k)));
  }

  private left(down: readonly number[], up: readonly number[]): Cut {
    return up.length || !down.length ? { col: this.of(down, up), turned: 0 } : { col: this.of(down.slice(0, -1), down.slice(-1)), turned: 1 };
  }

  /** Column `c` as the player sees it: every face-down card is UNKNOWN. */
  seen(c: Column): Column {
    return (c.seen ??= this.of(c.down.map(() => UNKNOWN), c.up));
  }

  /** Column `d` with the cards of `s` from `s.up[k]` on. */
  join(d: Column, s: Column, k: number): Join {
    const key = s.id * 128 + k;
    let j = d.joins.get(key);
    if (!j) d.joins.set(key, (j = this.add(d, s.up.slice(k))));
    return j;
  }

  /** Column `d` with a card from the stock. */
  deal(d: Column, card: number): Join {
    let j = d.joins.get(-1 - card);
    if (!j) d.joins.set(-1 - card, (j = this.add(d, [card])));
    return j;
  }

  private add(d: Column, cards: readonly number[]): Join {
    const up = d.up.concat(cards);
    const run = up.length >= RUN && rank(up[up.length - 1] as number) === ACE && up.length - natStart(up) >= RUN;
    return { ...this.left(d.down, run ? up.slice(0, -RUN) : up), run: run ? 1 : 0 };
  }

  /** The rating of a board; `fill`: empty columns are worth nothing (they are filled for the next row). */
  worth(base: number, slope: number, runs: number, empties: number, rows: number, fill = false): number {
    const { run, empty, emptyMore, emptyRow } = this.w;
    return base + rows * slope + run * runs + (empties && !fill ? empty + (empties - 1) * emptyMore + emptyRow * rows : 0);
  }
  value(b: Board, rows: number, fill = false): number {
    return this.worth(b.base, b.slope, b.runs, b.empties, rows, fill);
  }

  /** The start of a deal: its columns, and the rows of the stock in the order they come. */
  start(s: GameState, o: SpiderOptions): { cols: Column[]; rows: number[][] } {
    const f = faces(o);
    const face = (c: number): number => f[c] as number;
    const stock = piles(s, STOCK).map(face).reverse();
    return {
      cols: TABLEAU.map((t) => {
        const p = piles(s, t).map(face);
        return this.of(p.slice(0, -1), p.slice(-1));
      }),
      rows: Array.from({ length: stock.length / ROW }, (_, i) => stock.slice(i * ROW, (i + 1) * ROW)),
    };
  }
}

/**
 * Every move worth a thought: the run at the top of a column as a whole, or the part of it that fits;
 * only to the first empty column, and never a whole column there (it changes nothing).
 */
function eachMove(cols: readonly Column[], play: (from: number, k: number, to: number) => void): void {
  const empty = cols.findIndex((c) => c.empty);
  for (let from = 0; from < N; from++) {
    const s = cols[from] as Column;
    const last = s.up[s.up.length - 1];
    if (last === undefined || last === UNKNOWN) continue;
    const lowest = rank(last);
    const highest = rank(s.up[s.start] as number);
    for (let to = 0; to < N; to++) {
      if (to === from) continue;
      const d = cols[to] as Column;
      if (d.empty) {
        if (to === empty && (s.start || s.down.length)) play(from, s.start, to);
        continue;
      }
      const onto = d.up[d.up.length - 1] as number;
      const need = rank(onto) - 1;
      if (onto !== UNKNOWN && need >= lowest && need <= highest) play(from, s.start + highest - need, to);
    }
  }
}

/** A board. Its rating without finished runs and empty columns is `base` + rows left · `slope`. */
interface Board {
  cols: readonly Column[];
  ha: number;
  hb: number;
  base: number;
  slope: number;
  runs: number;
  empties: number;
  /** Cards turned over on the way here. */
  turned: number;
  parent: Board | null;
  /** from + 16 · to + 256 · index in `up`, or DEAL. */
  move: number;
}
const DEAL = -1;

function board(cols: readonly Column[], runs = 0, parent: Board | null = null): Board {
  const b: Board = { cols, ha: 0, hb: 0, base: 0, slope: 0, runs, empties: 0, turned: 0, parent, move: DEAL };
  for (const c of cols) {
    b.ha = (b.ha + c.ha) | 0;
    b.hb = (b.hb + c.hb) | 0;
    b.base += c.base;
    b.slope += c.slope;
    b.empties += c.empty;
  }
  return b;
}

function after(columns: Columns, b: Board, move: number): Board {
  const from = move & 15;
  const to = (move >> 4) & 15;
  const s = b.cols[from] as Column;
  const d = b.cols[to] as Column;
  const a = columns.cut(s, move >> 8);
  const j = columns.join(d, s, move >> 8);
  const cols = b.cols.slice();
  cols[from] = a.col;
  cols[to] = j.col;
  return {
    cols,
    ha: (b.ha - s.ha - d.ha + a.col.ha + j.col.ha) | 0,
    hb: (b.hb - s.hb - d.hb + a.col.hb + j.col.hb) | 0,
    base: b.base - s.base - d.base + a.col.base + j.col.base,
    slope: b.slope - s.slope - d.slope + a.col.slope + j.col.slope,
    runs: b.runs + j.run,
    empties: b.empties - s.empty - d.empty + a.col.empty + j.col.empty,
    turned: b.turned + a.turned + j.turned,
    parent: b,
    move,
  };
}

/** A row may be dealt: no empty column, or not enough cards to fill them (rules.ts, `canDeal`). */
const dealable = (b: Board): boolean => !b.empties || b.cols.reduce((n, c) => n + c.down.length + c.up.length, 0) < N;

function dealt(columns: Columns, b: Board, row: readonly number[]): Board {
  let runs = b.runs;
  const cols = b.cols.map((c, i) => {
    const j = columns.deal(c, row[i] as number);
    runs += j.run;
    return j.col;
  });
  return board(cols, runs, b);
}

const seenBoards = new Seen();

/** The `width` best new boards one move on from the boards of `level`, best first. */
function next(columns: Columns, level: readonly Board[], rows: number, width: number, seen: Seen, fill = false): Board[] {
  const parents: Board[] = [];
  const moves: number[] = [];
  const values: number[] = [];
  for (const b of level)
    eachMove(b.cols, (from, k, to) => {
      const s = b.cols[from] as Column;
      const d = b.cols[to] as Column;
      const a = columns.cut(s, k).col;
      const { col: j, run } = columns.join(d, s, k);
      if (!seen.add((b.ha - s.ha - d.ha + a.ha + j.ha) | 0, (b.hb - s.hb - d.hb + a.hb + j.hb) | 0)) return;
      parents.push(b);
      moves.push(from + 16 * to + 256 * k);
      values.push(columns.worth(b.base - s.base - d.base + a.base + j.base, b.slope - s.slope - d.slope + a.slope + j.slope, b.runs + run, b.empties - s.empty - d.empty + a.empty + j.empty, rows, fill));
    });
  return highest(values, width).map((i) => after(columns, parents[i] as Board, moves[i] as number));
}

/* ------------------------------------------------------------------ the proof: a player who knows every card */

/**
 * Boards kept per level: one try after the other until one wins. Every try but the first shakes the weights a
 * little (SPREAD), so it goes other ways; that finds more wins than the same time spent on a wider beam.
 */
const WIDTHS: readonly number[] = [30, 60, 60, 60, 60, 100, 100, 200, 200, 400, 400, 400, 800, 800];
const SPREAD = 0.2;
function shaken(random: () => number): Weights {
  const f = (v: number): number => v * Math.exp(SPREAD * (random() + random() + random() - 1.5));
  return Object.fromEntries(Object.entries(WEIGHTS).map(([k, v]: [string, number | number[]]) => [k, typeof v === 'number' ? f(v) : v.map(f)])) as unknown as Weights;
}
/** The moves between two deals end when the best board has not become better for so many levels. */
const PATIENCE = 12;
const MAX_LEVELS = 250;

/**
 * A beam over the whole game with all cards known: level by level the `width` best boards. The boards on
 * which a row can be dealt are compared by what they look like after that row; the best go on from there.
 */
function beam(columns: Columns, start: { cols: Column[]; rows: number[][] }, width: number): Board | null {
  let level = [board(start.cols)];
  for (let stage = 0; ; stage++) {
    const row = start.rows[stage];
    const rows = start.rows.length - stage;
    const best = (boards: Board[]): Board[] => highest(boards.map((b) => columns.value(b, rows - 1)), width).map((i) => boards[i] as Board);
    const seen = seenBoards.clear();
    for (const b of level) seen.add(b.ha, b.hb);
    let ready: Board[] = [];
    let top = -Infinity;
    for (let depth = 0, since = 0; level.length && depth < MAX_LEVELS && since <= PATIENCE; depth++, since++) {
      const won = level.find((b) => b.runs === RUNS);
      if (won) return won;
      if (row) {
        for (const b of level) if (dealable(b)) ready.push(dealt(columns, b, row));
        if (ready.length > 4 * width) ready = best(ready);
      }
      level = next(columns, level, rows, width, seen);
      const v = level[0] ? columns.value(level[0], rows) : -Infinity;
      if (v > top + 1e-6) {
        top = v;
        since = -1;
      }
    }
    if (!row) return null;
    level = best(ready);
  }
}

/** A winning line, looked for with all cards known. Never 'unsolvable': not finding one proves nothing. */
export function solveSpider(seed: number, o: SpiderOptions): Line {
  const s = spider.deal(seed, o);
  const random = mulberry32(seed);
  for (const [i, width] of WIDTHS.entries()) {
    const columns = new Columns(i ? shaken(random) : WEIGHTS);
    const start = columns.start(s, o);
    const moves: Move[] = [];
    for (let b = beam(columns, start, width); b?.parent; b = b.parent) {
      const from = b.move & 15;
      const down = (b.parent.cols[from] as Column | undefined)?.down.length ?? 0;
      moves.push(b.move === DEAL ? { t: 'dealRow' } : { t: 'move', from: TABLEAU[from] as string, index: down + (b.move >> 8), to: TABLEAU[(b.move >> 4) & 15] as string });
    }
    if (moves.length) return { status: 'solved', moves: moves.reverse() };
  }
  return { status: 'unknown' };
}

/* ------------------------------------------------------------------ the measure: a blind player */

/**
 * How many boards the blind player keeps in mind at a time and how many moves he looks ahead. The more
 * suits, the more thought a game takes: like this he wins about half, a quarter and one in 25 of all
 * deals. With less, nobody would ever win with 4 suits, and the measure would say nothing.
 */
const LOOK: Record<SuitCount, { width: number; depth: number }> = { 1: { width: 3, depth: 2 }, 2: { width: 10, depth: 5 }, 4: { width: 20, depth: 8 } };
/** Chance of any other possible move instead of the best-looking one (as in klondike-deals/playout.ts). */
const WANDER = 0.12;
/** Nobody plays longer than this (moves). */
const ENOUGH = 600;

/**
 * The moves to the best board the player can make out from what he sees, up to the first card turned over;
 * none when nothing looks better than the board as it is. `fill`: to the best board without empty columns.
 */
function think(columns: Columns, real: Board, rows: number, look: { width: number; depth: number }, fill = false): number[] {
  const root = board(real.cols.map((c) => columns.seen(c)), real.runs);
  const seen = seenBoards.clear();
  seen.add(root.ha, root.hb);
  let best: Board | null = null;
  let top = fill ? -Infinity : columns.value(root, rows) + 1e-6;
  let level = [root];
  for (let depth = 1; depth <= look.depth && level.length; depth++) {
    level = next(columns, level, rows, look.width, seen, fill);
    const b = fill ? level.find((x) => !x.empties) : level[0];
    if (!b) continue;
    const v = columns.value(b, rows, fill) - WEIGHTS.step * depth;
    if (v > top) {
      top = v;
      best = b;
    }
  }
  const moves: number[] = [];
  for (let b = best; b?.parent; b = b.parent) if (!b.parent.turned) moves.push(b.move);
  return moves.reverse();
}

const height = (c: Column): number => c.down.length + c.up.length;

/**
 * A person who tidies up as far as he can see, turns cards over on the way, deals a row when nothing gets
 * better and gives up when the stock is empty then. Remembers and takes back nothing.
 */
export function blindSpider(seed: number, o: SpiderOptions): (random: () => number) => BlindGame {
  const look = LOOK[o.suits];
  const columns = new Columns();
  const start = columns.start(spider.deal(seed, o), o);
  return (random) => {
    let b = board(start.cols);
    let stage = 0;
    let moves = 0;
    const go = (plan: readonly number[]): void => {
      for (const m of plan) b = { ...after(columns, b, m), parent: null };
      moves += plan.length;
    };
    while (b.runs < RUNS && moves < ENOUGH) {
      if (random() < WANDER) {
        const all: number[] = [];
        eachMove(b.cols, (from, k, to) => all.push(from + 16 * to + 256 * k));
        if (all.length) go([all[Math.floor(random() * all.length)] as number]);
        continue;
      }
      const row = start.rows[stage];
      const rows = start.rows.length - stage;
      const plan = think(columns, b, rows, look);
      if (plan.length) {
        go(plan);
        continue;
      }
      if (!row) break;
      while (!dealable(b)) {
        const fill = think(columns, b, rows, look, true);
        if (fill.length) {
          go(fill);
          continue;
        }
        // many empty columns, or nothing but whole runs: a card or run of the highest column
        const from = b.cols.reduce((x, c, i) => (height(c) > height(b.cols[x] as Column) ? i : x), 0);
        const c = b.cols[from] as Column;
        go([from + 16 * b.cols.findIndex((x) => x.empty) + 256 * (c.start || c.up.length - 1)]);
      }
      b = { ...dealt(columns, b, row), parent: null };
      stage++;
      moves++;
    }
    const won = b.runs === RUNS;
    return { won, left: won ? 0 : ROW * (start.rows.length - stage) + b.cols.reduce((n, c) => n + c.down.length, 0) };
  };
}

/** Face-down cards in the columns of a new deal. */
const HIDDEN = 44;

const plug: LevelGame<SpiderOptions> = {
  version: 1,
  game: spider,
  lists: LEVELS,
  variants: [
    // hardly a deal is hard with 1 suit, so half a tenth: with the app's hints nine deals out of ten are won
    { options: normalizeOptions({ suits: 1 }), deals: 20_000, games: 60, bands: { easy: [0, 0.05], medium: [0.475, 0.525], hard: [0.95, 1] } },
    { options: normalizeOptions({ suits: 2 }), deals: 10_000, games: 30, bands: TENTHS },
    { options: normalizeOptions({ suits: 4 }), deals: 10_000, games: 20, bands: TENTHS },
  ],
  solve: solveSpider,
  blind: blindSpider,
  // cards he never got to see: with 4 suits hardly a run gets finished, but how far a game goes differs a lot
  ease: (b) => b.won - b.left / HIDDEN,
  left: (s) => TABLEAU.reduce((n, t) => n + piles(s, t).filter((c) => s.faceUp[c] !== 1).length, piles(s, STOCK).length),
};
export default plug;
