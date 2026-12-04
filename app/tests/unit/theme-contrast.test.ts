/**
 * Contrast checks for every theme file (design.md §5.1): text >= 4.5:1, UI boundaries
 * >= 3:1, every suit ink (incl. the 4-colour presets) >= 4.5:1 on the card face, in both
 * schemes. Reads the theme CSS directly, so a colour change that breaks contrast fails here.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DIR = new URL('../../src/styles/themes/', import.meta.url);

function hex(c: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) throw new Error(`not a #rrggbb colour: ${c}`);
  const n = Number.parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lin = (v: number): number => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (c: string): number => {
  const [r, g, b] = hex(c);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
function contrast(a: string, b: string): number {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function tokens(css: string, scheme: 'dark' | 'light'): Record<string, string> {
  const re = new RegExp(`:root\\[data-theme='[a-z-]+'\\]\\[data-scheme='${scheme}'\\]\\s*\\{([^}]*)\\}`);
  const body = re.exec(css)?.[1];
  if (!body) throw new Error(`no ${scheme} block`);
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1] as string] = (m[2] as string).trim();
  return out;
}

/** The table's mid tone (the gradient's 55 % stop is color-mix(--table-c 50 %, --table-e)). */
const MID = '--table-mid';
function withMid(t: Record<string, string>): Record<string, string> {
  const c = t['--table-c'];
  const e = t['--table-e'];
  if (!c || !e) return t;
  const a = hex(c);
  const b = hex(e);
  const m = a.map((v, i) => Math.round((v + (b[i] as number)) / 2));
  return { ...t, [MID]: '#' + m.map((v) => v.toString(16).padStart(2, '0')).join('') };
}

function hue(c: string): number {
  const [r, g, b] = hex(c).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** [foreground, background, minimum ratio]. Things on the table are checked on its whole range (centre, mid, edge). */
const PAIRS: [string, string, number][] = [
  ['--text', '--surface', 4.5],
  ['--text', '--surface-2', 4.5],
  ['--muted', '--surface', 4.5],
  ['--muted', '--surface-2', 4.5],
  ['--on-accent', '--accent', 4.5],
  ['--accent', '--surface', 4.5], // section headings and links on sheets
  ['--table-text', '--table-c', 4.5],
  ['--table-text', '--table-e', 4.5],
  ['--table-muted', '--table-c', 4.5],
  ['--table-muted', MID, 4.5],
  ['--table-muted', '--table-e', 4.5],
  ['--table-line', '--table-c', 3],
  ['--table-line', MID, 3],
  ['--table-line', '--table-e', 3],
  ['--table-accent', '--table-c', 3], // hint / target rings, ripple, focus ring on the table
  ['--table-accent', MID, 3],
  ['--table-accent', '--table-e', 3],
  ['--select', '--table-c', 3], // two-step selection ring
  ['--select', MID, 3],
  ['--select', '--table-e', 3],
  ['--nope', '--table-c', 3], // invalid-move outline flash (reduced motion)
  ['--accent', '--surface-2', 3], // selected segment against its tray
  ['--ink-black', '--face', 4.5],
  ['--ink-red', '--face', 4.5],
  ['--ink-blue', '--face', 4.5],
  ['--ink-green', '--face', 4.5],
  ['--ink-amber', '--face', 4.5],
  ['--ink-black', '--court-panel', 4.5],
  ['--ink-red', '--court-panel', 4.5],
  ['--ink-blue', '--court-panel', 4.5],
  ['--ink-green', '--court-panel', 4.5],
  ['--ink-amber', '--court-panel', 4.5],
  // court figures: the brass (--court-accent) and paper (--face) areas sit on --court-panel with too
  // little contrast of their own, so they are outlined in suit ink (card-art.test.ts checks the
  // outlines; the ink-on-panel pairs above give their contrast). Black ink details on brass:
  ['--ink-black', '--court-accent', 4.5],
  // Red, blue, green and amber ink on brass reach only ~2.5:1. Accepted: on brass they draw
  // outlines and small ornaments (jewels, placket diamonds), whose shape is carried by the
  // outline against the panel above; no text or suit sign is drawn on brass. Turnierbild ♦
  // (amber ink, the same hue as brass) gets a paler brass so the two do not merge:
  ['--ink-amber', '--court-accent-pale', 3],
  ['--back-2', '--back-1', 3], // card back "Gitter": frames, lattice and rosette on the ground
];

const files = readdirSync(DIR).filter((f) => f.endsWith('.css'));

describe('theme contrast', () => {
  it('has at least the Kiefer theme', () => {
    expect(files).toContain('kiefer.css');
  });
  for (const f of files) {
    const css = readFileSync(new URL(f, DIR), 'utf8');
    for (const scheme of ['dark', 'light'] as const) {
      it(`${f} ${scheme}: every checked pair passes`, () => {
        const t = withMid(tokens(css, scheme));
        const fails: string[] = [];
        for (const [fg, bg, min] of PAIRS) {
          const a = t[fg];
          const b = t[bg];
          if (!a || !b) throw new Error(`${f} ${scheme}: missing ${a ? bg : fg}`);
          const r = contrast(a, b);
          if (r < min) fails.push(`${fg} on ${bg}: ${r.toFixed(2)} < ${min}`);
        }
        expect(fails).toEqual([]);
      });
    }
  }
  for (const f of files) {
    const css = readFileSync(new URL(f, DIR), 'utf8');
    for (const scheme of ['dark', 'light'] as const) {
      it(`${f} ${scheme}: the selection ring has a clearly different hue than target and hint rings`, () => {
        const t = tokens(css, scheme);
        const d = Math.abs(hue(t['--select'] as string) - hue(t['--table-accent'] as string));
        expect(Math.min(d, 360 - d)).toBeGreaterThanOrEqual(60);
      });
    }
  }
  it('the contrast helper matches known values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#c21e32', '#f7f4ec')).toBeCloseTo(5.42, 1);
  });
});
