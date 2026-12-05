/**
 * Generic capabilities added for games after Klondike (docs/analyse/freecell.md §19.5):
 * deal stagger, deal riffle length, forgiving foundation drop, numbered deals, hint plans
 * and the solver client / worker request runner. Features only other games use are tested
 * with a tiny fake module (fake-game.ts).
 */

import { describe, expect, it, vi } from 'vitest';
import { MOTION, dealSchedule, dealStaggerFor } from '../../src/render/motion';
import { dealTicks } from '../../src/fx/spec';
import { feedbackParams } from '../../src/app/feedback-player';
import { computeLayout, resolveDrop, type Rect } from '../../src/render/layout-engine';
import { mirrorLayout, type LayoutSpec } from '../../src/engine/pile';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { GameSession } from '../../src/engine/session';
import { cloneState, serializeState } from '../../src/engine/state';
import type { Move } from '../../src/engine/moves';
import { dealInRange, hudTag, newSeedFor, nextDeal, resumeChoice } from '../../src/app/game/deal-numbers';
import { freecell } from '../../src/games/freecell';
import { createSolverClient, FALLBACK_BUDGET } from '../../src/solver/client';
import { runSolveRequest, type SolveRequest } from '../../src/solver/protocol';
import { de } from '../../src/app/i18n/de';
import { MAX_SEED } from '../../src/engine/rng';
import { miniBoard, miniBoardSvg } from '../../src/render/mini-board';
import { RANK_LABELS_DE } from '../../src/engine/card';
import { emptyStats, recordStarted, recordWin } from '../../src/stats/stats';
import { tileStats } from '../../src/app/shell/launcher-model';
import { board, c } from './helpers';
import { fakeGame } from './fake-game';

const o1: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };
const vp = (width: number, height: number) => ({ width, height, padX: 8, padTop: 6, padBottom: 6 });

describe('deal stagger (S5)', () => {
  it('keeps Klondike at 24 ms and squeezes big deals into ~900 ms', () => {
    expect(MOTION.dealMaxSpread).toBe(900);
    expect(dealStaggerFor(28)).toBe(24);
    expect(dealStaggerFor(52)).toBe(17);
    expect(dealStaggerFor(104)).toBe(9);
    expect(dealStaggerFor(1)).toBe(24);
    expect(dealStaggerFor(0)).toBe(24);
  });

  it('a 52-card deal (8 columns, card i to column i mod 8) starts its last card at 51 · 17 ms', () => {
    const cards = Array.from({ length: 52 }, (_, i) => ({ card: i, pile: `t${i % 8}`, index: Math.floor(i / 8), column: i % 8, faceUp: true }));
    const plan = dealSchedule(cards, dealStaggerFor(52));
    expect(plan.steps.map((s) => s.card)).toEqual(cards.map((x) => x.card));
    expect(plan.steps.at(-1)?.delay).toBe(51 * 17);
  });
});

describe('deal riffle length (S7)', () => {
  it('one tick per 2 dealt cards', () => {
    expect(dealTicks(28)).toHaveLength(14);
    expect(dealTicks(52)).toHaveLength(26);
  });

  it('the player passes the deal count (and the foundation note) to the synth', () => {
    expect(feedbackParams('deal', { context: 'deal', count: 52 })).toEqual({ count: 52 });
    expect(feedbackParams('deal', { context: 'deal' })).toEqual({});
    expect(feedbackParams('place', { count: 52 })).toEqual({});
    expect(feedbackParams('foundation', { card: c('Ah') }).hz).toBeGreaterThan(0);
  });
});

