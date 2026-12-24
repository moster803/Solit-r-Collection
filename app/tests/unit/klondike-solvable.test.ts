/** "Nur lösbare Spiele": the shipped lists, the choice and the recent deals. */

import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hudTag, isSolvableDeal, newSeedFor, optionsKey, redealSeed } from '../../src/app/game/deal-numbers';
import { bitPool, packBits, packSteps, stepAt } from '../../src/engine/deal-list';
import { GameSession } from '../../src/engine/session';
import { DEFAULT_OPTIONS, klondike as rules, normalizeOptions, type KlondikeOptions } from '../../src/games/klondike';
import { klondike } from '../../src/games/klondike/play';
import { loadGame } from '../../src/games/registry';
import { loadForPlay } from '../../src/app/game/load';
import { solvableDeals } from '../../src/games/klondike/deals/solvable';
import { SOLVABLE, SOLVABLE_FIRST } from '../../src/games/klondike/deals/solvable-list';
import { variantKey, variantLabel } from '../../src/games/klondike/options';
import { Kv, MemoryStorage } from '../../src/persist/kv';
import { RECENT_DEALS, loadRecentDeals, rememberDeal } from '../../src/persist/recent-deals';
import { encodeSession } from '../../src/persist/savegame';
import { dealOf, encodeMoves, replaySteps, textWins } from '../../scripts/klondike-deals/replay';
import { KlondikeSolver, PORTFOLIO } from '../../scripts/klondike-deals/solver';
import { fixture, here, testRng } from './helpers';

interface Solutions {
  solvable: Record<string, Record<string, string>>;
}

const { solvable } = fixture<Solutions>('klondike-solutions.json');
/** Every combination of rules that the options offer. */
const VARIANTS: KlondikeOptions[] = ([1, 3] as const).flatMap((draw) => (['unlimited', 3, 1] as const).map((passes) => normalizeOptions({ draw, passes })));
const count = (key: string): number => {
  const pool = solvableDeals(key);
  let n = 0;
  if (pool) for (let i = 0; i <= (SOLVABLE[key] as string).length * 6; i++) if (pool.has(SOLVABLE_FIRST + i)) n++;
  return n;
};

describe('deal lists as text', () => {
  it('bits: has() and pick() see exactly the packed numbers', () => {
    const r = testRng(7);
    const bits = Array.from({ length: 200 }, () => r.next() < 0.3);
    const pool = bitPool(50, packBits(bits));
    bits.forEach((b, i) => expect(pool.has(50 + i)).toBe(b));
    for (const n of [49, 0, -1, 50 + 204, 50.5, NaN]) expect(pool.has(n)).toBe(false);
    const picked = new Set(Array.from({ length: 3000 }, () => pool.pick(r.next)));
    expect([...picked].sort((a, b) => a - b)).toEqual(bits.flatMap((b, i) => (b ? [50 + i] : [])));
  });

  it('pick() ends even when the random source always gives the same number', () => {
    const pool = bitPool(1, packBits([false, false, false, false, false, false, false, true]));
    expect(pool.pick(() => 0)).toBe(8);
    expect(pool.pick(() => 0.999)).toBe(8);
  });

  it('steps: entries come back in order, a step over 64 is refused', () => {
    const list = [101, 102, 110, 174, 175];
    const text = packSteps(100, list);
    expect(text).toHaveLength(list.length);
    expect(list.map((_, i) => stepAt(100, text, i))).toEqual(list);
    expect(() => packSteps(100, [165])).toThrow();
  });
});

