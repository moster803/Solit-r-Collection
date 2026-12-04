# Solitär Kollektion – new app (Phase 1a + 1b visual layer)

Strict TypeScript + Vite, no UI framework, zero runtime dependencies.
Design docs: `../docs/analyse/architektur.md` (architecture) and `../docs/analyse/kritik-am-plan.md` (review).

Status: **step 2 done**: engine, Klondike rules, persistence and migration (step 1), plus the app shell,
board renderer, input, dialogs, settings, stats, PWA and E2E tests (step 2). Phase 1b part 1 (visual layer):
theme system with "Kiefer" (dark) / "Salbei" (light), new card faces and back, self-hosted OFL fonts,
card options (Beschriftung, Großdruck, 4 Farben), "Über & Lizenzen", new name and icon. Phase 1b part 2 (motion,
design.md §3 without sound, haptics and "Tempo"): motion tokens, Settings → Animationen (Normal / Reduziert / Aus),
lift/tilt/magnet drag, deal in dealing order, scaleX flips, foundation pulse + ripple, hint ghost, own win rosette,
sheet slide + swipe-to-close, screen fade. Phase 2 (part): synthesised sounds and vibration (design.md §3,
Settings → Ton und Vibration), app icon with the "Gitter" back, new start page ("Weiterspielen" card with a mini
preview of the saved board, game tiles with card art and win rate).
This build is the `/next/` beta (`APP_CHANNEL=next`, the default): storage prefix `solitaire-beta/`,
manifest name "Solitär Kollektion (Test)" (short "Solitär Test") with its own `id`, and cache names `solitaire-next-*`.
`APP_CHANNEL=stable npm run build` builds the real app identity (`solitaire/`, "Solitär Kollektion").

## Commands (run inside `app/`)

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with `--host` (open it on the phone in the LAN) |
| `npm run check` | `tsc --noEmit` three times: the whole app (DOM libs), `tsconfig.engine.json` (engine/games/persist/stats/settings **without** DOM libs, so they stay DOM-free) and `tsconfig.sw.json` (service worker, WebWorker libs) |
| `npm test` | Vitest unit and property tests (`tests/unit`, `src/**/*.test.ts`) |
| `npm run build` | Production build to `dist/`. `base: './'` makes it work under any sub-path (`/`, `/Solit-r-Collection/`, `/next/`) |
| `npm run preview` | Serves `dist/` |
| `npm run e2e` | Playwright tests (`tests/e2e`) on Galaxy S9+ portrait, 740×360 landscape and a Galaxy Tab S4. It builds and starts `vite preview` itself (a server already on :4173 is reused, so stop stale ones). Locally it uses `/opt/pw-browsers/chromium`; in CI, run `npx playwright install chromium` first |

CI (`../.github/workflows/ci.yml`) runs: npm ci → check → test → build.

## Layout

```
src/engine/     DOM-free core (barrel: src/engine/index.ts)
  card.ts       CardId = deck*52 + suit*13 + rank-1, suits ♠♥♦♣ (legacy encoding), German labels
  rng.ts        mulberry32 + shuffleV1 (bit-identical to legacy), deal numbers
  state.ts      GameState {piles, faceUp, counters, moves, timeMs, started, won} + (de)serialise
  pile.ts       PileSpec / LayoutSpec (layout description in card units), mirrorLayout
  moves.ts      Move / Effect, effect helpers for games, apply/revert, applyMove
  history.ts    undo/redo stacks of entries (one entry = player move + autoplay, or an auto-complete run)
  hints.ts      rankedMoves / bestHint / movesFrom
  autoplay.ts   policy off|safe|always, planAutoComplete
  scoring.ts    score counter helpers (modes none|standard|cash)
  session.ts    GameSession – the object the UI talks to
src/games/
  types.ts      GameModule contract
  registry.ts   lazy-loaded game list; each entry carries a small sync `shelf` (GameShelf: description, tile art,
                preview layout, variant label) so the launcher never loads a game module
  klondike/     rules.ts, analysis.ts (moves, hints, stuck, autoplay), layout.ts, options.ts (defaults,
                normalizeOptions, variant key/label), shelf.ts (launcher data), index.ts
src/persist/    kv.ts (namespaced, corruption-safe), savegame.ts, schema.ts (migrations), migrations/001-legacy-klondike.ts
src/stats/      per game + variant statistics (incl. 'legacy' bucket)
src/settings/   typed settings with defaults
src/app/        shell (DOM): app.ts (routes #/ and #/play/<id>, Back handling), context.ts (kv/settings/stats,
                runs migrations), router.ts, game/game-screen.ts (one running game: HUD, thumb bar, timer,
                autosave, win/stuck dialogs), shell/ (dialogs, toast, launcher + launcher-model, settings, stats),
                update-prompt.ts (SW prompt), i18n/de.ts (ALL UI strings)
src/render/     layout-engine.ts (pure: spec + size + state → pixels, hit-testing, index-safe overlap),
                board-view.ts (card elements, WAAPI FLIP animations, z-order, drag loop, flips, landing
                effects, hint ghost, `audit()`), card-art.ts (DOM-free face markup, pip layouts, court picture geometry, "Gitter" back,
                table noise), mini-board.ts (DOM-free: saved board → one small SVG for the launcher), motion.ts (DOM-free motion spec: tokens, levels, deal schedule, tilt, rosette,
                particles, sheet swipe), effects/win.ts (own rosette celebration)
src/input/      board-input.ts (pointer → tap / drag, one pointer at a time, double safety)
src/app/motion.ts  motion level (setting + prefers-reduced-motion, live) → <html data-motion>
src/app/feedback.ts  hook for sound/haptics (who emits which event: see its header); feedback-player.ts plays them
src/fx/         spec.ts (DOM-free: which event sounds/vibrates in which context, pitches, patterns, voice limit,
                coalescing), synth.ts (Web Audio recipes, also for offline renders), sound.ts (lazy AudioContext,
                master chain, voices), haptics.ts (navigator.vibrate, feature-detected)
src/app/theme.ts  theme registry + applyAppearance() (data-theme/-scheme/-print/-suits on <html>, theme-color)
src/styles/     tokens.css (token list + shared tokens), themes/kiefer.css (colour tokens, both schemes),
                fonts.css (@font-face), app.css, board.css
src/assets/fonts/  subset woff2 fonts + OFL license texts + README (sources, versions, pyftsubset commands)
design/         icon sources (SVG) and render-icons.mjs → public/icons/; courts/ = court figure sources
                (figures.ts, sprite.ts), written into index.html at build time (vite.config.ts)
src/sw.ts       injectManifest service worker (precache everything, prompt-to-update)
tests/unit/     Vitest; fixtures in tests/fixtures (captured from the legacy app)
```

