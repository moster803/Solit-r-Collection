/**
 * Yukon hint follower (docs/analyse/yukon-erfolge.md §18.1, Appendix A): safe autoplay, `solve`
 * plans (3000 states), `hintPlan` fallback. Classic deals 1–100 win ≥ 38 (prototype 47) in well
 * under 15 s; Russisch deals 1–50 run without error. Also the app's fallback path without the
 * solver worker: `GameSession.hint()` (single moves by `hintScore`, else `hintPlan`), and the app's
 * hints under every autoplay setting: never the same board twice.
 */

import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import { GameSession } from '../../src/engine/session';
import { deal } from '../../src/games/yukon/deal';
import type { YukonOptions } from '../../src/games/yukon/options';
import { hiddenCount } from '../../src/games/yukon/rules';
import { botPlay, classic, followHints, game, russian } from './yukon-helpers';

describe('Yukon hint follower', () => {
  it('classic deals 1–100: ≥ 38 wins, < 15 s', () => {
    const t0 = performance.now();
    let wins = 0;
    let moves = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const s = deal(seed, classic);
      const r = botPlay(s, classic, 3000);
      if (r.won) wins++;
      else expect(r.end).toBe('noPlan');
      moves += r.moves;
    }
    const ms = performance.now() - t0;
    console.log(`[yukon] bot classic deals 1–100: ${wins} wins, ${moves} moves, ${(ms / 1000).toFixed(2)} s`);
    expect(wins).toBeGreaterThanOrEqual(38);
    expect(ms).toBeLessThan(15_000);
  });

  it('Russisch deals 1–50 run without error (a hard variant: few wins)', () => {
    const t0 = performance.now();
    let wins = 0;
    let revealed = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const s = deal(seed, russian);
      const r = botPlay(s, russian, 3000);
      if (r.won) wins++;
      revealed += 21 - hiddenCount(s);
      expect(r.end).not.toBe('cap');
    }
    console.log(`[yukon] bot Russisch deals 1–50: ${wins} wins, ${revealed} of ${50 * 21} face-down cards turned, ${((performance.now() - t0) / 1000).toFixed(2)} s`);
    expect(revealed).toBeGreaterThan(50 * 3);
  });

  it('without the solver worker: GameSession.hint() with safe autoplay, deals 1–40', () => {
    const t0 = performance.now();
    let wins = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const ses = GameSession.deal(game, seed, classic);
      ses.autoPlayNow('safe');
      for (let k = 0; k < 600 && !ses.state.won; k++) {
        const m = ses.hint();
        if (!m) break;
        expect(ses.play(m, 'safe'), JSON.stringify(m)).not.toBeNull();
      }
      if (ses.state.won) wins++;
      else expect(ses.isStuck(true) || ses.hint() === null).toBe(true);
    }
    console.log(`[yukon] GameSession.hint() follower classic deals 1–40: ${wins} wins, ${((performance.now() - t0) / 1000).toFixed(2)} s`);
    expect(wins).toBeGreaterThanOrEqual(10);
  });

  it('the app’s hints never go round in circles: no board comes up twice, whatever the autoplay setting', () => {
    const ends: Record<string, number> = {};
    const follow = (o: YukonOptions, policy: AutoPlayPolicy, seed: number): string => {
      const ses = GameSession.deal(game, seed, o);
      const seen = new Set([ses.boardKey()]);
      return followHints(ses, policy, () => {
        const k = ses.boardKey();
        expect(seen.has(k), `${o.variant} ${seed} ${policy}, move ${ses.state.moves}`).toBe(false);
        seen.add(k);
      });
    };
    // "Immer": the way on takes six cards back from the foundations, one after another
    follow(classic, 'always', 288);
    for (const [o, n] of [
      [classic, 40],
      [russian, 40],
    ] as const) {
      for (const policy of ['off', 'safe', 'always'] as const) {
        for (let seed = 201; seed < 201 + n; seed++) {
          const key = `${o.variant} ${policy} ${follow(o, policy, seed)}`;
          ends[key] = (ends[key] ?? 0) + 1;
        }
      }
    }
    console.log(`[yukon] app hints, deals 201–240: ${JSON.stringify(ends)}`);
    expect(Object.keys(ends).some((k) => k.endsWith('cap'))).toBe(false);
    for (const policy of ['off', 'safe', 'always']) expect(ends[`classic ${policy} won`] ?? 0).toBeGreaterThanOrEqual(16);
  });
});
