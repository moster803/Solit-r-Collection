/**
 * Klondike's part of "Zurück, bis es weitergeht" (engine/way-back.ts): what counts as progress
 * and the blind search for another way on. Events: `t3:2` = the face-down card at t3[2] is turned
 * over, `w:17` = card 17 leaves the stock/waste for good.
 */

import type { CardId } from '../../engine/card';
import type { Move } from '../../engine/moves';
import { cloneState, type GameState, type PileId } from '../../engine/state';
import type { WayBackRules, WayOn } from '../types';
import { MAX_TAKE_BACK, PROGRESS_BUDGET, legalMoves } from './analysis';
import { RECYCLES, STOCK, TABLEAU, WASTE, firstFaceUp, fitsTableau, foundationFor, isFoundation, isTableau, maxRecycles, piles, up, type KlondikeOptions } from './rules';

/** Boards searched per earlier board of the walk (unless an event is found first). */
export const BACK_BOARDS = 400;
/**
 * Boards looked at per earlier board to see whether the game goes on after a stock card, all its
 * candidates together (usually a handful). Without it one step of the walk could block the screen
 * for seconds: many candidates, each with a board on which cards keep moving back and forth.
 */
export const AHEAD_BOARDS = 1000;

const turned = (t: PileId, index: number): string => `${t}:${index}`;
const played = (c: CardId): string => `w:${c}`;

function events(before: GameState, after: GameState): string[] {
  const out: string[] = [];
  for (const t of TABLEAU) for (let i = firstFaceUp(before, t) - 1; i >= firstFaceUp(after, t); i--) out.push(turned(t, i));
  const left = new Set([...piles(after, STOCK), ...piles(after, WASTE)]);
  for (const c of [...piles(before, WASTE), ...piles(before, STOCK)]) if (!left.has(c)) out.push(played(c));
  return out;
}

/** The stock and the waste after some draws, with the waste's top card ready to be played. */
interface Exposure {
  card: CardId;
  draws: Move[];
  stock: CardId[];
  waste: CardId[];
  recycles: number;
}

/** Every waste top within one full cycle of draws from here (cf. `stockExposures`), first way first. */
function exposures(s: GameState, o: KlondikeOptions): Exposure[] {
  let stock = piles(s, STOCK);
  let waste = piles(s, WASTE);
  let recycles = s.counters[RECYCLES] ?? 0;
  const draws: Move[] = [];
  const out: Exposure[] = [];
  const seen = new Set<CardId>();
  for (let emptied = 0; ; ) {
    const card = waste[waste.length - 1];
    if (card !== undefined && !seen.has(card)) {
      seen.add(card);
      out.push({ card, draws: draws.slice(), stock, waste, recycles });
    }
    if (stock.length) {
      const n = Math.min(o.draw, stock.length);
      waste = waste.concat(stock.slice(stock.length - n).reverse());
      stock = stock.slice(0, stock.length - n);
      draws.push({ t: 'draw' });
    } else {
      emptied++;
      if (emptied > 1 || !waste.length || recycles >= maxRecycles(o)) return out;
      stock = waste.slice().reverse();
      waste = [];
      recycles++;
      draws.push({ t: 'recycle' });
    }
  }
}

/** A board of the search: columns as strings and the stock/waste key make up its key (see `keyOf`). */
interface Node {
  s: GameState;
  parent: Node | null;
  /** The moves from the parent (draws, then a play; or one pile move). */
  moves: Move[];
  /** Cards taken back from the foundations so far (net). */
  takenBack: number;
  cols: string[];
  talon: string;
}

const talonKey = (s: GameState): string => `${piles(s, STOCK).join('.')}/${piles(s, WASTE).join('.')}/${s.counters[RECYCLES] ?? 0}`;
/** Which column holds what does not matter; the foundations hold the cards that are nowhere else. */
const keyOf = (cols: readonly string[], talon: string): string => cols.slice().sort().join('|') + '#' + talon;

const root = (s: GameState): Node => ({ s, parent: null, moves: [], takenBack: 0, cols: TABLEAU.map((t) => piles(s, t).join('.')), talon: talonKey(s) });

/**
 * The board after the pile move `m` (from the waste: after the draws of `x`). A face-down card
 * that comes to the top stays face down: the search does not know it, so its column takes no
 * further part.
 */
function child(n: Node, m: Extract<Move, { t: 'move' }>, x?: Exposure): Node {
  const s: GameState = { ...n.s, piles: { ...n.s.piles } };
  if (x) {
    s.piles[STOCK] = x.stock;
    s.piles[WASTE] = x.waste;
    s.counters = { ...s.counters, [RECYCLES]: x.recycles };
  }
  const src = piles(s, m.from);
  s.piles[m.from] = src.slice(0, m.index);
  s.piles[m.to] = piles(s, m.to).concat(src.slice(m.index));
  const cols = n.cols.slice();
  for (const id of [m.from, m.to]) {
    const k = TABLEAU.indexOf(id as (typeof TABLEAU)[number]);
    if (k >= 0) cols[k] = piles(s, id).join('.');
  }
  const back = isFoundation(m.from) ? 1 : isFoundation(m.to) ? -1 : 0;
  return { s, parent: n, moves: x ? [...x.draws, m] : [m], takenBack: n.takenBack + back, cols, talon: x ? talonKey(s) : n.talon };
}

