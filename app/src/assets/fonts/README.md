# Bundled fonts

All fonts here are licensed under the **SIL Open Font License 1.1**. The license texts next to them
(`OFL-*.txt`) are the unmodified `LICENSE` files of the npm packages listed below. None of these
fonts declares a Reserved Font Name, so the subset files may keep their family names.
The family names in the `@font-face` rules (`src/styles/fonts.css`) are the original names.

Vite bundles the `.woff2` files into `dist/assets/` (hashed names), and the service worker
precaches them (`globPatterns` in `vite.config.ts` includes `woff2`). Files under Vite's 4 KB
`assetsInlineLimit` are inlined into the CSS as a data URI instead: today that is the Atkinson
subset (2.2 KB), so it has no file in `dist/` and is cached with the CSS. The app makes no font
requests to any other host.

| File | Font, version | Source (npm, used only as a download, not an app dependency) | What was kept |
|---|---|---|---|
| `barlow-semi-condensed-700-ranks.woff2` (5.4 KB) | Barlow Semi Condensed Bold, font version 1.408 | `@fontsource/barlow-semi-condensed@5.3.0`, file `files/barlow-semi-condensed-latin-700-normal.woff2` (sha256 `fb958c8c…a5cb`) | Glyphs `A 0-9 B D K J Q ?` and space. Card ranks. |
| `atkinson-hyperlegible-next-800-ranks.woff2` (2.2 KB) | Atkinson Hyperlegible Next ExtraBold, font version 2.001 | `@fontsource/atkinson-hyperlegible-next@5.3.0`, file `files/atkinson-hyperlegible-next-latin-800-normal.woff2` (sha256 `377d6c32…e061`) | The same glyphs, **the zero modified** (no slash, see below). Card ranks in "Großdruck" (large print). |
| `fraunces-600-latin.woff2` (28.8 KB) | Fraunces (variable), font version 1.000 [b76b70a41] | `@fontsource-variable/fraunces@5.3.0`, file `files/fraunces-latin-full-normal.woff2` (sha256 `7e744849…b103`) | Instanced at `wght=600 SOFT=50 WONK=0`, `opsz` kept as a 24–72 range; Basic Latin, Latin-1 (umlauts, ß), dashes, quotes, ellipsis, bullet, €. Headings and the win title. |

Copyright lines:

- Barlow Semi Condensed: Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)
- Fraunces: Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces)
- Atkinson Hyperlegible Next: Copyright 2020-2024 The Atkinson Hyperlegible Next Project Authors (https://github.com/googlefonts/atkinson-hyperlegible-next)

## How they were made (fonttools 4.69.1, in a throw-away venv)

```sh
npm install --ignore-scripts @fontsource/barlow-semi-condensed@5.3.0 @fontsource-variable/fraunces@5.3.0 @fontsource/atkinson-hyperlegible-next@5.3.0
pip install fonttools brotli

fonttools varLib.instancer fraunces-latin-full-normal.woff2 wght=600 SOFT=50 WONK=0 opsz=24:72 -o fraunces-inst.ttf
pyftsubset fraunces-inst.ttf --flavor=woff2 --layout-features='kern,liga,lnum,pnum,tnum' \
  --unicodes='U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201E,U+2022,U+2026,U+2009,U+202F,U+2212,U+20AC' \
  --output-file=fraunces-600-latin.woff2
pyftsubset barlow-semi-condensed-latin-700-normal.woff2 --flavor=woff2 --layout-features='kern,tnum,lnum' \
  --text='A0123456789BDKJQ ?' --output-file=barlow-semi-condensed-700-ranks.woff2
pyftsubset atkinson-hyperlegible-next-latin-800-normal.woff2 --flavor=woff2 --layout-features='kern,tnum,lnum' \
  --text='A0123456789BDKJQ ?' --output-file=atkinson-slashed.woff2
python3 app/design/plain-zero.py atkinson-slashed.woff2 atkinson-hyperlegible-next-800-ranks.woff2
```

Atkinson's zero is slashed and the font has no plain alternate. On a card the slash only made the 10 harder to
read (there is no letter O to confuse it with), so `design/plain-zero.py` replaces its two half counters with one
full counter. The outer shape, the advance width and all other glyphs stay as they are. The OFL allows this: the font
declares no Reserved Font Name, and the result stays under the OFL.

If a new glyph is ever rendered with a rank font (for example a new index letter), add it to `--text`
and regenerate. The About screen ("Über & Lizenzen") shows these licenses; its data is in
`src/app/shell/about-view.ts`.
