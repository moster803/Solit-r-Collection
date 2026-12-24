/**
 * Yukon layout (docs/analyse/yukon-erfolge.md §10, §12): pile ids, positions and fans in both
 * orientations, bounds, overlaps, the mirror, the shelf; the §10 measurement table with the real
 * `computeLayout`; and the longest columns of real games (hint follower and random play) at the
 * boards of a 360 × 740 phone (portrait 360 × 634, landscape 660 × 360) and with Großdruck.
 */

import { describe, expect, it } from 'vitest';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { GameSession } from '../../src/engine/session';
import { createState, type GameState } from '../../src/engine/state';
import { DEFAULT_TUNING, LARGE_PRINT_TUNING, chooseOrientation, computeLayout, hitTest, type LayoutTuning } from '../../src/render/layout-engine';
import { yukon } from '../../src/games/yukon';
import { deal } from '../../src/games/yukon/deal';
import { FOUNDATIONS, PILE_IDS, TABLEAU } from '../../src/games/yukon/rules';
import { yukonShelf } from '../../src/games/yukon/shelf';
import { testRng } from './helpers';
import { classic, collectPositions, followHints, game, russian } from './yukon-helpers';

const at = (l: LayoutSpec, id: string): PileSpec => l.piles.find((x) => x.id === id) as PileSpec;

function checkSpec(l: LayoutSpec): void {
  expect(l.piles.map((p) => p.id).sort()).toEqual([...PILE_IDS].sort());
  for (const p of l.piles) {
    expect(p.at.col).toBeGreaterThanOrEqual(-1e-9);
    expect(p.at.col + 1).toBeLessThanOrEqual(l.cols + 1e-9);
    expect(p.at.row).toBeGreaterThanOrEqual(0);
    expect(p.at.row + 1).toBeLessThanOrEqual(l.rows + 1e-9);
  }
  // slots (a fill column counts as its card plus everything below it)
  const box = (p: PileSpec) => ({ x0: p.at.col, x1: p.at.col + 1, y0: p.at.row, y1: p.extent === 'fill' ? Infinity : p.at.row + 1 });
  for (let i = 0; i < l.piles.length; i++) {
    for (let j = i + 1; j < l.piles.length; j++) {
      const a = box(l.piles[i] as PileSpec);
      const b = box(l.piles[j] as PileSpec);
      const overlap = a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;
      expect(overlap, `${l.piles[i]?.id} overlaps ${l.piles[j]?.id}`).toBe(false);
    }
  }
}

/** Board viewport as measured on the game screen (like freecell-layout.test.ts). */
function vp(width: number, height: number) {
  const landscape = chooseOrientation(width, height) === 'landscape';
  return { width, height, padX: landscape ? 20 : Math.max(6, Math.round(0.02 * width)), padTop: landscape ? 8 : 6, padBottom: 6 };
}

/** One column (t3) of `d` face-down and `u` face-up cards. */
function column(d: number, u: number): GameState {
  const s = createState(52, PILE_IDS);
  for (let i = 0; i < d + u; i++) {
    (s.piles.t3 as number[]).push(i);
    s.faceUp[i] = i >= d ? 1 : 0;
  }
  return s;
}

/** Card width and face-up step (px) of the t3 column; `readable` = step ≥ rank cap + 1 px. */
function measure(w: number, h: number, d: number, u: number, tuning: Partial<LayoutTuning> = {}) {
  const L = computeLayout(yukon.layout(classic, chooseOrientation(w, h)), column(d, u), vp(w, h), tuning);
  const ys = (L.piles.get('t3')?.cards ?? []).map((p) => p.y);
  const step = (ys[d + 1] as number) - (ys[d] as number);
  const cap = (tuning.indexCap ?? DEFAULT_TUNING.indexCap) * L.cw;
  return { cw: L.cw, step, readable: step >= cap + 1 };
}

