/** "Kurze Einführung": when it opens by itself (docs/analyse/yukon-erfolge.md §16.3), and its storage. */
import { describe, expect, it } from 'vitest';
import { INTRO_KEY, loadIntro, markIntroSeen, seenSilently, shouldShowIntro, validateIntro, type IntroDecision } from '../../src/app/intro/intro-model';
import { Kv, MemoryStorage } from '../../src/persist/kv';
import { DEFAULT_GLOBAL, defaultSettings, loadSettings, saveSettings, validateSettings } from '../../src/settings/settings';
import { GAMES } from '../../src/games/registry';
import { t } from '../../src/app/i18n';

const base: IntroDecision = { game: 'golf', enabled: true, seen: [], played: 0, hasSave: false, resumed: false, testMode: false, forced: false };
const show = (x: Partial<IntroDecision>): boolean => shouldShowIntro({ ...base, ...x });

describe('shouldShowIntro', () => {
  it('a fresh deal of an untouched game, setting on', () => {
    expect(show({})).toBe(true);
  });

  it('each condition alone prevents it', () => {
    expect(show({ resumed: true })).toBe(false);
    expect(show({ enabled: false })).toBe(false);
    expect(show({ seen: ['golf'] })).toBe(false);
    expect(show({ seen: ['klondike', 'spider'] })).toBe(true);
    expect(show({ played: 1 })).toBe(false);
    expect(show({ hasSave: true })).toBe(false);
  });

  it('tests: only when forced (&intro=1)', () => {
    expect(show({ testMode: true })).toBe(false);
    expect(show({ testMode: true, forced: true })).toBe(true);
    expect(show({ forced: true })).toBe(true);
    // forcing never overrides the rest
    expect(show({ testMode: true, forced: true, seen: ['golf'] })).toBe(false);
    expect(show({ testMode: true, forced: true, resumed: true })).toBe(false);
  });

  it('stats or a save mark the game seen without a sheet', () => {
    expect(seenSilently({ game: 'golf', seen: [], played: 3, hasSave: false })).toBe(true);
    expect(seenSilently({ game: 'golf', seen: [], played: 0, hasSave: true })).toBe(true);
    expect(seenSilently({ game: 'golf', seen: [], played: 0, hasSave: false })).toBe(false);
    expect(seenSilently({ game: 'golf', seen: ['golf'], played: 3, hasSave: true })).toBe(false);
  });
});

describe('intro storage', () => {
  it("validates, keeps 'seen' unique, marks once", () => {
    expect(validateIntro({ v: 1, seen: ['a', 3, 'a', 'b'] })).toEqual({ v: 1, seen: ['a', 'b'] });
    expect(validateIntro({ v: 1 })).toEqual({ v: 1, seen: [] });
    expect(validateIntro({ v: 2, seen: [] })).toBeNull();
    const mem = new MemoryStorage();
    const kv = new Kv(mem, 'solitaire/');
    expect(loadIntro(kv)).toEqual({ store: { v: 1, seen: [] }, locked: false });
    markIntroSeen(kv, 'golf');
    markIntroSeen(kv, 'golf');
    markIntroSeen(kv, 'spider');
    expect(JSON.parse(mem.getItem('solitaire/' + INTRO_KEY) as string)).toEqual({ v: 1, seen: ['golf', 'spider'] });
  });

  it('a newer value is left alone; a read-only Kv is never written', () => {
    const mem = new MemoryStorage();
    const raw = JSON.stringify({ v: 2, seen: { golf: true } });
    mem.setItem('solitaire/' + INTRO_KEY, raw);
    const kv = new Kv(mem, 'solitaire/');
    expect(loadIntro(kv).locked).toBe(true);
    markIntroSeen(kv, 'golf');
    expect(mem.getItem('solitaire/' + INTRO_KEY)).toBe(raw);
    const ro = new Kv(new MemoryStorage(), 'solitaire/');
    ro.readOnly = true;
    markIntroSeen(ro, 'golf');
    expect(ro.has(INTRO_KEY)).toBe(false);
  });

  it('setting "Kurze Einführung beim ersten Start": additive, default on', () => {
    expect(DEFAULT_GLOBAL.intros).toBe(true);
    expect(validateSettings({ v: 1, global: {} })?.global.intros).toBe(true);
    expect(validateSettings({ v: 1, global: { intros: 'no' } })?.global.intros).toBe(true);
    const kv = new Kv(new MemoryStorage(), 'solitaire/');
    const s = defaultSettings();
    s.global.intros = false;
    saveSettings(kv, s);
    expect(loadSettings(kv).global.intros).toBe(false);
  });
});

describe('intro texts', () => {
  it('every registered game and Yukon have a goal and 3–4 bullets; U+2019 apostrophes', () => {
    for (const id of [...GAMES.map((g) => g.id), 'yukon']) {
      const x = t.intro.games[id];
      expect(x?.goal, id).toBeTruthy();
      expect(x?.bullets.length, id).toBeGreaterThanOrEqual(3);
      expect(x?.bullets.length, id).toBeLessThanOrEqual(4);
    }
    expect(t.intro.games.yukon?.variants?.russian).toMatch(/^Spielart Russisch: /);
    expect(t.intro.title('Golf')).toBe('So geht’s: Golf');
    expect(t.intro.ok).toBe('Los geht’s');
    expect(t.menu.howTo).toBe('So geht’s');
    expect(t.intro.later).toBe('Diese Hilfe findest du jederzeit im Menü unter „So geht’s“.');
    const all = JSON.stringify([t.intro.later, t.intro.ok, t.menu.howTo, t.settings.introsNote, t.intro.games]);
    expect(all).not.toContain("'s");
  });
});
