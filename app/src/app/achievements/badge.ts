/**
 * Achievement badges: an own medallion (ring in --accent) with a 24-unit line glyph and an
 * optional mark pill ("25", "3", "−3"). Own drawings; colours only from theme tokens (CSS:
 * `.ach-badge` in app.css), forced colours draw them in CanvasText.
 */

import type { AchievementDef, Glyph } from '../../achievements';

/** Line glyphs, 24 × 24, stroked with currentColor (round caps and joins). */
const GLYPHS: Readonly<Record<Exclude<Glyph, 'game'>, string>> = {
  star: '<path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  laurel:
    '<path d="M9.2 20.5C4.6 17.6 3.4 11 6.4 5.4M14.8 20.5c4.6-2.9 5.8-9.5 2.8-15.1"/><path d="M5.3 15.6 2.8 15M4.6 11.3 2.4 9.9M5.7 7.4 4.6 5.2M18.7 15.6l2.5-.6M19.4 11.3l2.2-1.4M18.3 7.4l1.1-2.2"/>',
  compass: '<circle cx="12" cy="12" r="8.6"/><path d="M12 5.8l1.7 4.5 4.5 1.7-4.5 1.7L12 18.2l-1.7-4.5L5.8 12l4.5-1.7z"/>',
  feather: '<path d="M19.6 4.4C13 4.6 8.6 9.2 8.4 16.2L7.6 20"/><path d="M19.6 4.4c.4 6.3-3.6 11-11 11.6"/><path d="M8.6 15.6l6.6-6.8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M5.4 18.6l1.8-1.8M16.8 7.2l1.8-1.8"/>',
  calendar: '<rect x="4" y="5.6" width="16" height="14.4" rx="2.2"/><path d="M4 10.2h16M8.5 3.6v4M15.5 3.6v4M8 14h2M14 14h2M8 17.2h2"/>',
  clock: '<circle cx="12" cy="13.2" r="7.4"/><path d="M12 9.4v4l2.8 1.8M10 3.2h4M12 3.2v2.6"/>',
  chain:
    '<path d="M10.4 13.6a3.6 3.6 0 0 0 5.1 0l3.1-3.1a3.6 3.6 0 0 0-5.1-5.1l-1 1"/><path d="M13.6 10.4a3.6 3.6 0 0 0-5.1 0l-3.1 3.1a3.6 3.6 0 0 0 5.1 5.1l1-1"/>',
  flag: '<path d="M7.4 20.6V3.6"/><path d="M7.4 4.2l9.8 3.6-9.8 3.6"/><path d="M4 20.6h7"/>',
};

/** One glyph per game (badges with glyph 'game'). Golf uses the flag. */
const GAME_GLYPHS: Readonly<Record<string, string>> = {
  // a gold nugget: a rounded, irregular stone with one facet line
  klondike: '<path d="M4.6 14.8 7.4 8.4l5.2-2.6 5.2 2.2 1.8 6.2-3.6 4.4-7.4.4z"/><path d="M9.6 10.6l2.6 1.4 2.4-2.4"/>',
  // an open tray (a free cell)
  freecell: '<path d="M3.6 10h16.8v6.6a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2z"/><path d="M3.6 10 6.2 5.6h11.6l2.6 4.4M9 14h6"/>',
  // a web: four spokes and three rings
  spider: '<path d="M12 3.2v17.6M3.2 12h17.6M5.8 5.8l12.4 12.4M18.2 5.8 5.8 18.2"/><circle cx="12" cy="12" r="2.6"/><circle cx="12" cy="12" r="5.4"/><circle cx="12" cy="12" r="8.2"/>',
  // a river under a peak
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
  const w = mark ? 8 + 5.6 * [...(def.mark ?? '')].length : 0;
  const pill = mark
    ? `<g class="mk"><rect x="${(47 - w).toFixed(1)}" y="32.5" width="${w.toFixed(1)}" height="13" rx="6.5"/>` +
      `<text x="${(47 - w / 2).toFixed(1)}" y="42.4">${mark}</text></g>`
    : '';
  const tpl = document.createElement('template');
  tpl.innerHTML =
    `<svg class="ach-badge" viewBox="0 0 48 48" aria-hidden="true" focusable="false">` +
    `<circle class="bg" cx="24" cy="24" r="21"/><circle class="ring" cx="24" cy="24" r="21"/><circle class="ring2" cx="24" cy="24" r="17"/>` +
    `<g class="gl" transform="translate(12 11.5)">${glyphMarkup(def)}</g>${pill}</svg>`;
  return tpl.content.firstElementChild as SVGElement;
}
