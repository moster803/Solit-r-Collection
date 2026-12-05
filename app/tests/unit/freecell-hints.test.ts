/**
 * Following the solver's hints must win under every autoplay setting (review finding: with
 * "Immer" the extra unsafe foundation moves broke the plan and lost solvable deals).
 * Mimics GameScreen.solverHint: follow the adopted plan; when the board leaves it, solve again.
 */

import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import { GameSession } from '../../src/engine/session';
import { freecell, type FreeCellOptions } from '../../src/games/freecell';
import { autoMove } from '../../src/games/freecell/analysis';
import { fc } from './freecell-helpers';

function followHints(seed: number, o: FreeCellOptions, policy: AutoPlayPolicy): { won: boolean; why?: string } {
  const ss = new GameSession(freecell, o, seed, freecell.deal(seed, o));
  for (let i = 0; i < 600 && !ss.state.won; i++) {
    let m = ss.planHint();
    if (!m) {
      const r = freecell.solve?.(ss.state, o, { maxNodes: 200_000 });
      if (!r || r.status !== 'solved') return { won: false, why: `${r?.status} at move ${ss.state.moves}` };
      m = ss.adoptPlan(r.moves);
      if (!m) return { won: false, why: 'adopt failed' };
    }
    if (!ss.play(m, policy)) return { won: false, why: 'illegal hint' };
  }
  return { won: ss.state.won };
}

describe('FreeCell hints under the autoplay settings', () => {
  // deals that were lost with "Immer" before the fix (4 cells: 10, 21, 117; 3 cells: 19, 20; 2 cells: 20)
  const cases: [number, 2 | 3 | 4][] = [
    [10, 4],
    [21, 4],
    [117, 4],
    [19, 3],
    [20, 3],
    [20, 2],
  ];
  for (const policy of ['off', 'safe', 'always'] as const) {
    it(`following the hints wins with autoplay "${policy}"`, () => {
      for (const [seed, cells] of cases) {
        const r = followHints(seed, { cells }, policy);
        expect(r, `deal ${seed} / ${cells} cells`).toEqual({ won: true });
      }
    });
  }

  it('"Immer" plays only safe cards in FreeCell (cards never come back from a foundation)', () => {
    // ♥4 fits its foundation but the black 2s are still buried (a black 3 could need it as a base)
    const s = fc({ t0: ['4h'], t1: ['2c', 'Kd'], t2: ['2s', 'Kh'] }, { home: { h: 3, s: 1, c: 1 } });
    expect(autoMove(s, { cells: 4 }, 'safe')).toBeNull();
    expect(autoMove(s, { cells: 4 }, 'always')).toBeNull();
    // auto-complete still plays every card that fits
    expect(freecell.autoCompleteStep?.(s, { cells: 4 })).toEqual({ t: 'move', from: 't0', index: 0, to: 'f1' });
  });
});
