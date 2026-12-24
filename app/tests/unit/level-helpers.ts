/**
 * Checks for the shipped level lists of one game (Leicht / Mittel / Schwer): golden lengths, the
 * numbers, and the stored sample of winning lines played through the real rules
 * (tests/fixtures/levels-<game>.json; every shipped deal is proved by `npm run deals:levels -- <game> verify`).
 */

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { textWins } from '../../scripts/deals/line';
import { loadForPlay } from '../../src/app/game/load';
import { unpackGaps } from '../../src/engine/deal-list';
import { DEAL_LEVELS, type DealLevel } from '../../src/games/level';
import type { LevelLists } from '../../src/games/level-lists';
import { RECENT_DEALS } from '../../src/persist/recent-deals';

type Sample = Record<string, Record<DealLevel, Record<string, string>>>;

/** `golden`: deals per level (easy, medium, hard) of every variant, keyed by `variantKey`. `options`: the options of a variant. */
export function checkLevels(id: string, lists: LevelLists, golden: Record<string, [number, number, number]>, options: Record<string, object>): void {
  const sample = JSON.parse(readFileSync(new URL(`../fixtures/levels-${id}.json`, import.meta.url), 'utf8')) as Sample;

  it('as many deals per level as were generated, for every variant', () => {
    const lengths = Object.fromEntries(Object.entries(lists).map(([key, l]) => [key, DEAL_LEVELS.map((level) => unpackGaps(l[level]).length)]));
    expect(lengths).toEqual(golden);
    expect(Object.keys(golden).sort()).toEqual(Object.keys(options).sort());
  });

  it('deal numbers the game has, no deal in two levels, enough of them for the recent deals', async () => {
    const game = await loadForPlay(id);
    for (const [key, raw] of Object.entries(options)) {
      const o = game.normalizeOptions(raw);
      expect(game.variantKey(o)).toBe(key);
      const all = DEAL_LEVELS.flatMap((level) => {
        const deals = unpackGaps((lists[key] as LevelLists[string])[level]);
        expect(deals.length).toBeGreaterThan(RECENT_DEALS + 50);
        const pool = game.dealPool?.({ ...o, level });
        expect(deals.every((n) => pool?.has(n) && (!game.dealRange || (n >= game.dealRange.min && n <= game.dealRange.max)))).toBe(true);
        for (const n of deals.slice(0, 20)) expect(game.dealLevel?.(n, o)).toBe(level);
        return deals;
      });
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it('the sample can be won: each stored line move by move through the real rules of its variant', async () => {
    const game = await loadForPlay(id);
    for (const [key, raw] of Object.entries(options)) {
      const o = game.normalizeOptions(raw);
      for (const level of DEAL_LEVELS) {
        const lines = Object.entries(sample[key]?.[level] ?? {});
        expect(lines.length, `${key} ${level}`).toBeGreaterThanOrEqual(5);
        for (const [n, text] of lines) {
          expect(game.dealLevel?.(Number(n), o), `${key} ${n}`).toBe(level);
          expect(textWins(game, Number(n), o, text), `${key} ${n}`).toBe(true);
          // the check is worth something: neither a cut line nor another deal wins with it
          expect(textWins(game, Number(n), o, text.slice(0, -3))).toBe(false);
          expect(textWins(game, Number(n) + 1, o, text)).toBe(false);
        }
      }
    }
  });
}
