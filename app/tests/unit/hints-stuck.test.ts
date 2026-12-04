/**
 * Regression tests for the Phase 1a review: hints that loop between a foundation and
 * the tableau, autoplay that undoes a take-back, and false "Keine sinnvollen Züge".
 */

import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import { GameSession } from '../../src/engine/session';
import type { GameState } from '../../src/engine/state';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { cardsToBringIntoPlay, isStuck, searchProgress } from '../../src/games/klondike/analysis';
import { HOLD } from '../../src/games/klondike/rules';
import { board, c } from './helpers';

const o1: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };

/** State from the reviewer's notation: piles + faceUp bit string + recycles. */
function fromDump(piles: Record<string, number[]>, up: string, recycles = 0): GameState {
  const s = board({}, { recycles });
  for (const [id, p] of Object.entries(piles)) s.piles[id] = p.slice();
  for (let i = 0; i < 52; i++) s.faceUp[i] = up[i] === '1' ? 1 : 0;
  return s;
}

const boardKey = (s: GameState): string => JSON.stringify(s.piles) + Array.from(s.faceUp).join('');

/**
 * Follows hints until a card comes into play (hidden, stock or waste), failing if a board
 * repeats. Returns the number of hints followed, or -1 if the hint ran out first.
 */
function followHintsToProgress(sess: GameSession<KlondikeOptions>, policy: AutoPlayPolicy, max = 200): number {
  const start = cardsToBringIntoPlay(sess.state);
  const seen = new Set<string>([boardKey(sess.state)]);
  for (let i = 1; i <= max; i++) {
    const m = sess.hint();
    if (!m) return -1;
    expect(sess.play(m, policy)).not.toBeNull();
    if (cardsToBringIntoPlay(sess.state) < start || sess.state.won) return i;
    const k = boardKey(sess.state);
    expect(seen.has(k), `board repeated after ${i} hints`).toBe(false);
    seen.add(k);
  }
  return -1;
}

describe('hints never loop between foundation and tableau', () => {
  it('seed 5048 position: no progress is possible, so no hint and "stuck" (was an endless f0→t3, t3→f0 loop)', () => {
    const s = fromDump(
      { stock: [11, 36, 33, 8], waste: [28, 24], f0: [0, 1, 2, 3], f1: [26], f2: [], f3: [], t0: [38, 50, 23, 9, 21, 7, 19], t1: [], t2: [12, 37, 10, 22, 47, 20, 6], t3: [49, 32, 5, 17], t4: [13, 35, 48, 30, 42, 15, 40], t5: [27, 25, 34, 39, 45, 31, 43, 29], t6: [51, 46, 4, 18, 44, 16, 41, 14] },
      '1111011101101011110111111010111110000110111101010010',
      2,
    );
    expect(klondike.validateState?.(s, o1)).toBe(true);
    // Taking a card back alone is never worth a single-move hint.
    expect(klondike.hintScore?.(s, { t: 'move', from: 'f0', index: 3, to: 't3' }, o1)).toBe(0);
    const sess = new GameSession(klondike, o1, 5048, s, undefined, { counted: true });
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const m = sess.hint();
      if (!m) break;
      sess.play(m, 'safe');
      const k = boardKey(sess.state);
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    expect(searchProgress(sess.state, o1).kind).toBe('none');
    expect(sess.isStuck()).toBe(true);
    expect(sess.hint()).toBeNull();
  });

  for (const policy of ['off', 'safe', 'always'] as const) {
    it(`take-back plan is followed to the reveal with autoplay "${policy}"`, () => {
      // ♠5 must come down onto 6♥ so 4♥ can leave the hidden 3♥ (no stock: nothing else helps).
      const mk = (): GameState => board({ f0: ['As', '2s', '3s', '4s', '5s'], f1: ['Ah', '2h'], f2: ['Ad', '2d'], t0: ['#Kc', '6h'], t1: ['#3h', '4h'] });
      const sess = new GameSession<KlondikeOptions>(klondike, { ...o1, scoring: 'standard' }, 1, mk(), undefined, { counted: true });
      sess.state.counters.score = 100;
      expect(sess.hint()).toEqual({ t: 'move', from: 'f0', index: 4, to: 't0' });
      expect(followHintsToProgress(sess, policy)).toBeGreaterThan(0);
      expect(sess.state.faceUp[c('3h')]).toBe(1);
    });
  }
});

