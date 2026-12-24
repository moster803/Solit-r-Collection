/** Test helpers for Spider: options, card notation, a board builder and a move player with follow-ups. */

import { cardId, rankOf, suitOf, type CardId, type Rank, type Suit } from '../../src/engine/card';
import { drainFollowUps } from '../../src/engine/autoplay';
import { applyMove, type Effect, type Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { createState, type GameState, type PileId } from '../../src/engine/state';
import { spider } from '../../src/games/spider';
import { solve } from '../../src/games/spider/analysis';
import type { SpiderOptions } from '../../src/games/spider/options';
import { FOUNDATIONS, finishedRuns, pileIds } from '../../src/games/spider/rules';
import { c } from './helpers';

export const opts = (suits: 1 | 2 | 4 = 4, scoring: 'none' | 'standard' = 'none'): SpiderOptions => ({ suits, scoring });

/** 'Ks' = ♠K of deck 0, "Ks'" = ♠K of deck 1 (ids 52…103); see helpers.c. */
export function sc(spec: string): CardId {
  const second = spec.endsWith("'");
  return c(second ? spec.slice(0, -1) : spec) + (second ? 52 : 0);
}

const GOLDEN_RANKS = 'A23456789TJQK';
const GOLDEN_SUITS: Record<string, Suit> = { S: 0, H: 1, D: 2, C: 3 };

/** The spec's golden notation: '8H', "AS'" (second deck), 'TC' → card id. */
export function golden(spec: string): CardId {
  const second = spec.endsWith("'");
  const r = GOLDEN_RANKS.indexOf(spec[0] as string) + 1;
  const suit = GOLDEN_SUITS[spec[1] as string];
  if (r < 1 || suit === undefined) throw new Error(`bad card ${spec}`);
  return cardId(suit, r as Rank, second ? 1 : 0);
}

/** Card id → golden notation. */
export function goldenName(id: CardId): string {
  return (GOLDEN_RANKS[rankOf(id) - 1] as string) + 'SHDC'[suitOf(id)] + (id >= 52 ? "'" : '');
}

export interface SpBoardOpts {
  /** Complete runs on f0, f1, … (♠ ♥ ♦ ♣ of deck 0, then deck 1), e.g. 2 → ♠ and ♥ of deck 0. */
  runs?: number;
  /** Pile that receives every card not mentioned (face down at its bottom), so the state holds all 104. */
  rest?: PileId;
}

/**
 * Builds a Spider state from readable cards (`sc` notation). Column cards prefixed with '#' are
 * face down, all other column cards face up; stock cards are face down. Without `rest` the state
 * may hold fewer than 104 cards (fine for rule predicates).
 */
export function sp(spec: Partial<Record<PileId, string[]>>, o: SpBoardOpts = {}): GameState {
  const s = createState(104, pileIds());
  const used = new Set<CardId>();
  for (let k = 0; k < (o.runs ?? 0); k++) {
    const f = FOUNDATIONS[k] as PileId;
    for (let r = 1; r <= 13; r++) {
      const id = cardId((k % 4) as Suit, r as Rank, k >= 4 ? 1 : 0);
      used.add(id);
      (s.piles[f] as CardId[]).push(id);
      s.faceUp[id] = 1;
    }
  }
  for (const [pile, cards] of Object.entries(spec)) {
    if (!cards) continue;
    const p = s.piles[pile];
    if (!p) throw new Error(`no pile ${pile}`);
    for (const raw of cards) {
      const down = raw.startsWith('#');
      const id = sc(down ? raw.slice(1) : raw);
      if (used.has(id)) throw new Error(`duplicate ${raw}`);
      used.add(id);
      p.push(id);
      s.faceUp[id] = pile === 'stock' || down ? 0 : 1;
    }
  }
  if (o.rest) {
    const rest: CardId[] = [];
    for (let i = 0; i < 104; i++) if (!used.has(i)) rest.push(i);
    (s.piles[o.rest] as CardId[]).unshift(...rest);
  }
  return s;
}

/** One played move: the player's move and the follow-ups it triggered, each with its effects. */
export interface Played {
  move: Move;
  effects: Effect[];
  follow: { move: Move; effects: Effect[] }[];
}

/**
 * Plays `m` like the session does: `applyMove`, then the engine's `drainFollowUps` (uncounted
 * follow-up steps). Throws on an illegal move.
 */
export function play(s: GameState, m: Move, o: SpiderOptions): Played {
  const step = applyMove(spider, s, m, o);
  const follow = drainFollowUps(spider, s, o).map((f) => ({ move: f.move, effects: f.effects }));
  return { move: m, effects: step.effects, follow };
}

/** All effects of a played move in forward order. */
export const playedEffects = (p: Played): Effect[] => [...p.effects, ...p.follow.flatMap((f) => f.effects)];

/** Median of a list of numbers. */
export function median(xs: readonly number[]): number {
  const a = xs.slice().sort((x, y) => x - y);
  const n = a.length;
  return n ? (n % 2 ? (a[(n - 1) / 2] as number) : ((a[n / 2 - 1] as number) + (a[n / 2] as number)) / 2) : 0;
}

/** Board key with the face-up flags (a run moved back onto its revealed parent is progress). */
export const boardKey = (s: GameState): string => JSON.stringify(s.piles) + s.faceUp.join('');

export interface Followed {
  won: boolean;
  runs: number;
  moves: number;
  deals: number;
  /** Boards seen before in this game, and moves that take back the move before (which showed nothing new). */
  repeats: number;
  reversals: number;
}

/** Plays a deal by the hints, the way the app does: the plan, else the solver, else the session's hint. */
export function followHints(seed: number, o: SpiderOptions, maxSteps = 600): Followed {
  const sess = GameSession.deal(spider, seed, o);
  const seen = new Set<string>([boardKey(sess.state)]);
  const r: Followed = { won: false, runs: 0, moves: 0, deals: 0, repeats: 0, reversals: 0 };
  let last: { from: string; to: string; card: number } | null = null;
  for (let k = 0; k < maxSteps && !sess.state.won && !sess.isStuck(); k++) {
    let m = sess.planHint();
    if (!m) {
      const x = solve(sess.state, o, { maxNodes: 200_000 });
      if (x.status === 'solved') m = sess.adoptPlan(x.moves);
    }
    m ??= sess.hint();
    if (!m) break;
    if (m.t === 'dealRow') r.deals++;
    const now = m.t === 'move' ? { from: m.from, to: m.to, card: (sess.state.piles[m.from] as number[])[m.index] as number } : null;
    if (now && last && now.card === last.card && now.from === last.to && now.to === last.from) r.reversals++;
    const news = (): string => sess.state.faceUp.join('') + finishedRuns(sess.state);
    const before = news();
    if (!sess.play(m, 'safe')) throw new Error(`illegal hint ${JSON.stringify(m)}`);
    last = news() === before ? now : null;
    const key = boardKey(sess.state);
    if (seen.has(key)) r.repeats++;
    seen.add(key);
  }
  r.won = sess.state.won;
  r.moves = sess.state.moves;
  r.runs = finishedRuns(sess.state);
  return r;
}
