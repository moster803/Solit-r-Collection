# Solitär Kollektion – new app (Phase 1a + 1b visual layer)

Strict TypeScript + Vite, no UI framework, zero runtime dependencies.
Design docs: `../docs/analyse/architektur.md` (architecture) and `../docs/analyse/kritik-am-plan.md` (review).

Status: **Phase 3 (part): "Schwierigkeit"** (Leicht / Mittel / Schwer) in every game and in the "Tagesaufgabe" (see "Levels"), **"Nur lösbare Spiele" and "Tagesaufgabe"** for Klondike (see "Solvable deals and the daily list" and "Tagesaufgabe"). **Phase 6: Schnelle Spiele** adds TriPeaks, Golf and Pyramide (`../docs/analyse/schnelle-spiele.md`): one deck each, numbered deals 1…1 000 000, tap first (`ownTap`), blind visible-state hints, an exact end test (`isOver` → sheet "Keine Züge mehr" with the result), results instead of win rates (points / cards left), chain sound and "Kette n" pill, Golf rounds over 9 holes with a scorecard; the start page groups "Klassiker" and "Schnelle Spiele". **Phase 7 (part): Yukon** is the seventh game (one deck, no stock, any face-up card moves with everything on it; variant Russisch; numbered deals, hints that never read a face-down card, way back out of a dead end; `../docs/analyse/yukon-erfolge.md`), next to Erfolge and Kurze Einführung. **Phase 5: Spider** is the third game (two decks, 1/2/4 suits through a face table, finished runs leave by themselves as forced follow-ups, numbered deals, visible-state lookahead hints; `../docs/analyse/spider.md`). **Phase 4: FreeCell** is the second game (numbered deals, solver hints in a worker). Before that, **step 2 done**: engine, Klondike rules, persistence and migration (step 1), plus the app shell,
board renderer, input, dialogs, settings, stats, PWA and E2E tests (step 2). Phase 1b part 1 (visual layer):
theme system with "Kiefer" (dark) / "Salbei" (light), new card faces and back, self-hosted OFL fonts,
card options (Beschriftung, Großdruck, 4 Farben), "Über & Lizenzen", new name and icon. Phase 1b part 2 (motion,
design.md §3 without sound, haptics and "Tempo"): motion tokens, Settings → Animationen (Normal / Reduziert / Aus),
lift/tilt/magnet drag, deal in dealing order, scaleX flips, foundation pulse + ripple, hint outlines, own win rosette,
sheet slide + swipe-to-close, screen fade. Phase 2 (part): synthesised sounds and vibration (design.md §3,
Settings → Ton und Vibration), app icon with the "Gitter" back, new start page ("Weiterspielen" card with a mini
preview of the saved board, game tiles with card art and win rate).
**Umstieg (Phase 2) done:** the app is live at the main address (root of the Pages site) and has replaced the legacy
app there; see "Channels, deploy and rollback" below.

## Channels, deploy and rollback

| Channel | Build | Identity |
|---|---|---|
| `stable` | `APP_CHANNEL=stable npm run build` | **the real app, deployed at the root.** Storage prefix `solitaire/`, caches `solitaire-*`, title/manifest name "Solitär Kollektion", short name "Solitär", manifest **without `id`** (see below), `start_url`/`scope` `./` |
| `next` (default) | `npm run build` | the former `/next/` beta identity: prefix `solitaire-beta/`, caches `solitaire-next-*`, "Solitär Kollektion (Test)" / "Solitär Test", manifest `id` `solitaire-next`. **No longer deployed**; used by `npm run dev` and the E2E tests so they never touch real data |

**Deploy** (`../.github/workflows/deploy.yml`, every push to `main`): check → test → `APP_CHANNEL=stable npm run build` →
`node app/scripts/assemble-site.mjs _site` → GitHub Pages. The artifact:

```
/                  the stable build: index.html, sw.js, manifest.webmanifest, icons/, assets/
/klondike/         public/klondike/index.html: redirect stub for the legacy deep link → ../#/play/klondike (query kept;
                   precached, so it works offline)
/next/             deploy/next/: the retired beta. index.html unregisters the /next/ worker, clears the
                   solitaire-next-* caches and goes to ../; sw.js replaces the beta's worker in browsers that still
                   have it (skipWaiting, clears its caches, unregisters itself, sends open pages to ../)
```

`assemble-site.mjs` refuses a build whose manifest is not the stable identity. CI (`../.github/workflows/ci.yml`) builds
both channels and assembles the artifact.

**How the installed legacy app becomes this app** (architektur.md §8, Phase 2):
- Same URLs: `sw.js` with scope `./`, `manifest.webmanifest`, `icons/*`, `start_url`/`scope` `./`. The legacy manifest
  has no `id`, so the installed app's identity is `start_url` resolved (`…/solit-r-collection/`). Ours has no `id`
  either: an explicit `"id": "./"` would be resolved against the **origin** (`https://moster803.github.io/`) and
  would make the installed icon a different app (checked with Chromium's `Page.getAppId` in the upgrade test).
- The legacy pages call `registration.update()` whenever they come back to the front, and every navigation checks
  `sw.js` too (bypassing the HTTP cache), so the byte-different new `sw.js` gets installed.
- **One-time takeover** (`src/pwa/takeover.ts`, wired in `src/sw.ts`): the legacy pages have no update prompt. If the
  registration's active worker is not ours (a legacy `solitaer-*` cache exists, or our precache does not), the new
  worker calls `skipWaiting()` at install; at activate it deletes the `solitaer-*` caches, `clients.claim()`s and
  navigates the open legacy pages: `klondike/` → `./#/play/klondike`, the start page → `./`. Pages of the new app
  (one may already run under the legacy worker) answer a `SOLITAIRE_PING` message (`src/app/update-prompt.ts`) and
  are left alone. Every later release finds our precache and keeps the normal prompt ("Neue Version verfügbar").
  Only `solitaer-*` caches that hold this scope's start page count (the origin `moster803.github.io` is shared by all
  Pages sites of the owner). **Never remove the takeover**: a phone that skips releases still runs the legacy worker
  when it meets whatever release is live then.
- **Interrupted switch** (boot watchdog, inline in `index.html`): the legacy worker refreshes its cache in the
  background, so after the first online start it already holds the NEW `index.html`. If the new worker's install does
  not finish (connection lost, app closed), an offline start would get that page without its scripts. The watchdog
  then goes back once per session to the old start page if the legacy cache still has it (works offline, the takeover
  moves it later), else it shows "Die neue Version ist noch nicht vollständig geladen …" with "Neu laden" on the table
  colour (`de.staticPages.bootFailed`), never a white page. It also answers `SOLITAIRE_PING` at once, so a new-app page
  that is still loading is not navigated by the takeover.
- **Offline navigations** in the scope that are not precached (`klondike` without slash, which GitHub Pages only
  redirects online; `next/`) are redirected by `src/sw.ts` to Klondike / the start page instead of the browser's
  error page.
- No data loss: the legacy Klondike saves on every move and on `pagehide`, the navigation fires `pagehide`, and the
  new app's migration 001 imports `klondike.game` (board, undo history, seed, draw mode), `klondike.stats` (bucket
  "inkl. frühere Spiele") and `klondike.pref` (draw 1/3). The legacy keys are never changed.
- **Beta data** (migration 002, `src/persist/migrations/002-beta-import.ts`): what was played in the browser under
  `/next/` (`solitaire-beta/`, same origin) is imported once: per game other than Klondike, stats + save + Golf
  round, only if the real app has none of them; settings only while the real ones are untouched (the legacy draw
  preference wins). With legacy Klondike data, the legacy game and its `legacy` stats bucket win; of the beta's
  Klondike stats only the draw-mode buckets really played in the beta (and missing in the real app) come over, never
  its copy of the legacy totals (at most one game can be counted twice: the running legacy game the beta's own
  migration 001 moved into a draw-mode bucket). Beta keys stay as they are.
- `tests/e2e/upgrade.spec.ts` (project `upgrade`) runs this whole path in Chromium against both real artifacts.

**Rollback:** Actions → Deploy → "Run workflow" with `fassung` = `alt` deploys `../legacy/` (the old app, unchanged:
`index.html`, `klondike/`, `sw.js`, `manifest.webmanifest`, `icons/`) to the root. Its `sw.js` differs from ours, so
browsers install it on their next check and it takes over (it calls `skipWaiting` and `clients.claim` itself). There
is **no** "Neue Version verfügbar" prompt: workbox never sees a waiting worker. An open new-app page notices the
controller change it did not ask for, finds the legacy cache and reloads into the legacy app at a quiet moment (game
saved first, `src/app/update-prompt.ts`); if that does not happen (old tab, page killed), closing and reopening the app
once shows the legacy app. `/next/` stays retired. The legacy app continues from its own `klondike.*` data as of the
switch (progress made in the new app is not visible to it; the new app's data stays under `solitaire/` for the way
back). Back to the new app: the same with `fassung` = `neu`, or any push to `main`. **Caveat for the way back:** what
was played in the legacy app during the rollback is NOT imported again (migration 001 ran once already, the schema is
2); the new app continues from its own data as of the rollback. Never deploy the `next` channel to the
root (the assemble script refuses it).

## Commands (run inside `app/`)

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with `--host` (open it on the phone in the LAN) |
| `npm run check` | `tsc --noEmit` three times: the whole app (DOM libs), `tsconfig.engine.json` (engine/games/persist/stats/settings **without** DOM libs, so they stay DOM-free) and `tsconfig.sw.json` (service worker, WebWorker libs) |
| `npm test` | Vitest unit and property tests (`tests/unit`, `src/**/*.test.ts`) |
| `npm run build` | Production build to `dist/` (channel `next`; `APP_CHANNEL=stable npm run build` for the real app). `base: './'` makes it work under any sub-path (`/`, `/solit-r-collection/`) |
| `npm run preview` | Serves `dist/` |
| `npm run deals:generate` | Generates the shipped Klondike deal lists (about 1½ hours on 4 cores; see "Solvable deals and the daily list"). `-- --only=solvable` leaves the daily list alone, which must not change any more |
| `npm run deals:fixture` | Writes the sample with solutions for the unit tests from the shipped lists |
| `npm run deals:verify` | Solves every listed deal again and replays the solution through the real rules |
| `npm run deals:daily-levels -- <step>` | Made the daily deals in Mittel and Schwer; they are live, so `write` refuses to do it again |
| `npm run deals:levels -- <game> <step>` | The deals of the levels Leicht / Mittel / Schwer: `measure`, `write`, `fixture`, `verify`, `report` (see "Levels") |
| `npm run e2e` | Playwright tests (`tests/e2e`) on Galaxy S9+ portrait, 740×360 landscape and a Galaxy Tab S4, plus the project `upgrade` (`tests/e2e/upgrade.spec.ts`: legacy app → new app, builds both channels into a temp dir and serves its own sites). It builds and starts `vite preview` itself (a server already on :4173 is reused, so stop stale ones; `PW_PORT=4273` picks another port). Locally it uses `/opt/pw-browsers/chromium`; in CI, run `npx playwright install chromium` first |

