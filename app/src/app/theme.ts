/**
 * Theme registry and appearance switching.
 *
 * Appearance lives on <html> as data attributes, so CSS does all the work:
 *   data-theme="kiefer"            colour tokens (src/styles/themes/<id>.css)
 *   data-scheme="dark|light"       resolved scheme ("System" follows prefers-color-scheme live)
 *   data-print="normal|large"      Großdruck
 *   data-suits="two|international|tournament"   suit inks
 * The card back and the table noise are data-URI SVGs built here from the tokens and
 * set as --card-back / --table-noise (one decoded image shared by all cards).
 *
 * Adding a theme: create src/styles/themes/<id>.css (all tokens listed in tokens.css,
 * both schemes), import it below, add an entry to THEMES and its id to THEME_IDS in
 * src/settings/settings.ts.
 */

import '../styles/themes/kiefer.css';
import { cardBackSvg, noiseSvg, svgUrl } from '../render/card-art';
import type { ColorScheme, GlobalSettings, ThemeId } from '../settings/settings';
import { t } from './i18n';

export interface ThemeDef {
  id: ThemeId;
  /** Shown in Settings → Darstellung. */
  label: string;
  /** Names of the two variants (e.g. Kiefer / Salbei). */
  variants: { dark: string; light: string };
}

const N = t.themes;
export const THEMES: readonly ThemeDef[] = [{ id: 'kiefer', label: N.kiefer.label, variants: { dark: N.kiefer.dark, light: N.kiefer.light } }];

type Appearance = Pick<GlobalSettings, 'theme' | 'scheme' | 'largePrint' | 'suitColors'>;

const darkQuery = (): MediaQueryList | null => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

export function resolveScheme(s: ColorScheme): 'dark' | 'light' {
  if (s !== 'system') return s;
  const q = darkQuery();
  // No media support at all: the default theme is dark.
  return !q || q.matches || q.media === 'not all' ? 'dark' : 'light';
}

let current: Appearance | null = null;
let lastArt = '';
let watching = false;

function setMeta(name: string, content: string): void {
  let m = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!m) {
    m = document.createElement('meta');
    m.name = name;
    document.head.append(m);
  }
  if (m.content !== content) m.content = content;
}

/** Applies theme, scheme and card options to the document. Cheap; safe to call often. */
export function applyAppearance(a: Appearance): void {
  current = { theme: a.theme, scheme: a.scheme, largePrint: a.largePrint, suitColors: a.suitColors };
  const root = document.documentElement;
  const scheme = resolveScheme(a.scheme);
  const ds = root.dataset;
  if (ds.theme !== a.theme) ds.theme = a.theme;
  if (ds.scheme !== scheme) ds.scheme = scheme;
  ds.print = a.largePrint ? 'large' : 'normal';
  ds.suits = a.suitColors;

  // Token values for the meta tags and the generated images (one style read, not per frame).
  const cs = getComputedStyle(root);
  const tok = (n: string, fb: string): string => cs.getPropertyValue(n).trim() || fb;
  setMeta('theme-color', tok('--chrome', '#0e3328'));
  setMeta('color-scheme', scheme);
  const back1 = tok('--back-1', '#9c3b2e');
  const back2 = tok('--back-2', '#f1d9b5');
  const face = tok('--face', '#f7f4ec');
  const noise = Number.parseFloat(tok('--noise-opacity', '0.04')) || 0;
  const key = [back1, back2, face, noise].join('|');
  if (key !== lastArt) {
    lastArt = key;
    root.style.setProperty('--card-back', svgUrl(cardBackSvg(back1, back2, face)));
    root.style.setProperty('--table-noise', noise > 0 ? svgUrl(noiseSvg(noise)) : 'none');
  }
  // Großdruck uses its own (tiny) rank font: fetch it now, not on the first card paint.
  if (a.largePrint && document.fonts?.load) void document.fonts.load('800 20px "Atkinson Hyperlegible Next"', 'A10').catch(() => undefined);

  if (!watching) {
    watching = true;
    // "System": follow the phone's dark mode live, also while the app is open.
    darkQuery()?.addEventListener?.('change', () => {
      if (current?.scheme === 'system') applyAppearance(current);
    });
    // prefers-contrast changes token values: rebuild the images.
    if (typeof matchMedia === 'function') {
      matchMedia('(prefers-contrast: more)').addEventListener?.('change', () => current && applyAppearance(current));
    }
  }
}