const pathOf = (n: Node, last: Move[]): Move[] => {
  const out: Move[][] = [last];
  for (let k: Node | null = n; k; k = k.parent) out.push(k.moves);
  return out.reverse().flat();
};

/**
 * One walk back (engine/way-back.ts). Breadth-first from each board to an event outside `tried`;
 * events in `tried` are played on the way (the card they turn over stays unknown). A stock card
 * counts only when the player has seen it and when the game goes on after it, else the way would
 * end in the next dead end at once.
 *
 * Boards searched in vain are remembered for the whole walk: `tried` only grows, so they stay
 * without a way on for every earlier board (most earlier boards are answered at once).
 */
function search(o: KlondikeOptions, seen: ReadonlySet<CardId>): (s: GameState, tried: ReadonlySet<string>) => WayOn | null {
  /** Without an event outside `tried` (so far). */
  const vain = new Set<string>();
  /** Without any event at all: dead ends, face-down cards aside. */
  const dead = new Set<string>();
  const talons = new Map<string, Exposure[]>();
  /** What `goesOn` may still look at for this earlier board (`AHEAD_BOARDS`). */
  let ahead = 0;

  /** `tried` null: any event will do (`goesOn`). */
  const wayOn = (from: Node, tried: ReadonlySet<string> | null): WayOn | null => {
    const known = tried ? vain : dead;
    const k0 = keyOf(from.cols, from.talon);
    if (known.has(k0)) return null;
    known.add(k0);
    const queue: Node[] = [from];
    /** Searched to the end: everything found stays known; else only what was really looked at. */
    const giveUp = (head: number): void => {
      for (const n of queue.slice(tried ? head : 0)) known.delete(keyOf(n.cols, n.talon));
    };
    for (let head = 0; head < queue.length; head++) {
      if (tried ? queue.length > BACK_BOARDS : queue.length > PROGRESS_BUDGET || ahead-- <= 0) {
        giveUp(head);
        return null;
      }
      const n = queue[head] as Node;
      const add = (next: Node): void => {
        const k = keyOf(next.cols, next.talon);
        if (known.has(k)) return;
        known.add(k);
        queue.push(next);
      };
      // cards in the columns and on the foundations
      for (const m of legalMoves(n.s, o)) {
        if (m.t !== 'move' || m.from === WASTE) continue;
        const below = isTableau(m.from) && m.index > 0 ? piles(n.s, m.from)[m.index - 1] : undefined;
        if (below !== undefined && !up(n.s, below) && !tried?.has(turned(m.from, m.index - 1))) {
          giveUp(tried ? head : 0);
          return { moves: pathOf(n, [m]), event: turned(m.from, m.index - 1) };
        }
        if (isFoundation(m.from) && n.takenBack >= MAX_TAKE_BACK) continue;
        add(child(n, m));
      }
      // cards from the stock and the waste
      let talon = talons.get(n.talon);
      if (!talon) talons.set(n.talon, (talon = exposures(n.s, o)));
      const empty = TABLEAU.find((t) => !piles(n.s, t).length);
      for (const x of talon) {
        if (!seen.has(x.card)) continue;
        const targets: PileId[] = TABLEAU.filter((t) => (piles(n.s, t).length || t === empty) && fitsTableau(n.s, x.card, t));
        const f = foundationFor(n.s, x.card);
        if (f) targets.unshift(f);
        for (const to of targets) {
          const next = child(n, { t: 'move', from: WASTE, index: x.waste.length - 1, to }, x);
          if (tried?.has(played(x.card))) add(next);
          else if (!tried || goesOn(next)) {
            giveUp(tried ? head : 0);
            return { moves: pathOf(n, next.moves), event: played(x.card) };
          }
        }
      }
    }
    return null;
  };

  /** Can another card be brought into play from here (or is every card in play already)? */
  const goesOn = (n: Node): boolean => {
    const s = n.s;
    if (!piles(s, STOCK).length && !piles(s, WASTE).length && TABLEAU.every((t) => firstFaceUp(s, t) === 0)) return true;
    return wayOn({ ...n, parent: null, moves: [], takenBack: 0 }, null) !== null;
  };

  // a copy: the caller goes on undoing on its board, and the search keeps parts of it
  return (s, tried) => {
    ahead = AHEAD_BOARDS;
    return wayOn(root(cloneState(s)), tried);
  };
}

export const wayBack: WayBackRules<KlondikeOptions> = { events, search };
