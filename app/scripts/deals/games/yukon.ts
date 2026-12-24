/**
 * Yukon for the level generator (../frame.ts): a player who knows every card (the proof) and a blind one
 * (the measure). Both go through the moves with a beam and rate the boards the same way, but the blind one
 * has UNKNOWN in the place of every face-down card.
 */

import type { Move } from '../../../src/engine/moves';
import type { GameState } from '../../../src/engine/state';
import { apply, normalizeOptions, yukon, type YukonOptions } from '../../../src/games/yukon';
import { LEVELS } from '../../../src/games/yukon/deals/levels-list';
import { FOUNDATIONS, TABLEAU, foundationFor, hiddenCount, piles } from '../../../src/games/yukon/rules';
import { Seen, TENTHS, UNKNOWN, hashColumn, keyOf } from '../beam';
import type { BlindGame, LevelGame, Line } from '../frame';

const N = TABLEAU.length;
const KING = 12;
const rank = (c: number): number => c % 13;
const suit = (c: number): number => Math.floor(c / 13);
const red = (c: number): boolean => suit(c) === 1 || suit(c) === 2;

/**
 * What a board is worth: per face-down card, a card just turned over, a card on the one it builds on, a
 * card on a lower one of its suit (it has to leave that first), a King at the bottom of his column, a card
 * at home, an empty column, and what each move of a blind plan has to be worth.
 */
const W = { hidden: -10, fresh: 3, link: 3, over: -2, king: 3, home: 6, empty: 12, step: 0.1 };

/* ------------------------------------------------------------------ the board */

/** A column. Every one is made once per deal. */
interface Column {
  id: number;
  /** Face-down cards, bottom first. */
  down: readonly number[];
  up: readonly number[];
  ha: number;
  hb: number;
  /** What it is worth (`W`). */
  value: number;
  empty: 0 | 1;
  cuts: (Cut | undefined)[];
  joins: Map<number, Column>;
  seen?: Column;
}
interface Cut {
  col: Column;
  turned: 0 | 1;
}

class Columns {
  private made = new Map<number, Column>();

  constructor(readonly russian: boolean) {}

  builds(a: number, b: number): boolean {
    return a !== UNKNOWN && b !== UNKNOWN && rank(b) === rank(a) - 1 && (this.russian ? suit(a) === suit(b) : red(a) !== red(b));
  }

  of(down: readonly number[], up: readonly number[]): Column {
    const [ha, hb] = hashColumn(down, up);
    const key = keyOf(ha, hb);
    const known = this.made.get(key);
    if (known) return known;
    const c: Column = { id: this.made.size, down, up, ha, hb, value: this.rate(down, up), empty: up.length ? 0 : 1, cuts: [], joins: new Map() };
    this.made.set(key, c);
    return c;
  }

  private rate(down: readonly number[], up: readonly number[]): number {
    let v = W.hidden * down.length;
    if (!up.length) return v;
    if (up[up.length - 1] === UNKNOWN) v += W.fresh;
    if (!down.length && rank(up[0] as number) === KING && up[0] !== UNKNOWN) v += W.king;
    // cards that lie on a lower card of their suit have to leave it before they can go home
    const low = [99, 99, 99, 99];
    for (const c of down) if (c !== UNKNOWN) low[suit(c)] = Math.min(low[suit(c)] as number, rank(c));
    for (let i = 0; i < up.length; i++) {
      const c = up[i] as number;
      if (c === UNKNOWN) continue;
      if (i && this.builds(up[i - 1] as number, c)) v += W.link;
      if ((low[suit(c)] as number) < rank(c)) v += W.over;
      else low[suit(c)] = rank(c);
    }
    return v;
  }

  /** Column `c` without its cards from `up[k]` on. */
  cut(c: Column, k: number): Cut {
    return (c.cuts[k] ??= k || !c.down.length ? { col: this.of(c.down, c.up.slice(0, k)), turned: 0 } : { col: this.of(c.down.slice(0, -1), c.down.slice(-1)), turned: 1 });
  }

