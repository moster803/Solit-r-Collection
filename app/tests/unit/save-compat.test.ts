/**
 * Games without forced follow-ups (Klondike, FreeCell) save byte for byte what they saved before
 * follow-ups existed (Phase 5): the hashes were taken with the Phase 4 code on the same scripts.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import { GameSession } from '../../src/engine/session';
import { freecell } from '../../src/games/freecell';
import { klondike } from '../../src/games/klondike';
import type { AnyGameModule } from '../../src/games/types';
import { encodeSession } from '../../src/persist/savegame';

/** Plays `n` hint moves (else the first legal move), then undoes two, and encodes the session. */
function scripted(game: AnyGameModule, seed: number, raw: unknown, autoPlay: AutoPlayPolicy, n: number): string {
  const s = GameSession.deal(game, seed, game.normalizeOptions(raw));
  for (let i = 0; i < n; i++) {
    const m = s.hint() ?? s.legalMoves()[0];
    if (!m) break;
    s.play(m, autoPlay);
  }
  s.undo();
  s.undo();
  s.state.timeMs = 123_000;
  const saved = encodeSession(s, 1_700_000_000_000);
  // Phase 7 added one flag (`assisted`, additive; undo above sets it): everything else is unchanged
  expect(saved.flags.assisted).toBe(true);
  const { assisted: _assisted, ...flags } = saved.flags;
  return JSON.stringify({ ...saved, flags });
}

const sha = (x: string): string => createHash('sha256').update(x).digest('hex').slice(0, 16);

describe('save format unchanged for games without follow-ups', () => {
  it('Klondike', () => {
    expect(sha(scripted(klondike, 777, { draw: 3, scoring: 'standard' }, 'safe', 60))).toBe('c86098bfb9989ac8');
    expect(sha(scripted(klondike, 4711, { draw: 1 }, 'off', 40))).toBe('98a8debf84889ce0');
  });
  it('FreeCell', () => {
    expect(sha(scripted(freecell, 11_982, {}, 'safe', 60))).toBe('e0c017b70a9b4a78');
    expect(sha(scripted(freecell, 617, { cells: 3 }, 'always', 40))).toBe('e612dae41cecc393');
  });
});
