# Solitär-Sammlung – new app (Phase 1a)

Strict TypeScript + Vite, no UI framework, zero runtime dependencies.
Design docs: `../docs/analyse/architektur.md` (architecture) and `../docs/analyse/kritik-am-plan.md` (review).

Status: **step 2 done**: engine, Klondike rules, persistence and migration (step 1), plus the app shell,
board renderer, input, dialogs, settings, stats, PWA and E2E tests (step 2), in the look of the current app.
This build is the `/next/` beta (`APP_CHANNEL=next`, the default): storage prefix `solitaire-beta/`,
manifest name "Solitär (Test)" with its own `id`, and cache names `solitaire-next-*`. `APP_CHANNEL=stable npm run build`
builds the real app identity (`solitaire/`, "Solitär-Sammlung").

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
  registry.ts   lazy-loaded game list
  klondike/     rules.ts, analysis.ts (moves, hints, stuck, autoplay), layout.ts, index.ts
src/persist/    kv.ts (namespaced, corruption-safe), savegame.ts, schema.ts (migrations), migrations/001-legacy-klondike.ts
src/stats/      per game + variant statistics (incl. 'legacy' bucket)
src/settings/   typed settings with defaults
src/app/        shell (DOM): app.ts (routes #/ and #/play/<id>, Back handling), context.ts (kv/settings/stats,
                runs migrations), router.ts, game/game-screen.ts (one running game: HUD, thumb bar, timer,
                autosave, win/stuck dialogs), shell/ (dialogs, toast, launcher, settings, stats),
                update-prompt.ts (SW prompt), i18n/de.ts (ALL UI strings)
src/render/     layout-engine.ts (pure: spec + size + state → pixels, hit-testing), board-view.ts (card
                elements, WAAPI FLIP animations, z-order), effects/win.ts (own rosette celebration)
src/input/      board-input.ts (pointer → tap / drag, one pointer at a time, double safety)
src/styles/     theme-classic.css (every colour/size as a custom property), app.css, board.css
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
- **User-facing text is German** (informal "du"). Card indices are A, 2–10, B, D, K.

## Adding a game

1. Create `src/games/<id>/` and implement `GameModule` (see `types.ts`). Use the effect helpers.
2. Add an entry to `src/games/registry.ts`.
3. Add tests: a rules table and a random playout. Copy `tests/unit/playout.test.ts`: it
   checks invariants and undo/redo/replay round-trips.
4. Add the layout for portrait and landscape, and extend `tests/unit/layout.test.ts`.

## UI conventions

- Every UI string lives in `src/app/i18n/de.ts`. Never hard-code German text in components.
- Colours and sizes come from CSS custom properties in `src/styles/theme-*.css`.
- Any state change (button, key, dialog, resize, visibility) must call `input.cancel()` first; drops
  re-check the version and the grabbed cards (`board-input.ts`).
- Animations go through `BoardView.render()`; flying cards keep z = 1000 + final z until they land.
- Test hook: open the app with `?test=1` to get `window.__solitaire` (state, load, idle, layout).
