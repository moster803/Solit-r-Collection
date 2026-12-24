import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CENTRE, COURT, COURT_CN_FIGURE, COURT_CN_RANK, COURT_TOP, COURT_TOP_LARGE, PIP_GRID, PIP_LAYOUTS, cardBackSvg, cartouchePath, centreMarkup, faceMarkup, noiseSvg, pipCenter, svgUrl } from '../../src/render/card-art';
import { COURT_SPRITE_MARK, courtSprite, withCourtSprite } from '../../design/courts/sprite';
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

/** The y of every end point of an absolute M/L/H/V/A path (the only commands the court outlines use). */
function pathYs(d: string): number[] {
  const ys: number[] = [];
  for (const [, cmd, args] of d.matchAll(/([MLHVAZ])([^MLHVAZ]*)/g)) {
    const n = (args as string).trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (cmd === 'M' || cmd === 'L') ys.push(n[1] as number);
    else if (cmd === 'V') ys.push(n[0] as number);
    else if (cmd === 'A') ys.push(n[6] as number);
    else if (cmd !== 'H' && cmd !== 'Z') throw new Error(`unexpected path command ${cmd}`);
  }
  return ys;
}

/** Top y (face units) of every centre element of the big-card variant `.cn`. */
function cnTops(markup: string): number[] {
  const cn = markup.slice(markup.indexOf('<g class="cn">'));
  const tops: number[] = [];
  for (const m of cn.matchAll(/<use href="#s\d" x="[\d.]+" y="([\d.]+)"/g)) tops.push(Number(m[1]));
  for (const m of cn.matchAll(/<rect class="c[pf]" x="[\d.]+" y="([\d.]+)"/g)) tops.push(Number(m[1]) - 0.55); // half the frame stroke
  // court cartouche (panel and frame): the topmost y of its outline
  for (const m of cn.matchAll(/<path class="c[pf]" d="([^"]+)"/g)) {
    tops.push(Math.min(...pathYs(m[1] as string)) - 0.55);
  }
  // court figures: the figure box is clipped to the panel, but its top must not start above it either
  for (const m of cn.matchAll(/<use href="#f[jqk]"[^>]*translate\([\d.]+ ([\d.]+)\) scale\(([\d.]+)\)/g)) tops.push(Number(m[1]));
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
    const rule = (sel: string): { k: number; oy: number } => {
      const m = new RegExp(`data-print='large'\\] ${sel.replace(/\./g, '\\.')} \\{\\s*(?:display: inline;\\s*)?transform: scale\\(([\\d.]+)\\);\\s*transform-origin: 50px ([\\d.]+)px`).exec(css);
      if (!m) throw new Error(`no Großdruck rule for ${sel}`);
      return { k: Number(m[1]), oy: Number(m[2]) };
    };
    const { y, h } = COURT.c1;
    const c1 = rule('.card .ctr .c1');
    expect(c1.oy - (c1.oy - y) * c1.k).toBeCloseTo(COURT_TOP_LARGE.c1, 0);
    // big cards show the upright picture too, smaller, between the top band and the bottom index
    const lg = rule('.lg .card .ctr .c1');
    expect(lg.oy - (lg.oy - y) * lg.k).toBeCloseTo(COURT_TOP_LARGE.cn, 1);
    expect(lg.oy + (y + h - lg.oy) * lg.k).toBeLessThanOrEqual(103); // Großdruck bottom index: cap top ≈ 106
    expect(css).toMatch(/data-print='large'\] \.lg \.card \.ctr \.cn \{\s*display: none;/);
  });
  it('Großdruck: one large suit symbol on number cards and aces, between the index and the card edge or the bottom index', () => {
    const css = readFileSync(new URL('../../src/styles/board.css', import.meta.url), 'utf8');
    const rule = (sel: string): { dy: number; k: number } => {
      const m = new RegExp(`data-print='large'\\] ${sel.replace(/[.()]/g, '\\$&')} \\{\\s*transform: translateY\\((-?[\\d.]+)px\\) scale\\(([\\d.]+)\\);`).exec(css);
      if (!m) throw new Error(`no Großdruck rule for ${sel}`);
      return { dy: Number(m[1]), k: Number(m[2]) };
    };
    const ORIGIN = { number: 98, ace: 95 }; // the symbol's centre in the normal phone print, also the CSS origin
    expect(css).toMatch(/card:not\(\.court\) \.ctr \.c1 \{[^}]*transform-origin: 50px 98px;/);
    expect(css).toMatch(/card\.ace \.ctr \.c1 \{[^}]*transform-origin: 50px 95px;/);
    // ink of the suit symbols inside their 100 box, largest of the four: 3 … 97 %
    const box = (c: number, o: number, r: { dy: number; k: number }): { top: number; bottom: number; size: number } => {
      const m = /<g class="c1">(?:<circle[^>]*>)?<use[^>]* x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/.exec(centreMarkup(c));
      if (!m) throw new Error('no symbol');
      const [y, w] = [Number(m[2]), Number(m[3])];
      expect(y + w / 2).toBe(o);
      expect(Number(m[1]) + w / 2).toBe(50);
      return { top: o + r.dy - 0.47 * w * r.k, bottom: o + r.dy + 0.47 * w * r.k, size: w * r.k };
    };
    for (const [c, o, sel] of [
      [cardId(1, 7), ORIGIN.number, '.card:not(.court) .ctr .c1'],
      [cardId(1, 1), ORIGIN.ace, '.card.ace .ctr .c1'],
    ] as const) {
      const phone = box(c, o, rule(sel));
      expect(phone.top).toBeGreaterThanOrEqual(COURT_TOP_LARGE.c1);
      expect(phone.bottom).toBeLessThanOrEqual(134); // the court panel's bottom edge
      expect(phone.size).toBeGreaterThanOrEqual(65);
      const big = box(c, o, rule(`.lg ${sel}`));
      expect(big.top).toBeGreaterThanOrEqual(COURT_TOP_LARGE.cn);
      expect(big.bottom).toBeLessThanOrEqual(105); // Großdruck bottom index: cap top ≈ 106
      expect(big.size).toBeGreaterThanOrEqual(50);
    }
  });
});

