import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CENTRE, COURT_TOP, COURT_TOP_LARGE, PIP_GRID, PIP_LAYOUTS, cardBackSvg, centreMarkup, faceMarkup, noiseSvg, pipCenter, svgUrl } from '../../src/render/card-art';
import { DEFAULT_TUNING, LARGE_PRINT_TUNING, minFaceUpStep, type LayoutTuning } from '../../src/render/layout-engine';
import { RANK_LABELS_DE, RANK_LABELS_INTL, cardId, rankLabels } from '../../src/engine/card';

describe('pip layouts (big cards)', () => {
  for (let r = 2; r <= 10; r++) {
    it(`${r}: ${r} pips on the 3 × 7 grid, no duplicates, 180° symmetric (except the classic 7)`, () => {
      const pips = PIP_LAYOUTS[r] ?? [];
      expect(pips.length).toBe(r);
      const key = ([c, row]: readonly [number, number]) => `${c}/${row}`;
      expect(new Set(pips.map(key)).size).toBe(r);
      for (const [c, row] of pips) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(2);
        expect(row).toBeGreaterThanOrEqual(0);
        expect(row).toBeLessThanOrEqual(6);
      }
      // classic layouts look the same upside down; the 7 has its odd pip at the top
      if (r === 7) return;
      const set = new Set(pips.map(key));
      for (const [c, row] of pips) expect(set.has(`${2 - c}/${6 - row}`)).toBe(true);
    });
  }
  it('pips stay inside the band between the two indices', () => {
    for (let r = 2; r <= 10; r++) {
      for (const [c, row] of PIP_LAYOUTS[r] ?? []) {
        const p = pipCenter(c, row);
        expect(p.x).toBeGreaterThan(20);
        expect(p.x).toBeLessThan(80);
        expect(p.y).toBeGreaterThanOrEqual(36);
        expect(p.y).toBeLessThanOrEqual(104);
      }
    }
  });
  it('pips are big enough and never touch within a column', () => {
    expect(PIP_GRID.size).toBeGreaterThanOrEqual(16);
    const rowGap = (PIP_GRID.y1 - PIP_GRID.y0) / 6;
    // side columns use every second row (9, 10): the glyphs (~90 % of the box) keep a gap
    expect(2 * rowGap - PIP_GRID.size * 0.92).toBeGreaterThan(1);
  });
  it('the 10 has its lower pips drawn upside down', () => {
    const m = centreMarkup(cardId(0, 10));
    expect((m.match(/rotate\(180/g) ?? []).length).toBe(5);
  });
});

/** Top y (face units) of every centre element of the big-card variant `.cn`. */
function cnTops(markup: string): number[] {
  const cn = markup.slice(markup.indexOf('<g class="cn">'));
  const tops: number[] = [];
  for (const m of cn.matchAll(/<use href="#s\d" x="[\d.]+" y="([\d.]+)"/g)) tops.push(Number(m[1]));
  for (const m of cn.matchAll(/<rect class="cp" x="[\d.]+" y="([\d.]+)"/g)) tops.push(Number(m[1]) - 0.55); // half the stroke
  for (const m of cn.matchAll(/<circle class="ring" cx="[\d.]+" cy="([\d.]+)" r="([\d.]+)"/g)) tops.push(Number(m[1]) - Number(m[2]) - 0.65);
  return tops;
}

