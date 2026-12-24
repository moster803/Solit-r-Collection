/** Yukon's way back out of a dead end (games/yukon/way-back.ts; the generic part: way-back.test.ts). */

import { describe, expect, it } from 'vitest';
import type { Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import type { WayBack } from '../../src/engine/way-back';
import type { YukonOptions } from '../../src/games/yukon/options';
import { TABLEAU, firstFaceUp, hiddenCount } from '../../src/games/yukon/rules';
import { WIN, wayBack } from '../../src/games/yukon/way-back';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { testRng } from './helpers';
import { appHint, classic, followHints, game, move, permuteHidden, russian, yb } from './yukon-helpers';

type S = GameSession<YukonOptions>;
const start = (s: GameState, o = classic): S => new GameSession(game, o, 1, s);

function search(s: S): WayBack | null {
  for (const it = s.searchBack(); ; ) {
    const r = it.next();
    if (r.done) return r.value;
  }
}
/** What the button does: search, take back, show the first move of the other way. */
function goBack(s: S): WayBack | null {
  const w = search(s);
  if (!w) return null;
  expect(s.goBack(w)).toHaveLength(w.back);
  expect(appHint(s)).toEqual(w.moves[0]);
  return w;
}

/**
 * One red 6, two black 5s on a face-down card each: either 5 on the 6 is a dead end for the other.
 * ♥9 can go to and fro between two black tens; every other card lies face down under ♠K.
 */
const fork = (): GameState =>
  yb({ t0: ['#2c', '5s'], t1: ['#2d', '5c'], t2: ['#9c', '6h'], t3: ['#9s', 'Kd'], t4: ['Ks'], t5: ['Kc', '10s', '9h'], t6: ['Kh', '10c'] }, { rest: 't4' });
const A = move('t0', 1, 't2');
const B = move('t1', 1, 't2');
const TO = move('t5', 2, 't6');

describe('Yukon: back from a dead end (constructed board)', () => {
  it('goes back to the fork and leads to the other branch, then says that nothing is left', () => {
    const s = start(fork());
    s.play(TO);
    s.play(A);
    s.play(move('t6', 2, 't5'));
    expect(s.isStuck()).toBe(true);
    expect(s.canGoBack).toBe(true);
    // the ♥9 moves are no news: back to the board before ♠5 went, not further
    expect(goBack(s)).toMatchObject({ back: 2, moves: [B], event: 't1:0', played: [] });
    expect(s.state.moves).toBe(1);
    s.play(B);
    expect(s.isStuck()).toBe(true);
    const before = cloneState(s.state);
    expect(search(s)).toBeNull();
    expect(statesEqual(s.state, before)).toBe(true);
  });

  it('the hint keeps leading to the other branch after a move of the player’s own, not to the solver’s nearest card', () => {
    const s = start(fork());
    expect(appHint(s)).toEqual(A); // the ordinary hint: the branch that ends dead
    s.play(A);
    expect(goBack(s)?.moves).toEqual([B]);
    s.play(TO);
    expect(s.planHint()).toBeNull(); // the plan does not know this board
    expect(appHint(s)).toEqual(B);
    // the player takes the old branch all the same: the goal is over
    s.play(A);
    expect(s.goalHint()).toBeNull();
    expect(s.goal).toBeNull();
  });

  it('is saved with the game: after a reload the hint still points at the other branch, and what was tried is known', () => {
    const s = start(fork());
    s.play(TO);
    s.play(A);
    goBack(s);
    const load = (raw: unknown): S => {
      const l = decodeSession(game, JSON.parse(JSON.stringify(raw)));
      expect(l?.outcome).toBe('replayed');
      return l?.session as S;
    };
    const l = load(encodeSession(s));
    expect(statesEqual(l.state, s.state)).toBe(true);
    expect(l.deadEnds).toEqual(s.deadEnds);
    expect(l.goal).toEqual(s.goal);
    expect([...l.seen]).toEqual([...s.seen]);
    expect(appHint(l)).toEqual(B);
    l.play(B);
    expect(l.isStuck()).toBe(true);
    expect(search(l)).toBeNull();
    // a save without the extra fields (a game without a dead end has none) loads as well
    const { deadEnds, goal, seen, ...plain } = encodeSession(s) as unknown as Record<string, unknown>;
    expect([deadEnds, goal, seen].every((x) => x !== undefined)).toBe(true);
    expect(load(plain).deadEnds).toEqual([]);
    expect('deadEnds' in encodeSession(GameSession.deal(game, 5, classic))).toBe(false);
  });
});

describe('Yukon: back from a dead end with every card face up', () => {
  it('goes back to the last board that can be won and shows the way there, as often as asked', () => {
    // Russisch deal 455: the hints turn every card; then one wrong move spoils the game
    const s = GameSession.deal(game, 455, russian);
    for (let k = 0; k < 100 && hiddenCount(s.state); k++) s.play(appHint(s) as Move, 'safe');
    expect(hiddenCount(s.state)).toBe(0);
    const good = cloneState(s.state);
    const wrong = s.legalMoves().find((m) => {
      const t = start(cloneState(good), russian);
      t.play(m, 'off');
      return t.isStuck();
    }) as Move;
    expect(wrong).toBeDefined();
    for (let k = 0; k < 2; k++) {
      s.play(wrong, 'off');
      expect(s.isStuck()).toBe(true);
      expect(goBack(s)).toMatchObject({ back: 1, event: WIN });
      expect(statesEqual(s.state, good)).toBe(true);
    }
    expect(followHints(s, 'off')).toBe('won');
  });
});

describe('Yukon: way back in real games (hint follower)', () => {
  it('leads out of dead ends to a card that was not turned before, never the same way twice, and wins games that were stuck', () => {
    const n = { straight: 0, stuck: 0, found: 0, trips: 0, won: 0, worstMs: 0 };
    for (const [o, deals] of [
      [classic, 60],
      [russian, 40],
    ] as const) {
      for (let seed = 1; seed <= deals; seed++) {
        const s = GameSession.deal(game, seed, o);
        let end = followHints(s, 'safe');
        if (end === 'won') n.straight++;
        if (end !== 'stuck') continue;
        n.stuck++;
        const offers = new Set<string>();
        for (let k = 0; end === 'stuck'; k++) {
          expect(k).toBeLessThan(60);
          const t0 = performance.now();
          const w = search(s);
          n.worstMs = Math.max(n.worstMs, performance.now() - t0);
          if (!w) break;
          if (!k) n.found++;
          n.trips++;
          s.goBack(w);
          const offer = s.boardKey() + w.event;
          expect(offers.has(offer), `${o.variant} ${seed}, trip ${k}`).toBe(false);
          offers.add(offer);
          // following the hints brings about what was offered, before any other new card
          const h = hiddenCount(s.state);
          if (h) {
            let event = '';
            for (let i = 0; i < 200 && !event; i++) {
              const before = cloneState(s.state);
              expect(s.play(appHint(s) as Move, 'off')).not.toBeNull();
              event = wayBack.events(before, s.state).find((e) => !w.tried.has(e)) ?? '';
            }
            expect(event).toBe(w.event);
          }
          end = followHints(s, 'safe');
        }
        if (end === 'won') n.won++;
      }
    }
    console.log(`[yukon] way back: ${JSON.stringify(n)}`);
    expect(n.found).toBeGreaterThan(20);
    expect(n.won).toBeGreaterThanOrEqual(8);
  });

  it('says nothing about hidden cards: the same offer when the cards still face down are swapped', () => {
    const r = testRng(41);
    let offers = 0;
    let none = 0;
    for (const [o, deals] of [
      [classic, 30],
      [russian, 30],
    ] as const) {
      for (let seed = 1; seed <= deals; seed++) {
        const s = GameSession.deal(game, seed, o);
        if (followHints(s, 'safe') !== 'stuck' || !hiddenCount(s.state)) continue;
        const w = search(s);
        // the cards never seen, permuted on the dead end (the history moves only cards that were face up)
        for (let k = 0; k < 2; k++) {
          const t = new GameSession(game, o, seed, permuteHidden(s.state, r.next), s.history);
          expect(search(t)).toEqual(w);
        }
        if (w) offers++;
        else none++;
      }
    }
    expect(offers).toBeGreaterThan(10);
    expect(none).toBeGreaterThan(5);
  });

  it('events: every face-down card that was turned over, by its place', () => {
    const s = GameSession.deal(game, 3, classic);
    const first = cloneState(s.state);
    const n = hiddenCount(first);
    followHints(s, 'safe');
    const events = wayBack.events(first, s.state);
    expect(events).toHaveLength(n - hiddenCount(s.state));
    for (const e of events) {
      const [t, i] = e.split(':') as [string, string];
      expect(TABLEAU).toContain(t);
      expect(Number(i)).toBeLessThan(firstFaceUp(first, t));
      expect(Number(i)).toBeGreaterThanOrEqual(firstFaceUp(s.state, t));
    }
    expect(wayBack.events(s.state, s.state)).toEqual([]);
  });
});