CI (`../.github/workflows/ci.yml`) runs: npm ci → check → test → build → stable build → assemble the Pages artifact.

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
  autoplay.ts   policy off|safe|always, planAutoComplete, drainFollowUps (forced follow-ups, MAX_FOLLOW_UPS)
  scoring.ts    score counter helpers (modes none|standard|cash)
  deal-list.ts  deal numbers as text, 6 bits per character: `bitPool` (which numbers of a range), `stepAt` (ordered list),
                `gapPool` (a sparse ascending list: the levels)
  session.ts    GameSession – the object the UI talks to
src/games/
  types.ts      GameModule contract
  level.ts      the option `level` (Leicht / Mittel / Schwer) that all games share: `levelOption`, `wantedLevel`
  level-lists.ts  `withLevels(rules, lists)`: the hooks `dealPool` and `dealLevel` from a game's lists (lazy chunk)
  <id>/play.ts  the game as its screen loads it: the rules plus its lists (`deals/levels-list.ts`, generated), a chunk per game
  registry.ts   lazy-loaded game list; each entry carries a small sync `shelf` (GameShelf: description, tile art,
                preview layout, variant label) so the launcher never loads a game module
  klondike/     rules.ts, analysis.ts (moves, hints, stuck, autoplay), layout.ts, options.ts (defaults,
                normalizeOptions, variant key/label), shelf.ts (launcher data), index.ts; play.ts (index.ts plus
                the solvable deals, the chunk the game screen loads), daily.ts (the "Tagesaufgabe" as the game screen
                plays it, its own chunk), deals/ (solvable.ts, daily.ts `dailyDeal(day)` and their generated lists)
  freecell/     (docs/analyse/freecell.md) rules.ts (piles, capacity), deal.ts (classic game numbers 1…1 000 000,
                bit-exact LCG deal, `UNSOLVABLE_4`), analysis.ts (moves, tap priorities, `whyNot`, safe autoplay,
                bounded `isStuck`, hint score), solver.ts (typed-array best-first solver with a 64-bit transposition
                table; the module's `solve` is `solveNatural`: the first 10 plan moves re-chosen the way a person
                plays, home first and free cells last, each proved to keep the board solvable), layout.ts (cells/foundations row or side stacks), options.ts (4/3/2 cells),
                shelf.ts, index.ts
  spider/       (docs/analyse/spider.md) rules.ts (piles, natural runs by FACE suit, apply, canonical legalMoves,
                `followUp` = a finished K→A run to the first empty foundation, validateState), deal.ts (numbers
                1…1 000 000, `shuffledDeckV1` over `newDeck(2)`, same ids for every variant), options.ts (Farben
                1/2/4, Punkte, cached face tables), analysis.ts (tap priorities, `whyNot` mixedRun/dealBlocked,
                hintScore, hintPlan, bounded `isStuck`), search.ts (visible-state BFS lookahead: shortest plan to
                the next reveal or finished run, face-down ids are opaque; `tidy` consolidates suits before a deal,
                1 suit), strategy.ts (the hint with 2/4 suits: beam search over the visible board with a tuned
                rating; every plan ends with a revealed card, a finished run or a deal, so hints never go in
                circles; `solve` never says "unsolvable"),
                layout.ts (8 foundations + grouped stock above 10 columns; landscape stock left, foundations 2 × 4
                right; `fanGroup`, `bigIndex`), shelf.ts (tile art, preview faces, progress in runs), index.ts
  yukon/        (docs/analyse/yukon-erfolge.md, Status first) rules.ts (4 any-suit foundations, 7 columns, no stock; a
                face-up card moves with everything on it, `HOLD` as in Klondike, validateState), deal.ts (numbers
                1…1 000 000, the first 28 cards as in Klondike's deal), options.ts (Spielart Klassisch/Russisch), search.ts
                (visible-board search to the next face-down card: `cheapest`, `lookahead`, `guided`; open boards:
                `openSolve`, `openWin`; `solve` never says "unsolvable"), analysis.ts (`tapAction`, `whyNot`
                notFree/kingOnly/sameSuit, safe autoplay, auto-complete along the open plan once it has at most
                `AUTO_COLUMN_MOVES` = 3 moves between columns, `isStuck` = a proof), way-back.ts
                (event = a face-down card turned over), layout.ts (landscape: foundations 2 × 2 at the side), shelf.ts,
                index.ts
  tripeaks/     (docs/analyse/schnelle-spiele.md §3) rules.ts (28 single-card positions `p0…p27` with a static
                coverage table, deal, chain/peak/stock scoring, `isOver`, validateState), analysis.ts (`tapAction`,
                `whyNot` stockEmpty, blind DFS `hintPlan` over face-up free cards, stops at the first reveal),
                layout.ts (three peaks, `overlapping`, `noSlot`, `slack`, `chainAt`, `bigIndex`), options.ts
                (Rundlauf), shelf.ts, index.ts
  golf/         (§4) rules.ts (7 fanned columns, the three King rules, result = cards left / −stock), analysis.ts
                (`whyNot` covered/kingStop/stockEmpty, DFS over column tops), layout.ts (portrait: talon under
                the columns; landscape: a column on the right), options.ts (Auf einen König, Spielart, `holes`),
                shelf.ts, index.ts
  pyramid/      (§5) rules.ts (28 positions, stock/open/waste/out, pairs = 13, Kings alone, passes, exact `isOver`
                by simulating the talon), analysis.ts (`tapAction` incl. 'select', `partners`, `whyNot`
                covered/noPair, DFS over visible cards), layout.ts (talon under the thumb, "Abgeräumt" in the free
                corner), options.ts (Durchgänge 1/3/unbegrenzt), shelf.ts, index.ts
src/persist/    kv.ts (namespaced, corruption-safe), savegame.ts, schema.ts (migrations), migrations/001-legacy-klondike.ts,
                migrations/002-beta-import.ts (once: the retired /next/ beta's data)
                recent-deals.ts (`recent/<game>`: the last 200 deals that came from a list: a level or "Nur lösbare Spiele")
src/pwa/        takeover.ts (one-time takeover of the legacy app's service worker, DOM-free)
src/achievements/  "Erfolge" (docs/analyse/yukon-erfolge.md §13–15), DOM-free (in tsconfig.engine.json): catalogue.ts
                (25 defs, `ACHIEVEMENTS`, `visibleAchievements(games)` – a game's defs show only while it is registered),
                store.ts (`achievements` in the Kv, v1, field-by-field repair, a newer `v` is left alone = locked),
                engine.ts (`evaluateEnd`, `retroGrant`, `bootAchievements`, `progressOf`, `achievementCount`,
                `localDay`), boot.ts (`startAchievements`: load + retroactive grant + save, used by AppContext),
                facts.ts (`lineMaxChain` for TriPeaks chains), index.ts
src/stats/      per game + variant statistics (incl. 'legacy' bucket, results of quick games); round.ts (Golf rounds,
                `round/<game>` in the Kv, DOM-free)
src/settings/   typed settings with defaults
src/app/        shell (DOM): app.ts (routes #/ and #/play/<id>, Back handling), context.ts (kv/settings/stats,
                runs migrations), router.ts, game/game-screen.ts (one running game: HUD, thumb bar, timer,
                autosave, win/stuck dialogs, solver hints, "Spiel wählen"), game/deal-numbers.ts (numbered deals,
                new seeds, HUD tag), game/load.ts (a game with what only its screen needs),
                shell/ (dialogs, toast, launcher + launcher-model, settings, stats, level-control = "Schwierigkeit"),
                update-prompt.ts (SW prompt), i18n/de.ts (ALL UI strings), achievements/ (badge.ts SVG badges,
                strip.ts win/over strip, view.ts the "Erfolge" sheet – lazy chunk), intro/ (intro-model.ts the
                `intro` Kv record and the show/skip decision, intro-sheet.ts "So geht’s: <Spiel>")
src/render/     layout-engine.ts (pure: spec + size + state → pixels, hit-testing, index-safe overlap),
                board-view.ts (card elements, WAAPI FLIP animations, z-order, drag loop, flips, landing
                effects, hint outlines, `audit()`), hint-frames.ts (DOM-free: which outlines a hint draws and where), card-art.ts (DOM-free face markup, pip layouts, court picture geometry, "Gitter" back,
                table noise), mini-board.ts (DOM-free: saved board → one small SVG for the launcher), motion.ts (DOM-free motion spec: tokens, levels, deal schedule, tilt, rosette,
                particles, sheet swipe), effects/win.ts (own rosette celebration)
src/input/      board-input.ts (pointer → tap / drag, one pointer at a time, double safety)
src/solver/     generic solver worker for games with `solve` (hints): worker.ts (module worker, lazy-loads the game
                via the registry), client.ts (one lazy worker, cancel = terminate, main-thread fallback with a small
                budget), protocol.ts (messages + the request runner, unit-tested)
src/daily/      DOM-free: the "Tagesaufgabe" (days, log, states; see that section); src/app/daily/ = card, calendar, today
src/app/motion.ts  motion level (setting + prefers-reduced-motion, live) → <html data-motion>
src/app/feedback.ts  hook for sound/haptics (who emits which event: see its header); feedback-player.ts plays them
src/fx/         spec.ts (DOM-free: which event sounds/vibrates in which context, pitches, patterns, voice limit,
                coalescing), synth.ts (Web Audio recipes, also for offline renders), sound.ts (lazy AudioContext,
                master chain, voices), haptics.ts (navigator.vibrate, feature-detected)
src/app/theme.ts  theme registry + applyAppearance() (data-theme/-scheme/-print/-suits on <html>, theme-color)
src/styles/     tokens.css (token list + shared tokens), themes/kiefer.css (colour tokens, both schemes),
                fonts.css (@font-face), app.css, board.css
src/assets/fonts/  subset woff2 fonts + OFL license texts + README (sources, versions, pyftsubset commands)
design/         icon sources (SVG), render-icons.mjs → public/icons/, quantize-icons.py (palette PNGs); courts/ = court figure sources
                (figures.ts, sprite.ts), written into index.html at build time (vite.config.ts)
src/sw.ts       injectManifest service worker (precache everything, prompt-to-update; one-time legacy takeover)
public/klondike/  redirect stub for the legacy deep link (precached)
deploy/next/    the retired /next/ beta (page + self-removing sw.js), copied into the artifact by scripts/assemble-site.mjs
scripts/klondike-deals/  node only: solver.ts, replay.ts (the proof with the real rules), prove.ts (both together), playout.ts
                (blind player), generate.ts, daily-levels.ts (daily deals in Mittel and Schwer), run.mjs (bundles and runs a script)
scripts/assemble-site.mjs  puts the Pages artifact together (deploy.yml, CI, tests/e2e/upgrade.spec.ts); --legacy = rollback
tests/unit/     Vitest; fixtures in tests/fixtures (captured from the legacy app, first and last live version)
```

## Conventions

- **Games only implement the forward direction.** `apply()` mutates the state only through
  `moveCards` / `flipCard` / `setCounter` / `addScore`, and returns the effects. Undo, redo,
  replay and animation are generic.
- **Never change `mulberry32`/`shuffleV1`.** The golden tests compare against the legacy deal.
  A new shuffle needs `shuffleV2` and a `dealVersion` bump.
- **Storage keys are always namespaced.** Use `Kv` with prefix `solitaire/`, or
  `solitaire-beta/` for the `next` channel (the former `/next/` beta, now local only). The github.io origin is shared by all of the
  user's Pages repos. The legacy `klondike.*` keys are read-only.
- **Saves:** `game/<id>` (the running "Tagesaufgabe": `daily/game`) holds seed + options + move log + snapshot. Loading replays the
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
4. Add the layout for portrait and landscape, and extend `tests/unit/layout.test.ts` (or a `<id>-layout.test.ts`
   like `spider-layout.test.ts`, which also checks the card widths with the real `computeLayout`).
5. E2E: `openGame(page, deal, '<id>')` in `tests/e2e/helpers.ts` opens any game by URL; `tests/e2e/freecell.spec.ts`
   (and `tests/e2e/spider.spec.ts` for a game with follow-ups, a face table and a stock that deals rows)
   is the template for another game (layout via `state()`, taps, drags, undo, hints, win, resume, launcher). The
   launcher, the statistics (a game switch on top) and Settings from the start page (one rules section per game)
   pick the new game up from the registry. Keep `launcherRenderMs()` < 50 ms at 4× CPU throttling: tile art cards
   drop their hidden big-card picture group (`.ctr .cn`) and face-down cards their front, the built art is cached per
   (game, labels) and cloned, and tiles below the fold are laid out only when they come near the screen
   (`content-visibility: auto`). Both sections always have the same number of columns (1, 2 or 4, never 3; launcher.css,
   container `launcher`), so all tiles are equally wide; with two columns an odd last tile spans the row.
6. Erfolge and Kurze Einführung:
   - Intro: add `t.intro.games['<id>'] = { goal, bullets }` in `src/app/i18n/de.ts` (goal one sentence, 3–4 short
     bullets, U+2019 apostrophes). That is all: the first-start sheet and Menü → "So geht’s" pick it up. A variant
     with a rule of its own gets a line in `variants: { '<variantKey>': '…' }` (Yukon `russian`; `classic` names the harder one), shown only while it is played;
     `tests/unit/intro-model.test.ts` checks that exactly the registered games have a text.
   - Achievements: add 2–3 defs with `game: '<id>'` to `ACHIEVEMENTS` in `src/achievements/catalogue.ts` (a win, plus
     one or two goals that need no grinding) and their `{ title, desc }` in `t.achievements.items`. Prefer a `stats`
     rule (it is checked at every game end AND granted retroactively from the stats); use an `event` rule only for
     what one finished game shows (`GameEndEvent`: `counters`, `maxChain`, `assisted`, `restarted`) and exclude
     `restarted` deals where known cards make it easy. Badges: `glyph: 'game'` uses the game's own glyph — add one
     to `GAME_GLYPHS` in `src/app/achievements/badge.ts` (24 × 24, strokes only); `mark` puts a small pill on it.
     A def whose game is not registered stays hidden and is not counted, and the general "Rundreise" grows by one
     game by itself. Ids are stored: never rename or reuse one. Raise `CATALOGUE_VERSION` with new `stats` defs so that
     existing players get what their stats already prove at the next start (silently, no second card); without it
     those defs unlock only at the next game end. The defs of a NEW game need no raise (nobody has stats for it).
     An unlock is never taken back: "Rundreise" stays with everyone who had won all the games there were. Update the counts in
     `tests/unit/achievements-catalogue.test.ts` and `tests/e2e/achievements.spec.ts`.

Optional hooks (all generic, a game without them behaves like Klondike):

| Hook | What the shell does with it |
|---|---|
| `dealRange: { min, max }` | Numbered deals: the HUD tag shows "Nr. 11.982" (plus " · <variant>" for a non-default variant), Menu → "Spiel wählen …" opens a number dialog (`data-dialog="choose-deal"`), and a `?deal=` outside the range gives the toast "Diese Spielnummer gibt es nicht …" and a random deal |
| `randomSeed(o, random)` | Seed for "Neues Spiel" and "Zufällige Nummer" (e.g. FreeCell skips its unsolvable deals); default: engine `randomSeed()` |
| `dealPool(o)` | The deals `{ has(seed), pick(random), after?(seed) }` that random games come from, never one of the last 200 (`recent/<game>`): those of the chosen level (`o.level`, see "Levels"), else with "Nur lösbare Spiele" (Klondike option `solvable`) the solvable ones. Null = any deal. Both options are no rules: they are not part of `variantKey` (same statistics) and are left out of the options when not chosen, so saves and settings of everybody else stay as they were. An unstarted game whose options change keeps its number only if that is listed for the new ones, or if the player asked for this very deal: "Partie neu starten", or a number chosen by hand (`redealSeed`). A list is wanted but there is none: a toast says so (`missingList`, `t.toast.noLevel` / `noSolvable`) |
| `dealLevel(seed, o)` | The level this deal is listed under for these rules, whichever level is chosen, or null (most deals are in no list). With a level chosen the HUD tag and the menu's deal line add it ("Nr. 617 · Schwer"), so a number typed by hand never claims a level it does not have; with "Nur lösbare Spiele" alone they add "lösbar" (`dealNote`) |
| `solve(s, o, budget)` | Pure, synchronous solver → `{ status: 'solved', moves } \| 'unsolvable' \| 'unknown'`. Hints then come from it: `src/solver/` runs it in a module worker (200k nodes / 3 s for a hint, a 50k / 1 s pre-solve 500 ms after the board settles, cached per board), the hint button shows a busy state after 150 ms, a solution is adopted as the hint plan (`GameSession.adoptPlan`, followed by `planHint()` after the player's own autoplay), "nicht lösbar" is only said when proved and asked for; `unknown` falls back to `hintScore`/`isStuck`. Without `Worker` it runs on the main thread with ≤ 20k nodes / 250 ms. `moves` must replay with `applyMove` and autoplay off (list automatic moves explicitly; follow-ups are re-derived, never listed). Games with hidden cards (Spider) return a plan to the next progress point (a revealed card, a finished run; with 2 and 4 suits also a deal) and never `unsolvable`; Spider caps its search at 40k nodes |
| `whyNot(s, from, index, to \| null, o)` | A refused tap (`to` = null) or drop gets a reason toast and the run shakes. `MoveRefusal` codes (texts in `app/game/refusal.ts`): `{ code: 'capacity', max, toEmpty }` → "Nur 3 Karten auf einmal – …" (FreeCell); `{ code: 'mixedRun' }` → "Nur Karten einer Farbe lassen sich zusammen verschieben."; `{ code: 'dealBlocked' }` → "Erst alle leeren Spalten füllen – …". A tap on the stock that `tapAction` refuses asks `whyNot(s, stock, top, null)`: `dealBlocked` toasts and shakes the face-down stock top (`BoardView.shake(c, { faceDown: true })`). `{ code: 'kingOnly' }` → "Auf eine leere Spalte passt nur ein König." and `{ code: 'sameSuit' }` → "Bei Russisch passt nur dieselbe Farbe, …" and `{ code: 'notFree' }` (the next card of a foundation with others on it) → "Auf die Ablage geht nur die unterste Karte einer Spalte." (Yukon) |
| `followUp(s, o)` | A forced move the game makes by itself after every applied move (Spider: a finished K→A run goes to a foundation), independent of the autoplay setting. `drainFollowUps` (engine/autoplay.ts) applies it until null (≤ `MAX_FOLLOW_UPS` = 16) after the player move, each autoplay and auto-complete move, each simulated plan move and each replayed move, as uncounted steps (`applyMove(…, { count: false })`) marked `Step.follow`. One undo takes back the move with its follow-ups. Saves leave follow steps out (format v1 unchanged) and replay re-derives them; plans and `solve()` never list them. GameScreen animates a follow step after the previous flights landed plus `MOTION.collectPause`, as a collect (`RenderOptions.collect`: bottom card first, `collectStagger` 28 ms, `collectTravel` 320 ms, landing effects and one `suitComplete` only on the pile's top card) |
| `faces(o)` | Face table (`FaceTable`, `suitFaces(nCards, suits)`, `faceOf`): the face each card id shows, e.g. all ♠ in 1-suit Spider. Ids stay unique (state, undo, saves, animation); the rules, BoardView (`setFaces`, called on every session change: new game, resume, rules change, `debugLoadState`), card titles, the win particles and the launcher preview (`GameShelf.faces`) use the face. Must return the same array for equal options |
| `Move { t: 'dealRow' }` | A dealt row (Spider) flies column by column (`MOTION.dealRowStagger` 40 ms, `dealTravel`, turning over on arrival) with one riffle (`feedback('deal', { count })`, no vibration); a `dealRow` hint outlines the stock top and says "Teile neue Karten aus – tippe auf den Stapel." |
| (`dealRange`, HUD) | A deal number in the HUD tag is never the first thing cut: when it does not fit (320 px, large text, a counter that gains a digit), the HUD climbs its fit ladder (`app/game/hud-fit.ts`, unit-tested): closer gaps (`.hud.tight`); where it shows points (quick games, Spider with "Punkte") no move counter (`.hud.lean`); no word "Zeit" (`.hud.clock`, "4:05" reads as a time); then no words at all (`.hud.bare`). Hidden parts stay for screen readers; only then the tag gets "…" (`GameScreen.fitHud`, re-run when the tag, the size or a counter's length changes). Klondike, without a deal number, climbs the same ladder for its variant tag ("3 Karten · 3 Durchgänge" with "Kasse" points). The tag's parts are spans (`tagParts` in deal-numbers.ts): the landscape rail stacks them one per line without the dot, a number keeps its word (no-break space) and "Durch-gänge" may break with a soft hyphen. Scores are always written with `fmtSigned` ("−52", a real minus) |
| `isStuck(s, o, thorough?)` | Runs synchronously after every move: keep it under ~5 ms (bounded search, answer false when the budget runs out). `thorough` = the player asked for a hint and none was found: a few hundred ms are fine, and a proof opens the stuck sheet instead of "Kein Tipp gefunden" (Spider: 20k states / 300 ms) |
| `wayBack: { quick?, events, search }` ("Zurück, bis es weitergeht") | For games with hidden cards, where nothing can be proved lost (Klondike, Yukon): the stuck sheet leads with this button (`#stuck-back`). `events(before, after)` names the game's progress (Klondike: a face-down card turned over, a stock card played; Yukon: a face-down card turned over); `search(o, seen)` looks blindly (face-down cards opaque, stock cards only when seen in this game) for the shortest way to an event outside `tried`. `engine/way-back.ts` walks the undo history newest first to the first board with a way that no dead end so far contains; the screen runs it in 12 ms slices (`GameScreen.backMaxMs` = 4 s in all, busy button), undoes to it as ordinary undo entries (`GameSession.goBack` → `undoMany`), says "n Züge zurückgenommen. „Tipp“ zeigt dir den anderen Weg." (n as the "Züge" counter shows it) and shows the first move of the other way as the hint; later hints keep leading there, also after a move of the player's own (`GameSession.goalHint()`; a game with `solve` asks for it before it solves). Nothing found → the sheet says "… kein neuer Weg mehr zu finden" and leads with "Zug zurücknehmen". With `quick` (Yukon: the walk mostly takes a few ms) this search starts before the sheet opens and holds it back at most `GameScreen.backLookMs` = 150 ms: no way → the sheet has no such button and says so at once, time up → "Vielleicht war in einer früheren Stellung …" and the button goes on with the same search; what loses the game's progress is always in the last row, and taps rest for 400 ms after the search (double taps). Dead ends and offered ways are remembered (at most `MAX_DEAD_ENDS` = 150) and saved with the game (`deadEnds`, `goal`, `seen`, format v1, additive, only once the game met a dead end), so the same way is not offered twice. Never promises that the game can be won |
| `solve` → `unsolvable` ("Zurück bis lösbar") | Generic, for any game whose `solve` can prove a board lost (today FreeCell): when a hint proves the current board unsolvable, the deal itself is not (`knownUnsolvable`, a cached proof of the dealt board, move 0) and there is something to undo, the hint toast "… nimm ein paar Züge zurück" gets the button "Zurück bis lösbar" (`#hint-back`, `ToastAction.keep`: the toast stays while it works, the button shows "Suche …" with `aria-busy`). It solves the boards of the undo history newest first in the worker (`BACK_BUDGET` = the 50k / 1 s pre-solve budget each, results cached per board, `GameScreen.backMaxMs` = 4 s in all) and undoes to the newest solvable one as ordinary undo entries (`GameSession.undoMany`: "Vor" replays them one by one), says "n Züge zurückgenommen – von hier aus ist die Partie lösbar." and shows that board's hint. Nothing within the cap → "Auf die Schnelle keine lösbare Stellung gefunden – …", nothing undone; the start board proved lost → "Diese Verteilung ist nicht lösbar …". A board change, a new hint, a sheet (it closes the toast) or leaving the game ends the search (`stopSolver`); nothing is taken back late (`tests/e2e/freecell.spec.ts`) |
| `knownUnsolvable(seed, o)` | Deals lost from the start (FreeCell #11982 with 4 cells): a later "unsolvable" proof then says "Diese Verteilung ist nicht lösbar" instead of "nimm ein paar Züge zurück" (also when a cached solve proved the dealt board), and the win sheet's "Nächstes Spiel (Nr. …)" skips them |
| `tapAction` | If a game has it, it decides alone: `null` means "refuse" (shake + `whyNot` toast), never "any legal move". Without it the shell plays the best-scoring legal move. Either way, a tap on the run of the hint move just shown (until the board changes) plays that hint |
| `autoMove(s, o, 'always')` | May be stricter than asked: FreeCell plays only safe cards for "Immer" (nothing comes back from its foundations, and the solver's plans autoplay only safe cards; hints broke otherwise). Auto-complete uses `autoCompleteStep` |
| `ownTap: true` | Quick games (TriPeaks, Golf, Pyramide): the game's `tapAction` decides in BOTH "Antippen" settings (select-then-target does not apply). Flow (`app/game/tap-flow.ts` `ownTapDecision`, unit-tested): a selection → the same card deselects, a `canDrop` target plays the pair, anything else clears it and counts as a fresh tap; empty piles and foundations do nothing; a face-up card that `canPickUp` refuses shakes with its `whyNot` toast ('covered'); a tap on the shown hint's card OR on the top card of its target pile plays the hint; then `tapAction` |
| `tapAction` → `'select'` | (`TapResult = Move \| null \| 'select'`) mark this card `.selected` and every pile `canDrop` accepts `.target` (Pyramide with two or more partners); the next tap on a target plays `{ t: 'move', from: sel, to }`. `GameSession.tapResult` passes it on; `GameSession.tapAction` (old callers) reads it as null |
| `whyNot` codes `covered`, `kingStop`, `noPair`, `stockEmpty` | Toasts "Diese Karte ist noch bedeckt – …", "Auf einen König passt hier nichts – …", "Keine freie Karte ergibt mit dieser zusammen 13.", "Der Stapel ist leer.". A refused stock tap with any code other than `dealBlocked` toasts without a shake |
| `SessionFlags.assisted` | True once the player took help in this deal: a hint shown (`GameScreen.showHint`) or a move undone (`GameSession.undo`). Saved in `flags` (format v1, additive); an old save without it reads as assisted if it was already counted/started (no "Ohne Netz" for an old half-played game). Read by the achievements (`no-help`) |
| `isOver(s, o)` | Exact end test after every play / redo (cheap). True → the game is FINISHED: no moves, undo, redo or hints, not `inProgress`, never saved again and its save cleared (the launcher never offers it), the result recorded (`recordFinished`, streak 0), a round gets its hole; after the flights + `MOTION.overDelay` (800 ms, so the card that ended it is seen) the sheet "Keine Züge mehr" (`data-dialog="over"`: deal line, result, "n von N Karten abgeräumt" for points games, "Neuer Rekord!" / "Wiederholung …", scorecard; buttons "Neues Spiel" (round: "Nächstes Loch (n von 9)" / "Neue Runde"), "Partie neu starten" (in a round it retries the hole: `removeLastHole` takes its result off the card first; left out once the round is complete; the menu's "Partie neu starten" after the end, e.g. after "Ansehen", does the same), "Alle Spiele", "Ansehen"). Reset by a new deal and `debugLoadState`. Games without it keep the heuristic `isStuck` sheet. Never "verloren" |
| `result: 'points' \| 'left'` | What the score means (TriPeaks/Pyramide points, higher is better; Golf cards left, lower is better). Won and finished games record it (`results`, `resultSum`, `bestResult`); the HUD says "Rest" instead of "Punkte" for 'left'; the win sheet puts the result right under the deal line as its hero (`p.result`, "Alles abgeräumt – Ergebnis −3") and never says "Neue Bestzeit!" / fewest moves; "Neuer Rekord!" only when the result beats the best of every variant (`beatsBest` against `totals`, so never on the first result, never for a restarted deal); Golf stores no points `bestScore`; Statistik shows "Bestes Ergebnis", "Ø Ergebnis"; the tile shows exactly one extra: "Rekord 1.240 Punkte" / "Bestes Ergebnis −2", else "Beste Runde", else a streak, never a best time. The HUD's fit ladder hides the move counter (`.hud.lean`) before the words "Zeit" / "Punkte" ("Rest") Mirror it in `GameShelf.result` |
| `chain(s, o)` | Chain length after a move: passed as `RenderOptions.chain` (pitch of the 'chain' sound, `chainHz(n)` = the n-th foundation note) and shown as the pill "Kette n" (from 2) at `LayoutSpec.chainAt` (`.chain-pill`, pops over `MOTION.chainPop`, fades when the chain resets). Points games also get a "+n" score pop where the card landed (`.score-pop`, normal motion only) |
| `holes(o)` | Holes of a round (Golf "Runde über 9 Löcher": 9). A finished hole (win or over) goes into the round record `round/<game>` (`stats/round.ts`, not the save); a complete round counts (`recordRound`: "Runden", "Beste Runde"); the HUD tag reads "Loch 3/9" (no deal number; " · <variant>" for a non-default one); a hole that was a restarted deal marks the round `retried` (it counts, but never as "Beste Runde"); the sheets show the scorecard (`table.scorecard`). An abandoned hole adds nothing (the same hole is dealt again). In a round the win sheet offers no "Nächstes Spiel (Nr. …)": its primary button deals the next hole |

Layout and launcher extras:

- Quick-game layout fields (`engine/pile.ts`): `PileSpec.noSlot` (a position that holds one card: no outline, never hit
  when empty), `PileSpec.land: 'chain'` (a card landing there from a non-stock pile sounds 'chain' with
  `RenderOptions.chain`, once per render, and pulses: no ripple, never the King sweep), `LayoutSpec.overlapping`
  (`hitTest` takes the topmost card, highest z, under the point), `LayoutSpec.slack` (fixed shapes on tall boards:
  free = H − rows·ch; the `bottom` piles sink by min(free, maxGap·ch), then all piles move by (free − gap)·share;
  `slackOffsets`) and `LayoutSpec.chainAt` (the pill's centre; `mirrorLayout` mirrors it to cols − col;
  `BoardLayout.chainAt` in px). Boards with more than 19 piles get `zStrideFor(n)` = ⌊3800 / n⌋ instead of 200
  (`BoardLayout.zStride`), so resting cards stay below the flights (FLY_Z 4000); the count badge uses the stride.
  In `overlapping` layouts a top card that another pile's top card lies on gets `.covered` (`coveredCards`): its
  centre art is hidden, so only the index shows between the covering cards (pyramid, peaks); the mini board draws no
  centre pip for it either — but only while less than half of its centre box (`CENTRE_BOX`) shows: a card with one of
  its two covering cards gone keeps its art. Free cards keep their full face, which also tells the player which cards
  play. With no card under the point, an overlapping layout's hit test takes the nearest top card within `HIT_SLOP`
  (0.2 card widths). `PileSpec.spent` (Pyramide's "Abgeräumt": `.card.spent`, a table tint over the face once landed)
  and `PileSpec.caption` (a word under the slot that stays visible over the cards, `.slot-cap`). `PileSpec.passCaption`
  `{ counter, of }`: a caption that follows a counter, "Durchgang n von N" (Pyramide with 1 or 3 passes, review P8; the
  words come from `BoardView.captionText`, set by the game screen from `t.board.passCaption`; `BoardView.syncCaptions`
  updates them on every render: recycle, undo, a new deal, an option change). `PileSpec.captionSide` ('below' default,
  'left' / 'right' = beside the slot, vertically centred) and `captionAlign` ('center' default, 'left' / 'right' =
  flush with that edge of the slot, for a slot at the board's edge); `mirrorLayout` swaps both. Pyramide portrait puts
  the pass caption under the stock (`rows` 5.4 + `PASS_CAP_ROWS` 0.3; portrait phones are width-bound, the cards keep
  their size), landscape beside the stock towards the pyramid (there is only 0.15 ch to the open card below it; rows
  0–1 of the pyramid end at col 4.85, rows 2+ start below the caption). "Abgeräumt" is flush with its slot's outer
  edge (it is wider than the card and was cut at 320 px). `tests/unit/pyramid-layout.test.ts` and
  `tests/e2e/pyramid.spec.ts` check that the caption stays inside the board and over no card or slot.
- "Draw now" (games with `isOver`, `GameScreen.armNudge`): when the visible board has no move but the stock, the
  stock's top card (or its slot) glows (`.nudge`) after the board has rested 1.2 s; normal motion pulses the glow's
  opacity, reduced/off keep it steady; `audit()` ignores that CSS animation. A tap on a TriPeaks/Golf waste card does
  nothing (`ownTapDecision`).
- Chain pill and score pop (`app/game/chain-pill.ts`, `.chain-pill` / `.score-pop` in board.css): "Kette n" at
  `BoardLayout.chainAt` from a chain of 2 (`GameModule.chain`), popping when the link has landed; a chain of 3 or more that a draw ended stays 600 ms with a small emphasis before it
  fades; "+n" rises from the waste where the card landed, or where the card was for a removal onto a foundation
  (Pyramide; points games, normal motion only). Both sit outside the card layer (no `audit()` impact).
- The deal schedules cards that start on a 'waste' pile (TriPeaks/Golf's first waste card, Pyramide's open card) after
  the tableau. A pair (two move effects from two piles onto one, `ownTap` games) flies its second card
  `MOTION.pairStagger` (50 ms) later.
- Launcher sections: `GameEntry.group` ('classic' | 'quick', absent = classic). With quick games the start page shows
  "Klassiker" (heading id `games-h` kept) and "Schnelle Spiele" ("Kurze Runden für zwischendurch.") as two grids
  (`section.games[data-group]`); without them the single "Spiele" section stays as it was. `ShelfCard.bare`: a tile
  art card that never shows its centre art (covered diagonally) drops `.ctr`. `GameShelf.progressUnit: 'cleared'` with
  `tableauCards` → "12 von 28 Karten abgeräumt" on the "Weiterspielen" card (`MiniBoard.tableauCards`).
- Stats (schema v1, additive): `VariantStats.results / resultSum / bestResult / rounds / bestRound` (0 / null in old
  data, `normalizeVariant` repairs them), `recordFinished`, `recordWin(…, { result })` (`WinRecords.newBestResult` only
  then), `recordRound`, `totals(…, lowerIsBetter)`. Klondike, FreeCell and Spider never touch them.
- Settings: with quick games installed, "Antippen" gets a note and the autoplay note one more sentence.
- Slots get `data-kind` (pile kind) and `data-hint` (`emptyHint`). `emptyHint: 'cell'` draws a recessed free-cell
  well with a tray glyph; `'suit'` with `PileSpec.suit` draws the faint suit symbol of a fixed-suit foundation
  (board.css). Slots of piles that a new option removes are taken off the board.
- Drops are forgiving on foundations (`resolveDrop` in layout-engine.ts): a card released over a foundation that does
  not take it goes to the one foundation that does, if exactly one does.
- Deals without a stock fly in face down from the bottom centre of the board (`RenderOptions.dealOrigin`); the stagger
  shrinks for big deals (`dealStaggerFor(n)` = min(24, 900 / n) ms) and the riffle gets one tick per 2 cards
  (`feedback('deal', { count })`).
- `GameShelf.artSlots`: empty slots (`'cell'` or `'foundation'` with a suit) drawn under the tile-art cards. The
  "Weiterspielen" preview draws slots with the class `ms ms-<kind>` (cells darker); an empty fixed-suit foundation
  (`emptyHint: 'suit'` + `PileSpec.suit`, FreeCell) also gets its faint suit symbol (`MiniSlot.suit`, `<use class="mg">`,
  colour from `.mini .mg` = the board's `--table-line` at 50 %). `GameShelf.numbered` (games with
  `dealRange`): the "Weiterspielen" card names the deal like the HUD ("Nr. 617", plus the variant if not the default).
- `LayoutSpec.fill` (`minUpStep`, `indexPad`, `minScale`): a layout with little height (FreeCell landscape) lets long
  'fill' columns pack tighter before the cards shrink, and puts a floor under the shrink. `LayoutSpec.keepOrder`: pile
  groups whose left-to-right order survives left-hand mirroring (fixed-suit foundations).
- `PileSpec.fanGroup: n` (fixed-extent fans): n consecutive cards share one fan position, one step per group
  (`min(fanStep.faceUp, (extent − 1) / (groups − 1))`); Spider's stock shows one back per remaining deal.
  `PileSpec.countBadge` adds the number of groups left on the top card (`.count-badge`, `BoardView.syncBadges`; its
  z-index sits above its own pile, below later piles, flights and drags).
- `GameShelf.previewCrop`: the "Weiterspielen" picture is cut to the saved board's cards (`cropMiniBoard`, at least the
  tableau top + 2.5 card heights), for games whose long columns start short (Spider). The built picture is cached per
  save and settings (`heroPicture` in launcher.ts) and cloned on later launcher renders.
- `LayoutSpec.bigIndex: { below }`: when the GRID card width (before 'fill' shrinking, so it never flickers) is below
  `below` px, `BoardLayout.bigIndex` is set, BoardView adds `.board.bigix` (rank 0.50 cw, pip 0.30 cw; Großdruck rank
  0.56 cw) and the face-up step keeps room for it (`LayoutTuning.bigIndexCap` 0.35 / Großdruck 0.374). For boards
  with many narrow columns (Spider: 29–38 px cards on phones).
- `GameShelf.faces(raw)` (= the module's `faces`) colours the "Weiterspielen" preview; `GameShelf.progressUnit: 'run'`
  counts finished 13-card runs there ("3 von 8 Folgen fertig") instead of foundation cards.
- BoardView builds a card's front markup only when the card first shows its face (`ensureFront`; `audit()` reports a
  face-up card without a front). A 104-card Spider board opens with 10 fronts instead of 104 (game-screen open at 4×
  CPU throttling: longest task ≈ 110–160 ms instead of 220–310 ms; Klondike ≈ 130–190 ms instead of 250–340 ms).
  `createCardElement(c, labels, face, withFront = true)` still builds the front for the launcher and the settings preview.
- Win celebration (`celebrate(board, { suits })`): only the first deck (ids < 52) forms the rosette; of the other cards
  only the one showing on each spot fades out in place, the ones under it are hidden at once (`.win-gone`; never
  `.win`, which would bring back the buried cards' shadows); the particles use only the suits in play (GameScreen
  passes the suits of the face table). While the rosette turns the board carries `.celebrating`: count badges,
  slot outlines, slot captions and the chain pill fade out (opacity, then `visibility: hidden`); every end of the celebration (new
  deal, resize, leaving the game) removes the class. Undo is closed after a win anyway.
- A finished run whose collect is still waiting in the step chain (`MOTION.collectPause`) is not lost when a press
  ends the chain early: it flies with its `suitComplete` (`GameScreen.pendingCollect`); an undo drops it silently.
- Saved games: `won` is recomputed from the board on load (a stored flag never freezes an unfinished board).
- Holding Space deals one Spider row, not all (key repeats are ignored when the stock tap would deal a row).
- Spider hints play like a sensible player (spider.md §20 "Feinschliff"): before a deal they tidy first (`tidy`: a run
  joined onto its same-suit parent, maybe after a swap through an empty column; the deal hint only when nothing is left
  to tidy); with 2/4 suits a plan that keeps the empty columns comes first and same-suit links weigh more; no hint
  ever just takes back the last one. Measured with a hint follower: 2 suits 49 → 99 wins of 400, 1 suit unchanged.
- `InputHost.dragRefused(pile, index)`: a press on cards that cannot move (Spider: a mixed-suit run; FreeCell: cards
  that are not one run, `whyNot` code `notRun`) that is no longer a possible slipped tap (past max(12 px, 0.3·cw), or
  held 250 ms) shakes and says why at once (`whyNot` toast, one "nope"); the release then does nothing. Until then, and
  always while a card is selected ("Antippen: auswählen": the press is the tap on a target), the release is a tap.
  Games with `ownTap` keep their tap flow.
- Long columns (Yukon): `LayoutSpec.fill.minPx` is a floor in px beside the relative `minScale` (the larger wins, never above
  the grid width). `fill.sizes` (fractions of the grid width, Yukon landscape) allows only these card widths above the floor,
  and the cards grow again only with `GROW_ROOM` (15 %) to spare: the layout then depends on the width on the screen
  (`LayoutTuning.keepCw`, set by `BoardView.computeLayout`; a deal starts afresh). When the card width changes, every card
  glides from its old size (`BoardView.zoomed`); only cards that change piles are lifted (`Flight.lifted`). The lifted shadow
  of each card in a group of more than five is weaker (`--lift`), so twenty of them do not add up to a dark halo.
  While dragging, only the first `MOTION.stackTrailCap` (4) cards above the grabbed one trail ever more;
  the others follow like the last of them (`stackTrailK`), so a group of 20 stays together. The "Weiterspielen" preview
  leaves out the index of a card that shows less than `BARE_STEP` (0.26 card widths; `MiniCard.bare`).
- Hints: what glows is what plays. A tap on the lit card of the shown hint plays it, also when it lies on a foundation
  (Klondike: a card back onto a column; otherwise a tap never takes a card from a foundation). So does a near miss: a tap on
  the card right above or below it in the fan, if that one has no move of its own. A discard pile
  (`PileSpec.spent`, Pyramide "Abgeräumt") is never lit as the hint's partner: a King goes there alone.
- No hint, no proof of "stuck", and nothing left in the stock (or waste): the hint answers "Kein Weg mehr gefunden – der
  Stapel ist leer." with a button "Zug zurücknehmen" (`hintToast(message, action)`), not "Kein Tipp gefunden". A game
  with a way back and no stock at all (Yukon) keeps "Kein Tipp gefunden – …" (the search only gave up) and gets the same button. Hint
  answers with a button have no time-out (no decision against the clock): the next board change, hint, sheet or
  leaving the game closes them. The "newer data" warning (nothing is saved) is a `noticeToast`: a sheet does not close
  it (it moves into the sheet) and short messages do not replace it; it goes after 8 s.
- Free cells sit on a tray plate (`.slot[data-hint=cell]::before`, theme token `--cell-tray`, per scheme): check full
  cells next to full foundations in BOTH schemes; the dark table swallows dark rims.
- `InputHost.excess(pile, index)`: cards of a lifted run beyond the game's limit get the class `excess` while dragging
  (GameScreen derives it from a `whyNot` capacity refusal).
- Dialogs close on a backdrop tap only if the press also started on the backdrop: a dialog opened by a board tap
  (win sheet without the rosette, stuck dialog) would otherwise be closed by that tap's own follow-up click.
- Saved games: `resumeChoice()` (`app/game/deal-numbers.ts`) re-deals an unstarted save whose rules changed meanwhile
  (Settings on the start page) and starts anew when the saved seed is outside `dealRange`.

## Solvable deals and the daily list

"Lösbar" = a solution exists for a player who knows every card and plays perfectly; the note under the switch says so,
and that one can still lose. Everything is computed beforehand (`scripts/klondike-deals/`, node only) and shipped as
text, so it works offline. No solution is shipped, and the hints know nothing of any of this.

- **What counts:** a deal is listed for a variant only if a concrete solution was played move by move through the real
  module (`deal`, `isLegal`, `apply`, `isWon`) under exactly those rules (`replay.ts`). A solution for stricter rules is
  replayed under the looser ones too, never assumed to fit. "Unknown" (budget used up) counts as not solvable.
- **`deals/solvable-list.ts`:** one bit per deal number, one list per variant:

  | Variant | Deals examined | Listed (solved and replayed) | Proved unsolvable | Unknown |
  | --- | --- | --- | --- | --- |
  | 1 card, unlimited | 18,000 | 16,045 (89.1 %) | 527 (2.9 %) | 1,428 (7.9 %) |
  | 1 card, 3 passes | 18,000 | 14,420 (80.1 %) | 204 (1.1 %) | 3,376 (18.8 %) |
  | 1 card, 1 pass | 18,000 | 3,275 (18.2 %) | 7,061 (39.2 %) | 7,664 (42.6 %) |
  | 3 cards, unlimited | 18,000 | 14,333 (79.6 %) | 1,766 (9.8 %) | 1,901 (10.6 %) |
  | 3 cards, 3 passes | 18,000 | 10,305 (57.3 %) | 4,925 (27.4 %) | 2,770 (15.4 %) |
  | 3 cards, 1 pass | 60,000 | 1,579 (2.6 %) | 57,930 (96.6 %) | 491 (0.8 %) |

- **`deals/daily-list.ts`** (Leicht) **and `deals/daily-levels-list.ts`** (Mittel, Schwer): `dailyDeal('2026-12-24')` → deal
  number, `dailyDeal('2026-12-24', 'hard')` → another one (`DealLevel`, absent = `'easy'`, the only list until Mittel and
  Schwer came). Pure, no "today", no time zone: pass the player's
  local day (`localDay(new Date())`). 7,305 days, 1 January 2026 to 31 December 2045, then they start again from the first
  deal; null before the first day. Every deal can be won with 1 card and with 3 cards (unlimited passes), both replayed; no
  deal is in two of the three lists, in a level or in the solvable lists.
  Leicht is not too hard: a simple **blind** player (`playout.ts`: sees only open cards, plays the obvious move, never undoes) wins
  at least 20 % of 100 games with 1 card and 10 % with 3. 7,324 of the 34,248 deals from 100,001 on passed, 19 of those
  were not solved. (That player gave up when he overlooked his only move with an empty stock; `playout.ts` has been cured of
  that since, and all numbers below are with the cured one.)
  **Mittel and Schwer** (`scripts/klondike-deals/daily-levels.ts`) are measured like the levels of that name, with 1 card
  **and** with 3. Mittel has the cuts of the level. Schwer is 70 to 90 % of the ranking instead of the hardest fifth: hard
  both ways at once is harder than the level, after 90 % hardly a card goes home, and everybody has the same one deal a day.
  Of the 202,590 deals from 300,001 on 7,388 were Mittel (83 of them not solved); of the 175,232 from
  300,001 on 11,226 were Schwer (1,128 unsolvable, 2,793 unknown). Games won / cards left on 731 days spread over
  the 20 years, 100 games per deal by the blind player and one by always taking the app's hint:

  | Draw | Measure | Leicht | Mittel | Schwer |
  | --- | --- | --- | --- | --- |
  | 1 card | Blind | 89.2 % / 4.0 | 48.8 % / 18.3 | 4.1 % / 40.3 |
  | | Hints | 95.1 % / 1.9 | 68.7 % / 11.3 | 11.9 % / 37.2 |
  | 3 cards | Blind | 43.7 % / 22.7 | 12.2 % / 35.8 | 0.4 % / 46.8 |
  | | Hints | 59.8 % / 16.1 | 18.2 % / 33.2 | 0.8 % / 46.8 |

  **A day's deal must never change**: never generate these lists anew (`tests/unit/klondike-daily.test.ts` pins all of them);
  they may only get longer, and only before they have run out.
- **Chunks:** `games/klondike/index.ts` sits in the start bundle (the legacy migration needs it), so the lists hang on
  `games/klondike/play.ts`, a chunk that `app/game/load.ts` loads when Klondike is opened, and the daily list on
  `games/klondike/daily.ts`, loaded when a challenge is opened (`loadDaily`). Import `deals/daily.ts` only from lazy code;
  the day arithmetic without the list is `src/daily/days.ts`. Do not put lists into the registry: the solver worker bundles it a second time.
- **Checks:** `tests/fixtures/klondike-solutions.json` holds 20 solutions per variant and 25 days (15 each in Mittel and Schwer), replayed in
  milliseconds by the unit tests; `npm run deals:verify` solves and replays every listed deal (about 22 minutes on 4
  cores; December 2026: all 59,957 entries of the solvable lists and all 7,305 days with 1 and with 3 cards, in Leicht, Mittel and
  Schwer). `-- --list=daily` checks only the lists with that in their name.

## Levels

"Schwierigkeit", per game: **Zufällig** (default, any deal, as always), **Leicht**, **Mittel**, **Schwer**. A level changes the
cards, never a rule: `options.level` (`src/games/level.ts`, absent = Zufällig) only decides where a new game's number comes
from. It is relative to the chosen rules, it never touches a running game, and the statistics know nothing of it. An older
build ignores the field and plays on (a save it writes has none; in the settings it stays until a rule of that game is changed there).

- **What counts:** every listed deal was won through the app's real module (`deal`, `isLegal`, `apply`, `isWon`) under exactly
  the rules of its variant (`scripts/deals/line.ts`). "Unknown" (budget used up) counts as not winnable. Only numbers are
  shipped; the hints know nothing of any of this.
- **How hard is a deal?** What a simple **blind** player makes of it in 400 games: he sees what the player sees, plays the
  obvious, errs in 12 % of his moves, looks at most one card ahead and takes nothing back. In **FreeCell**, where every card
  is open, he is short-sighted instead: he thinks two moves ahead along the three moves that look best, so he fills the cells
  too early (200 games per deal). In **Spider** and **Yukon** he thinks two to eight moves ahead along the few boards that
  look best, over the cards he can see (more suits, more moves: with less nobody would ever win with 4 suits); what counts
  as "left" there are the face-down cards he never got to see (20 to 60 games per deal). Deals are ranked by the share of
  games won minus the share of cards left; the second part keeps the order where hardly a game is won. **Golf** is ranked by
  the result the game itself shows, the cards left (cleared: stock cards left as minus), because hardly anybody clears it:
  "Leicht" there means few cards left, not a win.
- **The cut:** the easiest fifth of the winnable deals is Leicht, a fifth around the average deal Mittel, the hardest fifth
  Schwer. The deals between them belong to no level, so that a level is felt. Where most winnable deals are next to hopeless
  for a person the average deal is far up in the ranking (Pyramide with one pass, TriPeaks without "Rundlauf"); Leicht and
  Mittel then share the few that are not (`bandsAround` in `frame.ts`). Spider and Yukon have deals enough for the easiest, the
  middle and the hardest **tenth** (`TENTHS` in `beam.ts`; Spider with 1 suit: half a tenth), so the levels lie further apart.
- **Numbers** (December 2026). "Blind" and "Hints" are fresh games that had no say in the choice: 100 per deal by the blind
  player, one per deal by always taking the app's hint; all deals of each level
  (1,000; Pyramide with one pass 985 / 984 / 1,000, Klondike with one pass 506 / 506 / 795 with 1 card and 613 / 613 / 818 with 3,
  FreeCell with 3 cells 951 / 951 / 1,000, with 2 cells 780 / 780 / 1,000, Spider with 2 suits 1,000 / 999 / 999, with 4
  985 each, Yukon Klassisch 952 each; Spider measured on 500 deals per level with 1 suit, on 300 with 2 and 4). Per level:
  games won / cards left on average (Golf: the result).

  | Game, rules | Deals examined (winnable, unknown) | Measure | Leicht | Mittel | Schwer |
  | --- | --- | --- | --- | --- | --- |
  | Klondike, 1 card | 6,000 (89 %) ¹ | Blind | 98.5 % / 0.5 | 49.2 % / 19.1 | 1.4 % / 43.7 |
  | | | Hints | 99.2 % / 0.3 | 67.0 % / 12.3 | 6.3 % / 41.8 |
  | Klondike, 1 card, 3 passes | 6,500 (80 %) ¹ | Blind | 95.1 % / 1.6 | 43.8 % / 21.4 | 1.4 % / 43.9 |
  | | | Hints | 99.1 % / 0.3 | 71.9 % / 10.4 | 5.7 % / 42.1 |
  | Klondike, 1 card, 1 pass | 22,000 (18.1 %, 9,345) | Blind | 54.2 % / 17.8 | 3.8 % / 35.4 | 0.1 % / 47.1 |
  | | | Hints | 78.9 % / 6.9 | 10.7 % / 30.5 | 0.3 % / 46.6 |
  | Klondike, 3 cards | 8,000 (80 %) ¹ | Blind | 57.6 % / 16.3 | 13.0 % / 35.9 | 0.2 % / 48.9 |
  | | | Hints | 79.2 % / 7.6 | 15.5 % / 34.9 | 0.9 % / 48.8 |
  | Klondike, 3 cards, 3 passes | 12,500 (57 %) ¹ | Blind | 31.1 % / 27.4 | 2.8 % / 40.7 | 0.1 % / 49.2 |
  | | | Hints | 63.4 % / 13.1 | 6.9 % / 37.4 | 0.2 % / 49.1 |
  | Klondike, 3 cards, 1 pass | 155,752 (2.6 %, 1,272) | Blind | 15.5 % / 35.1 | 0.4 % / 43.5 | 0.0 % / 49.6 |
  | | | Hints | 32.1 % / 24.9 | 1.5 % / 40.9 | 0.1 % / 49.2 |
  | FreeCell, 4 cells | 5,500 (99.98 %, 1) | Blind | 85.0 % / 6.7 | 40.3 % / 27.9 | 4.5 % / 46.8 |
  | | | Hints | 19.3 % / 37.6 | 9.7 % / 43.3 | 4.3 % / 46.7 |
  | FreeCell, 3 cells | 5,500 (99.2 %, 8) | Blind | 60.2 % / 17.8 | 17.1 % / 38.7 | 0.4 % / 50.0 |
  | | | Hints | 20.3 % / 36.5 | 12.3 % / 41.1 | 5.7 % / 46.5 |
  | FreeCell, 2 cells | 8,000 (78.5 %, 117) | Blind | 32.1 % / 30.5 | 3.6 % / 44.6 | 0.1 % / 50.8 |
  | | | Hints | 25.5 % / 33.6 | 10.9 % / 40.8 | 4.4 % / 47.6 |
  | TriPeaks, Rundlauf | 5,200 (97.3 %, 0) | Blind | 67.6 % / 0.6 | 29.7 % / 1.6 | 1.6 % / 3.3 |
  | | | Hints | 91.0 % / 0.2 | 53.2 % / 0.8 | 6.7 % / 2.5 |
  | TriPeaks, ohne Rundlauf | 9,000 (74.0 %, 0) | Blind | 41.7 % / 1.6 | 10.5 % / 2.8 | 0.4 % / 6.2 |
  | | | Hints | 73.5 % / 0.5 | 26.5 % / 1.7 | 1.3 % / 5.0 |
  | Golf, Rundlauf | 5,500 (93.0 %, 0) | Blind | 22.4 % / 1.9 | 3.1 % / 5.0 | 0.5 % / 8.8 |
  | | | Hints | 59.2 % / −0.9 | 18.0 % / 1.8 | 4.9 % / 4.9 |
  | Golf, nur eine Dame | 11,000 (45.7 %, 0) | Blind | 4.5 % / 4.2 | 0.6 % / 7.6 | 0.1 % / 11.9 |
  | | | Hints | 21.5 % / 1.4 | 5.0 % / 4.1 | 1.7 % / 8.0 |
  | Golf, klassisch | 19,000 (26.7 %, 0) | Blind | 2.0 % / 5.3 | 0.2 % / 8.9 | 0.1 % / 13.2 |
  | | | Hints | 12.8 % / 2.3 | 2.9 % / 5.1 | 1.2 % / 9.2 |
  | Pyramide, 1 pass | 100,000 (9.4 %, 3) | Blind | 71.5 % / 1.7 | 5.5 % / 3.5 | 0.2 % / 12.1 |
  | | | Hints | 80.8 % / 1.3 | 10.6 % / 3.0 | 1.6 % / 11.1 |
  | Pyramide, 3 passes | 8,000 (67.4 %, 51) | Blind | 95.5 % / 0.2 | 45.8 % / 3.4 | 1.0 % / 9.9 |
  | | | Hints | 95.8 % / 0.3 | 55.8 % / 2.9 | 3.9 % / 9.3 |
  | Pyramide, unlimited | 8,000 (67.8 %, 0) | Blind | 99.1 % / 0.1 | 57.2 % / 3.3 | 1.3 % / 9.8 |
  | | | Hints | 98.5 % / 0.1 | 61.3 % / 3.0 | 5.5 % / 9.2 |
  | Spider, 1 suit | 20,000 (100 %, 0) | Blind | 93.1 % / 0.2 | 50.5 % / 4.0 | 3.7 % / 24.4 |
  | | | Hints | 98.6 % / 0.2 | 92.8 % / 1.1 | 53.4 % / 10.7 |
  | Spider, 2 suits | 10,000 (99.95 %, 5) | Blind | 78.7 % / 2.4 | 18.0 % / 12.6 | 0.9 % / 29.2 |
  | | | Hints | 96.7 % / 0.6 | 78.7 % / 3.8 | 26.0 % / 19.8 |
  | Spider, 4 suits | 10,000 (98.5 %, 153) | Blind | 21.6 % / 10.1 | 1.0 % / 20.3 | 0.0 % / 31.4 |
  | | | Hints | 64.3 % / 5.6 | 26.3 % / 13.8 | 4.3 % / 27.3 |
  | Yukon, Klassisch | 11,000 (86.5 %, 1,282) | Blind | 84.4 % / 1.1 | 9.0 % / 7.2 | 0.8 % / 16.6 |
  | | | Hints | 91.2 % / 0.7 | 68.2 % / 2.5 | 38.6 % / 8.4 |
  | Yukon, Russisch | 180,000 (6.7 %, 1,124) | Blind | 99.7 % / 0.0 | 65.1 % / 3.1 | 1.6 % / 16.9 |
  | | | Hints | 97.4 % / 0.3 | 78.1 % / 2.6 | 31.8 % / 11.0 |

  ¹ The deals of Klondike come first of all from the lists of "Nur lösbare Spiele" (unknown: see there); only with one pass
  more numbers were looked at, never those of the "Tagesaufgabe".

  **FreeCell, "Hints":** the app's hints there come from the solver and win practically every deal of every level (150 deals each:
  all with 4 cells, 146 to 150 with 3, 145 to 150 with 2), so they say nothing about a level. The row is a player who takes
  the hint two moves out of three and makes every third move by himself, the one whose board looks best: how much does a
  deal forgive?
- **What new games do with it** (`src/app/game/deal-numbers.ts`, DOM-free): `newSeedFor` picks from the level, never one of
  the last 200 deals; "Nächstes Spiel (Nr. …)" is the next number **of the level** (`nextDeal`; not offered after a deal of
  no level when the list has none above it); each hole of a Golf round
  is a deal of the level, and changing the level does not end the round; "Partie neu starten" is always the same deal. A level
  wins over "Nur lösbare Spiele" (its deals are all winnable). If there is no list (the chunk could not be loaded, or a
  variant has none) the game is random, a toast says so, the tag names no level and no "next" deal is offered.
- **Where it is chosen** (`src/app/shell/level-control.ts`; the choice is stored per game with a tap, `AppContext.setLevel`,
  in the question "Neues Spiel?" only with the answer "Neues Spiel" (`levelQuestion`), and Zufällig removes the field): the menu (above "Neues Spiel"), the question "Neues Spiel?" (in the game and on the start
  page), the sheets "Geschafft!" and "Keine Züge mehr" (below the buttons, so that nobody has to pass it), and first in the
  rules of every game in the settings. A short note explains it: "Die Stufe ändert die Karten, nicht die Regeln. Leicht,
  Mittel und Schwer sind lösbar, Schwer gelingt nur selten." Beside a main button the chosen level has a ring instead of
  the full accent, so that only "Neues Spiel" is filled. The stuck sheet has no such row (its three rows of buttons must fit a phone held sideways).
  "Neues Spiel" never needs scrolling because of the row: its buttons stick to the lower edge (`.panel > .level + .row`).
- **A running game is never touched:** the choice counts from the next one, and the menu says "Gilt ab dem nächsten Spiel."
  (`levelWaits`). A game without a move is dealt anew at once, also back to Zufällig (a deal of the level is no random
  one), except a deal the player asked for himself ("Partie neu starten", or a typed number while no other level is chosen).
- **What the screen says:** `dealNote` names the level the deal is really listed under, only while a level is chosen:
  "Nr. 4.711 · Schwer", "3 Karten · Schwer", "Loch 3/9 · Schwer", in the menu "Spiel Nr. 4.711 · Schwer", on the sheets of
  a finished game "Spiel Nr. 4.711 gelöst · Schwer" (Klondike: "Schwierigkeit: Schwer"). A typed number in no
  list says nothing. On a narrow screen the rules in the middle of the tag give way first (`.hud.short`, `.hud.shorter`),
  number and level stay whole. "Nur lösbare Spiele" shows "An", switched off for tapping, while a level is on; the
  player's own choice there is kept and comes back with Zufällig.
- **Spider:** the numbers of suits are called "1 Farbe", "2 Farben", "4 Farben" (without "(leicht)" and so on): they are rules,
  and a level is relative to them. **Yukon Russisch:** only about 7 of 100 random deals can be won, so even Schwer is won more
  often than Zufällig there (a second, independent simulated player: 12 % against 1.5 %); the note of the rule says so. It
  is about even in Klondike with 3 cards and one pass, and close in Golf with the classic rules and Pyramide with one pass.
- **Files:** `src/games/<id>/deals/levels-list.ts` (generated; `{}` = no lists yet), read by `withLevels` in
  `src/games/<id>/play.ts`, a chunk per game that `app/game/load.ts` loads with the game screen. Never import them from the
  registry or a `shelf.ts`: the start page would pay for them and the solver worker bundles the registry a second time.
  About one character per deal (two in sparse lists).
- **Making the lists** (`scripts/deals/`, node only; the steps are described at the top of `frame.ts`):

  ```
  npm run deals:levels -- golf measure --work=/tmp/levels --workers=4   # resumable; --minutes=55 stops in time
  npm run deals:levels -- golf write --work=/tmp/levels                 # ranks, cuts, writes levels-list.ts
  npm run deals:levels -- golf fixture                                  # sample with winning lines for the unit tests
  npm run deals:levels -- golf verify                                   # solves and replays EVERY shipped deal again
  npm run deals:levels -- golf report --sample=300                      # both measures, fresh
  ```

  `--variant=<variantKey>` and `--level=<level>` do one part. Every deal has its own dice and budgets count boards, not time,
  so the lists do not depend on workers or interruptions. The three quick games take about half an hour on 4 cores,
  Klondike about an hour and FreeCell half an hour on 2, Spider 3½ hours and Yukon one hour on 1. The daily deals in Mittel and
  Schwer took ¾ of an hour on 4.
- **A new game or variant** plugs in with one file, `scripts/deals/games/<id>.ts`, whose default export is a `LevelGame`
  (`frame.ts`): the app's module, its shipped lists, the variants with the number of deals to look at, `solve(seed, o)` → a
  winning line as real moves, `blind(seed, o)` → one game of the blind player per call, `left(state)`. Then run the five steps
  and add a test file that calls `checkLevels` (`tests/unit/level-helpers.ts`) with the golden list lengths. The lists of a
  level may change in a later version (nothing refers to them), unlike the daily list.
- **Tests:** `tests/unit/levels.test.ts` (option, pools, new games, tags, for every game), `tests/unit/levels-quick.test.ts`
  (lists of the quick games, solvers, blind players), `klondike-levels.test.ts`, `freecell-levels.test.ts` and
  `levels-spider-yukon.test.ts` (the same there); `tests/e2e/levels.spec.ts` (the choice in every game, what it leaves alone,
  the tag, a Golf round, typed numbers, small screens and large text, offline).

## Tagesaufgabe

One Klondike deal per calendar day **and level** (Leicht, Mittel, Schwer), the same for everyone, always solvable, offline. One
solved level is the tick of the day. No pressure by design: no streak, no countdown, no reminder, no word about days or levels
that were not played; every day since 1 January 2026 can be played at any time.

- **Code:** `src/daily/` (DOM-free): `days.ts` (days and months as text, whole days counted in UTC), `store.ts`
  (`DailyLog`, `runningDaily`), `model.ts` (state of a day, the most recent open day, the month's count).
  `src/app/daily/`: `today.ts` (the player's day; `onNewDay`), `card.ts` (start page, in the start bundle), `calendar.ts`
  (lazy chunk). `App.playDaily(day, level)` is the one way in, `App.openCalendar(day)` the way to the calendar;
  `new GameScreen(app, game, daily)` plays it. Address `#/daily/2026-12-24` for
  Leicht, `/medium` or `/hard` behind it for the others (the build before the levels opens Leicht there, an older one the start page).
- **The day** is the device's local date, asked anew every time (`today()`). After that a day is text: no time zones, no
  adding of 24 hours. An open start page or calendar moves on at midnight (checked every 20 s and when the app comes
  back, `onNewDay`). A game belongs to the day it was started for, also when it is finished after midnight. With the
  clock set back, a day that is running or solved stays playable; before 1 January 2026 the card is not shown.
- **Rules:** the player's own draw mode (1 or 3 cards) and points, always unlimited passes: the only rule every deal is
  proved solvable for. "Nur lösbare Spiele" has no say. A running challenge keeps its draw mode; a changed setting deals
  a challenge without a move again at once, otherwise it counts from "Partie neu starten" (a normal game restarts by its
  own old rules, but here there is no "Neues Spiel" that would take the new ones). Settings opened from a challenge say so.
- **Levels:** Leicht is the list there always was, so everything stored before the levels counts as Leicht. The start page's one
  tap begins the level played last (`settings.global.dailyLevel`, at first Leicht); the calendar ("Kalender & Stufen") offers all three
  for the chosen day, the menu of a challenge the other two. Results are per level; a day is solved with any of them, and
  the month counts days. In the calendar a day solved in Leicht only has its tick as ever; otherwise initials say which
  ("MS"), and nothing marks a level that was not played.
- **Slots:** the running challenge is `daily/game` (a normal save plus `day`), in Mittel and Schwer `daily/game-medium` and
  `daily/game-hard`; the normal game stays in `game/klondike`; neither ever writes the other. One challenge runs at a time:
  beginning another day or level asks first (`confirm-daily`), then the old one is removed and counts as played and not won, but it never ends the win streak (it is often one left
  overnight; "Partie neu starten" ends it, as in any game). A day already solved keeps its tick. "Neues Spiel" in a challenge
  asks what to play: the running normal Klondike game (or a new one if none is running), another day, or stay.
- **Statistics and achievements:** a challenge is a normal Klondike game of its variant. A day whose cards were on the
  table before (at least one move, `daily/<year>`) is a repetition, exactly like "Partie neu starten": a win counts,
  but no best time, no fewest moves, no "Ohne Netz" and the like. The day itself keeps its best time and its fewest
  moves of all its wins (each on its own, so they may come from two games).
- **Storage:** `daily/<year>` = `{ v: 1, days: { "1224": [bestTimeMs, fewestMoves], "1223": 0 } }`, 0 = begun, never
  solved; at most about 8 KB a year. That is Leicht; `daily/<year>-medium` and `daily/<year>-hard` have the same form (at most
  three times 8 KB). Additive: `CURRENT_SCHEMA` is unchanged and older builds ignore the keys. After a rollback the build
  before the levels reads and writes Leicht as always and never sees the rest; it may begin a day while a Mittel or Schwer
  is still running. Then the one saved last is "the" running challenge, the other one comes back when it is over, and
  beginning a third one asks about both. Broken
  entries go one by one, an unusable value is quarantined, a newer `v` is left alone. Without room or storage the ticks
  count until the app is closed.
- **Start page:** the card costs a few small reads (the year and the running game, per level) and no list; it is after "Weiterspielen" and
  before the games. "Weiterspielen" itself shows whichever game was saved last, a challenge included
  (`pickContinue(…, daily)`); the Klondike tile always means the normal game.
- **Tests:** `tests/unit/daily.test.ts` (days in several time zones, over clock changes and a leap day; log, slot,
  start page) and `tests/e2e/daily.spec.ts`.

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
- Animations go through `BoardView.render()`; flying cards keep z = 4000 + final z until they land (resting z is pile
  order × 200 + index, so it stays below 4000 for up to 19 piles; drags 8000+, hint outlines 8600). A collected run
  waits in its column in the column's order and takes its foundation order (4000 + 3800 + index) when each card leaves.
- Motion (design.md §3): every number lives in `src/render/motion.ts` (`T`, `EASE`, `MOTION`), the CSS tokens
  (`--t-*`, `--ease-*`, `--motion-scale`) in `tokens.css` mirror them (a unit test checks this). Three levels:
  `normal`; `reduced` (system "Animationen entfernen" or Settings "Reduziert": cards jump, flips are a 120 ms
  crossfade, the deal fades in, no tilt/shake/ripple/particles, hint outlines without their glide, sheets fade); `off` (nothing animates).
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
  `__solitaire.launcherRenderMs()`). A lone last tile in a two-column grid spans the row and goes compact and
  horizontal (CSS only, in the `tiles` container query): the art as a 37 % strip on the left (cards at `--cw` 2.1rem),
  title, description, numbers (small ring beside the rate, the games below) and the button beside it: about 206 px tall
  at 360 and 412 px instead of 350. Tiles in multi-column rows and the one-column 320 px grid are unchanged.
  Result games with results but no win yet (`tileLead` in launcher-model.ts) lead with the result ("Rekord **810**
  Punkte"), then "4 Spiele · 0 % gewonnen" (no empty ring); `aria-label` in the same order. The number keeps its unit
  (no-break space) and a narrow tile breaks before the dot. Tile bodies are flex columns filling the tile, so the
  buttons of a row line up at the bottom; tile buttons never wrap (narrow tiles below 11rem: smaller padding and icon).
- Statistik (`stats-view.ts`, `.stats-grid` in app.css): three tiles per row on a six-column track; a last row of two
  (8 or 11 tiles) is two halves, 10 tiles end in two rows of two (`:nth-child(3n + 1):nth-last-child(2 | 4)`), so no
  cell is ever empty whatever the game shows (8 classic, 9 with a points best, 10 result games, 12 with rounds). The game
  switch on top breaks between the launcher's sections (`.seg-break`): Klassiker above, Schnelle Spiele below; on the
  narrowest screens the Klassiker take two rows of two.
- Test hook: open the app with `?test=1` to get `window.__solitaire` (state, load, idle, layout, `fx()` = AudioContexts
  created, context state and the last sound/vibration events with what they did; `achievements()` = the achievement
  store, `lastEnd()` = the last game-end event evaluated). Under `?test=1` achievements are recorded silently (no strip,
  no chime, no summary card) unless `&ach=1`, and no first-start intro opens unless `&intro=1`; the launcher's
  "Erfolge" row is always there (`tests/e2e/achievements.spec.ts`, `intro.spec.ts`).
- Erfolge (`src/achievements/`, `app/achievements/`): `AppContext` loads the store after the migrations and the
  stats (`startAchievements`): defs that the stats already prove (the migrated legacy Klondike bucket and the beta
  import included) are granted silently (time 0, "Aus früheren Spielen"); only when the store is new are they
  `pending`, which gives existing players ONE calm launcher card "Neu: Erfolge" (`data-ask="achievements"`, after the
  sound question). It appears on at most two app starts (`SUMMARY_SHOWS`, counted in the store's `shown`) until it
  is answered, so a first tap on "Weiterspielen" does not lose it; within one start it stays on the start page until
  it is answered or a game is opened (`ctx.takeAchievementsSummary`). A brand-new player never sees it. Every win and
  every "Keine Züge mehr" calls `ctx.recordEnd(event)` after the stats are recorded (`GameEndEvent`: game, variant,
  outcome, assisted, restarted, timeMs, result, counters, maxChain, local day); new unlocks show as a strip above the
  sheet's buttons (≤ 3 badges, "Neuer Erfolg: …" / "n neue Erfolge", "Erfolge ›" opens the view over the sheet with
  the new ones tagged "Neu" and the first scrolled into view; not "Ansehen", the over sheet's look-at-the-board) with
  one soft chime and a light buzz ('achievement', player context only). Abandoned and stuck games are no event; an
  unlocked id never unlocks again. The view (launcher row "Erfolge · n von 25", Statistik → "Erfolge", the strip) is
  a lazy chunk (`app/achievements/view.ts`, precached): count + meter, "Allgemein", then the registered games; locked
  items show their goal and, once there is any, a quiet progress line (never "0 von 100"). Every save first merges
  what another tab saved meanwhile (`mergeAchievements`: union of unlocks, the later win day), so two open tabs never
  lose an unlock; a win day counts only when it is later than the last one (a clock or time zone going back never
  counts a day twice). "Spiel wählen" with the number of the deal just played is a restart (known cards: no record,
  no "Ohne Netz" / "Lange Kette" / "Im ersten Anlauf"). A store with a newer version (`v` > 1) or a read-only Kv is
  never written (`achievementsLocked`, no notices then); a corrupt one is quarantined and rebuilt silently. Badges are original
  inline SVG (`badge.ts`: ring, line glyph, mark pill, theme tokens only), locked ones dashed and faded,
  forced-colors safe.
- Kurze Einführung (`app/intro/`): on a game's first start, after the deal, the sheet "So geht’s: <Spiel>" (goal,
  3–4 bullets, in Yukon a line about the variant, "Los geht’s") opens once; never with stats or a save for that game (those mark it seen silently),
  never on resume, never over another sheet, never after the first move. Menü → "So geht’s" shows it any time.
  Setting "Kurze Einführung beim ersten Start" (Steuerung, `GlobalSettings.intros`, default on). Seen games live in
  `intro` in the Kv (`{ v: 1, seen: [...] }`).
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
- The in-game header starts with a back chevron to the start page. In the landscape side rail it is the rail's first
  row (a full-width 40 px target; the rail's buttons are 40 px at least and grow with the height). A rail too short for
  it and the five buttons (`GameScreen.fitRail`: the bar would scroll, e.g. a window 320–360 px tall with a tag of
  three lines; windows ≤ 320 px tall always) drops the chevron: there it is Menü → Alle Spiele and the Back gesture.
- Messages (`shell/toast.ts`): a short message (`toast()`, `data-toast="msg"`) is closed when a sheet or dialog opens
  (it never sits on a sheet's buttons, e.g. "Partie neu starten" on the over sheet); a hint answer (`hintToast`:
  "Karte vom Stapel ziehen", "Teile neue Karten aus …", "Kein Tipp gefunden", "nicht lösbar" …) also goes with the next
  board change (play, undo, redo, auto-complete), the next hint, a new deal and leaving the game. Action toasts (the
  update prompt) are not closed: they move into the open dialog (`tests/e2e/polish.spec.ts`, `mobile.spec.ts`).
- Fonts: the rank font and Fraunces (start page title, sheet titles) are preloaded in `index.html` with the same URL
  as their `@font-face`, so a cold start downloads each once and the title does not swap (`look.spec.ts`).