describe('forgiving foundation drop: resolveDrop (S12)', () => {
  // ♠ A on f0, ♥ A…4 on f1, 5♥ on top of t0
  const s = board({ f0: ['As'], f1: ['Ah', '2h', '3h', '4h'], t0: ['5h'], t1: ['Kc'] }, { fill: true });
  const L = computeLayout(klondike.layout(o1, 'portrait'), s, vp(360, 634));
  const slot = (id: string): Rect => ({ ...(L.piles.get(id)?.slot as Rect) });
  const targetsOf = (pile: string, index: number): string[] =>
    klondike.legalMoves(s, o1).flatMap((m) => (m.t === 'move' && m.from === pile && m.index === index ? [m.to] : []));

  it('5♥ dropped right on the ♠ foundation plays to the ♥ foundation', () => {
    const targets = targetsOf('t0', 0);
    expect(targets).toEqual(['f1']);
    expect(resolveDrop(L, targets, slot('f0'), null, 't0')).toBe('f1');
  });

  it('is the plain magnet choice when the card is over a valid target', () => {
    expect(resolveDrop(L, ['f1'], slot('f1'), null, 't0')).toBe('f1');
  });

  it('nothing when the card lies over a non-foundation pile, or no / several foundations are targets', () => {
    const over = slot('t3');
    expect(resolveDrop(L, ['f1'], over, null, 't0')).toBeNull();
    expect(resolveDrop(L, [], slot('f0'), null, 't0')).toBeNull();
    expect(resolveDrop(L, ['f2', 'f3'], slot('f0'), null, 't0')).toBeNull();
  });

  it('the source pile is never "the pile under the card"', () => {
    // a card from f0 dropped back on f0: no forgiving move to the only other foundation target
    expect(resolveDrop(L, ['f2'], slot('f0'), null, 'f0')).toBeNull();
    expect(resolveDrop(L, ['f2'], slot('f0'), null, null)).toBe('f2');
  });
});

describe('slot hints (S2)', () => {
  it('mirrorLayout keeps emptyHint and suit', () => {
    const spec: LayoutSpec = {
      orientation: 'portrait',
      cols: 3,
      rows: 1,
      cardAspect: 1.4,
      piles: [
        { id: 'c0', kind: 'cell', fan: 'none', at: { col: 0, row: 0 }, emptyHint: 'cell', label: 'Zelle 1' },
        { id: 'f0', kind: 'foundation', fan: 'none', at: { col: 2, row: 0 }, emptyHint: 'suit', suit: 1, label: 'Ablage Herz' },
      ],
    };
    const m = mirrorLayout(spec);
    expect(m.piles[0]).toMatchObject({ emptyHint: 'cell', at: { col: 2, row: 0 } });
    expect(m.piles[1]).toMatchObject({ emptyHint: 'suit', suit: 1, at: { col: 0, row: 0 } });
  });
});

