/**
 * Achievement badges: an own medallion (ring in --accent) with a 24-unit line glyph and an
 * optional mark pill ("25", "3", "−3"). Own drawings; colours only from theme tokens (CSS:
 * `.ach-badge` in app.css), forced colours draw them in CanvasText.
 */

import type { AchievementDef, Glyph } from '../../achievements';

/** Line glyphs, 24 × 24, stroked with currentColor (round caps and joins). */
const GLYPHS: Readonly<Record<Exclude<Glyph, 'game'>, string>> = {
  star: '<path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  // two laurel branches, four leaves each
  laurel:
    '<path d="M10.4 20.4C6.2 18 4.4 12.8 6.4 7.2M7.2 16.8Q4.4 17.8 3.4 15.6Q5.8 15 7.2 16.8zM5.8 13Q3 13.2 2.6 11Q5 10.8 5.8 13zM5.8 9.4Q3.4 8.8 3.4 6.6Q5.6 7.2 5.8 9.4zM6.4 7.2Q6 5 7.8 4Q8.2 6 6.4 7.2z"/>' +
    '<path d="M13.6 20.4C17.8 18 19.6 12.8 17.6 7.2M16.8 16.8Q19.6 17.8 20.6 15.6Q18.2 15 16.8 16.8zM18.2 13Q21 13.2 21.4 11Q19 10.8 18.2 13zM18.2 9.4Q20.6 8.8 20.6 6.6Q18.4 7.2 18.2 9.4zM17.6 7.2Q18 5 16.2 4Q15.8 6 17.6 7.2z"/>',
  compass: '<circle cx="12" cy="12" r="8.6"/><path d="M12 5.8l1.7 4.5 4.5 1.7-4.5 1.7L12 18.2l-1.7-4.5L5.8 12l4.5-1.7z"/>',
  feather: '<path d="M19.6 4.4C13 4.6 8.6 9.2 8.4 16.2L7.6 20"/><path d="M19.6 4.4c.4 6.3-3.6 11-11 11.6"/><path d="M8.6 15.6l6.6-6.8"/>',
  calendar: '<rect x="4" y="5.6" width="16" height="14.4" rx="2.2"/><path d="M4 10.2h16M8.5 3.6v4M15.5 3.6v4M8 14h2M14 14h2M8 17.2h2"/>',
  clock: '<circle cx="12" cy="13.2" r="7.4"/><path d="M12 9.4v4l2.8 1.8M10 3.2h4M12 3.2v2.6"/>',
  chain:
    '<path d="M10.4 13.6a3.6 3.6 0 0 0 5.1 0l3.1-3.1a3.6 3.6 0 0 0-5.1-5.1l-1 1"/><path d="M13.6 10.4a3.6 3.6 0 0 0-5.1 0l-3.1 3.1a3.6 3.6 0 0 0 5.1 5.1l1-1"/>',
  flag: '<path d="M7.4 20.6V3.6"/><path d="M7.4 4.2l9.8 3.6-9.8 3.6"/><path d="M4 20.6h7"/>',
};

/** One glyph per game (badges with glyph 'game'). Golf uses the flag. */
const GAME_GLYPHS: Readonly<Record<string, string>> = {
  // a gold nugget: an irregular stone with a small glint (no facet tick: it read as clock hands)
  klondike: '<path d="M4.6 14.8 7.4 8.4l5.2-2.6 5.2 2.2 1.8 6.2-3.6 4.4-7.4.4z"/><path d="M9.2 10.4l1.8-1"/>',
  // an open tray (a free cell)
  freecell: '<path d="M3.6 10h16.8v6.6a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2z"/><path d="M3.6 10 6.2 5.6h11.6l2.6 4.4M9 14h6"/>',
  // a web: six spokes and two hexagonal rings (round rings read as a target; more lines blur at 44 px)
  spider:
    '<path d="M12 3.4v17.2M4.55 7.7l14.9 8.6M19.45 7.7l-14.9 8.6"/>' +
    '<path d="M12 3.4l7.45 4.3v8.6L12 20.6l-7.45-4.3V7.7zM12 7.6l3.81 2.2v4.4L12 16.4l-3.81-2.2V9.8z"/>',
  // a river under a mountain
  yukon: '<path d="M3 15.4 8.8 6.6l3.8 5 2.2-2.6 6.2 6.4"/><path d="M3 19.6c2.4-1.4 4.4 1 6.8 0s4.6-1.4 7 0c1.4.8 2.8.6 4.2 0"/>',
  // three peaks
  tripeaks: '<path d="M2.6 19.4 7 11.2l2.4 4.2L12 5.8l2.6 9.6L17 11.2l4.4 8.2z"/>',
  golf: GLYPHS.flag,
  // a stepped triangle
  pyramid: '<path d="M3 19.6h18M5.6 19.6v-4h12.8v4M8.2 15.6v-4h7.6v4M10.6 11.6v-4h2.8v4"/>',
};

export function glyphMarkup(def: Pick<AchievementDef, 'glyph' | 'game'>): string {
  if (def.glyph === 'game') return GAME_GLYPHS[def.game ?? ''] ?? GLYPHS.star;
  return GLYPHS[def.glyph];
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The badge as an SVG element (decorative: aria-hidden). */
export function badge(def: Pick<AchievementDef, 'glyph' | 'game' | 'mark'>): SVGElement {
  const mark = def.mark ? esc(def.mark) : '';
  // 11-unit digits on a 15.5-unit pill: legible at the view's 44 px
  const w = mark ? 9 + 6.4 * [...(def.mark ?? '')].length : 0;
  const pill = mark
    ? `<g class="mk"><rect x="${(47.5 - w).toFixed(1)}" y="31" width="${w.toFixed(1)}" height="15.5" rx="7.75"/>` +
      `<text x="${(47.5 - w / 2).toFixed(1)}" y="42.6">${mark}</text></g>`
    : '';
  const tpl = document.createElement('template');
  tpl.innerHTML =
    `<svg class="ach-badge" viewBox="0 0 48 48" aria-hidden="true" focusable="false">` +
    `<circle class="bg" cx="24" cy="24" r="21"/><circle class="ring" cx="24" cy="24" r="21"/><circle class="ring2" cx="24" cy="24" r="17"/>` +
    `<g class="gl" transform="translate(12 11.5)">${glyphMarkup(def)}</g>${pill}</svg>`;
  return tpl.content.firstElementChild as SVGElement;
}