describe('centre art stays hidden under the next fanned card', () => {
  const tune = (p: Partial<LayoutTuning>): LayoutTuning => ({ ...DEFAULT_TUNING, ...p });
  /** Face-up step in face units (card width = 100) at card width `cw`, plus `px` of air. */
  const stepUnits = (cw: number, t: LayoutTuning, prefUp: number, px: number): number =>
    (Math.max(prefUp, minFaceUpStep(cw, 1.4, t)) * 1.4 + px / cw) * 100;

  it('big cards (cw >= 72): every pip, ring and panel starts below the step + 2 px', () => {
    for (let c = 0; c < 52; c++) for (const top of cnTops(centreMarkup(c))) expect(top).toBeGreaterThanOrEqual(CENTRE.top - 0.7);
    for (const cw of [72, 90, 118]) expect(stepUnits(cw, DEFAULT_TUNING, 0.28, 2)).toBeLessThanOrEqual(CENTRE.top);
  });
  it('phones: the court panel starts below the step (+1 px from cw 44); Großdruck panels below its bigger step + 2 px', () => {
    for (const cw of [44, 48, 54, 64]) expect(stepUnits(cw, DEFAULT_TUNING, 0.28, 1)).toBeLessThanOrEqual(COURT_TOP.c1);
    // small landscape cards: still hidden, with less air
    for (const cw of [37, 40]) expect(stepUnits(cw, DEFAULT_TUNING, 0.28, 0)).toBeLessThanOrEqual(COURT_TOP.c1);
    const large = tune(LARGE_PRINT_TUNING);
    for (const cw of [40, 44, 48, 54, 64]) expect(stepUnits(cw, large, 0.28, 2)).toBeLessThanOrEqual(COURT_TOP_LARGE.c1);
    for (const cw of [37]) expect(stepUnits(cw, large, 0.28, 1)).toBeLessThanOrEqual(COURT_TOP_LARGE.c1);
    for (const cw of [72, 90, 118]) expect(stepUnits(cw, large, 0.28, 2)).toBeLessThanOrEqual(COURT_TOP_LARGE.cn);
  });
  it('the Großdruck panel tops match the CSS scale in board.css', () => {
    const css = readFileSync(new URL('../../src/styles/board.css', import.meta.url), 'utf8');
    const rule = (g: string): { k: number; oy: number } => {
      const m = new RegExp(`data-print='large'\\] \\.card \\.ctr \\.${g} \\{\\s*transform: scale\\(([\\d.]+)\\);\\s*transform-origin: 50px ([\\d.]+)px`).exec(css);
      if (!m) throw new Error(`no Großdruck rule for .${g}`);
      return { k: Number(m[1]), oy: Number(m[2]) };
    };
    const c1 = rule('c1');
    expect(c1.oy - (c1.oy - COURT_TOP.c1) * c1.k).toBeCloseTo(COURT_TOP_LARGE.c1, 0);
    const cn = rule('cn');
    expect(cn.oy - (cn.oy - COURT_TOP.cn) * cn.k).toBeGreaterThanOrEqual(COURT_TOP_LARGE.cn);
  });
});

describe('card faces', () => {
  it('number cards: one big pip for phones plus the full layout for tablets', () => {
    const m = centreMarkup(cardId(1, 7));
    expect(m).toContain('class="c1"');
    expect((m.match(/href="#s1"/g) ?? []).length).toBe(1 + 7);
  });
  it('courts use their emblem symbol on a panel; aces one big pip', () => {
    expect(centreMarkup(cardId(2, 11))).toContain('#cj');
    expect(centreMarkup(cardId(2, 12))).toContain('#cq');
    expect(centreMarkup(cardId(2, 13))).toContain('#ck');
    expect(centreMarkup(cardId(2, 13))).toContain('class="cp"');
    expect(centreMarkup(cardId(0, 1))).toContain('class="ring"'); // ace of spades only
    expect(centreMarkup(cardId(1, 1))).not.toContain('class="ring"');
  });
  it('index labels: German and international, "10" is marked for tighter spacing', () => {
    expect(faceMarkup(cardId(3, 12), 'D')).toContain('>D</span>');
    expect(faceMarkup(cardId(3, 10), '10')).toContain('class="rk ten"');
    expect(rankLabels('de')).toBe(RANK_LABELS_DE);
    expect(rankLabels('intl').slice(11)).toEqual(['J', 'Q', 'K']);
    expect(RANK_LABELS_INTL.slice(1, 11)).toEqual(RANK_LABELS_DE.slice(1, 11));
  });
});

describe('card back and texture', () => {
  it('"Ringe" back: both colours, a face-coloured margin, concentric rectangles, a row of arcs', () => {
    const svg = cardBackSvg('#9c3b2e', '#f1d9b5', '#f7f4ec');
    expect(svg).toContain('fill="#f7f4ec"');
    expect(svg).toContain('x="6" y="6"');
    expect(svg).toContain('fill="#9c3b2e"');
    expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(svg).toMatch(/A4\.2 4\.2/);
  });
  it('data-URIs are CSS-safe', () => {
    const url = svgUrl(cardBackSvg('#9c3b2e', '#f1d9b5', '#f7f4ec'));
    expect(url.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(url.slice(5, -2)).not.toMatch(/[#<>"]/);
    expect(svgUrl(noiseSvg(0.04))).toContain('feTurbulence');
  });
});
