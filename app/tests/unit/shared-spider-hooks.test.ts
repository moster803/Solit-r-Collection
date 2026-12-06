/**
 * Generic capabilities added for two-deck games (Phase 5): face tables, grouped fans, the big card
 * index, mini-board faces, launcher progress in runs, refusal texts, new motion tokens.
 * Game-independent: a small synthetic 10-column board stands in for a Spider-like layout.
 */
import { describe, expect, it } from 'vitest';
import { RANK_LABELS_DE, faceOf, rankOf, suitFaces, suitOf, type CardId } from '../../src/engine/card';
import { mirrorLayout, type LayoutSpec, type PileSpec } from '../../src/engine/pile';
import { createState, type GameState } from '../../src/engine/state';
import { DEFAULT_TUNING, LARGE_PRINT_TUNING, buriedCards, computeLayout, minFaceUpStep } from '../../src/render/layout-engine';
import { miniBoard, miniBoardSvg } from '../../src/render/mini-board';
import { MOTION } from '../../src/render/motion';
import { heroProgress } from '../../src/app/shell/launcher-model';
import { refusalText } from '../../src/app/game/refusal';
import { t } from '../../src/app/i18n';

describe('face tables', () => {
  it('suitFaces: suits[floor(c/13) % n]·13 + c % 13', () => {
    const one = suitFaces(104, [0]);
    const two = suitFaces(104, [0, 1]);
    const four = suitFaces(104, [0, 1, 2, 3]);
    expect(one).toHaveLength(104);
    for (let c = 0; c < 104; c++) {
      expect(suitOf(one[c] as CardId)).toBe(0);
      expect(suitOf(two[c] as CardId)).toBe(Math.floor(c / 13) % 2);
      expect(four[c]).toBe(c % 52);
      // the rank never changes
      for (const f of [one, two, four]) expect(rankOf(f[c] as CardId)).toBe(rankOf(c));
    }
    expect(two.slice(0, 27)).toEqual([...Array.from({ length: 13 }, (_, i) => i), ...Array.from({ length: 13 }, (_, i) => 13 + i), 0]);
    // any suit set, e.g. ♥♣
    expect(suitFaces(26, [1, 3])).toEqual([...Array.from({ length: 13 }, (_, i) => 13 + i), ...Array.from({ length: 13 }, (_, i) => 39 + i)]);
    expect(() => suitFaces(52, [])).toThrow();
  });

  it('faceOf: the table entry, or the id itself without a table', () => {
    const one = suitFaces(104, [0]);
    expect(faceOf(one, 25)).toBe(12); // ♥K shows as ♠K
    expect(faceOf(one, 103)).toBe(12);
    expect(faceOf(null, 25)).toBe(25);
    expect(faceOf(undefined, 77)).toBe(77);
  });
});

/** A Spider-like spec: stock (grouped fan), 8 foundations, 10 fill columns. */
function tenColumns(orientation: 'portrait' | 'landscape' = 'portrait', bigIndex: LayoutSpec['bigIndex'] | null = { below: 48 }): LayoutSpec {
  const piles: PileSpec[] = [];
  for (let i = 0; i < 8; i++) piles.push({ id: `f${i}`, kind: 'foundation', fan: 'none', at: { col: i * 1.06, row: 0 }, emptyHint: 'none', label: `Ablage ${i + 1}` });
  piles.push({ id: 'stock', kind: 'stock', fan: 'left', at: { col: 9.54, row: 0 }, fanStep: { faceUp: 0.2, faceDown: 0.2 }, extent: 1.8, fanGroup: 10, emptyHint: 'none', label: 'Stapel' });
  for (let i = 0; i < 10; i++) {
    piles.push({ id: `t${i}`, kind: 'tableau', fan: 'down', at: { col: i * 1.06, row: 1.15 }, fanStep: { faceUp: 0.28, faceDown: 0.12 }, extent: 'fill', emptyHint: 'none', label: `Spalte ${i + 1}` });
  }
  return { orientation, cols: 10.54, rows: 4, cardAspect: 1.4, piles, keepOrder: [piles.slice(0, 8).map((p) => p.id)], fill: { indexPad: 4 }, ...(bigIndex ? { bigIndex } : {}) };
}

const PILE_IDS = ['stock', ...Array.from({ length: 8 }, (_, i) => `f${i}`), ...Array.from({ length: 10 }, (_, i) => `t${i}`)];

/** 104 cards: `stockN` in the stock, the rest dealt round the columns, `upPerColumn` face up on top of each. */
function board104(stockN: number, upPerColumn = 1): GameState {
  const s = createState(104, PILE_IDS);
  let c = 0;
  for (; c < stockN; c++) (s.piles.stock as number[]).push(c);
  for (let i = 0; c < 104; c++, i++) (s.piles[`t${i % 10}`] as number[]).push(c);
  for (let i = 0; i < 10; i++) {
    const p = s.piles[`t${i}`] as number[];
    p.slice(-upPerColumn).forEach((x) => (s.faceUp[x] = 1));
  }
  return s;
}