## Conventions

- **Games only implement the forward direction.** `apply()` mutates the state only through
  `moveCards` / `flipCard` / `setCounter` / `addScore`, and returns the effects. Undo, redo,
  replay and animation are generic.
- **Never change `mulberry32`/`shuffleV1`.** The golden tests compare against the legacy deal.
  A new shuffle needs `shuffleV2` and a `dealVersion` bump.
- **Storage keys are always namespaced.** Use `Kv` with prefix `solitaire/`, or
  `solitaire-beta/` for the `/next/` beta. The github.io origin is shared by all of the
  user's Pages repos. The legacy `klondike.*` keys are read-only.
- **Saves:** `game/<id>` holds seed + options + move log + snapshot. Loading replays the
  log and falls back to the snapshot. Bump `rulesVersion` when the meaning of a stored
  `Move` changes.
- **Rollback safety:** if the stored schema is newer than the build, the `Kv` is
  read-only for the session, and values with a newer `v` are never quarantined. A build
  that changes a stored format incompatibly must raise `CURRENT_SCHEMA`.
- **"No productive moves" (`isStuck`)** for Klondike is a bounded search: no move
  sequence (taking up to 4 cards back from the foundations) brings another hidden, stock
  or waste card into play. If the search budget runs out it answers "not stuck". The same
  search gives multi-move hints (`hintPlan`), which the session follows step by step.
  UI text says "Keine sinnvollen Züge mehr", never "verloren". The stock is turned over, not shuffled:
  say "Stapel umdrehen", not "mischen".
- **User-facing text is German** (informal "du"). Card indices are A, 2–10, B, D, K by default
  (Settings → Karten → Beschriftung: International A, J, Q, K).

## Adding a game

