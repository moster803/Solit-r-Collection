/**
 * Golden tests: the new deal must be bit-identical to the legacy klondike/index.html.
 * Fixtures were produced by executing the legacy rng()+deal() verbatim (commit 4bb122c).
 * If the legacy page is still in the repo, its code is additionally extracted and run.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/engine/rng';
import { serializeState } from '../../src/engine/state';
import { klondike } from '../../src/games/klondike';
import { TABLEAU } from '../../src/games/klondike/rules';
import { fixture, repoRoot } from './helpers';

interface LegacyDeal {
  seed: number;
  draw: 1 | 3;
  t: number[][];
  stock: number[];
  up: string;
}
const golden = fixture<{ rng12345: number[]; deals: LegacyDeal[] }>('legacy-deals.json');

function expectSameDeal(seed: number, draw: 1 | 3, legacy: { t: number[][]; stock: number[]; up: string }): void {
  const s = klondike.deal(seed, { ...klondike.defaultOptions, draw });
  TABLEAU.forEach((t, i) => expect(s.piles[t], `seed ${seed} ${t}`).toEqual(legacy.t[i]));
  expect(s.piles.stock).toEqual(legacy.stock);
  expect(s.piles.waste).toEqual([]);
  expect(serializeState(s).faceUp).toBe(legacy.up);
}

describe('golden legacy deal', () => {
  it('mulberry32 produces the exact legacy float sequence', () => {
    const r = mulberry32(12345);
    for (const v of golden.rng12345) expect(r()).toBe(v);
  });

  it.each(golden.deals.map((d) => [d.seed, d] as const))('seed %i deals exactly like the legacy app', (seed, d) => {
    expectSameDeal(seed, d.draw, d);
  });

  // Extra safety net while the legacy page still exists in the repo.
  const candidates = ['klondike/index.html', 'legacy/klondike/index.html'].map((p) => resolve(repoRoot, p));
  const legacyFile = candidates.find((p) => existsSync(p));
  const src = legacyFile ? readFileSync(legacyFile, 'utf8') : '';
  const rngSrc = /function rng\(a\)\{[^\n]*/.exec(src)?.[0];
  const dealSrc = /function deal\(seed,draw\)\{[\s\S]*?\n\}\n/.exec(src)?.[0];
  it.skipIf(!rngSrc || !dealSrc)('matches code extracted live from the legacy page for 300 seeds', () => {
    const mk = new Function(`${rngSrc}\n${dealSrc}\nreturn deal;`) as () => (seed: number, draw: number) => { t: number[][]; stock: number[]; up: boolean[] };
    const legacyDeal = mk();
    const r = mulberry32(99);
    for (let i = 0; i < 300; i++) {
      const seed = Math.floor(r() * 2147483647);
      const l = legacyDeal(seed, 1);
      expectSameDeal(seed, 1, { t: l.t, stock: l.stock, up: l.up.map((u) => (u ? '1' : '0')).join('') });
    }
  });
});
