/**
 * "Erfolge" in AppContext (review fixes): two tabs never lose each other's unlocks, and the
 * one-time card survives a first tap on "Weiterspielen" (at most two app starts until answered).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACHIEVEMENTS_KEY, applyEnd, emptyAchievements, mergeAchievements, SUMMARY_SHOWS, type AchievementStore } from '../../src/achievements';
import { AppContext } from '../../src/app/context';
import { MemoryStorage } from '../../src/persist/kv';
import { recordStarted, recordWin } from '../../src/stats/stats';
import { ev } from './ach-helpers';

const P = 'solitaire-beta/';
/** Each `new AppContext()` is one app start (one tab) on this storage. */
function storage(): MemoryStorage {
  const mem = new MemoryStorage();
  vi.stubGlobal('localStorage', mem);
  return mem;
}
const stored = (mem: MemoryStorage): AchievementStore => JSON.parse(mem.getItem(P + ACHIEVEMENTS_KEY) as string);
/** A Klondike win: stats first (as the game screen does), then the end event. */
function win(ctx: AppContext, x: Parameters<typeof ev>[0] = {}): string[] {
  recordStarted(ctx.stats, 'klondike', 'draw1');
  recordWin(ctx.stats, 'klondike', 'draw1', { timeMs: 300_000, moves: 100 });
  ctx.saveStats();
  return ctx.recordEnd(ev(x));
}
const OLD_STATS = { v: 1, games: { klondike: { legacy: { played: 57, won: 26, bestTimeMs: 171_000 } } } };

afterEach(() => vi.unstubAllGlobals());

describe('AppContext: achievements across tabs', () => {
  it('a stale tab merges what the other tab saved: no unlock is lost', () => {
    const mem = storage();
    const a = new AppContext();
    const b = new AppContext(); // opened at the same time, before A's win
    expect(win(a, { assisted: false, day: '2026-12-08', at: 10 })).toContain('no-help');
    // B ends an over game (Golf) with its old in-memory store
    expect(b.recordEnd(ev({ game: 'golf', variant: 'wrap', outcome: 'over', assisted: true, at: 20 }))).toEqual([]);
    const s = stored(mem);
    expect(s.unlocked['no-help']).toBe(10);
    expect(s.unlocked['first-win']).toBe(10);
    expect(s.days).toEqual({ last: '2026-12-08', count: 1 });
    // B's memory has it now too
    expect(b.achievements.unlocked['no-help']).toBe(10);
  });

  it('a newer build that wrote meanwhile locks the tab: its value is never overwritten', () => {
    const mem = storage();
    const a = new AppContext();
    const raw = JSON.stringify({ v: 2, unlocked: { future: 1 } });
    mem.setItem(P + ACHIEVEMENTS_KEY, raw);
    expect(win(a)).toEqual([]);
    expect(a.achievementsLocked).toBe(true);
    expect(mem.getItem(P + ACHIEVEMENTS_KEY)).toBe(raw);
  });
});

describe('AppContext: the one-time card "Neu: Erfolge"', () => {
  it('not answered (e.g. "Weiterspielen" first): shown again on the next start, then never', () => {
    const mem = storage();
    mem.setItem(P + 'stats', JSON.stringify(OLD_STATS));
    const c1 = new AppContext();
    expect(c1.achievements.pending).toEqual(['first-win', 'wins-25', 'klondike-win', 'klondike-fast']);
    expect(c1.takeAchievementsSummary()).toBe(true);
    // the launcher is drawn again (settings change): still there
    expect(c1.takeAchievementsSummary()).toBe(true);
    c1.endAchievementsSummary(); // a game was opened
    expect(c1.takeAchievementsSummary()).toBe(false);
    expect(stored(mem).pending).toHaveLength(4);
    expect(stored(mem).shown).toBe(1);
    const c2 = new AppContext();
    expect(c2.takeAchievementsSummary()).toBe(true);
    // its last start: storage forgets it the moment it appears
    expect(stored(mem).pending).toEqual([]);
    expect(stored(mem).shown).toBe(SUMMARY_SHOWS);
    c2.endAchievementsSummary();
    expect(new AppContext().takeAchievementsSummary()).toBe(false);
  });

  it('answered on the first start: never again', () => {
    const mem = storage();
    mem.setItem(P + 'stats', JSON.stringify(OLD_STATS));
    const c1 = new AppContext();
    expect(c1.takeAchievementsSummary()).toBe(true);
    c1.answerAchievementsSummary();
    expect(c1.takeAchievementsSummary()).toBe(false);
    expect(stored(mem).pending).toEqual([]);
    expect(new AppContext().takeAchievementsSummary()).toBe(false);
  });

  it('a new player never gets it', () => {
    storage();
    expect(new AppContext().takeAchievementsSummary()).toBe(false);
  });
});

describe('mergeAchievements', () => {
  it('union of unlocks (earlier time), larger chains and retro, the later win day, the card only while both have it', () => {
    const stored: AchievementStore = {
      ...emptyAchievements(),
      unlocked: { 'first-win': 0, 'no-help': 50, x: 9 },
      days: { last: '2026-12-08', count: 3 },
      bestChain: { tripeaks: 7 },
      retro: 1,
      pending: ['first-win'],
      shown: 1,
    };
    const mine: AchievementStore = {
      ...emptyAchievements(),
      unlocked: { 'first-win': 0, 'no-help': 40, 'golf-win': 60 },
      days: { last: '2026-12-07', count: 2 },
      bestChain: { tripeaks: 5, golf: 3 },
      retro: 0,
      pending: ['first-win', 'wins-25'],
      shown: 0,
    };
    expect(mergeAchievements(stored, mine)).toEqual({
      v: 1,
      unlocked: { 'first-win': 0, 'no-help': 40, x: 9, 'golf-win': 60 },
      days: { last: '2026-12-08', count: 3 },
      bestChain: { tripeaks: 7, golf: 3 },
      retro: 1,
      pending: ['first-win'],
      shown: 1,
    });
    // a day already counted in the other tab is not counted again
    const m = mergeAchievements(stored, { ...mine, days: { last: '2026-12-08', count: 2 } });
    expect(applyEnd(m, ev({ day: '2026-12-08' })).days).toEqual({ last: '2026-12-08', count: 3 });
  });
});
