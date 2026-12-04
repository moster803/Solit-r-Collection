/**
 * Card artwork as markup strings (DOM-free, unit-testable): the face of every card and
 * the shared "Ringe" card back. All drawings are original (design.md §2).
 *
 * Face = index band (rank + suit pip, top left) + one centre <svg> (viewBox 100 × 140,
 * i.e. card-width units) + a mirrored index for big cards. The centre holds two variants
 * that CSS switches by card size: `.c1` (phones: one big pip) and `.cn` (cw >= 72: the
 * classic pip layouts from PIP_LAYOUTS). Courts show an emblem (<symbol id="ck|cq|cj">
 * in index.html) on a pale panel.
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
 * layout-engine minUpStep) and usually 0.392 cw, plus 2 px (2.8 units at cw 72). `bottom` keeps clear of the
 * mirrored bottom index of big cards (its cap top is at ~112).
 * Großdruck (larger step, ≥ 0.476 cw) shrinks the court panels in CSS (board.css) so their
 * tops move to COURT_TOP_LARGE.
 */
export const CENTRE = { top: 42.5, bottom: 110 } as const;
/** Top of the court panel on phones (`.c1`), normal print; and both variants in Großdruck. */
export const COURT_TOP = { c1: 50, cn: CENTRE.top } as const;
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

const COURT_SYMBOL = ['', '', '', '', '', '', '', '', '', '', '', 'cj', 'cq', 'ck'] as const;

/** Inner markup of the centre <svg> for card `c`. */
export function centreMarkup(c: CardId): string {
  const r = rankOf(c);
  const s = suitOf(c);
  if (r > 10) {
    const sym = COURT_SYMBOL[r];
    // panel + emblem; the emblem's own pip sits on its chest (emblem units 39..61, 76..98)
    const emblem = (x: number, y: number, k: number): string =>
      `<g transform="translate(${f(x)} ${f(y)}) scale(${f(k)})"><use href="#${sym}" width="100" height="100"/>${useSuit(s, 39, 77, 22)}</g>`;
    return (
      `<g class="c1"><rect class="cp" x="8" y="${COURT_TOP.c1}" width="84" height="${134 - COURT_TOP.c1}" rx="7"/>${emblem(10.5, COURT_TOP.c1 + 3, 0.79)}</g>` +
      `<g class="cn"><rect class="cp" x="14" y="${COURT_TOP.cn}" width="72" height="${f(CENTRE.bottom - 1 - COURT_TOP.cn)}" rx="7"/>${emblem(20, COURT_TOP.cn + 3, 0.6)}</g>`
    );
  }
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
 * "Ringe": concentric rounded rectangles plus a 45° row of small arcs, in two colours,
 * on a face-coloured margin of 6 % of the card width. One SVG for all cards (used as a
 * data-URI background), no logo.
 */
export function cardBackSvg(ground: string, line: string, face: string): string {
  const m = 6; // margin, face units (= 6 % of the width on every side)
  const w = FACE_W - 2 * m;
  const h = FACE_H - 2 * m;
  const rings: string[] = [];
  // concentric rounded rectangles, from the frame inwards
  for (let i = 0; i < 6; i++) {
    const inset = 4 + i * 6.2;
    const rw = w - 2 * inset;
    const rh = h - 2 * inset;
    if (rw <= 6) break;
    const op = i === 0 ? 0.95 : 0.62 - i * 0.05;
    const sw = i === 0 ? 1.4 : 0.9;
    rings.push(`<rect x="${f(m + inset)}" y="${f(m + inset)}" width="${f(rw)}" height="${f(rh)}" rx="${f(Math.max(2, 7 - i))}" stroke-opacity="${f(op)}" stroke-width="${f(sw)}"/>`);
  }
  // a 45° row of small arcs through the centre (bottom-left → top-right): double arcs
  // (an echo of the rings), all opening towards the bottom right
  const cx = FACE_W / 2;
  const cy = FACE_H / 2;
  const ux = Math.SQRT1_2;
  const uy = -Math.SQRT1_2;
  const step = 10;
  let d = '';
  for (let k = -3; k <= 3; k++) {
    const x = cx + k * step * ux;
    const y = cy + k * step * uy;
    for (const r of [4.2, 2]) {
      // half circle from one side of the row line to the other, bulging towards the top left
      d += `M${f(x - r * ux)} ${f(y - r * uy)}A${r} ${r} 0 0 1 ${f(x + r * ux)} ${f(y + r * uy)}`;
    }
  }
  const e = 4 * step;
  const dots = [-1, 1].map((sg) => `<circle cx="${f(cx + sg * e * ux)}" cy="${f(cy + sg * e * uy)}" r="1.5"/>`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FACE_W} ${FACE_H}" preserveAspectRatio="none">` +
    `<rect width="${FACE_W}" height="${FACE_H}" fill="${face}"/>` +
    `<rect x="${m}" y="${m}" width="${w}" height="${h}" rx="5" fill="${ground}"/>` +
    `<g fill="none" stroke="${line}">${rings.join('')}</g>` +
    `<path d="${d}" fill="none" stroke="${line}" stroke-width="1.1" stroke-linecap="round"/>` +
    `<g fill="${line}">${dots}</g>` +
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
