import { describe, expect, it } from 'vitest';
import { GAMES, findGame, loadGame } from '../../src/games/registry';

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
      // progress in finished runs needs whole runs of 13
      if (g.shelf.progressUnit !== undefined) expect(['card', 'run', 'cleared']).toContain(g.shelf.progressUnit);
      if (g.shelf.progressUnit === 'run') expect(m.nCards % 13).toBe(0);
      // quick games: cleared cards of the dealt tableau, the result kind of the module
      if (g.shelf.progressUnit === 'cleared') {
        const dealt = m.deal(1, m.defaultOptions);
        const kinds = new Map(m.layout(m.defaultOptions, 'portrait').piles.map((p) => [p.id, p.kind]));
        const onTableau = Object.entries(dealt.piles).reduce((n, [id, cards]) => n + (kinds.get(id) === 'tableau' ? cards.length : 0), 0);
        expect(g.shelf.tableauCards).toBe(onTableau);
      } else expect(g.shelf.tableauCards).toBeUndefined();
      expect(g.shelf.result).toBe(m.result);
      if (m.result) expect(m.isOver).toBeTypeOf('function');
      expect(['classic', 'quick', undefined]).toContain(g.group);
      if (m.faces) expect(m.faces(m.defaultOptions)).toHaveLength(m.nCards);
      // every combination of the option choices, plus garbage
      let combos: Record<string, unknown>[] = [{}];
      for (const o of m.options) combos = combos.flatMap((c) => o.choices.map((ch) => ({ ...c, [o.key]: ch.value })));
      for (const raw of [...combos, undefined, { draw: 'x' }]) {
        const opts = m.normalizeOptions(raw);
        expect(g.shelf.variantLabel(raw)).toBe(m.variantLabel(opts));
        expect(!!g.shelf.numbered).toBe(!!m.dealRange);
        if (g.shelf.numbered) expect(g.shelf.numbered.isDefaultVariant(raw)).toBe(m.variantKey(opts) === m.variantKey(m.normalizeOptions(undefined)));
        for (const orientation of ['portrait', 'landscape'] as const) expect(g.shelf.layout(raw, orientation)).toEqual(m.layout(opts, orientation));
        // faces of the preview = the module's faces (games with a face table only)
        expect(!!g.shelf.faces).toBe(!!m.faces);
        if (g.shelf.faces && m.faces) expect(g.shelf.faces(raw)).toEqual(m.faces(opts));
      }
    }
  });

  it('registers Klondike, FreeCell and Spider in launcher order; Spider counts progress in runs and has faces', async () => {
    expect(GAMES.map((g) => g.id)).toEqual(['klondike', 'freecell', 'spider', 'yukon', 'tripeaks', 'golf', 'pyramid']);
    expect(GAMES.map((g) => g.group ?? 'classic')).toEqual(['classic', 'classic', 'classic', 'classic', 'quick', 'quick', 'quick']);
    const sp = findGame('spider');
    expect(sp?.title).toBe('Spider');
    expect(sp?.shelf.progressUnit).toBe('run');
    expect(sp?.shelf.faces).toBeTypeOf('function');
    const m = await loadGame('spider');
    expect(m.faces?.(m.defaultOptions)).toHaveLength(104);
    expect(m.followUp).toBeTypeOf('function');
    // the games without a face table and without follow-ups stay that way
    for (const id of ['klondike', 'freecell']) {
      const g = await loadGame(id);
      expect(g.faces).toBeUndefined();
      expect(g.followUp).toBeUndefined();
      expect(findGame(id)?.shelf.progressUnit ?? 'card').toBe('card');
    }
  });

  it('registers Yukon as the fourth Klassiker: numbered, progress in cards, solver and way back', async () => {
    const e = findGame('yukon');
    expect(e?.title).toBe('Yukon');
    expect(e?.shelf.progressUnit ?? 'card').toBe('card');
    expect(e?.shelf.numbered).toBeDefined();
    expect(e?.shelf.variantLabel({ variant: 'russian' })).toBe('Russisch');
    expect(e?.shelf.art.length).toBeLessThanOrEqual(8);
    const m = await loadGame('yukon');
    expect(m.dealRange).toEqual({ min: 1, max: 1_000_000 });
    expect(m.solve).toBeTypeOf('function');
    expect(m.wayBack).toBeDefined();
    expect(m.pileIds(m.defaultOptions).some((p) => /stock|waste/.test(p))).toBe(false);
    for (const k of ['faces', 'followUp', 'result', 'isOver', 'chain', 'ownTap'] as const) expect(m[k]).toBeUndefined();
  });

  it('registers TriPeaks, Golf and Pyramide as quick games with results and cleared-card progress', async () => {
    const want = [
      { id: 'tripeaks', title: 'TriPeaks', result: 'points', tableauCards: 28, holes: 0 },
      { id: 'golf', title: 'Golf', result: 'left', tableauCards: 35, holes: 9 },
      { id: 'pyramid', title: 'Pyramide', result: 'points', tableauCards: 28, holes: 0 },
    ] as const;
    for (const w of want) {
      const e = findGame(w.id);
      expect(e?.title).toBe(w.title);
      expect(e?.group).toBe('quick');
      expect(e?.shelf.progressUnit).toBe('cleared');
      expect(e?.shelf.tableauCards).toBe(w.tableauCards);
      expect(e?.shelf.result).toBe(w.result);
      expect(e?.shelf.numbered).toBeDefined();
      expect(e?.shelf.art.length).toBeLessThanOrEqual(6);
      const m = await loadGame(w.id);
      expect(m.result).toBe(w.result);
      expect(m.ownTap).toBe(true);
      expect(m.isOver).toBeTypeOf('function');
      expect(m.chain).toBeTypeOf('function');
      expect(m.isStuck).toBeUndefined();
      expect(m.solve).toBeUndefined();
      expect(m.dealRange).toEqual({ min: 1, max: 1_000_000 });
      // a round of holes only for Golf with "Runde über 9 Löcher"
      const roundOpts = m.normalizeOptions({ round: true });
      expect(m.holes?.(roundOpts) ?? 0).toBe(w.holes);
      expect(m.holes?.(m.defaultOptions) ?? 0).toBe(0);
    }
    expect((await loadGame('tripeaks')).meta.category).toBe('chain');
    expect((await loadGame('golf')).meta.category).toBe('chain');
    expect((await loadGame('pyramid')).meta.category).toBe('pair');
  });
});