/** Is every face-up card's index readable (each face-up step ≥ cap + 1) and every card on the board? */
function readable(s: GameState, w: number, h: number, tuning: Partial<LayoutTuning> = {}): boolean {
  const L = computeLayout(yukon.layout(classic, chooseOrientation(w, h)), s, vp(w, h), tuning);
  const cap = (tuning.indexCap ?? DEFAULT_TUNING.indexCap) * L.cw;
  for (const t of TABLEAU) {
    const p = s.piles[t] as number[];
    const ys = (L.piles.get(t)?.cards ?? []).map((q) => q.y);
    for (let i = 0; i + 1 < p.length; i++) if (s.faceUp[p[i] as number] === 1 && (ys[i + 1] as number) - (ys[i] as number) < cap + 1) return false;
    if (ys.length) expect((ys[ys.length - 1] as number) + L.ch).toBeLessThanOrEqual(h - 6 + 0.5);
  }
  return true;
}

const longest = (s: GameState): number => Math.max(...TABLEAU.map((t) => (s.piles[t] as number[]).length));

describe('Yukon layout spec', () => {
  for (const orientation of ['portrait', 'landscape'] as const) {
    it(`${orientation}: all piles, in bounds, no overlaps (also mirrored); the same for both variants and the shelf; no keepOrder`, () => {
      const l = yukon.layout(classic, orientation);
      expect(l.orientation).toBe(orientation);
      checkSpec(l);
      checkSpec(mirrorLayout(l));
      expect(yukon.layout(russian, orientation)).toEqual(l);
      expect(yukonShelf.layout({ variant: 'russian' }, orientation)).toEqual(l);
      expect(yukonShelf.layout(undefined, orientation)).toEqual(l);
      expect(l.keepOrder).toBeUndefined();
      expect(l.bigIndex).toBeUndefined();
      // mirrored: foundations on the left, columns in mirrored order
      const m = mirrorLayout(l);
      expect(at(m, 'f0').at.col).toBeLessThan(at(m, 't0').at.col);
      expect(at(m, 't0').at.col).toBeGreaterThan(at(m, 't6').at.col);
    });
  }

  it('portrait (§10): foundations top right, seven fill columns below', () => {
    const p = yukon.layout(classic, 'portrait');
    expect(p.cols).toBeCloseTo(7.72);
    expect(p.rows).toBeCloseTo(4.2);
    expect(p.cardAspect).toBe(1.4);
    expect(p.fill).toEqual({ indexPad: 3, minScale: 0.85 });
    FOUNDATIONS.forEach((f, i) => {
      expect(at(p, f).at.col).toBeCloseTo((3 + i) * 1.12);
      expect(at(p, f).at.row).toBe(0);
      expect(at(p, f)).toMatchObject({ kind: 'foundation', fan: 'none', emptyHint: 'A', label: `Ablage ${i + 1}` });
    });
    TABLEAU.forEach((t, i) => {
      expect(at(p, t).at.col).toBeCloseTo(i * 1.12);
      expect(at(p, t).at.row).toBeCloseTo(1.2);
      expect(at(p, t)).toMatchObject({ kind: 'tableau', fan: 'down', fanStep: { faceUp: 0.28, faceDown: 0.11 }, extent: 'fill', emptyHint: 'K', label: `Spalte ${i + 1}` });
    });
  });

  it('landscape (§10): columns left, foundations 2 × 2 right', () => {
    const l = yukon.layout(classic, 'landscape');
    expect(l.cols).toBeCloseTo(10.14);
    expect(l.rows).toBeCloseTo(2.6);
    expect(l.fill).toEqual({ minUpStep: 0.16, indexPad: 2, minPx: 34, sizes: [1, 0.72, 0.5, 0.4] });
    TABLEAU.forEach((t, i) => {
      expect(at(l, t).at.col).toBeCloseTo(i * 1.12);
      expect(at(l, t).at.row).toBe(0);
      expect(at(l, t)).toMatchObject({ fan: 'down', fanStep: { faceUp: 0.28, faceDown: 0.11 }, extent: 'fill', emptyHint: 'K' });
    });
    const want = [
      [8.02, 0],
      [9.14, 0],
      [8.02, 1.1],
      [9.14, 1.1],
    ];
    FOUNDATIONS.forEach((f, i) => {
      expect(at(l, f).at.col).toBeCloseTo((want[i] as number[])[0] as number);
      expect(at(l, f).at.row).toBeCloseTo((want[i] as number[])[1] as number);
      expect(at(l, f)).toMatchObject({ kind: 'foundation', fan: 'none', emptyHint: 'A' });
    });
  });
});

