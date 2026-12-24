/**
 * Generic capabilities added for Yukon and the Phase 7 extras (docs/analyse/yukon-erfolge.md §1):
 * refusal texts, the px floor of 'fill' layouts, the capped drag trail, the 'achievement' sound.
 * Game-independent: a synthetic 7-column board stands in for a Yukon-like layout.
 */
import { describe, expect, it } from 'vitest';
import type { LayoutSpec, PileSpec } from '../../src/engine/pile';
import { createState, type GameState } from '../../src/engine/state';
import { computeLayout } from '../../src/render/layout-engine';
import { MOTION, stackTrailK } from '../../src/render/motion';
import { refusalText } from '../../src/app/game/refusal';
import { freecell } from '../../src/games/freecell';
import { ACHIEVEMENT_NOTES, VIBRATION, scalePattern, soundFor, vibrationFor } from '../../src/fx/spec';
import { LEVEL } from '../../src/fx/synth';
import { t } from '../../src/app/i18n';

describe('refusal texts', () => {
  it('kingOnly, sameSuit and notFree', () => {
    expect(refusalText({ code: 'kingOnly' })).toBe('Auf eine leere Spalte passt nur ein König.');
    expect(refusalText({ code: 'sameSuit' })).toBe('Bei Russisch passt nur dieselbe Farbe, zum Beispiel Herz 7 auf Herz 8.');
    expect(refusalText({ code: 'notFree' })).toBe('Auf die Ablage geht nur die unterste Karte einer Spalte.');
    expect(t.toast.kingOnly).toBe(refusalText({ code: 'kingOnly' }));
  });
});

/** 7 fill columns, Yukon-like (cols 10.14 landscape): 4 foundations on the right. */
function sevenColumns(fill: LayoutSpec['fill']): LayoutSpec {
  const piles: PileSpec[] = [];
  for (let i = 0; i < 7; i++) {
    piles.push({ id: `t${i}`, kind: 'tableau', fan: 'down', at: { col: i * 1.1, row: 0 }, fanStep: { faceUp: 0.3, faceDown: 0.12 }, extent: 'fill', emptyHint: 'none', label: `Spalte ${i + 1}` });
  }
  for (let i = 0; i < 4; i++) piles.push({ id: `f${i}`, kind: 'foundation', fan: 'none', at: { col: 7.9 + (i % 2) * 1.1, row: Math.floor(i / 2) * 1.15 }, emptyHint: 'none', label: `Ablage ${i + 1}` });
  return { orientation: 'landscape', cols: 10.14, rows: 2.6, cardAspect: 1.4, piles, ...(fill ? { fill } : {}) };
}

/** `long` face-up cards in t0, one face-up card in every other column. */
function board(long: number): GameState {
  const s = createState(52, [...Array.from({ length: 7 }, (_, i) => `t${i}`), 'f0', 'f1', 'f2', 'f3']);
  let c = 0;
  for (; c < long; c++) (s.piles.t0 as number[]).push(c);
  for (let i = 1; i < 7; i++) (s.piles[`t${i}`] as number[]).push(c++);
  for (let i = 0; c < 52; c++, i++) (s.piles[`f${i % 4}`] as number[]).push(c);
  for (const p of Object.values(s.piles)) for (const x of p) s.faceUp[x] = 1;
  return s;
}

const vp = (width: number, height: number) => ({ width, height, padX: 6, padTop: 6, padBottom: 6 });

