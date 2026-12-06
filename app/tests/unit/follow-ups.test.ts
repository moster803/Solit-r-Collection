/** Forced follow-ups (GameModule.followUp, Step.follow) and uncounted moves: engine, session, saves. */
import { describe, expect, it } from 'vitest';
import { MAX_FOLLOW_UPS, drainFollowUps, planAutoComplete } from '../../src/engine/autoplay';
import { applyMove, type Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, statesEqual } from '../../src/engine/state';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { COLLECT, fakeFollowGame, fakeGame } from './fake-game';

const o = { level: 1 as const };
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
/** a[1] → b: b then holds 2 cards, so the follow-up takes both home. */
const FILL_B = mv('a', 1, 'b');

describe('applyMove count option', () => {
  it('count: false applies the move without a moves effect and keeps the counter', () => {
    const g = fakeGame();
    const s = g.deal(1, o);
    const counted = applyMove(g, s, mv('a', 1, 'b'), o);
    expect(s.moves).toBe(1);
    expect(counted.effects.at(-1)).toEqual({ t: 'moves', from: 0, to: 1 });
    const free = applyMove(g, s, mv('b', 1, 'home'), o, { count: false });
    expect(s.moves).toBe(1);
    expect(free.effects.some((e) => e.t === 'moves')).toBe(false);
    expect(s.piles.home).toEqual([1]);
    // explicit count: true is the default behaviour
    applyMove(g, s, mv('a', 0, 'home'), o, { count: true });
    expect(s.moves).toBe(2);
  });
});

describe('drainFollowUps', () => {
  it('games without the hook: always none', () => {
    const g = fakeGame();
    const s = g.deal(1, o);
    expect(drainFollowUps(g, s, o)).toEqual([]);
  });

  it('applies follow-ups as uncounted steps marked follow until there is none', () => {
    const g = fakeFollowGame();
    const s = g.deal(1, o);
    applyMove(g, s, FILL_B, o);
    const steps = drainFollowUps(g, s, o);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.follow).toBe(true);
    expect(steps[0]?.move).toEqual(COLLECT);
    expect(steps[0]?.effects.some((e) => e.t === 'moves')).toBe(false);
    expect(s.piles.home).toEqual([2, 1]);
    expect(s.moves).toBe(1);
    expect(drainFollowUps(g, s, o)).toEqual([]); // nothing left
  });

  it('stops at an illegal follow-up and at the cap', () => {
    const illegal = fakeFollowGame({ followUp: () => mv('b', 5, 'home') });
    expect(drainFollowUps(illegal, illegal.deal(1, o), o)).toEqual([]);
    // a follow-up that never ends (a card going back and forth): capped
    const loop = fakeFollowGame({ followUp: (s) => ((s.piles.a ?? []).length ? mv('a', (s.piles.a ?? []).length - 1, 'b') : mv('b', (s.piles.b ?? []).length - 1, 'a')) });
    const s = loop.deal(1, o);
    const steps = drainFollowUps(loop, s, o);
    expect(steps).toHaveLength(MAX_FOLLOW_UPS);
    expect(steps.every((st) => st.follow)).toBe(true);
    expect(s.moves).toBe(0);
  });

  it('stops once the game is won', () => {
    // every card goes home one by one; a won board gets no further follow-up
    const calls: number[] = [];
    const g = fakeFollowGame({
      followUp: (s) => {
        calls.push((s.piles.home ?? []).length);
        for (const p of ['a', 'b']) {
          const n = (s.piles[p] ?? []).length;
          if (n) return mv(p, n - 1, 'home');
        }
        return mv('home', 0, 'a'); // would be illegal anyway, but it must not even be asked
      },
    });
    const s = g.deal(1, o);
    const steps = drainFollowUps(g, s, o);
    expect(steps).toHaveLength(3);
    expect(g.isWon(s)).toBe(true);
    expect(calls).toEqual([0, 1, 2]);
  });
});