const vp = (width: number, height: number) => ({ width, height, padX: 6, padTop: 6, padBottom: 6 });

describe('grouped fan (PileSpec.fanGroup)', () => {
  it('one position per group of 10: 50 cards show 5 steps, 10 cards one card, the next group on top', () => {
    const spec = tenColumns();
    for (const [n, groups] of [
      [50, 5],
      [40, 4],
      [10, 1],
      [0, 0],
    ] as const) {
      const L = computeLayout(spec, board104(n), vp(360, 634));
      const g = L.piles.get('stock')!;
      const xs = g.cards.map((p) => p.x);
      expect(new Set(xs.map((x) => x.toFixed(2))).size).toBe(groups);
      // cards j, j+1 share a place unless a group boundary lies between them; 'left' fans grow leftwards
      for (let j = 0; j + 1 < n; j++) {
        const step = xs[j]! - xs[j + 1]!;
        if (Math.floor(j / 10) === Math.floor((j + 1) / 10)) expect(step).toBeCloseTo(0, 6);
        else expect(step).toBeCloseTo(Math.min(0.2, 0.8 / Math.max(1, groups - 1)) * L.cw, 6);
      }
      if (n) expect(xs[n - 1]).toBeCloseTo(g.slot.x - (groups - 1) * Math.min(0.2, 0.8 / Math.max(1, groups - 1)) * L.cw, 6);
    }
  });

  it('the step shrinks to fit the extent: (extent − 1) / (groups − 1)', () => {
    const spec = tenColumns();
    const stock = spec.piles.find((p) => p.id === 'stock')!;
    stock.extent = 1.4; // room for 0.4 card widths: 5 groups → 0.1 per step
    const L = computeLayout(spec, board104(50), vp(360, 634));
    const xs = L.piles.get('stock')!.cards.map((p) => p.x);
    expect(xs[0]! - xs[49]!).toBeCloseTo(0.4 * L.cw, 6);
  });

  it('inside a group the cards lie exactly on each other: all but the top two of a group are buried', () => {
    const s = board104(50);
    const L = computeLayout(tenColumns(), s, vp(360, 634));
    const stock = new Set(s.piles.stock);
    expect([...buriedCards(L, s)].filter((c) => stock.has(c))).toHaveLength(5 * 8);
  });

  it('mirrorLayout keeps fanGroup and bigIndex', () => {
    const m = mirrorLayout(tenColumns());
    expect(m.bigIndex).toEqual({ below: 48 });
    const stock = m.piles.find((p) => p.id === 'stock')!;
    expect(stock.fanGroup).toBe(10);
    expect(stock.fan).toBe('right');
  });
});

describe('big index (LayoutSpec.bigIndex)', () => {
  it('tuning: 0.50 × 0.70 normal, 0.56 × 0.668 large print', () => {
    expect(DEFAULT_TUNING.bigIndexCap).toBeCloseTo(0.35, 6);
    expect(LARGE_PRINT_TUNING.bigIndexCap).toBeCloseTo(0.56 * 0.668, 6);
    expect(DEFAULT_TUNING.bigIndexCap).toBeGreaterThan(DEFAULT_TUNING.indexCap);
    expect(LARGE_PRINT_TUNING.bigIndexCap!).toBeGreaterThan(LARGE_PRINT_TUNING.indexCap!);
  });

  it('decided from the grid card width: narrow phones yes, tablets no, specs without it never', () => {
    const s = board104(50);
    expect(computeLayout(tenColumns(), s, vp(320, 552)).bigIndex).toBe(true);
    expect(computeLayout(tenColumns(), s, vp(412, 809)).bigIndex).toBe(true);
    expect(computeLayout(tenColumns(), s, vp(712, 1032)).bigIndex).toBe(false);
    expect(computeLayout(tenColumns('portrait', null), s, vp(320, 552)).bigIndex).toBe(false);
  });

  it('the fan keeps room for the bigger rank: face-up step ≥ bigIndexCap · cw + pad', () => {
    // a long face-up column that has to compress
    const s = board104(0, 14);
    for (const [w, h] of [
      [320, 552],
      [360, 634],
    ] as const) {
      for (const tune of [{}, LARGE_PRINT_TUNING]) {
        const L = computeLayout(tenColumns(), s, vp(w, h), tune);
        expect(L.bigIndex).toBe(true);
        const t = { ...DEFAULT_TUNING, ...tune, indexPad: 4 };
        const minUp = Math.max(t.minUpStep * L.ch, t.bigIndexCap * L.cw + t.indexPad);
        expect(minUp).toBeCloseTo(minFaceUpStep(L.cw, 1.4, { ...t, indexCap: t.bigIndexCap }) * L.ch, 6);
        const ys = L.piles.get('t0')!.cards.map((p) => p.y);
        const up = ys.slice(1).map((y, i) => y - ys[i]!).slice(-13);
        for (const st of up) expect(st).toBeGreaterThanOrEqual(minUp - 0.01);
      }
    }
  });

  it('the threshold uses the grid width, not the width after fill shrinking', () => {
    // a column so long that the cards shrink: the flag must not flip on the shrunk width
    const tall = board104(0, 10);
    const spec = tenColumns('portrait', { below: 30 });
    const fresh = computeLayout(spec, board104(50), vp(360, 634));
    expect(fresh.cw).toBeGreaterThan(30);
    expect(fresh.bigIndex).toBe(false);
    const t0 = tall.piles.t0 as number[];
    for (let c = 0; c < 40; c++) {
      // move 40 more face-up cards into t0
      const from = tall.piles[`t${1 + (c % 9)}`] as number[];
      const x = from.shift();
      if (x === undefined) continue;
      t0.push(x);
      tall.faceUp[x] = 1;
    }
    const shrunk = computeLayout(spec, tall, vp(360, 634));
    expect(shrunk.cw).toBeLessThan(30);
    expect(shrunk.bigIndex).toBe(false);
  });
});

