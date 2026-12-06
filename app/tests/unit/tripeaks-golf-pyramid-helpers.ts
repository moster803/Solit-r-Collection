/**
 * Test helpers shared by the quick games' tests (TriPeaks, Golf, Pyramide): golden card
 * notation, a cast to GameModule (the modules are typed GameModule since Phase 6 integration), a board
 * builder, and the property playout used by the three playout tests (invariants, exact undo /
 * redo, save → load replay, hint legality and plans).
 */

import { expect } from 'vitest';
import { applyEffects, revertEffects, type Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, createState, statesEqual, type GameState, type PileId } from '../../src/engine/state';
import type { CardId } from '../../src/engine/card';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import type { GameModule } from '../../src/games/types';
import { cardsConserved, testRng } from './helpers';
import { golden, goldenName } from './spider-helpers';

export { golden, goldenName };

/** The quick modules as plain GameModules for the engine (GameSession, applyMove, saves). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function asGame<O extends object>(m: any): GameModule<O> {
  return m as GameModule<O>;
}

/** Minimal shape of a quick module the helpers need. */
export interface QuickLike<O extends object> {
  isOver(s: GameState, o: O): boolean;
  chain(s: GameState, o: O): number;
}

/**
 * Builds a 52-card state from golden notation: `{ p3: ['QH'], waste: ['5C'] }`. Cards prefixed
 * with '#' are face down; others face up except on `stock`. Cards not mentioned go to the
 * bottom of `rest` (default 'stock'; face down there, face up anywhere else).
 */
export function build(pileIds: readonly PileId[], spec: Partial<Record<PileId, string[]>>, o: { rest?: PileId; counters?: Record<string, number> } = {}): GameState {
  const s = createState(52, pileIds);
  const used = new Set<CardId>();
  for (const [pile, cards] of Object.entries(spec)) {
    if (!cards) continue;
    const p = s.piles[pile];
    if (!p) throw new Error(`no pile ${pile}`);
    for (const raw of cards) {
      const down = raw.startsWith('#');
      const id = golden(down ? raw.slice(1) : raw);
      if (used.has(id)) throw new Error(`duplicate ${raw}`);
      used.add(id);
      p.push(id);
      s.faceUp[id] = pile === 'stock' || down ? 0 : 1;
    }
  }
  const rest: CardId[] = [];
  const restPile = o.rest ?? 'stock';
  for (let i = 0; i < 52; i++) {
    if (used.has(i)) continue;
    rest.push(i);
    s.faceUp[i] = restPile === 'stock' ? 0 : 1;
  }
  (s.piles[restPile] as CardId[]).unshift(...rest);
  Object.assign(s.counters, o.counters ?? {});
  return s;
}

/** Names of a pile's cards (golden notation, bottom first). */
export const names = (s: GameState, id: PileId): string[] => (s.piles[id] ?? []).map(goldenName);

export interface PlayoutResult {
  won: boolean;
  over: boolean;
  moves: number;
}

/**
 * One property playout through GameSession: a mix of hints and random legal moves. After every
 * move: 52 cards once, validateState, every listed move legal (and canDrop for 'move'), effects
 * revert and re-apply exactly, now and then undo/redo; isOver agrees with `overCheck`; a hint
 * exists exactly while the game is neither won nor over. At the end: save → load replays to the
 * same board, undo everything returns to the deal and redo everything back.
 */
