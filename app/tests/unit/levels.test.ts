/** "Schwierigkeit" (Zufällig / Leicht / Mittel / Schwer): the option, the pools and what new games do with them, for every game. */

import { describe, expect, it } from 'vitest';
import { dealNote, hudTag, missingList, newSeedFor, nextDeal, optionsKey, redealSeed, resumeChoice } from '../../src/app/game/deal-numbers';
import { loadForPlay } from '../../src/app/game/load';
import { bitPool, gapPool, packBits, packGaps, unpackGaps } from '../../src/engine/deal-list';
import { GameSession } from '../../src/engine/session';
import { DEAL_LEVELS, levelOption, wantedLevel } from '../../src/games/level';
import { withLevels, type LevelLists } from '../../src/games/level-lists';
import { GAMES, loadGame } from '../../src/games/registry';
import type { AnyGameModule, DealRange } from '../../src/games/types';
import { golf } from '../../src/games/golf';
import { klondike } from '../../src/games/klondike';
import { dailyKlondike } from '../../src/games/klondike/daily';
import { klondike as klondikePlay } from '../../src/games/klondike/play';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { RECENT_DEALS } from '../../src/persist/recent-deals';
import { addHole, currentHole } from '../../src/stats/round';
import { testRng } from './helpers';

/** Every combination of a game's rule choices (the level is not one of them). */
const combos = (g: AnyGameModule): object[] =>
  g.options.filter((o) => o.key !== 'level').reduce<Record<string, unknown>[]>((cs, o) => cs.flatMap((c) => o.choices.map((ch) => ({ ...c, [o.key]: ch.value }))), [{}]);

/** `n` numbers from `first` on, `step` apart. */
const every = (first: number, step: number, n: number): number[] => Array.from({ length: n }, (_, i) => first + i * step);
const lists: LevelLists = { wrap: { easy: packGaps(every(3, 3, 400)), medium: packGaps(every(1, 3, 400)), hard: packGaps(every(5, 3, 400)) } };
/** Golf with small made-up lists: only for "Rundlauf". */
const game: AnyGameModule = withLevels(golf, lists);
const hard = golf.normalizeOptions({ level: 'hard' });
const easy = golf.normalizeOptions({ level: 'easy' });
const any = golf.normalizeOptions({});

describe('the option', () => {
  it('knows three levels; anything else is "Zufällig" and leaves no trace', () => {
    for (const level of DEAL_LEVELS) expect(levelOption({ level, x: 1 })).toEqual({ level });
    for (const raw of [undefined, null, 5, 'hard', {}, { level: 'random' }, { level: null }, { level: ['easy'] }, { level: false }]) {
      expect(Object.keys(levelOption(raw))).toEqual([]);
      expect(wantedLevel(Object(raw) as object)).toBeNull();
    }
  });

  it('every game takes it, in every variant; statistics, labels, cards and rules know nothing of it', async () => {
    for (const { id, shelf } of GAMES) {
      const g = await loadGame(id);
      for (const raw of combos(g)) {
        const off = g.normalizeOptions(raw) as object;
        expect('level' in off).toBe(false);
        for (const level of DEAL_LEVELS) {
          const on = g.normalizeOptions({ ...raw, level }) as object;
          expect(on).toEqual({ ...off, level });
          expect(g.normalizeOptions(on)).toEqual(on);
          expect(g.variantKey(on)).toBe(g.variantKey(off));
          expect(g.variantLabel(on)).toBe(g.variantLabel(off));
          expect(shelf.variantLabel(on)).toBe(g.variantLabel(off));
          expect(g.pileIds(on)).toEqual(g.pileIds(off));
          expect(g.deal(7, on)).toEqual(g.deal(7, off));
          // the level counts as a changed option, so a game that has not started follows it
          expect(optionsKey(g, on)).not.toBe(optionsKey(g, off));
        }
      }
    }
  });

  it('a save keeps it; without a level the save looks as it always did', async () => {
    for (const { id } of GAMES) {
      const g = await loadGame(id);
      const off = g.normalizeOptions({}) as object;
      expect(encodeSession(GameSession.deal(g, 5, off)).opts).toEqual(g.defaultOptions);
      const saved = JSON.parse(JSON.stringify(encodeSession(GameSession.deal(g, 5, { ...off, level: 'medium' })))) as unknown;
      expect(decodeSession(g, saved)?.session.opts).toEqual({ ...off, level: 'medium' });
    }
  });
});