describe('LayoutSpec.fill.minPx (a px floor)', () => {
  const tablet = vp(1024, 600);
  const grid = (spec: LayoutSpec, v = tablet): number => computeLayout(spec, board(1), v).cw;

  it('short columns: the floor does nothing', () => {
    const a = computeLayout(sevenColumns({ minUpStep: 0.16, indexPad: 2 }), board(8), tablet);
    const b = computeLayout(sevenColumns({ minUpStep: 0.16, indexPad: 2, minPx: 34 }), board(8), tablet);
    expect(b.cw).toBe(a.cw);
    expect(b.cards).toEqual(a.cards);
  });

  it('a long column shrinks the cards down to minPx, then packs instead', () => {
    const g = grid(sevenColumns({}));
    const free = computeLayout(sevenColumns({ minUpStep: 0.16, indexPad: 2 }), board(40), tablet);
    expect(free.cw).toBeLessThan(48);
    const floored = computeLayout(sevenColumns({ minUpStep: 0.16, indexPad: 2, minPx: 48 }), board(40), tablet);
    expect(floored.cw).toBeCloseTo(48, 6);
    expect(g).toBeGreaterThan(48);
    // packed: the column still ends inside the board
    const last = floored.cards[39] as { y: number };
    expect(last.y + floored.ch).toBeLessThanOrEqual(tablet.height - tablet.padBottom + 1e-6);
  });

  it('the larger of minScale and minPx wins; never above the grid width', () => {
    const g = grid(sevenColumns({}));
    expect(computeLayout(sevenColumns({ indexPad: 2, minScale: 0.4, minPx: 48 }), board(40), tablet).cw).toBeCloseTo(48, 6);
    expect(computeLayout(sevenColumns({ indexPad: 2, minScale: 0.6, minPx: 20 }), board(40), tablet).cw).toBeCloseTo(0.6 * g, 6);
    expect(computeLayout(sevenColumns({ indexPad: 2, minPx: 5000 }), board(40), tablet).cw).toBeCloseTo(g, 6);
  });

  it("FreeCell's layouts (minScale only) are unchanged: the floor is gridCw · minScale", () => {
    const o = freecell.normalizeOptions(undefined);
    const spec = freecell.layout(o, 'landscape');
    expect(spec.fill?.minPx).toBeUndefined();
    const scale = spec.fill?.minScale as number;
    expect(scale).toBe(0.8);
    // a deal spread into one long column (all cards face up)
    const s = freecell.deal(617, o);
    const tab = Object.keys(s.piles).filter((p) => p.startsWith('t'));
    const all = tab.flatMap((p) => s.piles[p] as number[]);
    for (const p of tab) s.piles[p] = [];
    s.piles[tab[0] as string] = all.slice(0, 26);
    s.piles[tab[1] as string] = all.slice(26);
    const v = vp(740, 360);
    const L = computeLayout(spec, s, v);
    const empty = freecell.deal(617, o);
    const gridCw = computeLayout({ ...spec, piles: spec.piles.map((p) => ({ ...p, extent: 1 })) }, empty, v).cw;
    expect(L.cw).toBeCloseTo(gridCw * scale, 6);
  });
});

describe('MOTION.stackTrailCap', () => {
  it('the trail deepens for 4 cards, then every card follows like the 5th', () => {
    expect(MOTION.stackTrailCap).toBe(4);
    const k = 0.6;
    expect(stackTrailK(k, 1)).toBeCloseTo(k, 9);
    expect(stackTrailK(k, 2)).toBeCloseTo(Math.pow(k, 1.35), 9);
    expect(stackTrailK(k, 5)).toBeCloseTo(Math.pow(k, 1 + 4 * 0.35), 9);
    for (const j of [6, 10, 20, 35]) expect(stackTrailK(k, j)).toBeCloseTo(stackTrailK(k, 5), 12);
    // card 20 of a stack still moves ≥ 29 % of the way per frame (uncapped it was ≈ 2 %)
    expect(stackTrailK(k, 20)).toBeGreaterThan(0.29);
    expect(Math.pow(k, 1 + 19 * 0.35)).toBeLessThan(0.03);
    expect(stackTrailK(1, 20)).toBe(1);
  });
});

describe("fx 'achievement'", () => {
  it('a soft chime and a light double buzz, only for the player', () => {
    expect(soundFor('achievement')).toEqual({ recipe: 'achievement', gain: 1 });
    expect(soundFor('achievement', 'auto')).toBeNull();
    expect(soundFor('achievement', 'undo')).toBeNull();
    expect(soundFor('achievement', 'deal')).toBeNull();
    expect(VIBRATION.achievement).toEqual([12, 50, 18]);
    expect(vibrationFor('achievement')).toEqual([12, 50, 18]);
    expect(vibrationFor('achievement', 'player', 'light')).toEqual(scalePattern([12, 50, 18], 'light'));
    expect(vibrationFor('achievement', 'player', 'strong')).toEqual([18, 50, 27]);
    expect(vibrationFor('achievement', 'auto')).toBeNull();
    expect(vibrationFor('achievement', 'player', 'off')).toBeNull();
    // a fourth apart, at about a foundation note, well below the win
    expect((ACHIEVEMENT_NOTES[1] as number) - (ACHIEVEMENT_NOTES[0] as number)).toBe(5);
    expect(LEVEL.achievement).toBeLessThanOrEqual(LEVEL.foundation);
    expect(LEVEL.achievement).toBeGreaterThan(LEVEL.foundation * 0.6);
  });
});