export function quickPlayout<O extends object>(
  module: unknown,
  seed: number,
  o: O,
  opts: { randomShare: number; maxSteps: number; overCheck: (s: GameState, legal: Move[]) => boolean; check?: (s: GameState) => void },
): PlayoutResult {
  const game = asGame<O>(module);
  const quick = module as QuickLike<O>;
  const rnd = testRng(seed * 7 + 3);
  const session = GameSession.deal(game, seed, o);
  const initial = cloneState(session.state);
  let over = false;
  for (let step = 0; step < opts.maxSteps && !session.state.won; step++) {
    const s = session.state;
    expect(cardsConserved(s)).toBe(true);
    expect(game.validateState?.(s, o)).toBe(true);
    opts.check?.(s);
    const moves = game.legalMoves(s, o);
    for (const m of moves) {
      expect(game.isLegal(s, m, o), JSON.stringify(m)).toBe(true);
      if (m.t === 'move') expect(game.canDrop(s, m.from, m.index, m.to, o)).toBe(true);
    }
    over = quick.isOver(s, o);
    expect(over).toBe(opts.overCheck(s, moves));
    const hint = session.hint();
    if (over) {
      expect(hint).toBeNull();
      break;
    }
    expect(hint, 'a hint while the game goes on').not.toBeNull();
    expect(session.isLegal(hint as Move)).toBe(true);
    const m = rnd.next() < opts.randomShare ? rnd.pick(moves) : (hint as Move);
    const before = cloneState(s);
    const res = session.play(m);
    expect(res, JSON.stringify(m)).not.toBeNull();
    const after = cloneState(session.state);
    const effects = res!.entry.steps.flatMap((st) => st.effects);
    const probe = cloneState(after);
    revertEffects(probe, effects);
    expect(statesEqual(probe, before)).toBe(true);
    applyEffects(probe, effects);
    expect(statesEqual(probe, after)).toBe(true);
    expect(quick.chain(session.state, o)).toBe(session.state.counters.chain ?? 0);
    if (!session.state.won && rnd.next() < 0.15) {
      session.undo();
      expect(statesEqual(session.state, before)).toBe(true);
      session.redo();
      expect(statesEqual(session.state, after)).toBe(true);
    }
  }
  const s = session.state;
  expect(cardsConserved(s)).toBe(true);
  expect(game.validateState?.(s, o)).toBe(true);
  const won = s.won;
  if (won) expect(game.isWon(s)).toBe(true);
  // save → load replays to the identical board
  const saved = JSON.parse(JSON.stringify(encodeSession(session)));
  const loaded = decodeSession(game, saved);
  expect(loaded?.outcome).toBe('replayed');
  expect(statesEqual(loaded!.session.state, s, true)).toBe(true);
  expect(loaded!.session.history.undoCount).toBe(session.history.undoCount);
  if (!won) {
    const end = cloneState(s);
    const n = session.history.undoCount;
    while (session.undo());
    expect(statesEqual(session.state, initial)).toBe(true);
    for (let i = 0; i < n; i++) session.redo();
    expect(statesEqual(session.state, end)).toBe(true);
  }
  return { won, over, moves: s.moves };
}

/** Plays a whole game by following `hint()` only. Returns the moves played and the outcome. */
export function hintGame<O extends object>(module: unknown, seed: number, o: O, times?: number[]): { moves: Move[]; won: boolean; over: boolean } {
  const game = asGame<O>(module);
  const quick = module as QuickLike<O>;
  const session = GameSession.deal(game, seed, o);
  const moves: Move[] = [];
  for (let k = 0; k < 400 && !session.state.won; k++) {
    if (quick.isOver(session.state, o)) break;
    const t0 = performance.now();
    const m = session.hint();
    if (times) times.push(performance.now() - t0);
    if (!m) break;
    moves.push(m);
    session.play(m);
  }
  return { moves, won: session.state.won, over: quick.isOver(session.state, o) };
}

/** Median and 95th percentile of a list of numbers. */
export function quantiles(xs: number[]): { median: number; p95: number; max: number } {
  const a = xs.slice().sort((x, y) => x - y);
  const at = (q: number): number => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
  return { median: at(0.5), p95: at(0.95), max: a[a.length - 1] ?? 0 };
}

/**
 * Plays a random number of random legal moves (no draw bias) from deal `seed`, stopping early
 * when won or over. For blindness tests: random positions in mid-game.
 */
export function randomPosition<O extends object>(module: unknown, seed: number, o: O, steps: number): GameState {
  const game = asGame<O>(module);
  const quick = module as QuickLike<O>;
  const rnd = testRng(seed);
  const s = game.deal(seed, o);
  for (let k = 0; k < steps; k++) {
    if (game.isWon(s) || quick.isOver(s, o)) break;
    const moves = game.legalMoves(s, o);
    const removals = moves.filter((m) => m.t === 'move');
    const m = removals.length && rnd.next() < 0.7 ? rnd.pick(removals) : rnd.pick(moves);
    game.apply(s, m, o);
    if (game.isWon(s)) s.won = true;
  }
  return s;
}

/** Copy of `s` where the cards at the given (pile, index) slots are randomly permuted among themselves. */
export function permuteHidden(s: GameState, slots: readonly { pile: PileId; index: number }[], seed: number): GameState {
  const t = cloneState(s);
  const rnd = testRng(seed);
  const cards = slots.map((x) => (s.piles[x.pile] as CardId[])[x.index] as CardId);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = rnd.int(i + 1);
    [cards[i], cards[j]] = [cards[j] as CardId, cards[i] as CardId];
  }
  slots.forEach((x, k) => {
    const c = cards[k] as CardId;
    (t.piles[x.pile] as CardId[])[x.index] = c;
    t.faceUp[c] = 0;
  });
  return t;
}