describe('Yukon layout with the layout engine (§10 table)', () => {
  // [board, (d, u), card width px, face-up step px]
  const table: [number, number, [number, number][], [number, number][]][] = [
    [320, 552, [[6, 5], [2, 18], [0, 22], [2, 25], [0, 28], [2, 30], [0, 34]], [[39.9, 15.6], [39.9, 15.6], [39.9, 15.6], [39.9, 15.6], [39.9, 15.4], [37.1, 14.4], [33.9, 13.2]]],
    [360, 634, [[6, 5], [2, 18], [0, 22], [2, 25], [0, 28], [2, 30], [0, 34]], [[44.8, 17.6], [44.8, 17.6], [44.8, 17.6], [44.8, 17.6], [44.8, 17.6], [43.8, 16.5], [39.5, 15.2]]],
    [412, 809, [[6, 5], [2, 18], [0, 22], [2, 25], [0, 28], [2, 30], [0, 34]], [[51.3, 20.1], [51.3, 20.1], [51.3, 20.1], [51.3, 20.1], [51.3, 20.1], [51.3, 20.1], [51.3, 19.4]]],
    [800, 1174, [[6, 5], [2, 18], [0, 22], [2, 25], [0, 28], [2, 30], [0, 34]], [[99.5, 39.0], [99.5, 39.0], [99.5, 39.0], [96.7, 35.2], [90.0, 32.8], [84.6, 30.5], [84.6, 27.3]]],
    // landscape: a few sizes (0.72, 0.5 and 0.4 of the full one), cards of at least 34 px; longer columns pack tighter
    [660, 360, [[6, 5], [2, 18], [0, 22], [2, 25], [0, 28], [2, 30], [0, 34]], [[61.1, 24.0], [44.0, 16.2], [34.0, 13.3], [34.0, 12.2], [34.0, 11.1], [34.0, 10.1], [34.0, 9.0]]],
    [560, 360, [[6, 5], [2, 18], [0, 22], [2, 25], [0, 28], [2, 30], [0, 34]], [[51.3, 20.1], [36.9, 14.5], [36.9, 14.0], [34.0, 12.2], [34.0, 11.1], [34.0, 10.1], [34.0, 9.0]]],
    [1138, 600, [[6, 5], [2, 18], [0, 22], [2, 25], [0, 28], [2, 30], [0, 34]], [[108.3, 42.4], [78.0, 27.2], [54.1, 21.2], [54.1, 20.8], [54.1, 18.9], [43.3, 17.0], [43.3, 15.9]]],
  ];
  for (const [w, h, cells, want] of table) {
    it(`${w}×${h}: card width / face-up step as measured for the spec`, () => {
      cells.forEach(([d, u], k) => {
        const m = measure(w, h, d, u);
        const [cw, step] = want[k] as [number, number];
        expect(m.cw, `${d}+${u} cw`).toBeCloseTo(cw, 0);
        expect(Math.abs(m.cw - cw), `${d}+${u} cw`).toBeLessThan(0.11);
        expect(Math.abs(m.step - step), `${d}+${u} step`).toBeLessThan(0.11);
        // portrait: every listed column keeps a readable index
        if (w < h) expect(m.readable, `${d}+${u} readable`).toBe(true);
      });
    });
  }

  it('every card of a long column owns its strip, over the whole width (also where the cards are packed tight)', () => {
    for (const [w, h] of [[360, 634], [320, 534], [660, 360], [560, 360], [800, 1174]] as const) {
      for (const [d, u] of [[0, 16], [2, 22], [0, 30], [6, 30]] as const) {
        for (const tuning of [{}, LARGE_PRINT_TUNING]) {
          const s = column(d, u);
          const L = computeLayout(yukon.layout(classic, chooseOrientation(w, h)), s, vp(w, h), tuning);
          const g = L.piles.get('t3')!.cards;
          g.forEach((q, i) => {
            const y = (q.y + (g[i + 1]?.y ?? q.y + L.ch)) / 2;
            for (const fx of [0.05, 0.5, 0.95]) expect(hitTest(L, s, q.x + L.cw * fx, y), `${w}×${h}, ${d}+${u}, card ${i}`).toEqual({ pile: 't3', index: i });
          });
        }
      }
    }
  });

  it('landscape: long columns never shrink the cards below 34 px', () => {
    for (const [w, h] of [
      [660, 360],
      [560, 360],
      [1138, 600],
    ] as const) {
      for (const u of [25, 28, 34, 40]) expect(measure(w, h, 2, u).cw).toBeGreaterThanOrEqual(34 - 0.01);
    }
  });

  it('landscape: a column that comes and goes does not zoom the board back and forth', () => {
    const cwOf = (s: GameState, keepCw?: number): number =>
      computeLayout(yukon.layout(classic, 'landscape'), s, vp(660, 360), keepCw === undefined ? {} : { keepCw }).cw;
    const [full, mid, low] = [61.1, 44, 34];
    expect(cwOf(column(6, 5))).toBeCloseTo(full, 0);
    expect(cwOf(column(0, 18))).toBeCloseTo(mid, 0);
    expect(cwOf(column(0, 26))).toBeCloseTo(low, 1);
    // smaller at once, larger again only with GROW_ROOM to spare
    const at = cwOf(column(0, 18), cwOf(column(6, 5)));
    expect(at).toBeCloseTo(mid, 0);
    expect(cwOf(column(0, 12))).toBeCloseTo(full, 0); // alone it would be full size …
    expect(cwOf(column(0, 12), at)).toBe(at); // … but it stays
    expect(cwOf(column(0, 8), at)).toBeCloseTo(full, 0);
    // laying the same board out again changes nothing (whatever size came before)
    for (let n = 1; n <= 40; n++) for (const from of [undefined, cwOf(column(0, 1)), at, cwOf(column(0, 30))]) expect(cwOf(column(0, n), cwOf(column(0, n), from))).toBe(cwOf(column(0, n), from));
    // a width that is none of the steps (the board was turned, another window) does not count
    expect(cwOf(column(0, 12), 52)).toBeCloseTo(full, 0);
  });

  it('Großdruck portrait 360 px: readable to 34 cards (cards ≈ 38 px)', () => {
    for (const [d, u] of [
      [6, 5],
      [2, 25],
      [0, 28],
      [2, 30],
      [0, 34],
    ]) {
      const m = measure(360, 634, d as number, u as number, LARGE_PRINT_TUNING);
      expect(m.readable, `${d}+${u}`).toBe(true);
      expect(m.cw).toBeGreaterThan(38);
    }
  });
});

