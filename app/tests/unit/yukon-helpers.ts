/** Test helpers for Yukon: options, a board builder, the module as a GameModule, and a hint-following bot. */

import { applyMove, type Move } from '../../src/engine/moves';
import { cloneState, createState, type GameState, type PileId } from '../../src/engine/state';
import { bestHint } from '../../src/engine/hints';
import type { GameSession } from '../../src/engine/session';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import type { GameModule } from '../../src/games/types';
import { yukon } from '../../src/games/yukon';
import type { YukonOptions } from '../../src/games/yukon/options';
import { HOLD, PILE_IDS } from '../../src/games/yukon/rules';
import { autoMove, hintPlan } from '../../src/games/yukon/analysis';
import { solve } from '../../src/games/yukon/search';
import { deal } from '../../src/games/yukon/deal';
import { c } from './helpers';

export const classic: YukonOptions = { variant: 'classic' };
export const russian: YukonOptions = { variant: 'russian' };

/** The module as a plain GameModule for the generic engine (GameSession, applyMove, savegame). */
export const game: GameModule<YukonOptions> = yukon;

/**
 * Builds a Yukon state from readable cards ('Ks', '10h', helpers.c). Column cards prefixed with
 * '#' are face down, everything else face up. With `rest`, every card not mentioned goes face
 * down to the bottom of that column so the state holds all 52.
 */
export function yb(spec: Partial<Record<PileId, string[]>>, o: { rest?: PileId; hold?: number } = {}): GameState {
  const s = createState(52, PILE_IDS);
  const used = new Set<number>();
  for (const [pile, cards] of Object.entries(spec)) {
    if (!cards) continue;
    const p = s.piles[pile];
    if (!p) throw new Error(`no pile ${pile}`);
    for (const raw of cards) {
      const down = raw.startsWith('#');
      const id = c(down ? raw.slice(1) : raw);
      if (used.has(id)) throw new Error(`duplicate ${raw}`);
      used.add(id);
      p.push(id);
      s.faceUp[id] = down ? 0 : 1;
    }
  }
  if (o.rest) {
    const rest: number[] = [];
    for (let i = 0; i < 52; i++) if (!used.has(i)) rest.push(i);
    (s.piles[o.rest] as number[]).unshift(...rest);
  }
  s.counters[HOLD] = o.hold ?? 0;
  return s;
}

/** Full foundations f0…f3 for the suits given (♠ ♥ ♦ ♣ = 0…3) up to the given heights, as card specs. */
export function fnd(heights: Partial<Record<'s' | 'h' | 'd' | 'c', number>>): Partial<Record<PileId, string[]>> {
  const out: Partial<Record<PileId, string[]>> = {};
  const names = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  let k = 0;
  for (const suit of ['s', 'h', 'd', 'c'] as const) {
    const n = heights[suit] ?? 0;
    if (!n) continue;
    out[`f${k++}`] = names.slice(0, n).map((r) => r + suit);
  }
  return out;
}

export const move = (from: PileId, index: number, to: PileId): Move => ({ t: 'move', from, index, to });

/** Plays the safe autoplay chain (as the session does after a move with "Wenn sicher"). */
export function autoplaySafe(s: GameState, o: YukonOptions): number {
  let n = 0;
  for (let k = 0; k < 104; k++) {
    if (game.isWon(s)) break;
    const m = autoMove(s, o, 'safe');
    if (!m) break;
    applyMove(game, s, m, o);
    n++;
  }
  return n;
}

export interface BotResult {
  won: boolean;
  moves: number;
  /** Why the bot stopped: 'won', 'noPlan' (no hint), 'cap' (move cap). */
  end: 'won' | 'noPlan' | 'cap';
}

/**
 * A hint follower (§18.1): safe autoplay after every move; `solve` (budget `nodes`) gives a plan
 * that is followed while it stays legal; else `hintPlan`; else the best single hint. Moves are
 * applied with the engine's `applyMove`.
 */
export function botPlay(s: GameState, o: YukonOptions, nodes = 3000, maxMoves = 1500, onState?: (s: GameState) => void): BotResult {
  let moves = 0;
  autoplaySafe(s, o);
  while (moves < maxMoves) {
    if (game.isWon(s)) return { won: true, moves, end: 'won' };
    onState?.(s);
    const r = solve(s, o, { maxNodes: nodes });
    let plan: Move[] | null = r.status === 'solved' ? r.moves : hintPlan(s, o);
    if (!plan || !plan.length) {
      const single = bestHint(game, s, o);
      plan = single ? [single] : null;
    }
    if (!plan) return { won: false, moves, end: 'noPlan' };
    for (const m of plan) {
      if (game.isWon(s) || !game.isLegal(s, m, o)) break;
      applyMove(game, s, m, o);
      moves++;
      autoplaySafe(s, o);
      if (!game.isWon(s)) onState?.(s);
    }
  }
  return { won: game.isWon(s), moves, end: game.isWon(s) ? 'won' : 'cap' };
}

/**
 * Boards met by the hint follower on deals `seeds` (copies), every `every`-th one, plus the end
 * board of each game (stuck or won).
 */
export function collectPositions(o: YukonOptions, seeds: readonly number[], every = 5): { boards: GameState[]; ends: GameState[] } {
  const boards: GameState[] = [];
  const ends: GameState[] = [];
  for (const seed of seeds) {
    let k = 0;
    const s = deal(seed, o);
    botPlay(s, o, 3000, 1500, (b) => {
      if (k++ % every === 0) boards.push(cloneState(b));
    });
    ends.push(cloneState(s));
  }
  return { boards, ends };
}

/**
 * The board with its face-down ids permuted among the face-down places (face-up cards and all
 * counts stay): what the player sees is the same.
 */
export function permuteHidden(s: GameState, rnd: () => number): GameState {
  const t = cloneState(s);
  const places: [string, number][] = [];
  for (const [id, p] of Object.entries(t.piles)) p.forEach((c, i) => t.faceUp[c] !== 1 && places.push([id, i]));
  const ids = places.map(([id, i]) => (t.piles[id] as number[])[i] as number);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ids[i], ids[j]] = [ids[j] as number, ids[i] as number];
  }
  places.forEach(([id, i], k) => ((t.piles[id] as number[])[i] = ids[k] as number));
  return t;
}

/**
 * The app's hint (GameScreen.solverHint): the plan, else the way the player was sent back for, else
 * the solver's plan, else the heuristics.
 */
export function appHint(ses: GameSession<YukonOptions>): Move | null {
  const planned = ses.planHint() ?? ses.goalHint();
  if (planned) return planned;
  const r = solve(ses.state, ses.opts, { maxNodes: 200_000 });
  return (r.status === 'solved' && ses.adoptPlan(r.moves)) || ses.hint();
}

/** Follows the app's hints to the win, a dead end ('stuck') or a hint that finds nothing ('none'). */
export function followHints(ses: GameSession<YukonOptions>, policy: AutoPlayPolicy, onBoard?: () => void): 'won' | 'stuck' | 'none' | 'cap' {
  for (let k = 0; k < 1500; k++) {
    if (ses.state.won) return 'won';
    if (ses.isStuck()) return 'stuck';
    const m = appHint(ses);
    if (!m) return ses.isStuck(true) ? 'stuck' : 'none';
    if (!ses.play(m, policy)) throw new Error(`illegal hint ${JSON.stringify(m)}`);
    onBoard?.();
  }
  return 'cap';
}

/** Percentile (0…1) of a list of numbers. */
export function pct(xs: readonly number[], q: number): number {
  const a = xs.slice().sort((x, y) => x - y);
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil(q * a.length) - 1))] as number;
}
