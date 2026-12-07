/** Feinschliff 1: the HUD fit ladder and the size of the app icons. */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tagParts } from '../../src/app/game/deal-numbers';
import { hudFitRungs } from '../../src/app/game/hud-fit';
import { refusalText } from '../../src/app/game/refusal';
import { here } from './helpers';

describe('HUD fit ladder', () => {
  it('a HUD with points gives up the move counter, then the word "Zeit", then all words', () => {
    expect(hudFitRungs(true)).toEqual(['tight', 'lean', 'clock', 'bare']);
  });
  it('a HUD without points keeps its move counter (moves are its score) and still drops "Zeit" first', () => {
    expect(hudFitRungs(false)).toEqual(['tight', 'clock', 'bare']);
  });
  it('every ladder starts with closer gaps and ends with no words', () => {
    for (const r of [hudFitRungs(true), hudFitRungs(false)]) {
      expect(r[0]).toBe('tight');
      expect(r[r.length - 1]).toBe('bare');
    }
  });
});

/** Width, height, colour type and whether the PNG carries transparency (alpha channel or tRNS). */
function pngInfo(buf: Buffer): { w: number; h: number; colorType: number; alpha: boolean } {
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const colorType = buf[25] as number;
  let trns = false;
  for (let p = 8; p < buf.length; ) {
    const len = buf.readUInt32BE(p);
    const type = buf.subarray(p + 4, p + 8).toString('latin1');
    if (type === 'tRNS') trns = true;
    p += len + 12;
  }
  return { w, h, colorType, alpha: colorType === 4 || colorType === 6 || trns };
}

describe('HUD tag parts (landscape rail lines)', () => {
  const NB = '\u00a0';
  it('a number keeps its word; "Nr." and "Loch" keep their number', () => {
    expect(tagParts('3 Karten · 1 Durchgang')).toEqual([`3${NB}Karten`, `1${NB}Durch\u00adgang`]);
    expect(tagParts('Nr. 987.654 · 4\u00a0Farben')).toEqual([`Nr.${NB}987.654`, `4${NB}Farben`]);
    expect(tagParts('Loch 1/9 · Ohne Rundlauf')).toEqual([`Loch${NB}1/9`, 'Ohne Rundlauf']);
  });
  it('"Durchgänge" (wider than the rail) may break with a hyphen; words without a number wrap normally', () => {
    expect(tagParts('3 Karten · 3 Durchgänge')).toEqual([`3${NB}Karten`, `3${NB}Durch\u00adgänge`]);
    expect(tagParts('Unbegrenzt')).toEqual(['Unbegrenzt']);
  });
  it('without the invisible characters, joined with " · ", it reads as the label', () => {
    for (const l of ['3 Karten · 3 Durchgänge', 'Nr. 617 · 3 Zellen', 'Loch 9/9', '1 Karte', 'Nr. 7 · Ohne Rundlauf'])
      expect(tagParts(l).join(' · ').replace(/\u00ad/g, '').replace(/\u00a0/g, ' ')).toBe(l);
  });
});

describe('refusal texts', () => {
  it('FreeCell: cards that are not one run say so', () => {
    expect(refusalText({ code: 'notRun' })).toBe('Nur absteigende Folgen in wechselnden Farben lassen sich zusammen verschieben.');
  });
});

describe('app icons (public/icons)', () => {
  const dir = resolve(here, '../../public/icons');
  const files = readdirSync(dir).filter((f) => f.endsWith('.png'));
  const sizes: Record<string, number> = { 'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-512.png': 512, 'apple-touch-icon.png': 180 };

  it('are small: 140 KB for all of them (palette PNGs, design/README.md)', () => {
    const total = files.reduce((n, f) => n + readFileSync(resolve(dir, f)).length, 0);
    expect(total).toBeLessThanOrEqual(140 * 1024);
  });
  it('keep their sizes; the rounded icons keep transparent corners', () => {
    expect(files.sort()).toEqual(Object.keys(sizes).sort());
    for (const f of files) {
      const info = pngInfo(readFileSync(resolve(dir, f)));
      expect([info.w, info.h], f).toEqual([sizes[f], sizes[f]]);
      if (f === 'icon-192.png' || f === 'icon-512.png') expect(info.alpha, f).toBe(true);
    }
  });
});