describe('numbered deals (S8, S9)', () => {
  const range = { min: 1, max: 1_000_000 };

  it('newSeed: the game’s randomSeed if it has one, else the engine’s', () => {
    const plain = fakeGame();
    const seq = [0.5];
    const r = (): number => seq.shift() ?? 0;
    expect(newSeedFor(plain, { level: 1 }, r)).toBe(Math.floor(0.5 * MAX_SEED));
    const calls: unknown[] = [];
    const numbered = fakeGame({
      dealRange: range,
      randomSeed: (o, random) => {
        calls.push(o);
        return 1 + Math.floor(random() * 1_000_000);
      },
    });
    expect(newSeedFor(numbered, { level: 2 }, () => 0.25)).toBe(250_001);
    expect(calls).toEqual([{ level: 2 }]);
    expect(klondike.randomSeed).toBeUndefined();
  });

  it('dealInRange: any seed without a range, else min…max', () => {
    expect(dealInRange(fakeGame(), 2_000_000_000)).toBe(true);
    const g = fakeGame({ dealRange: range });
    expect(dealInRange(g, 0)).toBe(false);
    expect(dealInRange(g, 1)).toBe(true);
    expect(dealInRange(g, 1_000_000)).toBe(true);
    expect(dealInRange(g, 1_000_001)).toBe(false);
  });

  it('resumeChoice: a saved deal outside the range starts anew; an unstarted one with other rules is re-dealt', () => {
    const g = fakeGame({ dealRange: range });
    const one = { level: 1 } as const;
    const two = { level: 2 } as const;
    expect(resumeChoice(g, { seed: 5, opts: one, counted: true }, one)).toBe('resume');
    expect(resumeChoice(g, { seed: 5, opts: one, counted: false }, one)).toBe('resume');
    // review: start-page settings did not reach an untouched saved deal
    expect(resumeChoice(g, { seed: 5, opts: one, counted: false }, two)).toBe('redeal');
    // a started game keeps its rules (they apply from the next game)
    expect(resumeChoice(g, { seed: 5, opts: one, counted: true }, two)).toBe('resume');
    // review: a corrupted save with seed 0 resumed as "Nr. 0"
    expect(resumeChoice(g, { seed: 0, opts: one, counted: true }, one)).toBe('new');
    expect(resumeChoice(g, { seed: 1_000_001, opts: one, counted: false }, one)).toBe('new');
    // without a range every seed resumes (Klondike)
    expect(resumeChoice(fakeGame(), { seed: 0, opts: one, counted: true }, one)).toBe('resume');
  });

  it('nextDeal (win sheet): seed + 1, wraps, skips known unsolvable deals; null without a range', () => {
    expect(nextDeal(fakeGame(), 5, { level: 1 })).toBeNull();
    const g = fakeGame({ dealRange: { min: 1, max: 10 }, knownUnsolvable: (n) => n === 7 });
    expect(nextDeal(g, 5, { level: 1 })).toBe(6);
    expect(nextDeal(g, 6, { level: 1 })).toBe(8);
    expect(nextDeal(g, 10, { level: 1 })).toBe(1);
    expect(nextDeal(freecell, 11981, { cells: 4 })).toBe(11983);
    expect(nextDeal(freecell, 11981, { cells: 3 })).toBe(11982);
    expect(freecell.knownUnsolvable?.(11982, { cells: 4 })).toBe(true);
    expect(freecell.knownUnsolvable?.(617, { cells: 4 })).toBe(false);
  });

  it('HUD tag: variant label; with a deal range the number, plus the variant only when not the default', () => {
    expect(hudTag(klondike, o1, 1234)).toBe(klondike.variantLabel(o1));
    const g = fakeGame({ dealRange: range });
    expect(hudTag(g, { level: 1 }, 11982)).toBe('Nr. 11.982');
    expect(hudTag(g, { level: 2 }, 11982)).toBe('Nr. 11.982 · Stufe 2');
    expect(hudTag(fakeGame(), { level: 2 }, 11982)).toBe('Stufe 2');
  });

  it('German strings', () => {
    expect(de.toast.tooMany(3, false)).toBe('Nur 3 Karten auf einmal – mach Zellen oder Spalten frei.');
    expect(de.toast.tooMany(1, false)).toBe('Nur 1 Karte auf einmal – mach Zellen oder Spalten frei.');
    expect(de.toast.tooMany(2, true)).toBe('Auf eine leere Spalte nur 2 Karten auf einmal.');
    expect(de.toast.noSuchDeal('1', '1.000.000')).toBe('Diese Spielnummer gibt es nicht (1 bis 1.000.000). Hier ist ein zufälliges Spiel.');
    expect(de.chooseDeal.invalid('1', '1.000.000')).toBe('Bitte eine Zahl von 1 bis 1.000.000 eingeben.');
    expect(de.settings.leftHanded).toBe('Linkshänder-Modus (Spielfeld gespiegelt)');
  });
});

