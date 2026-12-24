/**
 * Card artwork as markup strings (DOM-free, unit-testable): the face of every card and
 * the shared "Gitter" card back. All drawings are original (design.md §2).
 *
 * Face = index band (rank + suit pip, top left) + one centre <svg> (viewBox 100 × 140,
 * i.e. card-width units) + a mirrored index for big cards. The centre holds two variants
 * that CSS switches by card size: `.c1` (phones: one big pip) and `.cn` (cw >= 72: the
 * classic pip layouts from PIP_LAYOUTS). Courts show a half-figure (<symbol id="fj|fq|fk">,
 * design/courts/, written into index.html at build time) on a pale panel: one upright figure on
 * phones, a double-headed picture in a cartouche on big cards (see COURT).
 */

import { rankOf, suitOf, type CardId } from '../engine/card';

/** Card face coordinate system: 100 units = card width, 140 = card height. */
export const FACE_W = 100;
export const FACE_H = 140;

/**
 * Pip positions for 2–10 on a 3 × 7 grid: [column 0..2, row 0..6]. Rows below the middle
 * (row > 3) are drawn upside down, as on real cards. Public-domain arrangements.
 */
export const PIP_LAYOUTS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  2: [[1, 0], [1, 6]],
  3: [[1, 0], [1, 3], [1, 6]],
  4: [[0, 0], [2, 0], [0, 6], [2, 6]],
  5: [[0, 0], [2, 0], [1, 3], [0, 6], [2, 6]],
  6: [[0, 0], [2, 0], [0, 3], [2, 3], [0, 6], [2, 6]],
  7: [[0, 0], [2, 0], [1, 1.5], [0, 3], [2, 3], [0, 6], [2, 6]],
  8: [[0, 0], [2, 0], [1, 1.5], [0, 3], [2, 3], [1, 4.5], [0, 6], [2, 6]],
  9: [[0, 0], [2, 0], [0, 2], [2, 2], [1, 3], [0, 4], [2, 4], [0, 6], [2, 6]],
  10: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2], [0, 4], [2, 4], [1, 5], [0, 6], [2, 6]],
};

/**
 * Vertical room for the centre art, in face units (100 = card width). Everything in the
 * centre starts at or below `top`, so a fanned card shows only its index band, never a
 * sliver of a pip or panel: the face-up step is at least 0.364 cw on big cards (0.26 ch,
 * layout-engine minUpStep) and usually 0.392 cw, plus 2 px (2.8 units at cw 72). `bottom` keeps the pips
 * clear of the mirrored bottom index of big cards (its cap top is at ~112); the court cartouche runs on
 * down to 133 between the two bottom index corners, around them (COURT.cn, concave corners).
 * Großdruck (larger step, ≥ 0.476 cw) shrinks the court panels in CSS (board.css) so their
 * tops move to COURT_TOP_LARGE; on big cards it shows the upright `.c1` picture between the indices.
 * Number cards and aces show their `.c1` symbol there on every card size, enlarged in CSS and also
 * starting at or below COURT_TOP_LARGE (card-art.test.ts checks the numbers).
 */
export const CENTRE = { top: 42.5, bottom: 110 } as const;
/**
 * Top of the court panel in Großdruck: phones (`c1`) and big cards (`cn`). On big cards Großdruck shows
 * the upright picture `.c1` instead of the cartouche, scaled down in CSS (board.css) so its top is here.
 */
export const COURT_TOP_LARGE = { c1: 56, cn: 52 } as const;

/** Pip grid geometry for the big-card layout (face units): 3 columns, 7 rows inside CENTRE. */
const PIP_SIZE = 17;
export const PIP_GRID = { x: [26, 50, 74], y0: CENTRE.top + PIP_SIZE / 2, y1: CENTRE.bottom - PIP_SIZE / 2, size: PIP_SIZE } as const;

/** Centre of a grid cell in face units. */
export function pipCenter(col: number, row: number): { x: number; y: number } {
  const g = PIP_GRID;
  const x0 = g.x[0];
  const x2 = g.x[2];
  return { x: x0 + ((x2 - x0) / 2) * col, y: g.y0 + ((g.y1 - g.y0) / 6) * row };
}

const f = (n: number): string => String(Math.round(n * 100) / 100);

