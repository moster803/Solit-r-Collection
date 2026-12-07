# Design sources

- `icon.svg`: app icon (rounded square, purpose `any`), 512 × 512 artwork units.
- `icon-maskable.svg`: the same artwork, full bleed, scaled to 80 % so everything stays inside
  the maskable safe circle (radius 40 % of the size).
- `render-icons.mjs`: renders both into `public/icons/` (`icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`, `apple-touch-icon.png` 180 px). Run from `app/`:
  `node design/render-icons.mjs` (uses the `playwright` package that `@playwright/test` brings,
  and the Chromium at `PW_CHROMIUM` or `/opt/pw-browsers/chromium`).

The icon is an original design in the Kiefer palette: the app's "Gitter" card back (diamond lattice, oval medallion
with eight-leaf rosette; the markup is `cardBackSvg('#9C3B2E', '#F1D9B5', '#F7F4EC')` from `src/render/card-art.ts`,
i.e. the Kiefer `--back-1`/`--back-2`/`--face` tokens, without its square face rect and with the pattern id `gp`, drawn
at 2 × the card's 100 × 140 units) next to an ace of spades with a brass ring. The back sits far enough left that its
medallion is not covered by the ace (still readable at 48 px). If the back changes, paste the new markup the same way.
The "A" is the outline of the glyph "A" from Barlow Semi Condensed Bold
(SIL OFL 1.1, see `src/assets/fonts/README.md`), converted to a path with fontTools so the SVG
needs no font. The spade is the app's own suit symbol. Maskable: everything (both cards) stays within 0.8 × 256 =
204.8 px of the centre (checked by computing the card corners).

- `quantize-icons.py`: the one-time size step after rendering (done for the committed PNGs). Run from `app/`:
  `node design/render-icons.mjs && python3 design/quantize-icons.py` (Pillow + NumPy). Every icon becomes a
  256-colour palette PNG of the same size: median-cut colours with a light ordered dither (no bands in the
  background gradient; Floyd–Steinberg noise compresses badly), up to 32 colours with alpha for the anti-aliased
  rounded corners, one transparent entry. All four: about 113 KB instead of about 290 KB, mean difference to the
  rendered PNG under 2 of 255 per channel. `tests/unit/polish.test.ts` keeps them under 140 KB, at their sizes and
  with transparent corners.

## Court figures (`courts/`)

Style "Klassisch modern": three own half-figures, König (`fk`), Dame (`fq`), Bube (`fj`).

- `courts/figures.ts`: the three `<symbol>`s (figure units 0..100, head centred on x = 50, crown top y ≈ 2, chin y ≈ 49).
  Colours only `currentColor` (suit ink), `var(--court-accent)`, `var(--face)` and ink tints (fill-opacity).
  Two custom properties, set by the big-card markup, adapt a figure to the double-headed cartouche: `--court-bw`
  (body stretch, broad shoulders) and `--court-ax` (attribute and hand towards the head column). Phones use neither.
- `courts/sprite.ts`: builds the sprite (symbols + the clip paths of `src/render/card-art.ts`). The Vite plugin
  `court-sprite` (vite.config.ts) writes it into `index.html` at the `<!-- court-sprite -->` mark, in dev and build.
- Layout (where the figures sit on the card, cartouche, divider, pips): `COURT`, `COURT_CN_FIGURE` and
  `COURT_CN_RANK` in `src/render/card-art.ts`; Großdruck scales in `src/styles/board.css` (Großdruck shows the upright
  phone picture on big cards too, between the top band and the bigger bottom index).
- To preview a change, run `npm run dev` and open a game; `?test=1` and `__solitaire.load()` place any card.

## Sounds (`src/fx/`)

All sounds are synthesised at run time (`src/fx/synth.ts`); there are no audio files. To check levels after changing a
recipe, render them with an `OfflineAudioContext` in a browser page (import `/src/fx/synth.ts` and `/src/fx/spec.ts`
from `npm run dev`, build the same chain as `src/fx/sound.ts`: master gain `volumeToGain(v) * MAKEUP_GAIN` →
DynamicsCompressor with the same settings) and measure peak / short-term RMS.

The balance (`LEVEL` in `synth.ts`) is set by the loudest 50 ms RMS **as a phone speaker plays it**: A-weighted after a
400 Hz highpass (the speaker loses the bass, so a raw RMS overrates the 120 Hz "thump" of a placed card and the 220 Hz
"nope"). Rules: routine sounds within ≈ 6 dB of each other, the foundation notes ≈ 6 dB above a placed card, the win
≈ 10 dB above it, an error never louder than a successful move. Levels at 70 % volume (Phase 2 polish):

| Sound | Peak dBFS | RMS 50 ms | RMS phone (A, >400 Hz) |
|---|---|---|---|
| pick | −20 | −36 | −34 |
| flip | −17 | −35 | −34 |
| place | −12 | −27 | −29 |
| draw | −14 | −29 | −31 |
| recycle (stock turned over) | −18 | −33 | −32 |
| undo (soft place) | −17 | −31 | −34 |
| nope | −19 | −27 | −37 |
| deal riffle | −16 | −30 | −29 |
| foundation A / 7 / K | −18 / −21 / −25 | −22 / −24 / −28 | −23 / −23 / −27 |
| suit roll | −17 | −25 | −23 |
| win | −10 | −19 | −18 |

A full auto-complete (52 notes, 4 rolls) plus the win peaks at −10 dBFS (−4.4 at 100 % volume), so nothing clips.
Every envelope starts at 0 with a smooth attack and decays below −80 dB before its source stops (no clicks); noise is
band-limited (no hiss above ≈ 5 kHz).