describe('hint plans: planHint / adoptPlan (S13)', () => {
  // two cards can go home: A♠ (t0), then 2♠ (t1)
  const start = (): GameSession<KlondikeOptions> =>
    new GameSession(klondike, o1, 1, board({ t0: ['Kh', 'As'], t1: ['Qc', '2s'], t2: ['Ks'] }, { fill: true }));
  const plan: Move[] = [
    { t: 'move', from: 't0', index: 1, to: 'f0' },
    { t: 'move', from: 't1', index: 1, to: 'f0' },
  ];

  it('adopts a legal plan and follows it move by move', () => {
    const s = start();
    expect(s.planHint()).toBeNull();
    expect(s.adoptPlan(plan)).toEqual(plan[0]);
    expect(s.planHint()).toEqual(plan[0]);
    expect(s.hint()).toEqual(plan[0]);
    s.play(plan[0] as Move, 'off');
    expect(s.planHint()).toEqual(plan[1]);
  });

  it('finds its place again after the player’s own autoplay played planned moves', () => {
    const s = start();
    const king: Move = { t: 'move', from: 't2', index: 0, to: 't3' };
    const queen: Move = { t: 'move', from: 't1', index: 0, to: 't0' };
    s.adoptPlan([king, ...plan, queen]);
    // the player moves the king; autoplay 'always' then sends A♠ and 2♠ home on its own
    s.play(king, 'always');
    expect(s.state.piles.f0).toHaveLength(2);
    expect(s.planHint()).toEqual(queen);
    // off the plan (A♠ home first, without autoplay): no plan board → dropped
    const s2 = start();
    s2.adoptPlan([king, ...plan, queen]);
    s2.play({ t: 'move', from: 't0', index: 1, to: 'f0' }, 'off');
    expect(s2.planHint()).toBeNull();
  });

  it('rejects a plan with an illegal step and keeps no plan', () => {
    const s = start();
    const before = cloneState(s.state);
    expect(s.adoptPlan([plan[1] as Move])).toBeNull();
    expect(s.adoptPlan([plan[0] as Move, { t: 'move', from: 't0', index: 0, to: 'f1' }])).toBeNull();
    expect(s.planHint()).toBeNull();
    expect(serializeState(s.state)).toEqual(serializeState(before));
    expect(s.adoptPlan([])).toBeNull();
  });

  it('a newly adopted plan replaces the old one; leaving the plan drops it', () => {
    const s = start();
    s.adoptPlan(plan);
    s.play({ t: 'move', from: 't2', index: 0, to: 't3' }, 'off'); // not on the plan
    expect(s.planHint()).toBeNull();
    expect(s.adoptPlan(plan)).toEqual(plan[0]);
  });

  it('hint() without a plan is unchanged (heuristic)', () => {
    const a = start();
    const b = start();
    b.adoptPlan(plan);
    b.adoptPlan([plan[1] as Move]); // rejected: drops the plan
    expect(b.hint()).toEqual(a.hint());
  });
});

describe('solver worker request runner', () => {
  const g = fakeGame();
  const req = (over: Partial<SolveRequest> = {}): SolveRequest => ({
    id: 1,
    game: 'fake',
    opts: { level: 2 },
    state: serializeState(g.deal(5, { level: 1 })),
    budget: { maxNodes: 1000 },
    ...over,
  });

  it('loads the game, restores the state and solves it with the budget', async () => {
    const r = await runSolveRequest(req(), async () => g);
    expect(r.status).toBe('solved');
    expect(g.solveCalls.at(-1)?.budget).toEqual({ maxNodes: 1000 });
  });

  it('anything wrong gives unknown, never a wrong answer', async () => {
    const bad = serializeState(g.deal(5, { level: 1 }));
    bad.piles.a = [0, 0];
    expect((await runSolveRequest(req({ state: bad }), async () => g)).status).toBe('unknown');
    expect((await runSolveRequest(req(), async () => Promise.reject(new Error('no chunk')))).status).toBe('unknown');
    const noSolve = fakeGame();
    delete (noSolve as { solve?: unknown }).solve;
    expect((await runSolveRequest(req(), async () => noSolve)).status).toBe('unknown');
    const throws = fakeGame({ solve: () => { throw new Error('boom'); } });
    expect((await runSolveRequest(req(), async () => throws)).status).toBe('unknown');
    const invalid = fakeGame({ validateState: () => false });
    expect((await runSolveRequest(req(), async () => invalid)).status).toBe('unknown');
  });
});