describe('the shipped solvable deals', () => {
  it('there is a list for every variant that the options offer, big enough not to repeat', () => {
    expect(Object.keys(SOLVABLE).sort()).toEqual(VARIANTS.map(variantKey).sort());
    const min: Record<string, number> = { draw1: 10_000, draw3: 10_000, 'draw1-p3': 5_000, 'draw3-p3': 5_000, 'draw1-p1': 2_000, 'draw3-p1': 1_000 };
    for (const o of VARIANTS) expect(count(variantKey(o)), variantKey(o)).toBeGreaterThan(min[variantKey(o)] as number);
  });

  it('looser rules contain every deal that is solvable under stricter ones', () => {
    for (const [strict, loose] of [
      ['draw3-p1', 'draw3-p3'],
      ['draw3-p3', 'draw3'],
      ['draw3', 'draw1'],
      ['draw1-p1', 'draw1-p3'],
      ['draw1-p3', 'draw1'],
      ['draw3-p1', 'draw1-p1'],
      ['draw3-p3', 'draw1-p3'],
    ] as const) {
      const [a, b] = [solvableDeals(strict), solvableDeals(loose)];
      for (let n = 1; n <= 18_000; n++) if (a?.has(n)) expect(b?.has(n), `${n}: ${strict} but not ${loose}`).toBe(true);
    }
  });

  it('sample: listed deals are won move by move through the real rules of their variant', () => {
    for (const o of VARIANTS) {
      const entries = Object.entries(solvable[variantKey(o)] ?? {});
      expect(entries.length).toBeGreaterThanOrEqual(20);
      for (const [n, text] of entries) {
        expect(solvableDeals(variantKey(o))?.has(Number(n))).toBe(true);
        expect(textWins(Number(n), o, text), `deal ${n} ${variantKey(o)}`).toBe(true);
      }
    }
  });

  it('the replay is a real check: wrong deal, a missing move or stricter rules do not pass', () => {
    const o = normalizeOptions({ draw: 3 });
    const [n, text] = Object.entries(solvable.draw3 ?? {}).find(([, x]) => (x.match(/\//g) ?? []).length > 2) as [string, string];
    expect(textWins(Number(n), o, text)).toBe(true);
    expect(textWins(Number(n) + 1, o, text)).toBe(false);
    expect(textWins(Number(n), o, text.slice(0, -3))).toBe(false);
    expect(textWins(Number(n), { ...o, passes: 3 }, text)).toBe(false);
    expect(textWins(Number(n), { ...o, draw: 1 }, text)).toBe(false);
  });

  it('the solver finds easy deals within a small budget and its steps are real moves', () => {
    const solver = new KlondikeSolver(20_000);
    let solved = 0;
    for (const o of VARIANTS.filter((x) => x.passes === 'unlimited')) {
      for (let n = 1; n <= 12; n++) {
        const r = solver.solve(dealOf(n, o), o, PORTFOLIO[0] as (typeof PORTFOLIO)[number], 20_000);
        if (r.status !== 'solved') continue;
        solved++;
        const moves = replaySteps(n, o, r.steps);
        expect(moves, `deal ${n}`).not.toBeNull();
        expect(textWins(n, o, encodeMoves(n, o, moves ?? []))).toBe(true);
        expect(solvableDeals(variantKey(o))?.has(n)).toBe(true);
      }
    }
    expect(solved).toBeGreaterThan(12);
  });

  it('the solver stays out of the app', () => {
    const src = resolve(here, '../../src');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(50);
    for (const f of files) expect(readFileSync(resolve(src, f), 'utf8'), f).not.toMatch(/from '[^']*scripts\/|import\('[^']*scripts\//);
  });
});

describe('the choice "Nur lösbare Spiele"', () => {
  const off = normalizeOptions({ draw: 3 });
  const on = normalizeOptions({ draw: 3, solvable: true });

  it('is off by default and leaves options, saves and statistics as they were', () => {
    expect(Object.keys(normalizeOptions(undefined))).toEqual(['draw', 'passes', 'scoring']);
    expect(Object.keys(normalizeOptions({ solvable: false }))).toEqual(['draw', 'passes', 'scoring']);
    for (const raw of [1, 'true', null, {}]) expect(normalizeOptions({ solvable: raw })).toEqual(DEFAULT_OPTIONS);
    expect(on).toEqual({ ...off, solvable: true });
    expect(variantKey(on)).toBe(variantKey(off));
    expect(variantLabel(on)).toBe(variantLabel(off));
    expect(encodeSession(GameSession.deal(klondike, 5, off)).opts).toEqual({ draw: 3, passes: 'unlimited', scoring: 'none' });
    // the same number deals the same game either way
    expect(GameSession.deal(klondike, 5, on).state).toEqual(GameSession.deal(klondike, 5, off).state);
    // the switch counts as changed options, so an unstarted game follows it
    expect(optionsKey(klondike, on)).not.toBe(optionsKey(klondike, off));
  });

  it('the game screen gets Klondike with the lists; start bundle and solver worker do not carry them', async () => {
    expect(await loadForPlay('klondike')).toBe(klondike);
    expect(await loadGame('klondike')).toBe(rules);
    expect(await loadForPlay('spider')).toBe(await loadGame('spider'));
    expect(klondike).toEqual({ ...rules, dealPool: klondike.dealPool });
    expect(rules.dealPool).toBeUndefined();
  });

  it('random games then come from the list of the chosen variant', () => {
    const r = testRng(3);
    for (const v of VARIANTS) {
      const o = { ...v, solvable: true as const };
      for (let i = 0; i < 100; i++) {
        const n = newSeedFor(klondike, o, r.next);
        expect(solvableDeals(variantKey(v))?.has(n)).toBe(true);
        expect(isSolvableDeal(klondike, o, n)).toBe(true);
      }
      // off: any seed, as before
      expect(newSeedFor(klondike, v, () => 0.5)).toBe(Math.floor(0.5 * 0x7fffffff));
      expect(klondike.dealPool?.(v)).toBeNull();
    }
  });

  it('never one of the recent deals again', () => {
    const r = testRng(4);
    const o = normalizeOptions({ draw: 3, passes: 1, solvable: true });
    const recent: number[] = [];
    for (let i = 0; i < 600; i++) {
      const n = newSeedFor(klondike, o, r.next, recent.slice(-RECENT_DEALS));
      expect(recent.slice(-RECENT_DEALS)).not.toContain(n);
      recent.push(n);
    }
  });

  it('an unstarted game keeps its number when that is solvable, else gets another one', () => {
    const list = solvableDeals('draw3');
    const yes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].find((n) => list?.has(n)) as number;
    expect(redealSeed(klondike, yes, on, () => 77)).toBe(yes);
    expect(redealSeed(klondike, 123_456_789, on, () => 77)).toBe(77);
    expect(redealSeed(klondike, 123_456_789, off, () => 77)).toBe(123_456_789);
    // no list at all: nothing is known to be solvable, so the number is not kept as if it were
    expect(redealSeed(rules, yes, on, () => 77)).toBe(77);
    expect(isSolvableDeal(rules, on, yes)).toBe(false);
  });

  it('"Partie neu starten" asked for this very deal: it stays, solvable or not', () => {
    expect(redealSeed(klondike, 123_456_789, on, () => 77, true)).toBe(123_456_789);
    expect(redealSeed(rules, 5, on, () => 77, true)).toBe(5);
    expect(redealSeed(klondike, 123_456_789, on, () => 77, false)).toBe(77);
    // and the header does not call it solvable
    expect(hudTag(klondike, on, 123_456_789)).toBe('3 Karten');
  });

  it('the header says "lösbar" only with the choice on and only for a listed deal', () => {
    const n = newSeedFor(klondike, on, testRng(5).next);
    expect(hudTag(klondike, on, n)).toBe('3 Karten · lösbar');
    expect(hudTag(klondike, on, 123_456_789)).toBe('3 Karten');
    expect(hudTag(klondike, off, n)).toBe('3 Karten');
  });
});

describe('recent deals', () => {
  it('keeps the newest ones, each once', () => {
    const kv = new Kv(new MemoryStorage(), 'x/');
    expect(loadRecentDeals(kv, 'klondike')).toEqual([]);
    for (let i = 1; i <= RECENT_DEALS + 5; i++) rememberDeal(kv, 'klondike', i);
    rememberDeal(kv, 'klondike', 10);
    const deals = loadRecentDeals(kv, 'klondike');
    expect(deals).toHaveLength(RECENT_DEALS);
    expect(deals.slice(-2)).toEqual([RECENT_DEALS + 5, 10]);
    expect(new Set(deals).size).toBe(RECENT_DEALS);
    expect(kv.keys()).toEqual(['recent/klondike']);
  });

  it('a damaged record reads as none, a newer one is left alone', () => {
    const st = new MemoryStorage();
    const kv = new Kv(st, 'x/');
    st.setItem('x/recent/klondike', '{"v":1,"deals":[3,"a",-1,4.5,8]}');
    expect(loadRecentDeals(kv, 'klondike')).toEqual([3, 8]);
    st.setItem('x/recent/klondike', '{"v":1,"deals":5}');
    expect(loadRecentDeals(kv, 'klondike')).toEqual([]);
    st.setItem('x/recent/klondike', 'nonsense');
    expect(loadRecentDeals(kv, 'klondike')).toEqual([]);
    st.setItem('x/recent/klondike', '{"v":2,"deals":[1]}');
    expect(loadRecentDeals(kv, 'klondike')).toEqual([]);
    expect(st.getItem('x/recent/klondike')).toBe('{"v":2,"deals":[1]}');
  });
});
