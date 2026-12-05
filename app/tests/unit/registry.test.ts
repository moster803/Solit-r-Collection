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

  it('the launcher data (shelf) agrees with the module', async () => {
    for (const g of GAMES) {
      const m = await loadGame(g.id);
      expect(g.shelf.description).toBe(m.meta.description);
      expect(g.shelf.nCards).toBe(m.nCards);
      expect(g.shelf.art.length).toBeGreaterThan(0);
      // every combination of the option choices, plus garbage
      let combos: Record<string, unknown>[] = [{}];
      for (const o of m.options) combos = combos.flatMap((c) => o.choices.map((ch) => ({ ...c, [o.key]: ch.value })));
      for (const raw of [...combos, undefined, { draw: 'x' }]) {
        const opts = m.normalizeOptions(raw);
        expect(g.shelf.variantLabel(raw)).toBe(m.variantLabel(opts));
        expect(!!g.shelf.numbered).toBe(!!m.dealRange);
        if (g.shelf.numbered) expect(g.shelf.numbered.isDefaultVariant(raw)).toBe(m.variantKey(opts) === m.variantKey(m.normalizeOptions(undefined)));
        for (const orientation of ['portrait', 'landscape'] as const) expect(g.shelf.layout(raw, orientation)).toEqual(m.layout(opts, orientation));
      }
    }
  });
});
