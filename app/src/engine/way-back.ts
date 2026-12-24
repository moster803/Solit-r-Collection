/**
 * "Zurück, bis es weitergeht": from a dead end back to the latest earlier board that has another
 * way on (docs/analyse/architektur.md §3.1). Generic and DOM-free; a game takes part through
 * `GameModule.wayBack` (Klondike, Yukon).
 *
 * Definition. A game's progress is a list of EVENTS: a face-down column card turned over, a stock
 * card played (`WayBackRules.events`). A dead end is a board from which no event is reachable
 * (`isStuck`); it is stored as the list of the events that led to it. An earlier board is offered
 * when an event can still be reached from it that no dead end reached from this stage contains:
 *
 * - the dead ends of a stage are those whose first n events are the n events played so far (in any
 *   order). The current dead end always is one of them, so what the player did after that board is
 *   no answer, and a branch the player has already tried is never offered as "new" again. A way that
 *   was offered counts as tried too (whether the player took it or not), so going back and forth
 *   ends after finitely many round trips;
 * - `WayBackRules.search` is blind: face-down column cards are opaque and a stock card counts
 *   only when the player has seen it in this game (`seen`, moves taken back since included). So
 *   neither the offer nor the hint after it says anything about hidden cards, and nothing promises
 *   that the game can be won.
 *
 * The search is a generator (one earlier board per step), so the screen can run it in slices.
 */

import type { WayBackRules, WayOn } from '../games/types';
import type { CardId } from './card';
import { undoEntry, type HistoryEntry } from './history';
import { cloneState, type GameState } from './state';

/** The events of one dead end, in the order they were played. */
export type DeadEnd = readonly string[];

/** Dead ends remembered per game (newest last); older ones are forgotten. A round trip adds two: the dead end and the way offered. */
export const MAX_DEAD_ENDS = 150;

/** An earlier board with another way on (`moves` from there, the last one brings about `event`). */
export interface WayBack extends WayOn {
  /** Undo entries to take back. */
  back: number;
  /** The events played up to that board. */
  played: readonly string[];
  /** The events that are no news there: any other one is another way on. */
  tried: ReadonlySet<string>;
}

/** The boards of the history, newest (= `s`) first; each is a fresh state only until the next step. */
function* boardsBack(s: GameState, entries: readonly HistoryEntry[]): Generator<GameState, void> {
  const sim = cloneState(s);
  yield sim;
  for (let i = entries.length - 1; i >= 0; i--) {
    undoEntry(sim, entries[i] as HistoryEntry);
    yield sim;
  }
}

/** The events of the game up to `s`, one list per undo entry, oldest entry first. */
export function eventLog<O extends object>(rules: WayBackRules<O>, s: GameState, entries: readonly HistoryEntry[]): string[][] {
  const out: string[][] = [];
  let after: GameState | null = null;
  for (const b of boardsBack(s, entries)) {
    if (after) out.unshift(rules.events(b, after));
    after = cloneState(b);
  }
  return out;
}

/** Every card whose face shows on `s` or was seen during `entries` (played or taken back). */
export function seenCards(s: GameState, entries: readonly HistoryEntry[]): Set<CardId> {
  const out = new Set<CardId>();
  const add = (b: GameState): void => b.faceUp.forEach((up, c) => void (up === 1 && out.add(c)));
  add(s);
  for (const e of entries) {
    for (const st of e.steps) {
      for (const f of st.effects) {
        // a card that was turned over in either direction showed its face
        if (f.t === 'flip') out.add(f.card);
        else if (f.t === 'restore') [f.before, f.after].forEach(add);
      }
    }
  }
  return out;
}

const sameSet = (a: readonly string[], b: ReadonlySet<string>): boolean => a.length === b.size && a.every((x) => b.has(x));

/** What the dead ends reached from the stage `played` contain beyond it. */
export function triedFrom(played: readonly string[], deadEnds: readonly DeadEnd[]): Set<string> {
  const p = new Set(played);
  const out = new Set<string>();
  for (const d of deadEnds) if (d.length >= p.size && sameSet(d.slice(0, p.size), p)) for (const e of d.slice(p.size)) out.add(e);
  return out;
}

/** Adds a dead end (once, newest last, at most MAX_DEAD_ENDS). */
export function addDeadEnd(list: readonly DeadEnd[], d: DeadEnd): DeadEnd[] {
  const key = d.join(' ');
  return [...list.filter((x) => x.join(' ') !== key), d].slice(-MAX_DEAD_ENDS);
}

/**
 * Walks back from the dead end `s`, newest board first (one per step), and returns the first
 * board with a way on, or null. `deadEnds` must contain the current one; `seen`: the cards the
 * player knows.
 */
export function* searchWayBack<O extends object>(
  rules: WayBackRules<O>,
  s: GameState,
  o: O,
  entries: readonly HistoryEntry[],
  deadEnds: readonly DeadEnd[],
  seen: ReadonlySet<CardId>,
): Generator<void, WayBack | null> {
  const log = eventLog(rules, s, entries);
  const wayOn = rules.search(o, seen);
  const tried = new Set<string>();
  let back = 0;
  for (const b of boardsBack(s, entries)) {
    if (back > 0) {
      const played = log.slice(0, entries.length - back).flat();
      for (const e of triedFrom(played, deadEnds)) tried.add(e);
      const way = wayOn(b, tried);
      if (way) return { ...way, back, played, tried };
      yield;
    }
    back++;
  }
  return null;
}