describe('card faces', () => {
  it('number cards: one big pip for phones plus the full layout for tablets', () => {
    const m = centreMarkup(cardId(1, 7));
    expect(m).toContain('class="c1"');
    expect((m.match(/href="#s1"/g) ?? []).length).toBe(1 + 7);
  });
  it('courts use their half-figure on a panel (phone) and twice in a cartouche (big cards); aces one big pip', () => {
    expect(centreMarkup(cardId(2, 11))).toContain('#fj');
    expect(centreMarkup(cardId(2, 12))).toContain('#fq');
    const k = centreMarkup(cardId(2, 13));
    const c1 = k.slice(0, k.indexOf('<g class="cn">'));
    const cn = k.slice(k.indexOf('<g class="cn">'));
    expect((c1.match(/href="#fk"/g) ?? []).length).toBe(1);
    expect(c1).toContain('clip-path="url(#cc1)"');
    expect((cn.match(/href="#fk"/g) ?? []).length).toBe(2); // upper half + the same turned 180°
    expect((cn.match(/clip-path="url\(#ccn\)"/g) ?? []).length).toBe(2);
    expect(cn).toContain('rotate(180 50 87.75)');
    expect(cn).toContain('class="cd"'); // divider
    expect(cn).toContain('--court-bw:'); // broad shoulders and the attribute towards the head column
    expect(cn).toContain('--court-ax:');
    // panel below the art, frame above it
    expect(k.indexOf('class="cp"')).toBeLessThan(k.indexOf('href="#fk"'));
    expect(c1.lastIndexOf('class="cf"')).toBeGreaterThan(c1.lastIndexOf('href="#fk"'));
    expect(cn.lastIndexOf('class="cf"')).toBeGreaterThan(cn.lastIndexOf('href="#fk"'));
    for (const s of [0, 1, 2, 3] as const) expect((centreMarkup(cardId(s, 12)).match(new RegExp(`href="#s${s}"`, 'g')) ?? []).length).toBe(3); // suit pip in each picture half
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

describe('court geometry and sprite', () => {
  it('the cartouche path starts at the panel top', () => {
    expect(cartouchePath().startsWith(`M${COURT.cn.x + COURT.cn.notch} ${COURT.cn.y}H`)).toBe(true);
  });
  it('phone: the cropped figure fills the panel exactly', () => {
    const m = /<g class="c1">.*?translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(centreMarkup(cardId(0, 13)));
    if (!m) throw new Error('no phone figure');
    const [tx, ty, k] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const { x, y, w, crop } = COURT.c1;
    expect(tx + crop.x * k).toBeCloseTo(x, 1);
    expect(ty + crop.y * k).toBeCloseTo(y, 1);
    expect((crop.x + crop.w) * k + tx).toBeCloseTo(x + w, 0);
  });
  it('big cards: the figure starts just below the cartouche top, the divider cuts it below the chin', () => {
    const g = COURT_CN_FIGURE;
    // the head column between the two top notches holds the crown (figure x 35..65)
    expect(50 - 15 * g.k).toBeGreaterThan(COURT.cn.x + COURT.cn.notch);
    for (const r of [11, 12, 13] as const) {
      const { gap } = COURT_CN_RANK[r];
      expect(gap).toBeGreaterThan(0);
      // below the chin and the König's beard tip (figure y 56.5), through the collar
      const cut = g.top + (COURT.cn.h / 2 - gap) / g.k;
      expect(cut).toBeGreaterThanOrEqual(58);
      expect(cut).toBeLessThanOrEqual(64);
    }
  });
  it('big cards: crown, plume, sceptre, flower and halberd keep clear of the concave corners', () => {
    const { x: L, y: T, w, notch } = COURT.cn;
    const g = COURT_CN_FIGURE;
    // outermost points of headdresses and attributes (figure units, design/courts/figures.ts); true = moves with --court-ax.
    // Clearance includes half an outline (1.3 × k / 2).
    const plume = (() => {
      // Bube plume tip (30.6, 1), drawn with translate(0 1.5) rotate(8 45 16)
      const a = (8 * Math.PI) / 180;
      const [dx, dy] = [30.6 - 45, 1 - 16];
      return [45 + dx * Math.cos(a) - dy * Math.sin(a), 1.5 + 16 + dx * Math.sin(a) + dy * Math.cos(a)] as const;
    })();
    const points: Record<11 | 12 | 13, (readonly [number, number, boolean])[]> = {
      13: [[35.4, 5.4, false], [64.6, 5.4, false], [74.6, 8.6, true], [79.2, 22, true]],
      12: [[50, 4.1, false], [81.9, 38.5, true], [73, 30.9, true]],
      11: [[plume[0], plume[1], false], [32.4, 26.4, false], [69.6, 23.4, false], [78.8, 10.6, true], [86.7, 25.5, true], [88.4, 31, true]],
    };
    for (const r of [11, 12, 13] as const) {
      const { gap, ax } = COURT_CN_RANK[r];
      for (const [px, py, moves] of points[r]) {
        const x = 50 + (px + (moves ? ax : 0) - 50) * g.k;
        const y = T + gap + (py - g.top) * g.k;
        expect(y, `rank ${r} (${px}, ${py})`).toBeGreaterThan(T + 0.5);
        for (const cx of [L, L + w]) expect(Math.hypot(x - cx, y - T), `rank ${r} (${px}, ${py})`).toBeGreaterThan(notch + 0.8);
      }
    }
  });
  it('index.html has the sprite mark once and no hand-copied figures; withCourtSprite fills it in', () => {
    // (whether the build really ships the figures is checked on the built page: tests/e2e/look.spec.ts)
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html.split(COURT_SPRITE_MARK).length).toBe(2); // the mark, once
    expect(html).not.toMatch(/<symbol id="(f[jqk]|c[jqk])"/); // no hand-copied figures
    const out = withCourtSprite(html);
    expect(out).toContain(courtSprite());
    expect(out).not.toContain(COURT_SPRITE_MARK);
    expect(() => withCourtSprite('<svg></svg>')).toThrow();
  });
  it('the sprite has every id the court markup refers to', () => {
    const sprite = courtSprite();
    const ids = new Set([...sprite.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    expect([...ids].sort()).toEqual(['cc1', 'ccn', 'fj', 'fk', 'fq']);
    for (const r of [11, 12, 13] as const) {
      for (const m of centreMarkup(cardId(1, r)).matchAll(/(?:href="#|url\(#)([a-z0-9]+)/g)) {
        const id = m[1] as string;
        if (!/^s\d$/.test(id)) expect(ids.has(id)).toBe(true); // suit symbols live in index.html itself
      }
    }
  });
  it('the figures use only the suit ink, --court-accent and --face (tints via opacity)', () => {
    const sprite = courtSprite();
    const colours = new Set([...sprite.matchAll(/ (?:fill|stroke)="([^"]+)"/g)].map((m) => m[1]));
    expect([...colours].sort()).toEqual(['currentColor', 'none', 'var(--court-accent)', 'var(--face)']);
    expect(sprite).not.toMatch(/#[0-9a-f]{3,6}\b|rgb|hsl/i);
    // custom properties: the colour tokens above plus the big-card switches set by centreMarkup
    const vars = new Set([...sprite.matchAll(/var\((--[a-z-]+)/g)].map((m) => m[1]));
    expect([...vars].sort()).toEqual(['--court-accent', '--court-ax', '--court-bw', '--face']);
  });
  it('brass and paper areas are outlined in suit ink (they are too close to the panel colour on their own)', () => {
    const sprite = courtSprite();
    const bare: string[] = [];
    for (const m of sprite.matchAll(/<(path|circle|ellipse|rect)\b([^>]*)\/>/g)) {
      const a = m[2] as string;
      if (!/fill="var\(--(court-accent|face)\)"/.test(a) || !/stroke="none"/.test(a)) continue;
      // allowed without an outline: tiny pearls and small diamonds that sit on ink or brass
      const r = /\br="([\d.]+)"/.exec(a);
      const d = /\bd="([^"]+)"/.exec(a)?.[1] ?? '';
      if (m[1] === 'circle' && r && Number(r[1]) <= 1) continue;
      if (/^(M[\d.]+ [\d.]+l[1-4] [1-4]-[1-4] [1-4]-[1-4]-[1-4]z)+$/.test(d)) continue;
      bare.push(m[0]);
    }
    expect(bare).toEqual([]);
    // brass and paper fills inside a group inherit its ink stroke
    expect(sprite).toMatch(/<symbol id="fk"[^>]*><g stroke="currentColor"/);
  });
  it('the sprite stays small', () => {
    expect(courtSprite().length).toBeLessThan(12_000);
  });
});

describe('card back and texture', () => {
  it('"Gitter" back: both colours, a face-coloured margin, a double frame, a lattice and a rosette medallion', () => {
    const svg = cardBackSvg('#9c3b2e', '#f1d9b5', '#f7f4ec');
    expect(svg).toContain('<rect width="100" height="140" fill="#f7f4ec"/>');
    expect(svg).toContain('<rect x="6" y="6" width="88" height="128" rx="5" fill="#9c3b2e"/>');
    expect(svg).toContain('stroke="#f1d9b5"');
    expect(svg).toContain('<pattern id="p"');
    expect(svg).toContain('fill="url(#p)"');
    expect((svg.match(/<ellipse /g) ?? []).length).toBe(2);
    expect((svg.match(/Q/g) ?? []).length).toBe(16); // eight leaves, two curves each
    // only the three given colours
    expect(new Set(svg.match(/#[0-9a-f]{6}/g))).toEqual(new Set(['#9c3b2e', '#f1d9b5', '#f7f4ec']));
    expect(svgUrl(svg).length).toBeLessThan(2400);
  });
  it('data-URIs are CSS-safe', () => {
    const url = svgUrl(cardBackSvg('#9c3b2e', '#f1d9b5', '#f7f4ec'));
    expect(url.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(url.slice(5, -2)).not.toMatch(/[#<>"]/);
    expect(svgUrl(noiseSvg(0.04))).toContain('feTurbulence');
  });
});
