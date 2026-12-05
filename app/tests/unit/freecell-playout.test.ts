/**
 * FreeCell property-style tests (a copy of playout.test.ts): random legal playouts on many
 * deals × cell counts × autoplay policies, invariants after every move, the canonical move
 * list against the drop rules, exact undo/redo round trips and save → load replays.
 */

import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import { rankOf, suitOf } from '../../src/engine/card';
import { applyEffects, revertEffects, type Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { freecell, type FreeCellOptions } from '../../src/games/freecell';
import { FOUNDATIONS, FOUNDATION_SUIT, TABLEAU, cellIds, isCell, isTableau } from '../../src/games/freecell/rules';
import { cardsConserved, testRng } from './helpers';
import { opts } from './freecell-helpers';

const OPTION_SETS: FreeCellOptions[] = [opts(4), opts(3), opts(2)];
const POLICIES: AutoPlayPolicy[] = ['off', 'safe', 'always'];

function checkInvariants(session: GameSession<FreeCellOptions>): void {
  const s = session.state;
  expect(cardsConserved(s)).toBe(true);
  expect(freecell.validateState?.(s, session.opts)).toBe(true);
  FOUNDATIONS.forEach((f, i) => {
    (s.piles[f] as number[]).forEach((card, r) => {
      expect(rankOf(card)).toBe(r + 1);
      expect(suitOf(card)).toBe(FOUNDATION_SUIT[i]);
    });
  });
  for (const id of cellIds(session.opts)) expect((s.piles[id] as number[]).length).toBeLessThanOrEqual(1);
  expect(freecell.isWon(s)).toBe(FOUNDATIONS.every((f) => s.piles[f]?.length === 13));
}

/**
 * The canonical form of a legal drop: an empty column → the first empty column, a cell →
 * the first free cell; a whole column onto an empty column means nothing (null).
 */
function canonical(s: GameState, m: Extract<Move, { t: 'move' }>, o: FreeCellOptions): string | null {
  let to = m.to;
  if (isTableau(to) && !(s.piles[to] as number[]).length) {
    if (isTableau(m.from) && m.index === 0) return null;
    to = TABLEAU.find((t) => !(s.piles[t] as number[]).length) as string;
  }
  if (isCell(to)) to = cellIds(o).find((id) => !(s.piles[id] as number[]).length) as string;
  return `${m.from}[${m.index}]→${to}`;
}

function checkMoveList(s: GameState, o: FreeCellOptions): Move[] {
  const listed = freecell.legalMoves(s, o);
  const keys = new Set<string>();
  for (const m of listed) {
    expect(m.t).toBe('move');
    if (m.t !== 'move') continue;
    expect(freecell.isLegal(s, m, o)).toBe(true);
    const k = canonical(s, m, o);
    expect(k).not.toBeNull();
    expect(keys.has(k as string)).toBe(false);
    keys.add(k as string);
  }
  // every legal drop of any run is listed in its canonical form
  const all = new Set<string>();
  for (const from of Object.keys(s.piles)) {
    const n = (s.piles[from] as number[]).length;
    for (let index = 0; index < n; index++) {
      if (!freecell.canPickUp(s, from, index, o)) continue;
      for (const to of Object.keys(s.piles)) {
        if (!freecell.canDrop(s, from, index, to, o)) continue;
        const k = canonical(s, { t: 'move', from, index, to }, o);
        if (k) all.add(k);
      }
    }
  }
  expect([...all].sort()).toEqual([...keys].sort());
  return listed;
}

describe('FreeCell random playouts', () => {
  for (let run = 0; run < 18; run++) {
    const o = OPTION_SETS[run % OPTION_SETS.length] as FreeCellOptions;
    const policy = POLICIES[Math.floor(run / 3) % POLICIES.length] as AutoPlayPolicy;
    const seed = 1 + run * 37;
    it(`deal ${seed}, ${freecell.variantKey(o)}, autoplay ${policy}`, () => {
      const rnd = testRng(run);
      const session = GameSession.deal(freecell, seed, o);
      const initial = cloneState(session.state);
      checkInvariants(session);
      for (let step = 0; step < 200 && !session.state.won; step++) {
        const moves = checkMoveList(session.state, o);
        if (!moves.length) {
          expect(session.isStuck()).toBe(true);
          break;
        }
        // Mostly hints (so games progress), sometimes taps, sometimes anything.
        const hint = session.hint();
        const r = rnd.next();
        const pick = rnd.pick(moves);
        const tap = pick.t === 'move' ? session.tapAction(pick.from, pick.index) : null;
        const m = hint && r < 0.5 ? hint : tap && r < 0.7 ? tap : pick;
        const before = cloneState(session.state);
        const res = session.play(m, policy);
        expect(res).not.toBeNull();
        const after = cloneState(session.state);
        checkInvariants(session);
        // a supermove is ONE effect (plus the engine's move counter)
        const first = res!.entry.steps[0]!;
        expect(first.effects.filter((e) => e.t === 'move').length).toBe(1);
        expect(first.effects.length).toBe(2);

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

      const saved = JSON.parse(JSON.stringify(encodeSession(session)));
      const loaded = decodeSession(freecell, saved);
      expect(loaded?.outcome).toBe('replayed');
      expect(statesEqual(loaded!.session.state, session.state, true)).toBe(true);
      expect(loaded!.session.history.undoCount).toBe(session.history.undoCount);
      expect(loaded!.session.opts).toEqual(o);

      if (!session.state.won) {
        const end = cloneState(session.state);
        const n = session.history.undoCount;
        while (session.undo());
        expect(statesEqual(session.state, initial)).toBe(true);
        for (let i = 0; i < n; i++) session.redo();
        expect(statesEqual(session.state, end)).toBe(true);
      }
    });
  }
});

describe('FreeCell solver-guided games', () => {
  // FreeCell's 'always' plays only safe cards (like 'safe'), so no setting breaks the plan.
  it("following the solver plan wins; 'safe' autoplay of the player never breaks the plan", () => {
    for (const seed of [1, 2, 3, 617]) {
      for (const policy of ['off', 'safe', 'always'] as const) {
        const o = opts(4);
        const session = GameSession.deal(freecell, seed, o);
        const r = freecell.solve!(session.state, o, { maxNodes: 200_000 });
        expect(r.status).toBe('solved');
        if (r.status !== 'solved') continue;
        // Replay the plan, skipping steps the player's autoplay already did.
        for (const m of r.moves) {
          if (session.state.won) break;
          if (!session.isLegal(m)) {
            // only foundation moves may have been taken over by autoplay
            expect(m.t === 'move' && m.to.startsWith('f')).toBe(true);
            continue;
          }
          session.play(m, policy);
        }
        expect(session.state.won).toBe(true);
        expect(freecell.isWon(session.state)).toBe(true);
        // every card reached its foundation exactly once: 52 foundation moves are in the count
        expect(session.state.moves).toBeGreaterThanOrEqual(52);
      }
    }
  });
});