  /** Column `d` with the cards of `s` from `s.up[k]` on. */
  join(d: Column, s: Column, k: number): Column {
    const key = s.id * 64 + k;
    let j = d.joins.get(key);
    if (!j) d.joins.set(key, (j = this.of(d.down, d.up.concat(s.up.slice(k)))));
    return j;
  }

  /** Column `d` with card `c` from a foundation. */
  back(d: Column, c: number): Column {
    let j = d.joins.get(-1 - c);
    if (!j) d.joins.set(-1 - c, (j = this.of(d.down, [...d.up, c])));
    return j;
  }

  /** Column `c` as the player sees it: every face-down card is UNKNOWN. */
  seen(c: Column): Column {
    return (c.seen ??= this.of(c.down.map(() => UNKNOWN), c.up));
  }

  /** The columns of a new deal. */
  start(s: GameState): Column[] {
    return TABLEAU.map((t) => {
      const p = piles(s, t);
      const d = p.findIndex((c) => s.faceUp[c] === 1);
      return this.of(p.slice(0, d), p.slice(d));
    });
  }
}

/** Cards at home of one suit; `home` holds 4 bits per suit. */
const height = (home: number, q: number): number => (home >> (4 * q)) & 15;
/** All four Kings are home. */
const DONE = 0xdddd;
const mixA = (h: number): number => Math.imul(Math.imul(h + 1, 0x9e3779b1) ^ ((h + 1) >>> 5), 0x2c1b3c6d);
const mixB = (h: number): number => Math.imul(Math.imul(h + 7, 0x85ebca77) ^ ((h + 7) >>> 3), 0x297a2d39);

interface Board {
  cols: readonly Column[];
  /** Foundations, see `height`; `n` = cards on them. */
  home: number;
  n: number;
  /** Hashes and worth of the columns. */
  ha: number;
  hb: number;
  sum: number;
  empties: number;
  /** Cards turned over on the way here. */
  turned: number;
  parent: Board | null;
  /** from + 16 · to + 256 · index in `up`; HOME = the foundation of the card's suit (as source: HOME + suit). */
  move: number;
}
const HOME = 8;

const value = (b: Board): number => b.sum + W.home * b.n + W.empty * b.empties;

function board(cols: readonly Column[], home: number, n: number): Board {
  const b: Board = { cols, home, n, ha: 0, hb: 0, sum: 0, empties: 0, turned: 0, parent: null, move: 0 };
  for (const c of cols) {
    b.ha = (b.ha + c.ha) | 0;
    b.hb = (b.hb + c.hb) | 0;
    b.sum += c.value;
    b.empties += c.empty;
  }
  return b;
}

/** Nothing can need card `c` on a column again once it is home: what could lie on it is home, and what could lie on that. */
function unneeded(home: number, c: number, russian: boolean): boolean {
  const r = rank(c) + 1;
  if (russian || r === 1) return true;
  const [a, b, twin] = red(c) ? [0, 3, 3 - suit(c)] : [1, 2, 3 - suit(c)];
  return height(home, a) >= r - 1 && height(home, b) >= r - 1 && height(home, twin) >= r - 2;
}

/**
 * Every move of the rules, cards taken back from the foundations included. Left out is only what cannot
 * matter: the second empty column, a King from one empty column to another, and everything else while a
 * card can go home that nothing will need again.
 */