1. Create `src/games/<id>/` and implement `GameModule` (see `types.ts`). Use the effect helpers.
2. Add an entry to `src/games/registry.ts` with a `shelf` (`src/games/<id>/shelf.ts`: description, a few
   tile-art cards, `layout`/`variantLabel` from the module's own layout and options files). That entry alone
   puts the game on the launcher: tile, win rate, "Neu", and the "Weiterspielen" preview.
   `tests/unit/registry.test.ts` checks that the shelf agrees with the module.
3. Add tests: a rules table and a random playout. Copy `tests/unit/playout.test.ts`: it
   checks invariants and undo/redo/replay round-trips.
4. Add the layout for portrait and landscape, and extend `tests/unit/layout.test.ts`.

## UI conventions

- Every UI string lives in `src/app/i18n/de.ts`. Never hard-code German text in components.
- Colours come only from the theme tokens (`src/styles/tokens.css` lists them). A new theme is one CSS file in
  `src/styles/themes/` (all tokens, both schemes) plus one entry in `src/app/theme.ts` (and its id in
  `THEME_IDS`, `src/settings/settings.ts`). `tests/unit/theme-contrast.test.ts` checks every theme file.
- Card sizes scale with `--cw` (set by BoardView). Animate only `transform`/`opacity`; card shadows are
  pseudo-elements whose opacity changes, never `box-shadow`.
- Fonts: SIL OFL only, subset and committed (`src/assets/fonts/README.md`); never load fonts or anything else
  from another host.
- Any state change (button, key, dialog, resize, visibility) must call `input.cancel()` first; drops
  re-check the version and the grabbed cards (`board-input.ts`).
- Animations go through `BoardView.render()`; flying cards keep z = 1000 + final z until they land.
- Motion (design.md §3): every number lives in `src/render/motion.ts` (`T`, `EASE`, `MOTION`), the CSS tokens
  (`--t-*`, `--ease-*`, `--motion-scale`) in `tokens.css` mirror them (a unit test checks this). Three levels:
  `normal`; `reduced` (system "Animationen entfernen" or Settings "Reduziert": cards jump, flips are a 120 ms
  crossfade, the deal fades in, no tilt/shake/ripple/particles/ghost, sheets fade); `off` (nothing animates).
- The inline transform of a card is always its final place; animations only overlay it. `render(…, { animate:
  false })` is the universal settle: it cancels every animation, effect and timer. A press during the deal only
  skips the deal. Lifted cards (`held`) are left alone by the settle that precedes playing their move.
  A move, undo or redo while cards still fly does not settle first: the new render retargets them from where they
  are drawn (`GameScreen.interruptForMove`); only the deal and the win celebration are ended at once.
- Court pictures: edit only `design/courts/figures.ts` (and the geometry in `card-art.ts`, `COURT`). The figures are
  generated into the sprite in `index.html` at the `<!-- court-sprite -->` mark at build/dev time (plugin `court-sprite`
  in vite.config.ts); never paste them into index.html. Colours: `currentColor`, `--court-accent`, `--face` and ink tints
  only, brass/paper areas outlined in ink (tests/unit/card-art.test.ts). The pictures must never peek out of a fanned card
  and never touch the card index (tests/e2e/look.spec.ts, pixel check).
- Buried cards of stacked piles (stock, foundations, hidden waste) get the class `deep` (no resting shadow, see
  `buriedCards` in layout-engine.ts), so stacks don't build a dark halo.
- `index.html` has a tiny inline script that sets `data-scheme` from the stored settings before the first paint
  (no dark flash for Salbei users). Colours duplicated outside the theme CSS (meta, manifest, that script, theme.ts
  fallbacks) are kept equal to kiefer.css by `tests/unit/theme-sync.test.ts`.
- Test hook `__solitaire.audit()` lists every difference between the DOM and the model (place, face, z-order,
  leftover classes/will-change, running animations, effect elements); `tests/e2e/motion.spec.ts` uses it after
  interruptions.
- Launcher (`shell/launcher.ts`, `styles/launcher.css`): built synchronously from memory and one localStorage read per
  game, no game module; every box has a fixed size or aspect ratio (no layout shift). The "Weiterspielen" card is the
  most recently saved started, unfinished game; its preview is `render/mini-board.ts` (real layout engine, one SVG,
  colours via CSS classes, so theme/scheme/4-colour changes apply without a rebuild). `tests/e2e/launcher.spec.ts`
  checks numbers, navigation, 320 px overflow, light/dark and render time (< 50 ms at 4× CPU throttling, test hook
  `__solitaire.launcherRenderMs()`).
- Test hook: open the app with `?test=1` to get `window.__solitaire` (state, load, idle, layout, `fx()` = AudioContexts
  created, context state and the last sound/vibration events with what they did).
- Sound and vibration (design.md §3): the board reports events through `feedback()` for EVERY motion level, when the
  card visibly arrives, once per event kind and render (a settle plays the due landing sounds of cards it snaps home).
  Policy lives in `src/fx/spec.ts` (unit-tested): no vibration during deal, auto-complete/autoplay and undo; undo only
  plays a soft "place". One move = one buzz: the press lifts silently, "pick" sounds only when the press becomes a drag
  (a tap-to-move sounds where the card lands). Cards going back onto the stock are a "recycle" (short riffle). Pulses
  are never shorter than 10 ms (`MIN_PULSE_MS`, phone motors). The AudioContext is created only on a user gesture while
  Töne is on and the volume is above 0 (never otherwise, `tests/e2e/feedback.spec.ts`); it is suspended while the page
  is hidden and after 30 s without a sound (battery), and the next tap wakes it. Sounds are synthesised (no audio
  files); their balance is `LEVEL` in `synth.ts`, measured by rendering offline (`app/design/README.md`, "Sounds").
- Launcher states: one clear action each. Nothing running → the tile's "Spielen"; a running game → the
  "Weiterspielen" card (its tile offers only "Neues Spiel", a tap on the tile also continues). Tile numbers leave the
  running game out (the statistics count a game from its first move). The preview draws a saved board only if every
  card is there exactly once (`boardFits`). Settings `soundAsked`: the one-time "Töne einschalten?" card.
- The in-game header starts with a back chevron to the start page (portrait and tablets; the landscape side rail has
  no room for it, there it is Menü → Alle Spiele and the Back gesture).