describe('solver client', () => {
  const st = (g: ReturnType<typeof fakeGame>) => g.deal(1, { level: 1 });

  it('without Worker (node) solves on the main thread with the small budget, after a tick', async () => {
    expect(typeof (globalThis as { Worker?: unknown }).Worker).toBe('undefined');
    const g = fakeGame();
    const client = createSolverClient();
    const p = client.solve(g, { level: 1 }, st(g), { maxNodes: 200_000, maxMs: 3000 });
    expect(g.solveCalls).toHaveLength(0); // not synchronous
    const r = await p;
    expect(r.status).toBe('solved');
    expect(g.solveCalls[0]?.budget).toEqual(FALLBACK_BUDGET);
    const small = await client.solve(g, { level: 1 }, st(g), { maxNodes: 500 });
    expect(small.status).toBe('solved');
    expect(g.solveCalls[1]?.budget).toEqual({ maxNodes: 500, maxMs: 250 });
  });

  it('cancel() settles pending requests as unknown without solving', async () => {
    const g = fakeGame();
    const client = createSolverClient(null);
    const p = client.solve(g, { level: 1 }, st(g), { maxNodes: 100 });
    client.cancel();
    expect((await p).status).toBe('unknown');
    await new Promise((r) => setTimeout(r, 5));
    expect(g.solveCalls).toHaveLength(0);
  });

  it('a game without solve, or a disposed client, answers unknown', async () => {
    const g = fakeGame();
    delete (g as { solve?: unknown }).solve;
    const client = createSolverClient(null);
    expect((await client.solve(g, { level: 1 }, st(fakeGame()), { maxNodes: 100 })).status).toBe('unknown');
    const g2 = fakeGame();
    client.dispose();
    expect((await client.solve(g2, { level: 1 }, st(g2), { maxNodes: 100 })).status).toBe('unknown');
  });

  /** A Worker stand-in that answers through runSolveRequest (like worker.ts) or stays silent. */
  class FakeWorker {
    onmessage: ((e: MessageEvent<unknown>) => void) | null = null;
    onerror: ((e: ErrorEvent) => void) | null = null;
    terminated = false;
    sent: SolveRequest[] = [];
    constructor(private readonly answer: boolean, private readonly game: ReturnType<typeof fakeGame>) {}
    postMessage(req: SolveRequest): void {
      this.sent.push(req);
      if (!this.answer) return;
      void runSolveRequest(req, async () => this.game).then((result) => {
        if (!this.terminated) this.onmessage?.({ data: { id: req.id, result } } as MessageEvent<unknown>);
      });
    }
    terminate(): void {
      this.terminated = true;
    }
  }

  it('uses one lazy worker with the full budget; cancel terminates it and the next request makes a new one', async () => {
    const g = fakeGame();
    const workers: FakeWorker[] = [];
    let answer = true;
    const client = createSolverClient(() => {
      const w = new FakeWorker(answer, g);
      workers.push(w);
      return w as unknown as Worker;
    });
    expect(workers).toHaveLength(0);
    const r = await client.solve(g, { level: 1 }, st(g), { maxNodes: 200_000, maxMs: 3000 });
    expect(r.status).toBe('solved');
    expect(workers).toHaveLength(1);
    expect(workers[0]?.sent[0]).toMatchObject({ game: 'fake', opts: { level: 1 }, budget: { maxNodes: 200_000, maxMs: 3000 } });
    expect(g.solveCalls.at(-1)?.budget).toEqual({ maxNodes: 200_000, maxMs: 3000 });
    await client.solve(g, { level: 1 }, st(g), { maxNodes: 10 });
    expect(workers).toHaveLength(1); // reused
    client.cancel(); // nothing pending: the worker stays
    expect(workers[0]?.terminated).toBe(false);

    // a search that does not answer: cancel → unknown, worker terminated, next call → new worker
    const w0 = workers[0] as FakeWorker;
    (w0 as unknown as { answer: boolean }).answer = false;
    const pending = client.solve(g, { level: 1 }, st(g), { maxNodes: 10 });
    client.cancel();
    expect((await pending).status).toBe('unknown');
    expect(w0.terminated).toBe(true);
    answer = true;
    expect((await client.solve(g, { level: 1 }, st(g), { maxNodes: 10 })).status).toBe('solved');
    expect(workers).toHaveLength(2);
  });

  it('a worker that fails to load hands its requests to the main thread', async () => {
    const g = fakeGame();
    let w: FakeWorker | null = null;
    const client = createSolverClient(() => (w = new FakeWorker(false, g)) as unknown as Worker);
    const p = client.solve(g, { level: 1 }, st(g), { maxNodes: 200_000 });
    const fw = w as unknown as FakeWorker;
    fw.onerror?.({ preventDefault: vi.fn() } as unknown as ErrorEvent);
    expect(fw.terminated).toBe(true);
    const r = await p;
    expect(r.status).toBe('solved');
    expect(g.solveCalls.at(-1)?.budget).toEqual(FALLBACK_BUDGET);
  });

  it('a factory that throws falls back to the main thread', async () => {
    const g = fakeGame();
    const client = createSolverClient(() => {
      throw new Error('no module workers');
    });
    expect((await client.solve(g, { level: 1 }, st(g), { maxNodes: 100 })).status).toBe('solved');
  });
});