describe('session with follow-ups', () => {
  it('play: the follow-ups are part of the entry, not counted; undo/redo restore both as one step', () => {
    const g = fakeFollowGame();
    const ss = GameSession.deal(g, 1, o);
    const start = cloneState(ss.state);
    const r = ss.play(FILL_B);
    expect(r?.entry.steps.map((st) => !!st.follow)).toEqual([false, true]);
    expect(ss.state.moves).toBe(1);
    expect(ss.state.piles).toEqual({ a: [0], b: [], home: [2, 1] });
    const after = cloneState(ss.state);
    ss.undo();
    expect(statesEqual(ss.state, start)).toBe(true);
    expect(ss.state.moves).toBe(0);
    ss.redo();
    expect(statesEqual(ss.state, after)).toBe(true);
    expect(ss.history.undoCount).toBe(1);
  });

  it('a follow-up that wins the game sets wonNow', () => {
    const g = fakeFollowGame();
    const ss = GameSession.deal(g, 1, o);
    expect(ss.play(mv('a', 1, 'home'))?.wonNow).toBe(false); // home [1]
    // b [2, 0] → the follow-up takes both home: 3 cards, won
    const r = ss.play(mv('a', 0, 'b'));
    expect(r?.wonNow).toBe(true);
    expect(r?.entry.steps.at(-1)?.follow).toBe(true);
    expect(ss.state.won).toBe(true);
    expect(ss.state.moves).toBe(2);
  });

  it('autoplay moves get their follow-ups too', () => {
    const g = fakeFollowGame({ autoMove: (s) => ((s.piles.a ?? []).length === 2 ? null : (s.piles.a ?? []).length ? mv('a', 0, 'b') : null) });
    const ss = GameSession.deal(g, 1, o);
    // player: a[1] → home; autoplay: a[0] → b (b [2, 0]) → follow-up takes b home
    const r = ss.play(mv('a', 1, 'home'), 'always');
    expect(r?.entry.steps.map((st) => (st.follow ? 'follow' : 'move'))).toEqual(['move', 'move', 'follow']);
    expect(r?.wonNow).toBe(true);
    expect(ss.state.moves).toBe(2);
  });

  it('auto-complete simulates and plays the follow-ups after every move', () => {
    // runner: a's top to b while a has cards, then b's top home
    const step = (s: { piles: Record<string, number[]> }): Move | null => {
      const a = s.piles.a ?? [];
      if (a.length) return mv('a', a.length - 1, 'b');
      const b = s.piles.b ?? [];
      return b.length ? mv('b', b.length - 1, 'home') : null;
    };
    const g = fakeFollowGame({ canAutoComplete: () => true, autoCompleteStep: step });
    const plan = planAutoComplete(g, g.deal(1, o), o);
    // a[1] → b (b full → home), a[0] → b, b[0] → home: the plan lists only the runner's moves
    expect(plan).toEqual([mv('a', 1, 'b'), mv('a', 0, 'b'), mv('b', 0, 'home')]);
    const ss = GameSession.deal(g, 1, o);
    const r = ss.autoComplete();
    expect(r?.entry.kind).toBe('auto');
    expect(r?.entry.steps.map((st) => !!st.follow)).toEqual([false, true, false, false]);
    expect(r?.wonNow).toBe(true);
    expect(ss.state.moves).toBe(3);
  });

  it('a hint plan is simulated with follow-ups, so the board stays on the plan', () => {
    const g = fakeFollowGame();
    const ss = GameSession.deal(g, 1, o);
    const next = mv('a', 0, 'home');
    expect(ss.adoptPlan([FILL_B, next])).toEqual(FILL_B);
    ss.play(FILL_B); // the follow-up empties b
    expect(ss.planHint()).toEqual(next);
  });

  it('a plan move that is only legal without the follow-up is rejected', () => {
    const g = fakeFollowGame();
    const ss = GameSession.deal(g, 1, o);
    // after FILL_B and its follow-up, b is empty: b[1] → a is not a legal move any more
    expect(ss.adoptPlan([FILL_B, mv('b', 1, 'a')])).toBeNull();
  });
});

describe('saves with follow-ups', () => {
  it('follow steps are not stored; loading re-derives them (log and redo)', () => {
    const g = fakeFollowGame();
    const ss = GameSession.deal(g, 1, o);
    ss.play(FILL_B);
    ss.play(mv('a', 0, 'b'));
    ss.undo();
    const saved = encodeSession(ss, 0);
    expect(saved.v).toBe(1);
    expect(saved.log).toEqual([{ m: [FILL_B] }]);
    expect(saved.redo).toEqual([{ m: [mv('a', 0, 'b')] }]);
    expect(saved.base).toBeUndefined(); // the base is the fresh deal: the follow-up was reverted too
    const loaded = decodeSession(g, JSON.parse(JSON.stringify(saved)));
    expect(loaded?.outcome).toBe('replayed');
    const s2 = loaded!.session;
    expect(statesEqual(s2.state, ss.state)).toBe(true);
    const undo = s2.history.undoEntries();
    expect(undo).toHaveLength(1);
    expect(undo[0]?.steps.map((st) => !!st.follow)).toEqual([false, true]);
    expect(s2.state.moves).toBe(1);
    // the redo entry is playable after load
    s2.redo();
    expect(s2.state.piles).toEqual({ a: [], b: [0], home: [2, 1] });
    s2.undo();
    s2.undo();
    expect(statesEqual(s2.state, g.deal(1, o))).toBe(true);
  });

  it('an entry made of a player move and its follow-ups saves the player move only', () => {
    const g = fakeFollowGame();
    const ss = GameSession.deal(g, 1, o);
    ss.play(FILL_B);
    const saved = encodeSession(ss, 0);
    expect(saved.log.every((e) => e.m.length === 1)).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('"follow"');
  });
});
