# Design and UX direction: Solitär-Sammlung

This is based on the current `/home/user/solit-r-collection/index.html` and `/home/user/solit-r-collection/klondike/index.html`. The current look is a green radial "felt" gradient, ivory `#fbf8ef` cards, a burgundy cross-hatch back, Georgia ranks with German labels A/B/D/K, a slim top bar (time, moves, mode chip) and a 4-button thumb bar. The layout is computed in JS through `geo()`, cards are 52 absolutely positioned divs moved with `transform`, and sheets slide up from the bottom. That base is good. The plan below changes it from "pleasant" to "clearly premium" without making it heavier.

**Guiding idea for all directions:** *calm surface, crisp cards, physical motion.* The table stays quiet. Detail goes into the cards and into how they move. The app has no casino sparkle, no coins and no badges screaming for attention.

---

## 1. Three visual directions

Shared implementation for every theme: CSS custom properties on `:root[data-theme="…"][data-scheme="light|dark"]`. Token names: `--table-c`, `--table-e` (radial centre and edge), `--surface`, `--surface-2`, `--text`, `--muted`, `--accent`, `--on-accent`, `--face`, `--face-edge`, `--ink-black`, `--ink-red`, `--back-1`, `--back-2`.

- Default scheme follows `prefers-color-scheme`, with a manual override.
- Table texture: one tiny inline SVG `feTurbulence` noise as a data-URI `background-image` on `body`, at 3–5 % opacity. Generate it once and never animate it.
- Card back: one data-URI SVG used as `background-image` on `.card.down`. All 52 cards share one decoded image, with no per-card DOM.
- Fonts: SIL OFL 1.1 only. Self-host them as subset `woff2` files in `/fonts/`, created once with `pyftsubset` and committed. No runtime build step is needed.
  - Rank subset (`A 0-9 B D K J Q`) about 3–6 KB. Preload it with `font-display: block` so the indices never re-flow.
  - Heading font subset Latin + German umlauts, ≤ 40 KB.
  - UI text stays on `system-ui` (Roboto/SamsungOne on the user's phone), so it costs 0 KB.
  - Keep the OFL `.txt` files next to the fonts and do not rename them (Reserved Font Name rule).

### A) "Kiefer" (pine) — RECOMMENDED DEFAULT
**Mood:** an evolved version of today's look. Deep pine and brass, like an evening table under a warm lamp. Familiar to solitaire players, but cleaner and more modern than a casino felt.

| Token | Dark (default) | Light ("Salbei") |
|---|---|---|
| table centre / edge | `#1E5A4A` / `#0B2A22` | `#B9D3C5` / `#8DB3A0` |
| surface / surface-2 (sheets) | `#15201C` / `#1D2B26` | `#F5F8F6` / `#E8EFEB` |
| text / muted | `#E9F1EC` (14.6:1) / `#9FB5AB` (7.7:1) | `#14231D` (15.3:1) / `#4D6157` |
| accent / on-accent | brass `#E8B65A` / `#1E1606` (9.6:1) | `#2E7D5B` / `#FFFFFF` (5.0:1) |
| card face / edge | `#F7F4EC` / `rgba(0,0,0,.16)` | `#FFFFFF` / `#C9D6CF` (1 px, needed on a light table) |
| ink black / red | `#17191C` (16:1) / `#C21E32` (5.4:1) | same |
| back | brick `#9C3B2E` lines `#F1D9B5` | same |

- **Type:** ranks in **Barlow Semi Condensed 700**. It is narrow, so "10" fits in the corner, and its figures are very clear. Headings and the win title in **Fraunces 600** (variable soft serif, `SOFT 50`, `opsz 72`). UI in system-ui.
- **Card face:** warm paper. Radius = 7 % of card width. Shadow is a pre-rendered pseudo-element whose opacity is animated, never its `box-shadow`. A 0.5 px inner hairline.
- **Card back:** original "Gitter" pattern (replaced "Ringe" in Phase 1b): a double frame with small corner diamonds, a fine rhombus lattice with diamond nodes and an oval medallion with an eight-leaf rosette, 2 colours, with a 6 % face-coloured margin. No logo.
- **Table:** a radial gradient centred at 50 % 30 %, plus noise, plus a 2 % vignette.
- **Motion:** weighted and physical. Ease-out with a slight spring only on the foundations.

### B) "Papier" (paper)
**Mood:** Scandinavian daylight, like a card game on a linen tablecloth by the window. It is the best theme in sunlight and the most "design-object" of the three.

| Token | Light (default) | Dark ("Papier Nacht") |
|---|---|---|
| table centre / edge | linen `#EDE6DA` / `#DCD2C2` | charcoal `#2A2723` / `#1C1A17` |
| surface / surface-2 | `#FBF8F2` / `#F1ECE3` | `#24211D` / `#2E2A25` |
| text / muted | `#2A2622` (14.2:1) / `#6E665C` (5.3:1) | `#EEE7DC` (13:1) / `#A89F92` (6.1:1) |
| accent | ink blue `#3D5A80` (6.7:1) | `#8FB0D9` (7.2:1) |
| card face / edge | `#FFFFFF` / 1 px `#2A2622` at 18 % | `#EAE4D8` (dimmed, no glare) / `#00000040` |
| ink black / red | `#23201D` / `#B3261E` | `#1F1C19` (13.4:1) / `#B3261E` (5.2:1) |
| back | `#3D5A80` dot grid `#FBF8F2` | same |

- **Type:** ranks and UI in **Atkinson Hyperlegible Next** (OFL, Braille Institute). Headings in **DM Serif Display**.
- **Card face:** flat, no shadow at rest, with a thin ink outline, like letterpress.
- **Card back:** a 4 × 4 px dot grid with a centred original emblem: one circle inside an open square.
- **Table:** a flat colour plus a woven-texture SVG pattern at 4 %.
- **Motion:** crisp and short, linear-out (`cubic-bezier(.2,.8,.2,1)`), with no overshoot anywhere. Cards "slide on paper".

### C) "Mitternacht" (midnight)
**Mood:** an OLED-friendly night mode for bed and the train. Ink-blue near-black with one cool mint accent. Very modern and battery-friendly.

| Token | Dark (default) | Light ("Dämmerung") |
|---|---|---|
| table centre / edge | `#0E1726` / `#05080F` | `#DDE3EE` / `#B9C3D6` |
| surface / surface-2 | `#111827` / `#1A2333` | `#F4F6FA` / `#E6EAF2` |
| text / muted | `#E6EAF2` (14.7:1) / `#8C96AA` (6.0:1) | `#121826` (16.4:1) / `#4A5468` |
| accent | mint `#6FE3C1` (11.4:1), on-accent `#06231B` | `#2F5BD3` (5.5:1) |
| card face | `#E9ECF2` (cool, dimmed) | `#FFFFFF` |
| ink black / red | `#151A24` (14.7:1) / `#B8203A` (5.4:1) | same |
| back | `#1B2A4A` with an original fine-line "constellation" pattern in `#7CC4FF` at 60 % | same |

- **Type:** ranks and headings in **Space Grotesk 600/700**. UI in system-ui.
- **Card face:** cool grey-white, 1 px top highlight, soft 20 % shadow.
- **Table:** an almost-black radial gradient with no texture (true black edges save OLED power).
- **Motion:** smooth and floaty. Slightly longer durations (+15 %), and a soft mint glow on valid drop targets.

**Recommendation:** ship **Kiefer** as the default, and offer **Papier** and **Mitternacht** in Settings → Darstellung. Each has light and dark variants, plus "System" (auto). Card back and table colour can be chosen separately: 3 backs × 3 tables. That is cheap, because both are just data-URI swaps.

---

## 2. Card face guidelines (small phones)

Reference phone width is 360–412 CSS px, so 7 columns give `cw ≈ 46–54 px` and `ch = 1.4·cw`. Face-up overlap in the tableau is currently `0.28·ch` ≈ 18.8 px at `cw = 48`. **Everything that identifies a card must fit in the top 26 % of its height** (the "index band").

**Index band layout (top-left, side by side, as today):**
- Rank: `font-size = 0.44·cw` (21 px at 48), weight 700, `letter-spacing:-0.04em`. Tighten "10" to `-0.10em`, or use `font-stretch: 85%` on that glyph only.
- Suit pip to the right of the rank: `0.26·cw` square, top-aligned with the rank's cap-height, right inset 6 %.
- Padding: left 7 %, top 4 % of `cw`. The rank's cap height must be ≥ 14 px at `cw = 48`.
- Minimum face-up overlap: `max(0.26·ch, rankCapHeight + 6 px)`. Compression in `render()` must never go below this. Compress face-down offsets first, down to a minimum of `0.07·ch`.
- A mirrored bottom-right index only when `cw ≥ 72` (tablet). On phones it costs pixels and nobody sees it.

**Centre area (visible on top cards only):**
- `cw < 72`: one large pip, 56 % width, centred in the lower 60 % (as today).
- `cw ≥ 72`: standard pip layouts for 2–10. These are public-domain arrangements, positioned on a 3 × 7 grid from one data table.
- Ace: one large pip at 64 %. Optionally give the ace of spades a thin ring, as an original touch rather than a copy of any traditional ornate design.

**Court cards (B / D / K, or J / Q / K): original SVG, no traditional licensed portraits.**
Style "Klassisch modern" (chosen in Phase 1b, replaces the first emblems): three own half-figures with flat colour
areas and crisp ink outlines, as `<symbol>`s generated from `app/design/courts/` into `index.html` at build time.
- **König:** pointed crown with pearls, full beard, ermine collar, brass placket, orb sceptre.
- **Dame:** coronet with pearls, long hair falling over the shoulders, pale gown (ink tint) with brass puffs and stomacher, rose.
- **Bube:** brimmed brass cap with a plume, short hair, flat white collar, parti-coloured tunic (ink / brass), halberd.
- Colours: `currentColor` (suit ink, so the 4-colour presets work), `--court-accent`, `--face` and ink tints; panel `--court-panel`.
  Brass and paper areas are always outlined in ink. Forced colours: line art in Canvas / CanvasText.
- Phones (`cw < 72`): one upright half-figure fills the rounded panel (lower 60 %), suit pip top left beside the head.
- `cw ≥ 72`: double-headed: the figure twice (the lower one turned 180°) in a cartouche with concave corners, so the
  mirrored bottom index stays outside it; a brass divider cuts each half through the collar, so collars and robes of the
  two halves meet in one broad bow (as in the chosen preview).
- Großdruck: the upright picture on every card size (on big cards smaller, between the top band and the bigger bottom
  index): the double-headed cartouche would have to shrink to about two thirds there.
- Turnierbild ♦: amber ink and brass share a hue, so these courts use a paler brass (`--court-accent-pale`).
- Keep a thin `currentColor` frame (40 % opacity) over the picture, so courts are told apart from number cards at a glance.

**Options (Settings → Karten):**
- **Beschriftung:** Deutsch (A, B, D, K) by default, or International (A, J, Q, K).
- **Großdruck (large print):**
  - rank `0.52·cw`, suit `0.30·cw`, weight 800
  - Atkinson Hyperlegible Next forced for ranks
  - number cards and aces show one large suit symbol under the index on every card size (phones: about two thirds of the
    card width, 74 % for aces; big cards: half the width, between the top index and the mirrored one). It is the normal
    print's phone symbol, scaled in CSS: no extra elements. It starts below the fanned step, so it never peeks out.
  - the 10 has a plain zero (the font's own is slashed; `src/assets/fonts/README.md`)
  - face-up overlap rises to `0.34·ch`
  - card edge becomes 1.5 px at 60 % ink
  - the top-row slot outline becomes 2 px
- **4-Farben**, two presets, all ≥ 4.5:1 on every face colour (checked):
  - *International:* ♠ `#17191C`, ♥ `#C21E32`, ♦ blue `#1D5FC9` (5.4:1), ♣ green `#18703D` (5.6:1).
  - *Turnierbild* (German Skat tournament convention): ♣ `#17191C`, ♠ green `#18703D`, ♥ `#C21E32`, ♦ amber `#985400` (5.3:1; 4.6:1 on Papier-Nacht).
- **Suit shapes:** keep the current custom paths, which are already original. In Großdruck, give spade and club a more distinct silhouette: a wider stem and a larger lobe gap, so they are not confused at 12 px.
- **Card size:** Auto or "Groß". Groß allows horizontal tableau scrolling is not acceptable, so instead it reduces gaps to 2 px and lets cards fill the full width.

---

## 3. Interaction and motion spec

**Tokens**

```css
--t-xs:90ms; --t-s:140ms; --t-m:200ms; --t-l:280ms; --t-xl:420ms;
--ease-out:cubic-bezier(.2,.8,.2,1);      /* default travel */
--ease-in:cubic-bezier(.4,0,1,1);         /* flip first half */
--ease-spring:cubic-bezier(.34,1.45,.64,1);/* foundation land, invalid return */
--ease-io:cubic-bezier(.65,0,.35,1);      /* sheets, page transitions */
```

- A `motionScale` multiplier comes from Settings ("Tempo": 0.75 / 1 / 1.3) and from the theme (Mitternacht 1.15). It is 0 under reduced motion.
- Use the **Web Animations API** (`el.animate`) for one-off effects (flip, pulse, deal). Keep the CSS transition on `transform` for normal re-layout.
- Animate only `transform` and `opacity`. Set `will-change: transform` only on cards that are currently moving, and remove it afterwards.

**Drag**
- `pointerdown` on a movable card: lift immediately, without waiting for the 8 px threshold.
  - `scale(1.04)` over `--t-xs`.
  - Shadow pseudo-element opacity `0.25 → 0.55`, offset y +6 px.
  - Haptic `8ms`.
- Move: batch with `requestAnimationFrame` and follow the finger 1:1, keeping the grab offset.
- Tilt `rotate = clamp(vx·0.02, −5°, 5°)`. It springs back to 0 over 160 ms when the finger stops. This is the "physical" signature of the app.
- A stack drag moves as one unit. Child cards lag by 1 frame per index (`lerp 0.6`) for a subtle "string of cards" feel; from the fifth card on they all lag alike, so a Yukon group of 20 stays together.
- **Target preview:** each frame, compute the best valid target (the existing `drop()` overlap logic). Show `outline: 2px solid var(--accent)` plus a 30 % accent glow on the target slot or top card.
- **Magnet:** if the card centre is within `0.45·cw` of a valid target, the preview locks to it, and releasing snaps there even with small overlap. This is far more forgiving than overlap alone on 48 px cards.
- **Drop valid:** travel to the target in `--t-m` with `--ease-out`, and the scale returns to 1. Haptic `12ms`. Sound "place".
- **Drop invalid:** return to the origin in `--t-l` with `--ease-spring` (small overshoot). Haptic `[10,40,10]`. Sound "nope". No toast.
- **Tap-to-move** (the primary input, keep it): travel duration `clamp(150 + dist·0.25, 160, 320)ms`, `--ease-out`.
- **Invalid tap:** the current shake, but 3 cycles over 260 ms at ±4 px.

**Deal (new game)**
- Cards start face-down stacked on the stock.
- Deal in real dealing order: row by row, left to right, as in `deal()`'s loop. Stagger 24 ms, each card 260 ms `--ease-out`, with a slight random rotation of ±1.5° settling to 0.
- The last card of each column flips on arrival.
- Total ≈ 28·24 + 260 ≈ 0.93 s. Any tap skips straight to the end state.
- Sound: a soft riffle (see below), with 1 tick per 2 cards.

**Auto-flip (revealing a tableau card)**
- Flip with `scaleX 1→0` (70 ms `--ease-in`), swap the class to face-up, then `scaleX 0→1` (90 ms `--ease-out`). Add `translateY(-2px)` at the midpoint.
- Use scaleX rather than 3D `rotateY`. It is cheaper, has no backface glitches in Samsung Internet, and needs only one element.
- Start the flip 60 ms after the moved card lands. Sound "flip". No haptic.

**Foundation landing**
- Travel as normal, then `scale 1→1.06→1` over 180 ms `--ease-spring`.
- The slot emits a ring ripple: a pseudo-element `scale 1→1.25`, `opacity .5→0`, 320 ms, in the accent colour. Haptic `18ms`.
- Sound: a pitched "ding" that rises with rank (see sound), so a growing foundation plays an ascending scale.
- **Suit completed (K):** a light sweep across the foundation (a linear-gradient highlight moving left to right, 500 ms). Haptic `[15,30,15,30,25]`.

**Auto-complete** (button appears when all cards are face-up, as today)
- Cards fly lowest rank first, 70 ms stagger, 220 ms each. Ascending pitches make it musical.

**Undo:** reverse travel at `--t-s`, without spring and without sound except a soft "place". A flip back plays the same flip in reverse.

**Hint**
- Outlines only, never a copy of a card (`render/hint-frames.ts`): a translucent card on top of a court picture looked muddy.
- A solid accent outline around what moves; a whole run gets one frame.
- A dashed outline of the same size leaves it after 160 ms, glides once to the target (640 ms `--ease-io`) and stays:
  "place here". It lies where the cards will lie (from the layout after the move; in a squeezed column relative to the
  cards as they lie now). The visible strip of the card below joins in with a solid edge.
- Everything fades out at the end of 3 s, or goes with the next touch.
- Stock: its top card (or its empty slot) is outlined. Pyramide pair: both cards alike, nothing glides. Pyramide king: the
  dashed outline glides to "Abgeräumt" and fades.

**Win celebration (original; avoid the well-known "bouncing card cascade")**
1. All cards gather at the foundations (0.4 s).
2. The 52 cards open into a slowly rotating **rosette**: 4 suit rings at radii `R·(0.55, 0.7, 0.85, 1.0)`, each counter-rotating, 1.6 s, `--ease-io`. This builds on today's circle effect.
3. One `<canvas>` overlay releases 40–60 small suit-pip particles in theme colours. They drift upward with gravity −0.02, fade over 1.8 s, and fire once, without flashing.
4. The win sheet rises at 1.4 s.
- Haptic `[30,60,30,60,80]`. Sound: a win arpeggio.

**Sheets and screens**
- Bottom sheets: `translateY(100% → 0)` over 280 ms `--ease-io`, backdrop opacity 0 → .5. Swipe down closes them: a velocity above 0.5 px/ms or a distance above 30 %.
- Screen changes: 200 ms crossfade plus a 12 px slide.

**Haptics** (`navigator.vibrate`; works in Chrome and Samsung Internet on Android, not on iOS; feature-detect it)

| Event | Pattern |
|---|---|
| pick up | `8` |
| valid drop / draw | `12` |
| foundation | `18` |
| invalid | `[10,40,10]` |
| suit complete | `[15,30,15,30,25]` |
| win | `[30,60,30,60,80]` |

- Settings → Vibration: Aus / Leicht (×0.6) / Normal (×1.0) / Stark (×1.5). Default Normal.
- Never vibrate during deal, auto-complete or undo, to avoid buzz spam.
- The system may suppress vibration (battery saver, DND). It must never be the only form of feedback.

**Sound (Web Audio, synthesised, zero asset files)**
- Create one lazy `AudioContext` on the first user gesture, with a master `GainNode` → `DynamicsCompressor` → destination.
- Generate one 1 s white-noise `AudioBuffer` once and reuse it.
- Allow at most 6 concurrent voices; drop the oldest beyond that.

| Sound | Recipe |
|---|---|
| pick | noise 25 ms → bandpass 2.5 kHz Q 1.2, gain 0.12, exponential decay |
| place | noise 40 ms → bandpass 1.2 kHz, plus sine 120 Hz 30 ms "thump" at gain 0.08 |
| flip | two noise ticks 18 ms apart → highpass 3 kHz, gain 0.08 |
| draw | the "place" recipe at 0.7 gain |
| deal / shuffle | 14 "place" ticks, random spacing 30–60 ms, random gain 0.05–0.1 |
| foundation | sine + triangle (20 %), attack 5 ms, decay 220 ms. Pitch from a C-major pentatonic, A→K = C5 D5 E5 G5 A5 C6 D6 E6 G6 A6 C7 D7 E7 (13 notes), slightly detuned per suit (±5 cents) |
| invalid | sine 220 → 180 Hz glide 90 ms, gain 0.06, lowpass 800 Hz |
| suit complete | 3-note pentatonic roll |
| win | 5-note arpeggio (C5 E5 G5 C6 E6, 90 ms apart) plus a pad (2 detuned saws → lowpass 1.2 kHz, 1.2 s release) |

- **Default:** sound OFF, with the question asked once in onboarding. Volume slider in Settings.
- Call `ctx.suspend()` on `visibilitychange` hidden.

**Reduced motion** (`prefers-reduced-motion: reduce` OR Settings → Animationen "Reduziert"; "Aus" sets everything to 0)
- Travel → 0 ms; cards jump.
- Flip → 120 ms crossfade.
- Deal → all cards fade in together over 150 ms.
- No tilt, no shake (use a 300 ms red outline flash instead), no ripple, no particles.
- Win → straight to the sheet with a 150 ms fade.
- The hint shows the same outlines at once, without the glide.
- Sheets fade at 150 ms instead of sliding.

---

## 4. Screen and flow map

Use a single-page app with hash routes: `#/` home, `#/spiel/klondike`, `#/statistik`, `#/einstellungen`, `#/anleitung/klondike`. This allows crossfade transitions and shared settings. Each game is a module exposing `{deal, rules, layout, hint, solver?}` and plugs into a shared card engine (the rendering, drag and animation code above).

```
Erststart → Onboarding (3 screens, skippable)
            → Home
               ├─ "Weiterspielen" hero  → Game (restores state)
               ├─ "Tagesaufgabe"        → Game (daily seed) → Win → Calendar
               ├─ Game tile             → Game (new deal / variant sheet)
               ├─ Statistik
               ├─ Einstellungen
               └─ Anleitung
Game ─ Menu sheet ─┬─ Neues Spiel (confirm if in progress) / Gleiche Partie neu
                   ├─ Variante (1/3 Karten …)
                   ├─ Regeln (sheet)
                   ├─ Statistik (filtered to this game)
                   ├─ Einstellungen (sheet, same component)
                   └─ Übersicht (Home)
Game → Gewonnen sheet / "Keine Züge mehr" sheet
```

**Home / launcher**
- Top: the title "Solitär" in the heading font, with a gear icon at the right.
- **Weiterspielen hero:** a full-width card with a live SVG thumbnail of the current position (rendered from the saved state with small rects), the game name and variant, time and moves, and a big "Weiterspielen" button. It is hidden when no game is running.
- **Tagesaufgabe:**
  - Built (December 2026, `app/README.md` "Tagesaufgabe"). The deal of a calendar day comes from a list solved beforehand, so
    it works offline and can always be won.
  - One slim card after "Weiterspielen": a calendar leaf with the date (ticked when solved), "Tagesaufgabe", "Do, 24.
    Dezember", the state (Klondike · Leicht / Läuft · Zeit / Geschafft · Bestzeit). An open day names the level its one tap begins:
    the one played last, at first Leicht. A tap starts or continues; a solved day opens the calendar. A second button beside
    it, "Kalender & Stufen": the way to the other levels. No yellow button: that stays with "Weiterspielen" and "Spielen".
  - **Three levels a day,** Leicht, Mittel and Schwer, each with its own cards. One solved level is the tick; nothing ever looks
    unfinished because the other two were not played.
  - **No streak, no countdown, no reminder** (decided against the first draft, which had a 7-day strip and a streak): a day
    that was not played is simply still open.
  - **Calendar** (bottom sheet): month with arrows, Monday first, "12 von 31 geschafft", solved days with a
    tick on a soft accent tile, a triangle under the running one, a ring for today, the chosen day filled; future days pale
    and switched off. All numbers of a week stand on one line. Every month takes the height of six weeks (cells at least 44 px
    high, higher in shorter months; on low screens a little less), so nothing moves under the finger. A day solved in more than Leicht has small initials beside its tick
    ("M", "LS"). Below: the chosen day with its best time and moves in the chosen level, a row Leicht · Mittel · Schwer (a tick
    behind each solved one), then "Schließen" and "Spielen" / "Weiterspielen" (yellow) or "Nochmal spielen" (plain: a solved day is offered, not asked
    for; a level still open that the player taps there is, so "Spielen" is yellow then). A tapped day scrolls just as far as its result needs to be read. With large text the levels and the two buttons stay in view at the bottom and the month scrolls behind them. Held sideways the
    month is on the left, the rest beside it.
- **Spiele grid:** two sections, "Klassiker" (Klondike, FreeCell, Spider, Yukon) and "Schnelle Spiele" (TriPeaks, Golf,
  Pyramide), always with the same columns, so every tile is equally wide: 2 on phones, 4 where there is room for them
  (tablet upright, wider phones held sideways), never 3 (one of four would stand alone). Each tile has a mini SVG table, the name, 1–3 difficulty dots, and "Gewonnen 42 %".
- Unfinished games are not shown as "coming soon".
- **Footer row:** Statistik · Anleitung · "Offline · Keine Werbung · Kein Konto".

**In-game HUD**
- **Top bar, 36 px:**
  - back chevron (to Home)
  - game name and a variant chip ("1 Karte")
  - spacer
  - time and moves in tabular numbers
- **Level in the chip:** while a level is chosen, the deal's own one is its last word ("Nr. 4.711 · Schwer", "Loch 3/9 · Schwer",
  daily "24. Dez. · Mittel"). Where it gets narrow the rules in the middle are cut, never the level.
- **Zen-Modus** hides the time and moves. The timer pauses on `visibilitychange`.
- **Bottom thumb bar, 56 px + safe area:** Neu · Rückgängig · Tipp · Menü.
  - Long-pressing Rückgängig (400 ms) repeats undo every 120 ms.
- **Floating pill** above the bar for context actions only: "Automatisch ablegen", "Stapel neu mischen" and similar.
- Use the Wake Lock API (`navigator.wakeLock.request('screen')`) while a game is active, behind a setting that is on by default.

**"Schwierigkeit" (built, December 2026, `app/README.md` "Levels"):** one calm row of four choices, Zufällig · Leicht · Mittel · Schwer, wherever a
new game begins: in the menu above "Neues Spiel", in "Neues Spiel?", under the buttons of "Geschafft!" and "Keine Züge mehr", and
first in the rules of each game in the settings. Zufällig is the default and nobody has to touch it: no question, no
additional tap, nothing on the start page. Below the row a short note, "Die Stufe ändert die Karten, nicht die Regeln. Leicht,
Mittel und Schwer sind lösbar, Schwer gelingt nur selten.", and "Gilt ab dem nächsten Spiel." before it while a game is running.
Beside a main button (menu, "Neues Spiel?", win sheet, calendar) the chosen level has an accent ring on a soft tint instead of
the full accent: only the button that goes on is filled. In the settings it looks like every other choice. With large text the four stand
two by two, and the buttons below stay in view.

**Menu sheet:** as today, but restyled in the theme surface, and with "Gleiche Partie neu", "Regeln" and "Einstellungen" added.
- **New-game confirm:** shown only if moves > 0: "Partie aufgeben? Zählt als verloren." with Aufgeben / Weiterspielen.

**Settings** (one scrollable page; grouped; every control ≥ 48 px)
1. **Darstellung:**
   - Thema (Kiefer, Papier, Mitternacht) and Hell/Dunkel/System
   - Tisch and Rückseite (swatches)
   - Kartenbeschriftung, 4-Farben, Großdruck, Kartengröße
2. **Steuerung:**
   - Tippen bewegt Karten (on)
   - Automatisch auf Ablage: nie / sicher (only when both opposite-colour cards of rank−1 are already placed) / immer
   - Automatisch-Ablegen-Knopf anbieten
   - Linkshänder-Layout
   - Stapel unten (tall phones)
   - Ziehschwelle (klein/normal/groß)
3. **Rückmeldung:** Töne, Lautstärke, Vibration level.
4. **Bewegung:** Animationen (Voll / Reduziert / Aus), Tempo.
5. **Spiel:** Zeit anzeigen, Züge anzeigen, Zen-Modus, Bildschirm anlassen, Nur lösbare Spiele.
6. **Daten:**
   - Spielstand und Statistik als JSON exportieren (download) and import (file input)
   - Statistik zurücksetzen (with confirm)
7. **Über:** version (from `sw.js` VERSION), "Läuft offline", licences (fonts).

**Statistik**
- Tabs per game and variant. The seven games stand in two calm rows, grouped like the start page.
- Tiles: Gespielt, Gewonnen, Quote, Bestzeit, Wenigste Züge, Ø Zeit, Serie, Beste Serie.
- A sparkline of the last 30 results.
- The month calendar of the Tagesaufgabe is its own sheet (start page, win sheet), not part of the statistics.
- Store a capped history of the last 200 games: `{d, game, var, won, t, m}`.

**Onboarding (first start only)**
1. "Solitär ohne Werbung. Läuft offline, speichert nur auf deinem Gerät."
2. "Tippen oder ziehen": a 4 s looping demo using the real card component (a 7♥ tapped onto 8♠).
3. Quick choices: Rechts-/Linkshänder · Töne an/aus · Thema (3 swatches) · "Los geht's".

- **Per game, first round:** 3 dismissible coach marks (Stapel, Ablagen, Reihen), each a pointer bubble.
- "Anleitung" contains the rules text and a "Zeig's mir" mini-demo.

**Win sheet**
- "Gewonnen!" in the heading font.
- Time, moves, and badges such as "Neue Bestzeit", "Serie 5", "Schneller als dein Ø um 0:42".
- Buttons: **Neues Spiel** (primary), Gleiche Partie nochmal, Übersicht.
- For a daily challenge it shows the ticked calendar leaf, the day and the month's count ("Dezember: 13 von 31 geschafft"),
  then "Kalender" (primary, opens on top), the most recent open day ("23. Dezember spielen") and "Alle Spiele".

**Stuck sheet**
- Shown when no move helps any more (`isStuck`): "Keine sinnvollen Züge mehr".
- Klondike and Yukon: "Zurück, bis es weitergeht" (primary) · "Zug zurücknehmen" and "Weiter ansehen" · "Partie neu starten" and
  "Neues Spiel". Three rows, so it fits a phone held sideways; what loses the progress comes last. Yukon looks for the way
  before the sheet opens (at most 150 ms) and leaves the first button out when there is none.
- After that search found nothing: "Zug zurücknehmen" (primary) · "Weiter ansehen" · "Partie neu starten" and "Neues
  Spiel". Taps rest for the first 400 ms (architektur.md §3.1).
- Other games: "Zug zurücknehmen" (primary) · "Partie neu starten" and "Neues Spiel" · "Weiter ansehen".

**Layouts**
- **Portrait phone** (default; width 360–430, aspect 19.5–20:9):
  - The current structure: top row stock, waste and 4 foundations; 7 tableau columns.
  - `cw = min((W − 8·gap)/7, (H − hud)/(1.4·3.2), 118)`, gap `clamp(3px, 1.4vw, 12px)`.
- **"Stapel unten"** (optional, aspect ≥ 2.0): stock and waste move to the bottom corner above the thumb bar, on the thumb side. The foundations stay on top, since they mostly fill by tap.
- **Landscape phone** (height ≤ 480):
  - The bottom bar becomes a 64 px vertical side rail on the thumb side.
  - Stock and waste sit stacked in the left column, and the 4 foundations stack in a 2 × 2 or 1 × 4 column on the right.
  - The tableau takes the middle 7 columns at full height.
  - `cw = min(Wmid/7.6, H/2.6/1.4)`.
- **Tablet / foldable inner screen** (min side ≥ 600):
  - Table max-width 980 px, centred. `cw` up to 110 px, so the full pip layout and mirrored index are on.
  - HUD and controls in the top bar in landscape. Keep the bottom bar in portrait for thumbs.
  - Sheets become centred dialogs of max 520 px.
- **One-handed:** all actions sit in the lower 40 % of the screen: thumb bar, floating pill, and sheets opening from the bottom. Every move is possible by tap, so no long drags are required. Hit targets are enlarged (see accessibility).
- **Left-handed mirror:** map the logical column `i → 6 − i` in `geo().col()` for the top row (stock and waste on the right, foundations on the left), and reverse the bar order (Menü · Tipp · Rückgängig · Neu, so undo is nearest the left thumb). Do not use a CSS `scaleX(-1)` mirror, which would flip text. The tableau order stays as it is.

---

## 5. Accessibility checklist

1. **Contrast:**
   - Card indices ≥ 4.5:1 in every theme and 4-colour preset (values above checked, lowest 4.6:1).
   - UI text ≥ 4.5:1 and icons/borders ≥ 3:1.
   - Empty slot outlines ≥ 3:1 against the table: raise from `rgba(255,255,255,.2)` to about `.38`.
2. **Not colour alone:** suits differ by shape, the 4-colour option exists, the hint is shown by outline and motion, and an invalid move gives shake/outline plus haptic plus sound.
3. **`prefers-contrast: more`:**
   - `#FFFFFF` cards with a 1.5 px black edge.
   - Pure `#000` ink and a darker red `#A00018`.
   - Table at a solid 8 % lightness.
   - The noise texture is turned off.
4. **`forced-colors: active`:** cards use `Canvas`/`CanvasText`, and the suit colours fall back to the system scheme with Großdruck shapes.
5. **Reduced motion and animation off** (see §3). No flashing above 3 times per second, including the win effect.
6. **Touch targets:**
   - Hit-test by **column rectangles** (the full column width including half the gap on each side), not by the 48 px card `div`s.
   - Within a column, choose the card whose visible strip contains the y position, with the last card taking everything below it.
   - Controls ≥ 48 × 48 dp. Adjustable drag threshold.
7. **No drag required:** tap-to-move works everywhere. Optional two-step select (tap the source, then tap the target) in Settings → Steuerung, for users with tremor.
8. **Screen reader:**
   - Each pile is a `role="group"`, for example `aria-label="Reihe 3, 2 verdeckt, offen: Pik 9, Herz 8"`. The top movable card is `role="button"` with `aria-label="Herz 8"`.
   - An `aria-live="polite"` region announces "Herz 8 auf Pik 9", "Karte aufgedeckt: Karo König", hints, and the win.
   - Face-down cards are `aria-hidden`.
9. **Keyboard** (tablets with keyboard, desktop):
   - Arrow keys move focus between piles, Tab jumps between rows.
   - Enter/Space selects the source and then the target. Pressing it twice on the same card sends it to the foundation.
   - D draws, U/Ctrl+Z undoes, H gives a hint, N starts a new game, Esc closes sheets.
   - Visible 2 px focus ring in the accent colour with a 2 px offset.
10. **Text scaling:** use `rem` for all UI text so Android "Schriftgröße" scaling works. Remove `maximum-scale=1,user-scalable=no` from the viewport; `touch-action:none` on `#board` already prevents accidental zoom during play while menus stay zoomable.
11. **Time:** no time pressure. The timer is optional, pauses when hidden, and never ends a game.
12. **Unlimited undo, plus a confirm before destructive actions** (new game when in progress, statistics reset).
13. **Feedback redundancy:** sound and haptics are always optional and never the only cue.
14. **Language:** `lang="de"`, plain German labels, rules written in short sentences, no idioms in essential text.
15. **Large print and 4-colour** can be switched on from onboarding step 3 ("Gut lesbare Karten").
16. **Persistence:** settings apply instantly and are saved in localStorage. Nothing leaves the device.

**Suggested build order:**
1. Design tokens and themes (Kiefer only).
2. New card face (index band, court SVGs, big font subset).
3. Motion engine (lift, tilt, magnet, flip, foundation ripple).
4. Settings and Home redesign.
5. Haptics and synthesised sound.
6. Papier and Mitternacht themes.
7. Daily challenge and stats history.
8. Landscape and tablet layouts and the left-handed mirror.
9. Screen-reader and keyboard layer.
