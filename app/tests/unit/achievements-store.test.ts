/** "Erfolge" storage (Kv 'achievements', v 1): repair, unknown ids, newer values, read-only, the boot in AppContext. */
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS_KEY, bootAchievements, emptyAchievements, loadAchievements, saveAchievements, validateAchievements } from '../../src/achievements';
import { Kv, MemoryStorage } from '../../src/persist/kv';
import { SIX, stats } from './ach-helpers';

const P = 'solitaire/';
const kvWith = (value?: unknown): { kv: Kv; mem: MemoryStorage } => {
  const mem = new MemoryStorage();
  if (value !== undefined) mem.setItem(P + ACHIEVEMENTS_KEY, typeof value === 'string' ? value : JSON.stringify(value));
  return { kv: new Kv(mem, P), mem };
};

describe('achievements store', () => {
  it('validator: repairs field by field, keeps unknown ids', () => {
    expect(validateAchievements(null)).toBeNull();
    expect(validateAchievements({ v: 2 })).toBeNull();
    expect(validateAchievements({ v: 1 })).toEqual(emptyAchievements());
    const r = validateAchievements({
      v: 1,
      unlocked: { 'first-win': 0, 'wins-25': 1_700_000_000_123.7, 'from-a-newer-build': 5, bad: -1, worse: 'x' },
      days: { last: '2026-12-07', run: 3, best: 2, count: 'many' },
      bestChain: { tripeaks: 8.9, golf: -2, x: 'y' },
      retro: 1,
      pending: ['first-win', 4, 'first-win', 'wins-25'],
      extra: true,
    });
    expect(r).toEqual({
      v: 1,
      unlocked: { 'first-win': 0, 'wins-25': 1_700_000_000_123, 'from-a-newer-build': 5 },
      days: { last: '2026-12-07', count: 1 },
      bestChain: { tripeaks: 8 },
      retro: 1,
      pending: ['first-win', 'wins-25'],
      shown: 0,
    });
    expect(validateAchievements({ v: 1, shown: 1 })?.shown).toBe(1);
    expect(validateAchievements({ v: 1, shown: 'x' })?.shown).toBe(0);
    // a broken day string is dropped, the count kept; fields of other builds (run, best) are ignored
    expect(validateAchievements({ v: 1, days: { last: '7.12.2026', run: 4, best: 6, count: 9 } })?.days).toEqual({ last: null, count: 9 });
    expect(validateAchievements({ v: 1, days: { last: '2026-12-07', count: Infinity } })?.days).toEqual({ last: '2026-12-07', count: 1 });
    expect(validateAchievements({ v: 1, unlocked: [1, 2], days: 'x', bestChain: null, retro: -3, pending: 'x' })).toEqual(emptyAchievements());
  });

  it('load: nothing stored = first creation; a stored value is not', () => {
    expect(loadAchievements(kvWith().kv)).toEqual({ store: emptyAchievements(), created: true, locked: false });
    const stored = { ...emptyAchievements(), unlocked: { 'first-win': 0 }, retro: 1 };
    const { kv } = kvWith(stored);
    expect(loadAchievements(kv)).toEqual({ store: stored, created: false, locked: false });
  });

  it('a corrupt value is quarantined and starts over without the card', () => {
    const { kv, mem } = kvWith('{not json');
    const r = loadAchievements(kv);
    expect(r).toEqual({ store: emptyAchievements(), created: false, locked: false });
    expect(mem.getItem(P + ACHIEVEMENTS_KEY + '.corrupt')).toBe('{not json');
    const boot = bootAchievements(r.store, r.created, stats({ klondike: { draw1: { won: 1 } } }), SIX);
    expect(boot.granted).toEqual(['first-win', 'klondike-win']);
    expect(boot.store.pending).toEqual([]);
  });

  it('v: 2 (a newer build) is left alone and never written', () => {
    const raw = JSON.stringify({ v: 2, unlocked: { 'first-win': 1 }, future: true });
    const { kv, mem } = kvWith(raw);
    const r = loadAchievements(kv);
    expect(r.locked).toBe(true);
    expect(r.created).toBe(false);
    expect(mem.getItem(P + ACHIEVEMENTS_KEY)).toBe(raw);
    expect(mem.getItem(P + ACHIEVEMENTS_KEY + '.corrupt')).toBeNull();
  });

  it('read-only Kv: never written', () => {
    const { kv, mem } = kvWith();
    kv.readOnly = true;
    expect(saveAchievements(kv, { ...emptyAchievements(), retro: 1 })).toBe(false);
    expect(mem.getItem(P + ACHIEVEMENTS_KEY)).toBeNull();
    kv.readOnly = false;
    expect(saveAchievements(kv, { ...emptyAchievements(), retro: 1 })).toBe(true);
    expect(JSON.parse(mem.getItem(P + ACHIEVEMENTS_KEY) as string).retro).toBe(1);
  });

  it('round trip through the Kv', () => {
    const { kv } = kvWith();
    const s = { ...emptyAchievements(), unlocked: { 'no-help': 1_765_000_000_000 }, days: { last: '2026-12-07', count: 11 }, bestChain: { tripeaks: 9 }, retro: 1, pending: ['first-win'] };
    saveAchievements(kv, s);
    expect(loadAchievements(kv).store).toEqual(s);
  });
});