describe('second-game generics: preview, progress, stats (S15)', () => {
  // a FreeCell-like layout built here (the real one lives in games/freecell): 2 cells, 2 suit foundations, 2 columns
  const spec: LayoutSpec = {
    orientation: 'portrait',
    cols: 4.21,
    rows: 3,
    cardAspect: 1.4,
    piles: [
      { id: 'c0', kind: 'cell', fan: 'none', at: { col: 0, row: 0 }, emptyHint: 'cell', label: 'Zelle 1' },
      { id: 'c1', kind: 'cell', fan: 'none', at: { col: 1.07, row: 0 }, emptyHint: 'cell', label: 'Zelle 2' },
      { id: 'f0', kind: 'foundation', fan: 'none', at: { col: 2.14, row: 0 }, emptyHint: 'suit', suit: 0, label: 'Ablage Pik' },
      { id: 'f1', kind: 'foundation', fan: 'none', at: { col: 3.21, row: 0 }, emptyHint: 'suit', suit: 1, label: 'Ablage Herz' },
      { id: 't0', kind: 'tableau', fan: 'down', at: { col: 0, row: 1.18 }, fanStep: { faceUp: 0.28, faceDown: 0.28 }, extent: 'fill', emptyHint: 'none', label: 'Spalte 1' },
      { id: 't1', kind: 'tableau', fan: 'down', at: { col: 1.07, row: 1.18 }, fanStep: { faceUp: 0.28, faceDown: 0.28 }, extent: 'fill', emptyHint: 'none', label: 'Spalte 2' },
    ],
  };

  it('mini board: slot class per kind (darker cells), "x von N" counts only foundation cards', () => {
    const all = Array.from({ length: 52 }, (_, i) => i);
    const board = { piles: { c0: [51], c1: [], f0: [0, 1, 2], f1: [13], t0: all.slice(3, 13), t1: [...all.slice(14, 51)] }, faceUp: '1'.repeat(52) };
    const m = miniBoard(spec, board, 300, 260);
    expect(m.slots.map((s) => s.kind)).toEqual(['cell', 'cell', 'foundation', 'foundation', 'tableau', 'tableau']);
    expect(m.foundationCards).toBe(4);
    expect(m.totalCards).toBe(52);
    const svg = miniBoardSvg(m, RANK_LABELS_DE);
    expect(svg).toContain('class="ms ms-cell"');
    expect(svg).toContain('class="ms ms-foundation"');
  });

  it('stats buckets and the tile rate are per game and variant key (e.g. cells4 / cells3)', () => {
    const d = emptyStats();
    recordStarted(d, 'freecell', 'cells4');
    recordWin(d, 'freecell', 'cells4', { timeMs: 200_000, moves: 90, score: null, countsForRecords: true });
    recordStarted(d, 'freecell', 'cells3');
    recordStarted(d, 'klondike', 'draw1');
    expect(d.games.freecell?.cells4?.won).toBe(1);
    expect(d.games.freecell?.cells3?.played).toBe(1);
    expect(tileStats(d, 'freecell').played).toBe(2);
    expect(tileStats(d, 'freecell').won).toBe(1);
    expect(tileStats(d, 'klondike').played).toBe(1);
  });
});