describe('autoplay never undoes a take-back from a foundation', () => {
  it('"always": the card stays down in the same undo step and after the next move', () => {
    const s = board({ f0: ['As', '2s', '3s', '4s', '5s'], f1: ['Ah', '2h'], f2: ['Ad', '2d'], t0: ['#Kc', '6h'], t1: ['#3h', '4h'] }, { fill: true });
    const sess = new GameSession(klondike, { ...o1, scoring: 'standard' }, 1, s, undefined, { counted: true });
    sess.state.counters.score = 100;
    const r = sess.play({ t: 'move', from: 'f0', index: 4, to: 't0' }, 'always');
    expect(r?.entry.steps.length).toBe(1);
    expect(sess.state.piles.t0).toEqual([c('Kc'), c('6h'), c('5s')]);
    expect(sess.state.moves).toBe(1);
    expect(sess.state.counters[HOLD]).toBe(c('5s') + 1);
    // An unrelated move does not send it up either.
    sess.play({ t: 'draw' }, 'always');
    expect(sess.state.piles.t0).toEqual([c('Kc'), c('6h'), c('5s')]);
    // Building on it releases the hold; when 4♥ and 5♠ are free again, "always" sends them up.
    const r2 = sess.play({ t: 'move', from: 't1', index: 1, to: 't0' }, 'always');
    expect(sess.state.counters[HOLD] ?? 0).toBe(0);
    expect(r2!.entry.steps.length).toBeGreaterThan(1);
    // Undo restores the hold exactly.
    sess.undo();
    expect(sess.state.counters[HOLD]).toBe(c('5s') + 1);
  });

  it('"safe": a safe card taken back is not sent straight back up', () => {
    const s = board({ f0: ['As', '2s', '3s', '4s', '5s'], f1: ['Ah', '2h', '3h', '4h'], f2: ['Ad', '2d', '3d', '4d'], t0: ['#Kc', '6h'] }, { fill: true });
    const sess = new GameSession(klondike, o1, 1, s, undefined, { counted: true });
    const r = sess.play({ t: 'move', from: 'f0', index: 4, to: 't0' }, 'safe');
    expect(r?.entry.steps.length).toBe(1);
    expect(sess.state.piles.t0?.at(-1)).toBe(c('5s'));
    // The player can still put it back up by hand; that clears the hold.
    sess.play({ t: 'move', from: 't0', index: 2, to: 'f0' }, 'safe');
    expect(sess.state.counters[HOLD] ?? 0).toBe(0);
  });

  it('auto-complete ignores the hold', () => {
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const s = board({ f0: ranks.map((r) => r + 's'), f1: ranks.map((r) => r + 'h'), f2: ranks.slice(0, 12).map((r) => r + 'd'), f3: ranks.slice(0, 11).map((r) => r + 'c'), t0: ['Kd', 'Qc'], t1: ['Kc'] });
    const sess = new GameSession(klondike, o1, 1, s, undefined, { counted: true });
    sess.play({ t: 'move', from: 'f0', index: 12, to: 't2' }, 'always'); // king back down, held
    expect(sess.canAutoComplete()).toBe(true);
    expect(sess.autoComplete()?.wonNow).toBe(true);
  });
});

