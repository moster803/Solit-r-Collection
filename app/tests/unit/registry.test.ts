import { describe, expect, it } from 'vitest';
import { GAMES, loadGame } from '../../src/games/registry';

describe('game registry', () => {
  it('lazy-loads every registered game module with a matching id', async () => {
    for (const g of GAMES) {
      const m = await loadGame(g.id);
      expect(m.id).toBe(g.id);
      expect(m.meta.title).toBe(g.title);
      expect(m.normalizeOptions(undefined)).toEqual(m.defaultOptions);
    }
    await expect(loadGame('nope')).rejects.toThrow();
  });
});