function useSuit(s: number, x: number, y: number, w: number, flip = false): string {
  const t = flip ? ` transform="rotate(180 ${f(x + w / 2)} ${f(y + w / 2)})"` : '';
  return `<use href="#s${s}" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(w)}"${t}/>`;
}

/* ------------------------------------------------------------------ court cards */

/** Symbol id of the half-figure for J, Q, K (`<symbol id="fj|fq|fk">`, design/courts/figures.ts). */
export const COURT_FIGURE: Readonly<Record<11 | 12 | 13, string>> = { 11: 'fj', 12: 'fq', 13: 'fk' };

/**
 * Court picture geometry, face units (card = 100 × 140); figure units are the symbols' 0..100.
 * - `c1` (phones): rounded panel; one upright half-figure, cropped to `crop` (figure units)
 *   and scaled to fill the panel. The suit pip sits top left, beside the crown.
 * - `cn` (cw >= 72): a cartouche whose four corners are concave quarter circles (`notch`), so the
 *   mirrored bottom index (pip bottom left, rank bottom right) stays outside it and the panel can
 *   run down between them. Two half-figures, the lower one turned 180° about the centre, each
 *   clipped to its half above/below a brass divider (`<clipPath id="ccn">` in the sprite); the
 *   collars and robes of the two halves meet at the divider (see COURT_CN_FIGURE).
 */
export const COURT = {
  c1: { x: 8, y: 50, w: 84, h: 84, r: 6, crop: { x: 13, y: 1, w: 74 }, pip: 15 },
  cn: { x: 8, y: CENTRE.top, w: 84, h: 90.5, notch: 28, pip: 11 },
} as const;
/** Top of the court panel (normal print): phones (`c1`) and big cards (`cn`). */
export const COURT_TOP = { c1: COURT.c1.y, cn: COURT.cn.y } as const;
/**
 * Figure placement on big cards (figure units are the symbols' 0..100): scale `k`; the figure's top
 * (`top`) sits `gap` below the cartouche top, so the brass divider cuts it at figure y ≈ 60, below
 * the chin and beard, through the collar: the two halves meet in one broad "bow" of collar and
 * robe. `wide` stretches the shoulders sideways (--court-bw in design/courts/figures.ts); `ax`
 * moves the held attribute and its hand towards the head column, clear of the concave corners
 * (--court-ax). The Bube sits a little lower so his plume and halberd keep clear of the corners.
 */
export const COURT_CN_FIGURE = { k: 0.74, top: 2, wide: 1.3 } as const;
export const COURT_CN_RANK: Readonly<Record<11 | 12 | 13, { readonly gap: number; readonly ax: number }>> = {
  11: { gap: 2.4, ax: -13 },
  12: { gap: 1.4, ax: -7 },
  13: { gap: 1.4, ax: -9 },
};

/** Outline of the big-card cartouche (concave corners), face units. */
export function cartouchePath(): string {
  const { x: L, y: T, w, h, notch: n } = COURT.cn;
  const R = L + w;
  const B = T + h;
  return `M${f(L + n)} ${f(T)}H${f(R - n)}A${n} ${n} 0 0 0 ${f(R)} ${f(T + n)}V${f(B - n)}A${n} ${n} 0 0 0 ${f(R - n)} ${f(B)}H${f(L + n)}A${n} ${n} 0 0 0 ${f(L)} ${f(B - n)}V${f(T + n)}A${n} ${n} 0 0 0 ${f(L + n)} ${f(T)}Z`;
}
/** Upper half of the cartouche (clip of the top figure; the lower one is the same turned 180°). */
export function cartoucheHalfPath(): string {
  const { x: L, y: T, w, h, notch: n } = COURT.cn;
  const R = L + w;
  const M = T + h / 2;
  return `M${f(L + n)} ${f(T)}H${f(R - n)}A${n} ${n} 0 0 0 ${f(R)} ${f(T + n)}V${f(M)}H${f(L)}V${f(T + n)}A${n} ${n} 0 0 0 ${f(L + n)} ${f(T)}Z`;
}
/** The clip paths the court markup refers to (part of the sprite in index.html). */
export function courtClipDefs(): string {
  const p = COURT.c1;
  return `<clipPath id="cc1"><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${p.r}"/></clipPath><clipPath id="ccn"><path d="${cartoucheHalfPath()}"/></clipPath>`;
}