describe('mini board faces', () => {
  it('MiniCard.face and the SVG follow the face table; without one faces = ids', () => {
    const s = board104(50, 2);
    const board = { piles: s.piles, faceUp: Array.from(s.faceUp, (x) => String(x)).join('') };
    const plain = miniBoard(tenColumns(), board, 320, 212);
    expect(plain.cards.every((c) => c.face === c.card)).toBe(true);
    const one = suitFaces(104, [0]);
    const m = miniBoard(tenColumns(), board, 320, 212, false, one);
    expect(m.cards.every((c) => c.face === one[c.card])).toBe(true);
    const ups = m.cards.filter((c) => c.up);
    expect(ups.some((c) => suitOf(c.card) !== 0)).toBe(true);
    const svg = miniBoardSvg(m, RANK_LABELS_DE);
    // every face-up card is drawn as a spade (class i0), none in another suit
    expect(svg).not.toMatch(/class="i[123]/);
    expect(svg.match(/<text class="i0/g)).toHaveLength(ups.length);
    expect(miniBoardSvg(plain, RANK_LABELS_DE)).toMatch(/class="i[123]/);
  });
});

describe('launcher progress (GameShelf.progressUnit)', () => {
  it("'card' (default): foundation cards of all cards", () => {
    expect(heroProgress({ nCards: 52 }, { foundationCards: 26, totalCards: 52 })).toEqual({ pct: 50, text: t.launcher.progress(26, 52) });
    expect(heroProgress({ nCards: 52, progressUnit: 'card' }, { foundationCards: 13, totalCards: 52 })?.text).toBe('13 von 52 Karten abgelegt');
    expect(heroProgress({ nCards: 52 }, { foundationCards: 0, totalCards: 0 })).toBeNull();
  });

  it("'run': finished 13-card runs of nCards / 13", () => {
    expect(heroProgress({ nCards: 104, progressUnit: 'run' }, { foundationCards: 39, totalCards: 104 })).toEqual({ pct: 38, text: '3 von 8 Folgen fertig' });
    expect(heroProgress({ nCards: 104, progressUnit: 'run' }, { foundationCards: 0, totalCards: 104 })?.text).toBe('0 von 8 Folgen fertig');
    expect(heroProgress({ nCards: 104, progressUnit: 'run' }, { foundationCards: 104, totalCards: 104 })).toEqual({ pct: 100, text: '8 von 8 Folgen fertig' });
  });
});

describe('refusal texts (MoveRefusal)', () => {
  it('one German toast per code', () => {
    expect(refusalText({ code: 'capacity', max: 3, toEmpty: false })).toBe(t.toast.tooMany(3, false));
    expect(refusalText({ code: 'capacity', max: 1, toEmpty: true })).toBe(t.toast.tooMany(1, true));
    expect(refusalText({ code: 'mixedRun' })).toBe('Nur Karten einer Farbe lassen sich zusammen verschieben.');
    expect(refusalText({ code: 'dealBlocked' })).toBe('Erst alle leeren Spalten füllen – dann kannst du austeilen.');
  });

  it('the other new strings', () => {
    expect(t.hint.dealRow).toBe('Teile neue Karten aus – tippe auf den Stapel.');
    expect(t.launcher.progressRuns(1, 8)).toBe('1 von 8 Folgen fertig');
    expect(t.settings.autoPlayNote.endsWith(' In Spider kommen fertige Folgen immer von selbst auf die Ablage.')).toBe(true);
  });
});

describe('motion tokens for dealt rows and collected runs', () => {
  it('values', () => {
    expect(MOTION.dealRowStagger).toBe(40);
    expect(MOTION.collectStagger).toBe(28);
    expect(MOTION.collectTravel).toBe(320);
    expect(MOTION.collectPause).toBe(140);
  });

  it('a dealt row of 10 lands within half a second; a collected run of 13 in under a second', () => {
    expect(9 * MOTION.dealRowStagger + MOTION.dealTravel).toBeLessThanOrEqual(650);
    expect(MOTION.collectPause + 12 * MOTION.collectStagger + MOTION.collectTravel).toBeLessThan(1000);
  });
});
