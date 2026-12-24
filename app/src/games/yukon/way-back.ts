/**
 * Yukon's part of "Zurück, bis es weitergeht" (engine/way-back.ts): what counts as progress and
 * the blind search for another way on. Event: `t3:2` = the face-down card at t3[2] is turned over.
 *
 * It fits Yukon well: all that is hidden lies face down in the columns, a dead end is a board on
 * which none of these cards can be turned (`isStuck`), and the search only needs what is face up.
 */

import type { GameState } from '../../engine/state';
import type { WayBackRules, WayOn } from '../types';
import type { YukonOptions } from './options';
import { TABLEAU, firstFaceUp, hiddenCount } from './rules';
import { PLAN_NODES, guided, openWin, turned } from './search';

/** Boards searched per earlier board of the walk (most are answered by the first look). */
export const BACK_NODES = 1000;

/** The way to the win of a board without face-down cards. Never in `events` (a won game has no dead end). */
export const WIN = 'win';

function events(before: GameState, after: GameState): string[] {
  const out: string[] = [];
  for (const t of TABLEAU) for (let i = firstFaceUp(before, t) - 1; i >= firstFaceUp(after, t); i--) out.push(turned(t, i));
  return out;
}

/**
 * One walk back. Cards the way turns over although they are in `tried` stay unknown, and their
 * column takes no further part. A board without face-down cards is offered only with a real way to
 * the win, and then as often as it is asked for: nothing about it is hidden, so it is no guess that
 * could have been tried.
 *
 * Boards searched in vain are remembered for the whole walk: `tried` only grows, so they stay
 * without a way on for every earlier board.
 */
function search(o: YukonOptions): (s: GameState, tried: ReadonlySet<string>) => WayOn | null {
  const vain = new Set<number>();
  return (s, tried) => {
    if (hiddenCount(s) === 0) {
      const r = openWin(s, o, PLAN_NODES);
      return r.status === 'solved' && r.moves.length ? { moves: r.moves, event: WIN } : null;
    }
    const r = guided(s, o, BACK_NODES, undefined, { tried, vain });
    const last = r.status === 'found' ? r.moves[r.moves.length - 1] : undefined;
    return r.status === 'found' && last?.t === 'move' ? { moves: r.moves, event: turned(last.from, last.index - 1) } : null;
  };
}

export const wayBack: WayBackRules<YukonOptions> = { quick: true, events, search };