describe('Yukon layout on real games', () => {
  // the longest columns of real games: hint follower (both variants) and random legal play
  const boards: GameState[] = [];
  for (const [o, n] of [
    [classic, 40],
    [russian, 20],
  ] as const) {
    const pos = collectPositions(o, Array.from({ length: n }, (_, i) => 1 + i * 37), 1);
    boards.push(...pos.boards, ...pos.ends);
  }
  const r = testRng(99);
  for (let g = 0; g < 60; g++) {
    const s = deal(1 + r.int(1_000_000), classic);
    for (let k = 0; k < 120; k++) {
      const ms = game.legalMoves(s, classic);
      if (!ms.length || game.isWon(s)) break;
      game.apply(s, r.pick(ms), classic);
      if (k % 3 === 0) boards.push(structuredClone(s));
    }
  }
  const byLen = new Map<number, number>();
  for (const s of boards) byLen.set(longest(s), (byLen.get(longest(s)) ?? 0) + 1);
  const max = Math.max(...byLen.keys());

  it('360 × 740 phone, portrait (board 360 × 634): every face-up index readable up to 28 cards per column (normal and Großdruck to 34)', () => {
    let checked = 0;
    let packed = 0;
    for (const s of boards) {
      const n = longest(s);
      const ok = readable(s, 360, 634);
      if (!ok) packed++;
      if (n <= 28) expect(ok).toBe(true);
      if (n <= 34) expect(readable(s, 360, 634, LARGE_PRINT_TUNING)).toBe(true);
      checked++;
    }
    const share = (k: number) => ((100 * boards.filter((s) => longest(s) > k).length) / boards.length).toFixed(1);
    console.log(`[yukon] layout: ${checked} real boards, longest column max ${max}; > 22: ${share(22)} %, > 25: ${share(25)} %, > 28: ${share(28)} %; portrait 360 × 634 packs ${packed}`);
    expect(checked).toBeGreaterThan(1000);
  });

  it('landscape: the board seldom changes its size (about every eighth move of the hint follower; with free sizes every third)', () => {
    for (const [w, h] of [[660, 360], [1280, 690]] as const) {
      let moves = 0;
      let changes = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const ses = GameSession.deal(game, seed, classic);
        const width = (keepCw?: number): number => computeLayout(yukon.layout(classic, 'landscape'), ses.state, vp(w, h), keepCw === undefined ? {} : { keepCw }).cw;
        let cw = width();
        followHints(ses, 'safe', () => {
          const next = width(cw);
          moves++;
          if (Math.abs(next - cw) > 0.5) changes++;
          cw = next;
        });
      }
      console.log(`[yukon] landscape ${w} × ${h}: the cards change their size on ${changes} of ${moves} moves (${((100 * changes) / moves).toFixed(1)} %)`);
      expect(changes / moves).toBeLessThan(0.17);
    }
  });

  it('360 × 740 phone, landscape (board 660 × 360): readable to 25 cards; every card on the board', () => {
    let packed = 0;
    for (const s of boards) {
      const ok = readable(s, 660, 360);
      if (longest(s) <= 25) expect(ok).toBe(true);
      if (!ok) packed++;
      readable(s, 660, 360, LARGE_PRINT_TUNING);
    }
    console.log(`[yukon] layout landscape 660 × 360: ${packed} of ${boards.length} real boards pack a long column under the index (${((100 * packed) / boards.length).toFixed(1)} %)`);
  });
});

