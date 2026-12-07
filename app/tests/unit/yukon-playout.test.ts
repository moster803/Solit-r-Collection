/**
 * Yukon property-style playouts (docs/analyse/yukon-erfolge.md §18.1): 200 random deals per
 * variant, played through a GameSession with taps, random legal moves and now and then a hint,
 * under every autoplay policy. After every move: all 52 cards once, `validateState`, the face-down
 * structure, every listed move legal, the move counter; undo/redo restore the exact boards; the
 * save (`encodeSession`) loads back by replay (`decodeSession`) to the same board and history.
 */

import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import { applyEffects, revertEffects, type Effect, type Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { deal } from '../../src/games/yukon/deal';
import type { YukonOptions } from '../../src/games/yukon/options';
import { FOUNDATIONS, HOLD, TABLEAU, heldCard, isLegal, validateState } from '../../src/games/yukon/rules';
import { cardsConserved, testRng } from './helpers';
import { classic, game, russian } from './yukon-helpers';

function checkInvariants(s: GameState, o: YukonOptions): void {
  expect(cardsConserved(s, 52)).toBe(true);
  expect(validateState(s)).toBe(true);
  for (const f of FOUNDATIONS) for (const c of s.piles[f] as number[]) expect(s.faceUp[c]).toBe(1);
  for (const t of TABLEAU) {
    const p = s.piles[t] as number[];
    if (p.length) expect(s.faceUp[p[p.length - 1] as number]).toBe(1);
  }
  const h = heldCard(s);
  if (h !== null) expect(Object.values(s.piles).some((p) => p.includes(h))).toBe(true);
  expect(s.counters[HOLD]).toBeGreaterThanOrEqual(0);
  for (const m of game.legalMoves(s, o)) expect(isLegal(s, m, o), JSON.stringify(m)).toBe(true);
  expect(game.isWon(s)).toBe(FOUNDATIONS.every((f) => (s.piles[f] as number[]).length === 13));
}

const POLICIES: readonly AutoPlayPolicy[] = ['off', 'safe', 'always'];

describe('Yukon playouts', () => {
  for (const o of [classic, russian]) {
    it(`${o.variant}: 200 deals through GameSession (taps, random moves, hints), invariants, undo/redo, save → load replay`, () => {
      const r = testRng(o.variant === 'classic' ? 1 : 2);
      let moves = 0;
      let wins = 0;
      let hints = 0;
      let flips = 0;
      for (let g = 0; g < 200; g++) {
        const seed = 1 + r.int(1_000_000);
        const policy = POLICIES[g % 3] as AutoPlayPolicy;
        const ses = GameSession.deal(game, seed, o);
        const initial = cloneState(ses.state);
        checkInvariants(ses.state, o);
        for (let k = 0; k < 120 && !ses.state.won; k++) {
          let m: Move | null = null;
          const x = r.next();
          if (x < 0.08) {
            m = ses.hint();
            if (m) hints++;
          } else if (x < 0.55) {
            // a tap on a random face-up column card
            const t = r.pick(TABLEAU);
            const p = ses.state.piles[t] as number[];
            if (p.length) m = ses.tapAction(t, r.int(p.length));
          }
          if (!m) {
            const ms = ses.legalMoves();
            if (!ms.length) break;
            m = r.pick(ms);
          }
          const before = cloneState(ses.state);
          const res = ses.play(m, policy);
          expect(res, JSON.stringify(m)).not.toBeNull();
          if (!res) break;
          moves++;
          const effects: Effect[] = res.entry.steps.flatMap((st) => st.effects);
          flips += effects.filter((e) => e.t === 'flip').length;
          checkInvariants(ses.state, o);
          // effects revert to the board before and re-apply to the board after
          const after = cloneState(ses.state);
          const probe = cloneState(after);
          revertEffects(probe, effects);
          expect(statesEqual(probe, before)).toBe(true);
          applyEffects(probe, effects);
          expect(statesEqual(probe, after)).toBe(true);
          if (!ses.state.won && r.next() < 0.1) {
            ses.undo();
            expect(statesEqual(ses.state, before)).toBe(true);
            ses.redo();
            expect(statesEqual(ses.state, after)).toBe(true);
          }
        }
        if (ses.state.won) wins++;
        // save → load replays to the same board, history and options
        const saved = JSON.parse(JSON.stringify(encodeSession(ses))) as unknown;
        const loaded = decodeSession(game, saved);
        expect(loaded?.outcome).toBe('replayed');
        expect(statesEqual(loaded!.session.state, ses.state, true)).toBe(true);
        expect(loaded!.session.history.undoCount).toBe(ses.history.undoCount);
        expect(loaded!.session.opts).toEqual(o);
        // undo everything back to the deal, redo everything forward
        if (!ses.state.won) {
          const end = cloneState(ses.state);
          const n = ses.history.undoCount;
          while (ses.undo());
          expect(statesEqual(ses.state, initial)).toBe(true);
          for (let i = 0; i < n; i++) ses.redo();
          expect(statesEqual(ses.state, end)).toBe(true);
        }
      }
      console.log(`[yukon] playout ${o.variant}: 200 deals, ${moves} moves, ${flips} cards turned, ${hints} hints, ${wins} won`);
      // Russisch blocks early in most deals (few legal moves): fewer moves there
      expect(moves).toBeGreaterThan(200 * (o.variant === 'classic' ? 20 : 8));
      expect(flips).toBeGreaterThan(200 * (o.variant === 'classic' ? 3 : 1));
    });
  }

  it('random legal play from the deal: exact undo back to the deal with the engine’s effects', () => {
    for (const o of [classic, russian]) {
      const r = testRng(o.variant === 'classic' ? 3 : 4);
      for (let g = 0; g < 40; g++) {
        const seed = 1 + r.int(1_000_000);
        const s = deal(seed, o);
        const log: Effect[][] = [];
        for (let k = 0; k < 150; k++) {
          const ms = game.legalMoves(s, o);
          if (!ms.length || game.isWon(s)) break;
          log.push(game.apply(s, r.pick(ms), o));
          checkInvariants(s, o);
        }
        for (let i = log.length - 1; i >= 0; i--) revertEffects(s, log[i] as Effect[]);
        expect(statesEqual(s, deal(seed, o))).toBe(true);
      }
    }
  });
});
