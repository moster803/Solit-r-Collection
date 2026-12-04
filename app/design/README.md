# Design sources

- `icon.svg`: app icon (rounded square, purpose `any`), 512 × 512 artwork units.
- `icon-maskable.svg`: the same artwork, full bleed, scaled to 80 % so everything stays inside
  the maskable safe circle (radius 40 % of the size).
- `render-icons.mjs`: renders both into `public/icons/` (`icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`, `apple-touch-icon.png` 180 px). Run from `app/`:
  `node design/render-icons.mjs` (uses the `playwright` package that `@playwright/test` brings,
  and the Chromium at `PW_CHROMIUM` or `/opt/pw-browsers/chromium`).

The icon is an original design in the Kiefer palette: a "Ringe" card back behind an ace of spades
with a brass ring. The "A" is the outline of the glyph "A" from Barlow Semi Condensed Bold
(SIL OFL 1.1, see `src/assets/fonts/README.md`), converted to a path with fontTools so the SVG
needs no font. The spade is the app's own suit symbol.

Optional size optimisation after rendering (done for the committed PNGs, Pillow): the two opaque
icons (`icon-maskable-512.png`, `apple-touch-icon.png`) were reduced to a 256-colour palette with
Floyd–Steinberg dithering; the two icons with transparent corners were saved with `optimize=True`.
