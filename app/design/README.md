# Design sources

- `icon.svg`: app icon (rounded square, purpose `any`), 512 × 512 artwork units.
- `icon-maskable.svg`: the same artwork, full bleed, scaled to 80 % so everything stays inside
  the maskable safe circle (radius 40 % of the size).
- `render-icons.mjs`: renders both into `public/icons/` (`icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`, `apple-touch-icon.png` 180 px). Run from `app/`:
  `node design/render-icons.mjs` (uses the `playwright` package that `@playwright/test` brings,
  and the Chromium at `PW_CHROMIUM` or `/opt/pw-browsers/chromium`).

The icon is an original design in the Kiefer palette: a "Ringe" card back (the first card back; the app now uses
"Gitter", the icon was kept) behind an ace of spades
with a brass ring. The "A" is the outline of the glyph "A" from Barlow Semi Condensed Bold
(SIL OFL 1.1, see `src/assets/fonts/README.md`), converted to a path with fontTools so the SVG
needs no font. The spade is the app's own suit symbol.

Optional size optimisation after rendering (done for the committed PNGs, Pillow): the two opaque
icons (`icon-maskable-512.png`, `apple-touch-icon.png`) were reduced to a 256-colour palette with
Floyd–Steinberg dithering; the two icons with transparent corners were saved with `optimize=True`.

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