/** Centre markup of a court card: phone picture (`.c1`) + double-headed big-card picture (`.cn`). */
function courtMarkup(r: number, s: number): string {
  const id = COURT_FIGURE[r as 11 | 12 | 13];
  const p = COURT.c1;
  const k1 = Math.round((p.w / p.crop.w) * 1000) / 1000;
  const c1 =
    `<g class="c1"><rect class="cp" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${p.r}"/>` +
    `<g clip-path="url(#cc1)"><use href="#${id}" transform="translate(${f(p.x - p.crop.x * k1)} ${f(p.y - p.crop.y * k1)}) scale(${k1})" width="100" height="100"/></g>` +
    useSuit(s, p.x + 3.5, p.y + 4, p.pip) +
    `<rect class="cf" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${p.r}"/></g>`;
  const n = COURT.cn;
  const g = COURT_CN_FIGURE;
  const q = COURT_CN_RANK[r as 11 | 12 | 13];
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  const half =
    `<g clip-path="url(#ccn)"><use href="#${id}" style="--court-bw:${g.wide};--court-ax:${q.ax}px" transform="translate(${f(cx - 50 * g.k)} ${f(n.y + q.gap - g.top * g.k)}) scale(${f(g.k)})" width="100" height="100"/></g>` +
    useSuit(s, n.x + 1.5, n.y + n.notch + 1, n.pip);
  const cart = cartouchePath();
  const cn =
    `<g class="cn"><path class="cp" d="${cart}"/>` +
    `<g>${half}</g><g transform="rotate(180 ${f(cx)} ${f(cy)})">${half}</g>` +
    `<path class="cd" d="M${n.x} ${f(cy)}H${n.x + n.w}"/>` +
    `<path class="cf" d="${cart}"/></g>`;
  return c1 + cn;
}

/** Inner markup of the centre <svg> for card `c`. */
export function centreMarkup(c: CardId): string {
  const r = rankOf(c);
  const s = suitOf(c);
  if (r > 10) return courtMarkup(r, s);
  if (r === 1) {
    // ace: one big pip; the ace of spades gets a thin ring (an original touch)
    const ring = s === 0 ? '<circle class="ring" cx="50" cy="95" r="41"/>' : '';
    const ringN = s === 0 ? '<circle class="ring" cx="50" cy="75" r="32"/>' : '';
    return `<g class="c1">${ring}${useSuit(s, 18, 63, 64)}</g><g class="cn">${ringN}${useSuit(s, 27, 52, 46)}</g>`;
  }
  const one = `<g class="c1">${useSuit(s, 22, 70, 56)}</g>`;
  const w = PIP_GRID.size;
  const many = (PIP_LAYOUTS[r] ?? []).map(([col, row]) => {
    const p = pipCenter(col, row);
    return useSuit(s, p.x - w / 2, p.y - w / 2, w, row > 3);
  });
  return `${one}<g class="cn">${many.join('')}</g>`;
}

/** Index band: rank + suit pip. `mirrored` = the bottom-right copy for big cards. */
export function indexMarkup(c: CardId, label: string, mirrored = false): string {
  const ten = label.length > 1 ? ' ten' : '';
  return `<span class="ix${mirrored ? ' ix2' : ''}"><span class="rk${ten}">${label}</span><svg class="ip" viewBox="0 0 100 100"><use href="#s${suitOf(c)}"/></svg></span>`;
}

/** Complete inner markup of a card's `.front`. */
export function faceMarkup(c: CardId, label: string): string {
  return `${indexMarkup(c, label)}<svg class="ctr" viewBox="0 0 ${FACE_W} ${FACE_H}" aria-hidden="true" focusable="false">${centreMarkup(c)}</svg>${indexMarkup(c, label, true)}`;
}

/* ------------------------------------------------------------------ card back */

/**
 * "Gitter": a face-coloured margin of 6 % of the card width, a ground with a double frame and
 * small diamonds in its corners, a fine rhombus lattice with diamond nodes (one <pattern> tile,
 * centred on the card) and an oval medallion with an eight-leaf rosette in the middle. Two
 * colours, no logo. One SVG for all cards (used as a data-URI background).
 */
