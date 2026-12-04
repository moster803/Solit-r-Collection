/**
 * Property-style tests: random legal playouts on many seeds and option sets, checking
 * invariants after every move, exact undo/redo round-trips and replay determinism.
 */

import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import { applyEffects, revertEffects } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, statesEqual } from '../../src/engine/state';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { FOUNDATIONS } from '../../src/games/klondike/rules';
import { searchProgress } from '../../src/games/klondike/analysis';
import { rankOf, suitOf } from '../../src/engine/card';
import { cardsConserved, testRng } from './helpers';

const OPTION_SETS: KlondikeOptions[] = [
  { draw: 1, passes: 'unlimited', scoring: 'none' },
  { draw: 3, passes: 'unlimited', scoring: 'standard' },
  { draw: 3, passes: 3, scoring: 'cash' },
  { draw: 1, passes: 1, scoring: 'standard' },
];
const POLICIES: AutoPlayPolicy[] = ['off', 'safe', 'always'];

function checkInvariants(session: GameSession<KlondikeOptions>): void {
  const s = session.state;
  expect(cardsConserved(s)).toBe(true);
  expect(klondike.validateState?.(s, session.opts)).toBe(true);
  for (const f of FOUNDATIONS) {
    const p = s.piles[f] as number[];
    p.forEach((card, i) => {
      expect(rankOf(card)).toBe(i + 1);
      expect(suitOf(card)).toBe(suitOf(p[0] as number));
    });
  }
  expect(klondike.isWon(s)).toBe(FOUNDATIONS.every((f) => s.piles[f]?.length === 13));
}

describe('random playouts', () => {
  for (let run = 0; run < 24; run++) {
    const opts = OPTION_SETS[run % OPTION_SETS.length] as KlondikeOptions;
    const policy = POLICIES[run % POLICIES.length] as AutoPlayPolicy;
    it(`seed ${1000 + run}, ${klondike.variantKey(opts)}, autoplay ${policy}`, () => {
      const rnd = testRng(run);
      const session = GameSession.deal(klondike, 1000 + run, opts);
      const initial = cloneState(session.state);
      checkInvariants(session);
      for (let step = 0; step < 250 && !session.state.won; step++) {
        const moves = session.legalMoves();
        for (const m of moves) {
          expect(klondike.isLegal(session.state, m, opts)).toBe(true);
          if (m.t === 'move') expect(klondike.canDrop(session.state, m.from, m.index, m.to, opts)).toBe(true);
        }
        if (!moves.length) break;
        // Mostly productive moves (so games progress), sometimes anything.
        const hint = session.hint();
        const m = hint && rnd.next() < 0.6 ? hint : rnd.pick(moves);
        const before = cloneState(session.state);
        const res = session.play(m, policy);
        expect(res).not.toBeNull();
        const after = cloneState(session.state);
        checkInvariants(session);

        // Effects revert exactly and re-apply exactly.
        const effects = res!.entry.steps.flatMap((st) => st.effects);
        const probe = cloneState(after);
        revertEffects(probe, effects);
        expect(statesEqual(probe, before)).toBe(true);
        applyEffects(probe, effects);
        expect(statesEqual(probe, after)).toBe(true);

        if (!session.state.won && rnd.next() < 0.2) {
          session.undo();
          expect(statesEqual(session.state, before)).toBe(true);
          session.redo();
          expect(statesEqual(session.state, after)).toBe(true);
        }
      }

      // Save → load replays to the identical board with the same history depth.
      const saved = JSON.parse(JSON.stringify(encodeSession(session)));
      const loaded = decodeSession(klondike, saved);
      expect(loaded?.outcome).toBe('replayed');
      expect(statesEqual(loaded!.session.state, session.state, true)).toBe(true);
      expect(loaded!.session.history.undoCount).toBe(session.history.undoCount);

      // Undo everything returns to the deal; redo everything returns to the end.
      if (!session.state.won) {
        const end = cloneState(session.state);
        const n = session.history.undoCount;
        while (session.undo());
        expect(statesEqual(session.state, initial)).toBe(true);
        for (let i = 0; i < n; i++) session.redo();
        expect(statesEqual(session.state, end)).toBe(true);
      }
    }, 20_000); // hints run a bounded search in positions without a direct productive move
  }
});

describe('greedy solver smoke test', () => {
  it('some deals are won by following hints + autoplay, and auto-complete finishes them', () => {
    let wins = 0;
    let autoCompleted = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const session = GameSession.deal(klondike, seed, { draw: 1, passes: 'unlimited', scoring: 'none' });
      for (let i = 0; i < 400 && !session.state.won; i++) {
        if (session.canAutoComplete()) {
          const undoBefore = session.history.undoCount;
          const r = session.autoComplete();
          expect(r?.wonNow).toBe(true);
          expect(session.history.undoCount).toBe(undoBefore + 1); // ONE undo step
          autoCompleted++;
          break;
        }
        const m = session.hint();
        if (!m) {
          // No hint means stuck, unless the progress search ran out of budget.
          expect(session.isStuck() || searchProgress(session.state, session.opts).kind === 'unknown').toBe(true);
          break;
        }
        session.play(m, 'safe');
      }
      if (session.state.won) wins++;
    }
    expect(wins).toBeGreaterThan(3);
    expect(autoCompleted).toBeGreaterThan(0);
  });
});
