/** "Erfolge" catalogue (docs/analyse/yukon-erfolge.md §13): ids, texts, glyphs, visibility. */
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, CATALOGUE_VERSION, PYRAMID_PASS, findAchievement, visibleAchievements, type AchievementDef } from '../../src/achievements';
import { PASS } from '../../src/games/pyramid/rules';
import { GAMES } from '../../src/games/registry';
import { t } from '../../src/app/i18n';
import { FIVE, SEVEN, SIX } from './ach-helpers';

const ALL = ACHIEVEMENTS as readonly AchievementDef[];
const GLYPHS = ['star', 'laurel', 'compass', 'feather', 'calendar', 'clock', 'chain', 'flag', 'game'];

describe('achievements catalogue', () => {
  it('25 defs with unique ids, in display order', () => {
    // still 1: a new game is no reason for another grant from old statistics
    expect(CATALOGUE_VERSION).toBe(1);
    expect(ALL).toHaveLength(25);
    expect(new Set(ALL.map((d) => d.id)).size).toBe(25);
    expect(ALL.map((d) => d.id)).toEqual([
      'first-win', 'wins-25', 'wins-100', 'all-games', 'no-help', 'days-10',
      'klondike-win', 'klondike-draw3', 'klondike-fast',
      'freecell-win', 'freecell-10', 'freecell-2cells',
      'spider-win', 'spider-2', 'spider-4',
      'yukon-win', 'yukon-10', 'yukon-russian',
      'tripeaks-win', 'tripeaks-chain',
      'golf-win', 'golf-under', 'golf-round',
      'pyramid-win', 'pyramid-pass1',
    ]);
  });

  it('6 general, 3 per classic game, 2–3 per quick game', () => {
    const per = (g?: string): number => ALL.filter((d) => d.game === g).length;
    expect(per(undefined)).toBe(6);
    for (const g of ['klondike', 'freecell', 'spider', 'yukon', 'golf']) expect(per(g)).toBe(3);
    for (const g of ['tripeaks', 'pyramid']) expect(per(g)).toBe(2);
  });

  it('every def has a rule, a known glyph and German texts', () => {
    for (const d of ALL) {
      expect(!!d.stats || !!d.event, d.id).toBe(true);
      expect(GLYPHS).toContain(d.glyph);
      if (d.glyph === 'game') expect(d.game, d.id).toBeTruthy();
      const text = t.achievements.items[d.id];
      expect(text?.title, d.id).toBeTruthy();
      expect(text?.desc, d.id).toMatch(/\.$/);
    }
    expect(Object.keys(t.achievements.items).sort()).toEqual(ALL.map((d) => d.id).sort());
    expect(t.achievements.items['no-help']).toEqual({ title: 'Ohne Netz', desc: 'Gewinne einen Klassiker, ohne „Zurück“ oder einen Tipp zu nutzen.' });
    expect(t.achievements.items['days-10']?.title).toBe('Stammgast');
    expect(findAchievement('golf-under')?.mark).toBe('−3');
    expect(t.achievements.items['yukon-win']).toEqual({ title: 'Am Yukon', desc: 'Gewinne Yukon.' });
    expect(t.achievements.items['yukon-10']).toEqual({ title: 'Goldgräber', desc: 'Gewinne 10 Partien Yukon.' });
    expect(t.achievements.items['yukon-russian']).toEqual({ title: 'Russische Schule', desc: 'Gewinne Yukon in der Spielart Russisch.' });
  });

  it('defs of unregistered games are hidden; every game of the catalogue is registered', () => {
    expect(SEVEN).toEqual(GAMES.map((g) => ({ id: g.id, group: g.group ?? 'classic' })));
    expect(visibleAchievements(SEVEN)).toHaveLength(25);
    expect(visibleAchievements(SIX)).toHaveLength(22);
    expect(visibleAchievements(FIVE)).toHaveLength(20);
    expect(visibleAchievements(FIVE).some((d) => d.game === 'pyramid')).toBe(false);
    expect(visibleAchievements([]).map((d) => d.id)).toHaveLength(6);
    // no def for a game that is not in the registry (a def of a game that is not there yet could never be reached)
    for (const d of ALL) if (d.game) expect(GAMES.some((g) => g.id === d.game), d.id).toBe(true);
    // the registry as it is today: every visible def belongs to a registered game
    const reg = GAMES.map((g) => ({ id: g.id, group: g.group ?? 'classic' }));
    for (const d of visibleAchievements(reg)) if (d.game) expect(GAMES.some((g) => g.id === d.game)).toBe(true);
  });

  it("Pyramide's pass counter name matches the module", () => {
    expect(PYRAMID_PASS).toBe(PASS);
  });
});