export function cardBackSvg(ground: string, line: string, face: string): string {
  const m = 6; // margin, face units (= 6 % of the width on every side)
  const w = FACE_W - 2 * m;
  const h = FACE_H - 2 * m;
  const cx = FACE_W / 2;
  const cy = FACE_H / 2;
  const fi = 9.5; // lattice field inset from the ground edge
  const ins = m + 3.2; // outer frame line
  const [pw, ph] = [8, 11.4]; // lattice tile
  const node = (x: number, y: number): string => `M${f(x)} ${f(y - 1.1)}l1.1 1.1-1.1 1.1-1.1-1.1z`;
  const tile =
    `<pattern id="p" width="${pw}" height="${ph}" patternUnits="userSpaceOnUse" x="${f(cx - pw / 2)}" y="${f(cy - ph / 2)}">` +
    `<path d="M0 0L${pw} ${ph}M${pw} 0L0 ${ph}" stroke="${line}" stroke-opacity=".38" stroke-width=".7"/>` +
    `<path d="${[node(pw / 2, ph / 2), node(0, 0), node(pw, 0), node(0, ph), node(pw, ph)].join('')}" fill="${line}" fill-opacity=".75"/></pattern>`;
  // eight-leaf rosette: long leaves on the axes, short ones on the diagonals
  let ros = '';
  for (let a = 0; a < 8; a++) {
    const t = (a * Math.PI) / 4;
    const len = a % 2 === 0 ? 15 : 10.5;
    const wd = a % 2 === 0 ? 4.2 : 3.4;
    const [sx, sy] = [Math.sin(t), -Math.cos(t)];
    const [mx, my] = [cx + sx * len * 0.5, cy + sy * len * 0.5];
    const [px, py] = [Math.cos(t) * wd, Math.sin(t) * wd];
    ros += `M${cx} ${cy}Q${f(mx + px)} ${f(my + py)} ${f(cx + sx * len)} ${f(cy + sy * len)}Q${f(mx - px)} ${f(my - py)} ${cx} ${cy}Z`;
  }
  const field = `x="${m + fi}" y="${m + fi}" width="${w - 2 * fi}" height="${h - 2 * fi}" rx="2"`;
  const c = m + 6.35; // corner diamonds, in the band between the two frames
  const corners = [
    [c, c],
    [FACE_W - c, c],
    [c, FACE_H - c],
    [FACE_W - c, FACE_H - c],
  ]
    .map(([x, y]) => `M${f(x as number)} ${f((y as number) - 2.4)}l2.4 2.4-2.4 2.4-2.4-2.4z`)
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FACE_W} ${FACE_H}" preserveAspectRatio="none">` +
    `<rect width="${FACE_W}" height="${FACE_H}" fill="${face}"/>` +
    `<rect x="${m}" y="${m}" width="${w}" height="${h}" rx="5" fill="${ground}"/>` +
    tile +
    `<rect ${field} fill="url(#p)"/>` +
    `<g fill="none" stroke="${line}"><rect x="${f(ins)}" y="${f(ins)}" width="${f(FACE_W - 2 * ins)}" height="${f(FACE_H - 2 * ins)}" rx="3.4" stroke-width="1.3"/><rect ${field} stroke-width=".7"/></g>` +
    `<path d="${corners}" fill="${line}"/>` +
    `<ellipse cx="${cx}" cy="${cy}" rx="19" ry="25" fill="${ground}" stroke="${line}" stroke-width="1.3"/>` +
    `<ellipse cx="${cx}" cy="${cy}" rx="16" ry="22" fill="none" stroke="${line}" stroke-width=".6" stroke-opacity=".7"/>` +
    `<path d="${ros}" fill="${line}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="2.6" fill="${ground}" stroke="${line}" stroke-width=".9"/>` +
    `</svg>`
  );
}

/** CSS url() value for an SVG string (percent-encoded, no base64: smaller and readable). */
export function svgUrl(svg: string): string {
  const enc = svg
    .replace(/"/g, "'")
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/\s+/g, ' ');
  return `url("data:image/svg+xml,${enc}")`;
}

/** Table noise: one tiny feTurbulence tile (grey grain from the red channel), at `opacity` (3–5 %). */
export function noiseSvg(opacity: number): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180">` +
    `<filter id="n" x="0" y="0"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/>` +
    `<feColorMatrix values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1"/></filter>` +
    `<rect width="180" height="180" filter="url(#n)" opacity="${f(opacity)}"/></svg>`
  );
}