describe('the lists', () => {
  it('gaps: any ascending numbers, small text', () => {
    for (const numbers of [[1], [32], [33], [1, 2, 3], [5, 37, 38, 1062, 40_000, 1_000_000]]) expect(unpackGaps(packGaps(numbers))).toEqual(numbers);
    expect(packGaps([])).toBe('');
    expect(packGaps(every(20, 20, 1000))).toHaveLength(1000);
    for (const bad of [[0], [3, 3], [4, 2], [1.5]]) expect(() => packGaps(bad)).toThrow();
  });

  it('a pool picks every deal equally often and walks on in order, from the start again after the last', () => {
    const p = gapPool(packGaps([4, 9, 200]));
    expect([3, 4, 9, 10, 200].map((n) => p.has(n))).toEqual([false, true, true, false, true]);
    const r = testRng(1);
    const hits = new Map<number, number>();
    for (let i = 0; i < 3000; i++) {
      const n = p.pick(r.next);
      hits.set(n, (hits.get(n) ?? 0) + 1);
    }
    expect([...hits.keys()].sort((a, b) => a - b)).toEqual([4, 9, 200]);
    for (const n of hits.values()) expect(n).toBeGreaterThan(850);
    expect([p.pick(() => 0), p.pick(() => 0.9999999), p.pick(() => 1)]).toEqual([4, 200, 200]);
    expect([1, 4, 100, 200, 5000].map((n) => p.after?.(n))).toEqual([4, 9, 200, 4, 4]);
  });

  it('every game gets its hooks with its screen, never through the registry', async () => {
    for (const { id } of GAMES) {
      const [play, rules] = [await loadForPlay(id), await loadGame(id)];
      expect(play).toEqual({ ...rules, dealPool: play.dealPool, dealLevel: play.dealLevel });
      expect([rules.dealPool, rules.dealLevel]).toEqual([undefined, undefined]);
      for (const raw of combos(rules)) expect(play.dealPool?.(play.normalizeOptions({ ...raw, solvable: false }))).toBeNull();
    }
    expect(await loadForPlay('klondike')).toBe(klondikePlay);
    await expect(loadForPlay('nope')).rejects.toThrow();
  });
});

describe('new games with a level', () => {
  it('come from the list of exactly this level and these rules, never one of the recent deals', () => {
    const r = testRng(2);
    for (const level of DEAL_LEVELS) {
      const o = { ...any, level };
      const recent: number[] = [];
      for (let i = 0; i < 700; i++) {
        const n = newSeedFor(game, o, r.next, recent.slice(-RECENT_DEALS));
        expect(game.dealLevel?.(n, o)).toBe(level);
        expect(recent.slice(-RECENT_DEALS)).not.toContain(n);
        recent.push(n);
      }
    }
  });

  it('"Zufällig" deals as always', () => {
    expect(newSeedFor(game, any, () => 0.25)).toBe(golf.randomSeed?.(any, () => 0.25));
    expect(game.dealPool?.(any)).toBeNull();
    expect(missingList(game, any)).toBeNull();
    expect(nextDeal(game, 3, any)).toBe(4);
    expect(hudTag(game, any, 3)).toBe('Nr. 3');
  });

  it('no list for the rules: the screen is told, nothing is called "schwer", no "next deal" is offered', () => {
    const o = golf.normalizeOptions({ kings: 'stop', level: 'hard' });
    expect(missingList(game, o)).toBe('level');
    expect(missingList(game, hard)).toBeNull();
    // the module without its lists (the chunk could not be loaded)
    expect(missingList(golf, hard)).toBe('level');
    const n = newSeedFor(game, o, () => 0.25);
    expect(n).toBe(golf.randomSeed?.(o, () => 0.25));
    for (const g of [game, golf]) {
      expect(dealNote(g, o, n)).toBeNull();
      expect(hudTag(g, o, 5)).toBe('Nr. 5 · Klassisch');
      expect(nextDeal(g, 5, o)).toBeNull();
    }
  });

  it('"Nächstes Spiel (Nr. …)" is the next number of the level, not a recent one, round and round', () => {
    expect(nextDeal(game, 5, hard)).toBe(8);
    expect(nextDeal(game, 6, hard)).toBe(8);
    expect(nextDeal(game, 5, hard, [8, 11, 17])).toBe(14);
    expect(nextDeal(game, 5 + 3 * 399, hard)).toBe(5);
    // after a deal above the whole list there is no next one: never "Nächstes Spiel (Nr. 5)" after Nr. 223.326
    expect(nextDeal(game, 223_326, hard)).toBeNull();
    expect(nextDeal(game, (golf.dealRange as DealRange).max, easy)).toBeNull();
    expect(nextDeal(game, 5 + 3 * 398 + 1, hard, [5 + 3 * 399])).toBeNull();
    // the level of the next game counts, not that of the game just won
    expect(nextDeal(game, 5, easy)).toBe(6);
  });

  it('a round of 9 holes: nine deals of the level, the scorecard goes on whatever the level', () => {
    const r = testRng(3);
    const o = golf.normalizeOptions({ round: true, level: 'hard' });
    const seeds: number[] = [];
    let round = null;
    for (let hole = 1; hole <= 9; hole++) {
      expect(currentHole(round, golf.variantKey(o), 9)).toBe(hole);
      const n = newSeedFor(game, o, r.next, seeds);
      expect(game.dealLevel?.(n, o)).toBe('hard');
      seeds.push(n);
      round = addHole(round, golf.variantKey(hole % 2 ? o : { ...o, level: 'easy' }), 9, n, 4);
    }
    expect(new Set(seeds).size).toBe(9);
    expect(round?.results).toHaveLength(9);
    // the hole takes the number's place, the menu shows it
    expect(hudTag(game, o, seeds[0] as number, { n: 3, of: 9 })).toBe('Loch 3/9 · Schwer');
    expect(hudTag(game, golf.normalizeOptions({ round: true }), seeds[0] as number, { n: 3, of: 9 })).toBe('Loch 3/9');
    expect(dealNote(game, o, seeds[0] as number)).toBe('Schwer');
  });
});