describe('Yukon shelf', () => {
  it('tile art: ≤ 8 real cards, ≤ 3.5 × 2.6 card widths, unique, a lifted unordered group', () => {
    const art = yukonShelf.art;
    expect(art.length).toBeGreaterThan(0);
    expect(art.length).toBeLessThanOrEqual(8);
    expect(new Set(art.map((a) => a.card)).size).toBe(art.length);
    for (const a of art) {
      expect(a.card).toBeGreaterThanOrEqual(0);
      expect(a.card).toBeLessThan(52);
    }
    expect(Math.max(...art.map((a) => a.x + 1))).toBeLessThanOrEqual(3.5);
    expect(Math.max(...art.map((a) => a.y + 1.4))).toBeLessThanOrEqual(2.6);
    expect(art.some((a) => !a.up)).toBe(true);
    expect(art.filter((a) => a.rot).length).toBeGreaterThanOrEqual(2);
    expect(yukonShelf.nCards).toBe(52);
    expect(yukonShelf.description).toBe(yukon.meta.description);
    expect(yukonShelf.previewCrop).toBeUndefined();
    expect(yukonShelf.progressUnit).toBeUndefined();
    expect(yukonShelf.faces).toBeUndefined();
    expect(yukonShelf.variantLabel(undefined)).toBe('Klassisch');
    expect(yukonShelf.variantLabel({ variant: 'russian' })).toBe('Russisch');
    expect(yukonShelf.numbered?.isDefaultVariant({ variant: 'classic' })).toBe(true);
    expect(yukonShelf.numbered?.isDefaultVariant(undefined)).toBe(true);
    expect(yukonShelf.numbered?.isDefaultVariant({ variant: 'russian' })).toBe(false);
  });
});