function eachMove(columns: Columns, b: Board, play: (from: number, k: number, to: number) => void): void {
  const { cols, home } = b;
  for (let from = 0; from < N; from++) {
    const up = (cols[from] as Column).up;
    const c = up[up.length - 1];
    if (c === undefined || c === UNKNOWN || height(home, suit(c)) !== rank(c)) continue;
    if (unneeded(home, c, columns.russian)) return play(from, up.length - 1, HOME);
  }
  const empty = b.empties ? cols.findIndex((c) => c.empty) : -1;
  for (let from = 0; from < N; from++) {
    const s = cols[from] as Column;
    const { up } = s;
    const last = up.length - 1;
    const c = up[last];
    if (c === undefined) continue;
    if (c !== UNKNOWN && height(home, suit(c)) === rank(c)) play(from, last, HOME);
    for (let to = 0; to < N; to++) {
      if (to === from) continue;
      const d = cols[to] as Column;
      const top = d.up[d.up.length - 1];
      if (top === undefined) {
        if (to !== empty) continue;
        for (let i = s.down.length ? 0 : 1; i <= last; i++) if (up[i] !== UNKNOWN && rank(up[i] as number) === KING) play(from, i, to);
      } else for (let i = 0; i <= last; i++) if (columns.builds(top, up[i] as number)) play(from, i, to);
    }
  }
  for (let q = 0; q < 4; q++) {
    const h = height(home, q);
    if (!h) continue;
    for (let to = 0; to < N; to++) {
      const top = (cols[to] as Column).up.at(-1);
      if (top === undefined ? to === empty && h === 13 : columns.builds(top, q * 13 + h - 1)) play(HOME + q, 0, to);
    }
  }
}

function after(columns: Columns, b: Board, move: number): Board {
  const from = move & 15;
  const to = (move >> 4) & 15;
  const k = move >> 8;
  const cols = b.cols.slice();
  const r: Board = { ...b, cols, parent: b, move };
  const swap = (i: number, col: Column): void => {
    const old = cols[i] as Column;
    cols[i] = col;
    r.ha = (r.ha - old.ha + col.ha) | 0;
    r.hb = (r.hb - old.hb + col.hb) | 0;
    r.sum += col.value - old.value;
    r.empties += col.empty - old.empty;
  };
  if (from >= HOME) {
    const q = from - HOME;
    swap(to, columns.back(cols[to] as Column, q * 13 + height(b.home, q) - 1));
    r.home -= 1 << (4 * q);
    r.n--;
    return r;
  }
  const s = b.cols[from] as Column;
  if (to === HOME) {
    r.home += 1 << (4 * suit(s.up[k] as number));
    r.n++;
  } else swap(to, columns.join(cols[to] as Column, s, k));
  const a = columns.cut(s, k);
  swap(from, a.col);
  r.turned += a.turned;
  return r;
}

const seenBoards = new Seen();
const isNew = (seen: Seen, b: Board): boolean => seen.add((b.ha + mixA(b.home)) | 0, (b.hb + mixB(b.home)) | 0);

/** All new boards one move on from the boards of `level`, best first. */
function next(columns: Columns, level: readonly Board[], seen: Seen): Board[] {
  const out: Board[] = [];
  for (const b of level)
    eachMove(columns, b, (from, k, to) => {
      const x = after(columns, b, from + 16 * to + 256 * k);
      if (isNew(seen, x)) out.push(x);
    });
  return out.sort((x, y) => value(y) - value(x));
}

/* ------------------------------------------------------------------ the proof: a player who knows every card */

/** Boards kept per level: one try after the other until one wins. */
const WIDTHS: Record<YukonOptions['variant'], readonly number[]> = { classic: [50, 500, 2000], russian: [50, 1000] };

/**
 * A beam with all cards known: level by level the `width` best boards. When no level had more than that,
 * every board that can be reached was looked at, and no win among them is a proof that there is none
 * (nearly always so with Russisch, where a board has few moves).
 */
export function solveYukon(seed: number, o: YukonOptions): Line {
  const s = yukon.deal(seed, o);
  const columns = new Columns(o.variant === 'russian');
  for (const width of WIDTHS[o.variant]) {
    const seen = seenBoards.clear();
    let level = [board(columns.start(s), 0, 0)];
    isNew(seen, level[0] as Board);
    let all = true;
    while (level.length) {
      const won = level.find((b) => b.home === DONE);
      if (won) return { status: 'solved', moves: realMoves(s, o, won) };
      level = next(columns, level, seen);
      if (level.length > width) {
        all = false;
        level.length = width;
      }
    }
    if (all) return { status: 'unsolvable' };
  }
  return { status: 'unknown' };
}

