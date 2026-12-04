import { describe, expect, it } from 'vitest';
import { History } from '../../src/engine/history';
import { planAutoComplete } from '../../src/engine/autoplay';
import { GameSession } from '../../src/engine/session';
import { cloneState, statesEqual } from '../../src/engine/state';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { board } from './helpers';

const o1: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };

/** Everything on the foundations except the given top cards, which sit in the tableau. */
function nearlyWon(): ReturnType<typeof board> {
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q'];
  return board({
    f0: ranks.map((r) => r + 's'),
    f1: ranks.map((r) => r + 'h'),
    f2: ranks.slice(0, 11).map((r) => r + 'd'),
    f3: ranks.map((r) => r + 'c'),
    t0: ['Kd', 'Qd'],
    t1: ['Ks'],
    t2: ['Kh'],
    waste: ['Kc'],
  });
}

describe('GameSession', () => {
  it('first move reports startedNow once; undo/redo keep the counted flag', () => {
    const s = GameSession.deal(klondike, 42, o1);
    const r1 = s.play({ t: 'draw' });
    expect(r1?.startedNow).toBe(true);
    expect(s.state.started).toBe(true);
    s.undo();
    const r2 = s.play({ t: 'draw' });
    expect(r2?.startedNow).toBe(false);
  });

  it('illegal moves are rejected without side effects', () => {
    const s = GameSession.deal(klondike, 42, o1);
    const before = cloneState(s.state);
    expect(s.play({ t: 'move', from: 't0', index: 0, to: 't0' })).toBeNull();
    expect(s.play({ t: 'recycle' })).toBeNull();
    expect(s.history.undoCount).toBe(0);
    expect(statesEqual(s.state, before)).toBe(true);
  });

  it('moves counter goes up per move (incl. autoplay) and back on undo', () => {
    const s = GameSession.deal(klondike, 42, o1);
    s.play({ t: 'draw' });
    s.play({ t: 'draw' });
    expect(s.state.moves).toBe(2);
    s.undo();
    expect(s.state.moves).toBe(1);
    s.redo();
    expect(s.state.moves).toBe(2);
  });

  it('a new move clears redo', () => {
    const s = GameSession.deal(klondike, 42, o1);
    s.play({ t: 'draw' });
    s.undo();
    expect(s.canRedo).toBe(true);
    s.play({ t: 'draw' });
    expect(s.canRedo).toBe(false);
  });

  it('autoplay moves are grouped with the player move into one undo step', () => {
    const st = board({ t0: ['#5c', 'Ah'], t1: ['3s'], waste: ['2h'], t2: ['As'] });
    const s = new GameSession(klondike, o1, 1, st, new History());
    const before = cloneState(s.state);
    // A♥ goes up by hand; autoplay 'always' then sends 2♥ (waste) and A♠ after it.
    const r = s.play({ t: 'move', from: 't0', index: 1, to: 'f0' }, 'always');
    expect(r).not.toBeNull();
    expect(r!.entry.steps.length).toBeGreaterThan(1);
    expect(s.history.undoCount).toBe(1);
    s.undo();
    expect(statesEqual(s.state, before)).toBe(true);
  });

  it('safe autoplay does not send a card the tableau may still need', () => {
    const st = board({ f0: ['Ah', '2h'], t0: ['4s', '3h'], t1: ['Ac'], t2: ['#9d', '5d'] });
    const s = new GameSession(klondike, o1, 1, st);
    const r = s.play({ t: 'move', from: 't1', index: 0, to: 'f1' }, 'safe');
    // 3♥ needs 2♠ and 2♣ on the foundations to be safe: it stays.
    expect(r!.entry.steps.length).toBe(1);
    expect(s.state.piles.t0?.length).toBe(2);
  });

  it('auto-complete: one undo step, wins, offered only when certain', () => {
    const s = new GameSession(klondike, o1, 1, nearlyWon());
    expect(s.canAutoComplete()).toBe(true);
    const r = s.autoComplete();
    expect(r?.wonNow).toBe(true);
    expect(r?.entry.kind).toBe('auto');
    expect(r?.entry.steps.length).toBe(5);
    expect(s.state.won).toBe(true);
    expect(s.history.undoCount).toBe(1);
    // After a win, undo is blocked (stats were recorded).
    expect(s.canUndo).toBe(false);
    expect(s.undo()).toBeNull();
    expect(s.play({ t: 'draw' })).toBeNull();
  });

  it('auto-complete is not offered with hidden tableau cards or an unreachable stock card', () => {
    const hidden = board({ t0: ['#Ks', 'Qh'] }, { fill: true });
    expect(new GameSession(klondike, o1, 1, hidden).canAutoComplete()).toBe(false);
    // Draw 3 with one pass: cards buried in the stock can never be reached.
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const st = board({
      f0: ranks.map((r) => r + 's'),
      f1: ranks.map((r) => r + 'h'),
      f2: ranks.map((r) => r + 'd'),
      f3: ['Ac', '2c', '3c', '4c', '5c', '6c', '7c', '8c', '9c', '10c'],
      stock: ['Qc', 'Jc', 'Kc'], // draw 3 shows Q♣ on top of J♣
    });
    const o: KlondikeOptions = { draw: 3, passes: 1, scoring: 'none' };
    expect(planAutoComplete(klondike, st, o)).toBeNull();
    expect(new GameSession(klondike, o, 1, st).canAutoComplete()).toBe(false);
    // With draw 1 it works.
    expect(new GameSession(klondike, o1, 1, cloneState(st)).canAutoComplete()).toBe(true);
  });

  it('hint and movesFrom', () => {
    const s = new GameSession(klondike, o1, 1, board({ t0: ['#2c', '7h'], t1: ['8s'], t2: ['8c'] }));
    expect(s.hint()).toEqual({ t: 'move', from: 't0', index: 1, to: 't1' });
    expect(s.movesFrom('t0', 1).map((m) => (m.t === 'move' ? m.to : ''))).toEqual(['t1', 't2']);
    expect(s.movesFrom('t0', 0)).toEqual([]);
  });

  it('score() includes the standard time bonus on a win', () => {
    const o: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'standard' };
    const st = nearlyWon();
    st.counters.score = 100;
    const s = new GameSession(klondike, o, 1, st);
    s.state.timeMs = 100_000;
    s.autoComplete();
    expect(s.score()).toBe(100 + 5 * 10 + 7000);
  });
});
