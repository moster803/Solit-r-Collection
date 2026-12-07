/** lineMaxChain with the real TriPeaks module (docs/analyse/yukon-erfolge.md §14.2). */
import { describe, expect, it } from 'vitest';
import { lineMaxChain } from '../../src/achievements';
import { GameSession } from '../../src/engine/session';
import { restoreEffect } from '../../src/engine/moves';
import { cloneState } from '../../src/engine/state';
import type { HistoryEntry } from '../../src/engine/history';
import { tripeaks } from '../../src/games/tripeaks';
import { klondike } from '../../src/games/klondike';

/** A hint follower's line on deal `seed`, recording the chain after every move. */
function line(seed: number, n = 200): { session: GameSession<object>; max: number } {
  const o = tripeaks.normalizeOptions(undefined);
  const s = GameSession.deal(tripeaks as never, seed, o) as GameSession<object>;
  let max = 0;
  for (let i = 0; i < n && !s.state.won && !tripeaks.isOver?.(s.state, o); i++) {
    const m = s.hint() ?? s.legalMoves()[0];
    if (!m) break;
    s.play(m, 'off');
    max = Math.max(max, tripeaks.chain?.(s.state, o) ?? 0);
  }
  return { session: s, max };
}

describe('lineMaxChain', () => {
  it('replays the line and finds its longest chain (several deals)', () => {
    let longest = 0;
    for (const seed of [1, 2, 3, 617, 4711]) {
      const { session, max } = line(seed);
      const got = lineMaxChain(tripeaks, seed, session.opts as never, session.history.undoEntries(), session.state);
      expect(got, `deal ${seed}`).toBe(max);
      longest = Math.max(longest, got);
    }
    // the deals above do build chains (the test means something)
    expect(longest).toBeGreaterThanOrEqual(3);
  });

  it('taken-back moves are not part of the line', () => {
    const { session, max } = line(617, 12);
    const before = lineMaxChain(tripeaks, 617, session.opts as never, session.history.undoEntries(), session.state);
    expect(before).toBe(max);
    session.undoMany(session.history.undoEntries().length);
    expect(lineMaxChain(tripeaks, 617, session.opts as never, session.history.undoEntries(), session.state)).toBe(0);
  });

  it('stops at a legacy entry or an illegal step with what it has; the final board always counts', () => {
    const { session } = line(2, 40);
    const o = session.opts as never;
    const entries = session.history.undoEntries();
    const s0 = tripeaks.deal(2, o);
    const legacy: HistoryEntry = { kind: 'legacy', steps: [{ move: { t: 'custom', name: 'legacy-undo' }, effects: [restoreEffect(s0, cloneState(s0))] }] };
    expect(lineMaxChain(tripeaks, 2, o, [legacy, ...entries])).toBe(0);
    // a line of another deal is illegal at once: only the final board's chain
    const final = cloneState(session.state);
    expect(lineMaxChain(tripeaks, 3, o, entries, final)).toBe(tripeaks.chain?.(final, o) ?? 0);
  });

  it('0 for games without chains', () => {
    const s = GameSession.deal(klondike, 5, klondike.defaultOptions);
    const m = s.legalMoves()[0];
    if (m) s.play(m);
    expect(lineMaxChain(klondike, 5, klondike.defaultOptions, s.history.undoEntries(), s.state)).toBe(0);
  });
});