describe('the HUD tag', () => {
  it('names the level the deal is really listed under, only with a level chosen', () => {
    expect(hudTag(game, hard, 5)).toBe('Nr. 5 · Schwer');
    // typed by hand: another level, or no list at all
    expect(hudTag(game, hard, 3)).toBe('Nr. 3 · Leicht');
    expect(hudTag(game, easy, 4)).toBe('Nr. 4 · Mittel');
    expect(hudTag(game, hard, 777_777)).toBe('Nr. 777.777');
    expect(hudTag(game, any, 5)).toBe('Nr. 5');
  });

  it('Klondike: a level wins over "Nur lösbare Spiele"', () => {
    const k: AnyGameModule = withLevels({ ...klondike, dealPool: () => bitPool(1, packBits([true, true, true])) }, { draw1: { easy: packGaps([1]), medium: packGaps([2]), hard: packGaps([9]) } });
    const o = k.normalizeOptions({ solvable: true, level: 'hard' }) as object;
    expect(k.dealPool?.(o)?.has(1)).toBe(false);
    expect(newSeedFor(k, o, () => 0.5)).toBe(9);
    expect(hudTag(k, o, 9)).toBe('1 Karte · Schwer');
    expect(hudTag(k, o, 1)).toBe('1 Karte · Leicht');
    expect(hudTag(k, o, 3)).toBe('1 Karte');
    // without a level the switch works as before
    expect(hudTag(k, k.normalizeOptions({ solvable: true }) as object, 3)).toBe('1 Karte · lösbar');
  });

  it('the "Tagesaufgabe" has its own deal: the level of normal games has no say', () => {
    expect(dailyKlondike.options({ draw: 3, level: 'hard' })).toEqual({ draw: 3, passes: 'unlimited', scoring: 'none' });
  });
});

describe('a game that has not started when the options change', () => {
  const other = (): number => 5_000;

  it('is dealt again; with a level its number only stays when it is in that list', () => {
    expect(resumeChoice(game, { seed: 5, opts: any, counted: false }, hard)).toBe('redeal');
    expect(resumeChoice(game, { seed: 5, opts: any, counted: true }, hard)).toBe('resume');
    expect(redealSeed(game, 5, hard, other, false, any)).toBe(5);
    expect(redealSeed(game, 6, hard, other, false, any)).toBe(5_000);
    expect(redealSeed(game, 5, easy, other, false, hard)).toBe(5_000);
    // back to "Zufällig": whoever only looked at "Schwer" does not get a hard deal passed off as a random one
    expect(redealSeed(game, 5, any, other, false, hard)).toBe(5_000);
    // no list for the new rules: another (random) deal, and the screen says so
    expect(redealSeed(game, 5, golf.normalizeOptions({ kings: 'stop', level: 'hard' }), other, false, hard)).toBe(5_000);
  });

  it('a number the player asked for stays: typed by hand, or "Partie neu starten"', () => {
    const round = { ...hard, round: true };
    expect(redealSeed(game, 777_777, round, other, false, hard)).toBe(777_777);
    expect(redealSeed(game, 777_777, hard, other, true, any)).toBe(777_777);
    // back to "Zufällig", too
    expect(redealSeed(game, 777_777, any, other, false, hard)).toBe(777_777);
    expect(redealSeed(game, 5, any, other, true, hard)).toBe(5);
    // but not when the level itself is chosen anew
    expect(redealSeed(game, 777_777, easy, other, false, hard)).toBe(5_000);
  });

  it('Klondike has no numbers to type: a deal that is in no list was a random one (the list was missing), and goes', () => {
    const k: AnyGameModule = withLevels({ ...klondike, dealPool: (o) => (o.solvable ? bitPool(1, packBits([true, true, true])) : null) }, { draw1: { easy: packGaps([1]), medium: packGaps([2]), hard: packGaps([9]) } });
    const o = (x: object): object => k.normalizeOptions(x) as object;
    for (const wish of [{ level: 'hard' }, { solvable: true }]) expect(redealSeed(k, 777_777, o({ ...wish, scoring: 'standard' }), other, false, o(wish))).toBe(5_000);
    // back from a level to "Nur lösbare Spiele": a solvable deal, but not the hard one
    expect(redealSeed(k, 1, o({ solvable: true }), other, false, o({ solvable: true, level: 'easy' }))).toBe(5_000);
  });
});