describe('"Keine sinnvollen Züge" only when nothing can be brought into play', () => {
  // Positions where progress needs one or more cards taken back from the foundations
  // (from the reviewer's random-playout probe).
  const cases: { name: string; o: KlondikeOptions; piles: Record<string, number[]>; up: string; rec: number }[] = [
    {
      name: 'seed 5113 (two take-backs)',
      o: { draw: 3, passes: 1, scoring: 'none' },
      piles: { stock: [16, 47, 37], waste: [48, 46, 13, 38, 15, 14, 19, 49, 34, 33, 35, 9, 24, 32, 18, 10, 51], f0: [39], f1: [0, 1, 2, 3], f2: [], f3: [], t0: [29], t1: [30, 22], t2: [4, 42, 27], t3: [26, 5, 21, 44, 17], t4: [20, 12, 45], t5: [25, 31, 8, 36, 23, 11], t6: [7, 40, 28, 43, 41, 50, 6] },
      up: '1111001001110111011100101001010011110011000011101101',
      rec: 0,
    },
    {
      name: 'seed 5090 (two take-backs, then the stock)',
      o: { draw: 1, passes: 'unlimited', scoring: 'none' },
      piles: { stock: [35, 16, 10], waste: [36, 51, 25, 48, 46, 50, 38], f0: [0, 1, 2, 3], f1: [26, 27, 28], f2: [13, 14], f3: [], t0: [20, 45], t1: [12], t2: [32, 44, 17, 42, 15, 40], t3: [39, 8, 31, 49, 22, 47, 33], t4: [24, 5, 34, 21, 11, 23, 9], t5: [19, 7, 18, 4, 29, 41], t6: [6, 37, 43, 30] },
      up: '1111100001011111010010110111111011001010111011111111',
      rec: 1,
    },
    {
      name: 'seed 5153 (all face up, waste left)',
      o: { draw: 3, passes: 'unlimited', scoring: 'none' },
      piles: { stock: [], waste: [34, 2, 33], f0: [13, 14, 15, 16, 17, 18, 19], f1: [39, 40, 41, 42, 43, 44, 45, 46, 47, 48], f2: [26, 27, 28, 29], f3: [0, 1], t0: [], t1: [], t2: [12, 37, 10, 35, 8, 20, 6, 31, 4], t3: [25, 50, 23, 9, 21, 7, 32, 5, 30, 3], t4: [38, 11, 36], t5: [51, 24, 49, 22], t6: [] },
      up: '1111111111111111111111111111111111111111111111111111',
      rec: 2,
    },
    {
      name: 'seed 5240 (three take-backs)',
      o: { draw: 1, passes: 'unlimited', scoring: 'none' },
      piles: { stock: [], waste: [], f0: [13, 14, 15, 16, 17, 18, 19, 20], f1: [0, 1, 2, 3], f2: [26, 27], f3: [39, 40, 41, 42, 43], t0: [51, 24, 10, 22, 47, 33, 6], t1: [12, 37, 49, 35, 8], t2: [38, 11, 36, 48, 34, 46, 32, 44, 30], t3: [25, 50], t4: [23, 31, 28, 4, 29], t5: [45], t6: [5, 9, 21, 7] },
      up: '1111101111111111111111101111011011111111111111111111',
      rec: 2,
    },
    {
      name: 'seed 5278 (take-back, then a waste card goes up)',
      o: { draw: 1, passes: 1, scoring: 'none' },
      piles: { stock: [4], waste: [34, 31, 36, 19, 3, 28, 7, 18, 32, 45, 5, 30, 37, 42], f0: [0, 1, 2], f1: [13, 14], f2: [39, 40], f3: [], t0: [38], t1: [15, 16, 41, 27], t2: [49, 21, 46], t3: [43, 48, 29], t4: [44, 12, 35, 10, 22, 8, 20], t5: [51, 24, 47, 33], t6: [6, 26, 17, 9, 50, 25, 11, 23] },
      up: '1111010110110110101111110101111111101111111001110000',
      rec: 0,
    },
  ];
  for (const k of cases) {
    it(`${k.name}: not stuck, and following the hints reaches progress without repeating a board`, () => {
      const s = fromDump(k.piles, k.up, k.rec);
      expect(klondike.validateState?.(s, k.o)).toBe(true);
      expect(isStuck(s, k.o)).toBe(false);
      for (const policy of ['off', 'safe', 'always'] as const) {
        const sess = new GameSession(klondike, k.o, 1, fromDump(k.piles, k.up, k.rec), undefined, { counted: true });
        expect(followHintsToProgress(sess, policy)).toBeGreaterThan(0);
      }
    });
  }

  it('seed 5113: the plan reveals card 42', () => {
    const k = cases[0]!;
    const sess = new GameSession(klondike, k.o, 1, fromDump(k.piles, k.up, k.rec), undefined, { counted: true });
    followHintsToProgress(sess, 'safe');
    expect(sess.state.faceUp[42]).toBe(1);
  });

  it('the plan is dropped when the player leaves it', () => {
    const k = cases[0]!;
    const sess = new GameSession(klondike, k.o, 1, fromDump(k.piles, k.up, k.rec), undefined, { counted: true });
    const first = sess.hint();
    expect(first).toEqual({ t: 'move', from: 'f1', index: 3, to: 't3' });
    sess.play({ t: 'draw' }, 'safe');
    const next = sess.hint();
    expect(next).not.toBeNull();
    expect(klondike.isLegal(sess.state, next!, k.o)).toBe(true);
  });
});