/** The way to `won` as moves of the app (`s` = the new deal, it is played on). */
function realMoves(s: GameState, o: YukonOptions, won: Board): Move[] {
  const way: number[] = [];
  for (let b = won; b.parent; b = b.parent) way.push(b.move);
  return way.reverse().map((move) => {
    const from = move & 15;
    const to = (move >> 4) & 15;
    const id = from < HOME ? (TABLEAU[from] as string) : (FOUNDATIONS.find((f) => piles(s, f).length && suit(piles(s, f)[0] as number) === from - HOME) as string);
    const p = piles(s, id);
    const index = from < HOME ? p.findIndex((c) => s.faceUp[c] === 1) + (move >> 8) : p.length - 1;
    const m: Move = { t: 'move', from: id, index, to: to === HOME ? (foundationFor(s, p[index] as number) as string) : (TABLEAU[to] as string) };
    apply(s, m, o);
    return m;
  });
}

/* ------------------------------------------------------------------ the measure: a blind player */

/** How many boards he keeps in mind at a time and how many moves he looks ahead. Like this he wins about a quarter of all deals (Klassisch). */
const LOOK = { width: 4, depth: 3 };
/** Chance of any other possible move instead of the best-looking one (as in klondike-deals/playout.ts). */
const WANDER = 0.12;
/** Nobody plays longer than this (moves). */
const ENOUGH = 400;

/** The moves to the best board the player can make out from what he sees, up to the first card turned over; none when nothing looks better. */
function think(columns: Columns, real: Board): number[] {
  const root = board(real.cols.map((c) => columns.seen(c)), real.home, real.n);
  const seen = seenBoards.clear();
  isNew(seen, root);
  let best: Board | null = null;
  let top = value(root) + 1e-6;
  let level = [root];
  for (let depth = 1; depth <= LOOK.depth && level.length; depth++) {
    level = next(columns, level, seen).slice(0, LOOK.width);
    const b = level[0];
    if (b && value(b) - W.step * depth > top) {
      top = value(b) - W.step * depth;
      best = b;
    }
  }
  const moves: number[] = [];
  for (let b = best; b?.parent; b = b.parent) if (!b.parent.turned) moves.push(b.move);
  return moves.reverse();
}

/** A person who turns over what he can get at within a few moves, tidies up and gives up when nothing gets better. Takes nothing back. */
export function blindYukon(seed: number, o: YukonOptions): (random: () => number) => BlindGame {
  const columns = new Columns(o.variant === 'russian');
  const start = columns.start(yukon.deal(seed, o));
  return (random) => {
    let b = board(start, 0, 0);
    for (let moves = 0; b.home !== DONE && moves < ENOUGH; ) {
      let plan: number[] = [];
      if (random() < WANDER) {
        const all: number[] = [];
        eachMove(columns, b, (from, k, to) => all.push(from + 16 * to + 256 * k));
        if (all.length) plan = [all[Math.floor(random() * all.length)] as number];
      } else plan = think(columns, b);
      if (!plan.length) break;
      for (const m of plan) b = { ...after(columns, b, m), parent: null };
      moves += plan.length;
    }
    return { won: b.home === DONE, left: b.cols.reduce((n, c) => n + c.down.length, 0) };
  };
}

/** Face-down cards of a new deal. */
const HIDDEN = 21;

const plug: LevelGame<YukonOptions> = {
  version: 1,
  game: yukon,
  lists: LEVELS,
  variants: [
    { options: normalizeOptions({ variant: 'classic' }), deals: 11_000, games: 60, bands: TENTHS },
    { options: normalizeOptions({ variant: 'russian' }), deals: 180_000, games: 60, bands: TENTHS },
  ],
  solve: solveYukon,
  blind: blindYukon,
  // cards he never got to see: how far a lost game went
  ease: (b) => b.won - b.left / HIDDEN,
  left: hiddenCount,
};
export default plug;
