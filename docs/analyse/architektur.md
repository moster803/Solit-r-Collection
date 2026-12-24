# Architecture proposal: Solitär-Sammlung → extensible offline card-game PWA

## 0. What exists today (read from the repo)

- `klondike/index.html` (395 lines) holds everything inline: CSS, an SVG suit sprite, and one JS block. That block contains the mulberry32 RNG, the Fisher-Yates deal, the state object `S`, the rules (`canF`/`canT`), undo as JSON snapshots (max 300, 150 persisted), the DOM renderer (one div per card, CSS `transform` transitions, a z-index `setTimeout` hack), pointer drag/tap, a greedy hint (`findMove`), auto-complete, stats, the menu and a win animation.
- Card encoding is `c = suit*13 + rank-1`, with suits 0♠ 1♥ 2♦ 3♣. Seeds are int32. The deal pops from the end of the shuffled array row by row into 7 columns, and the rest becomes the stock.
- localStorage keys:
  - `klondike.game` = `{S:{seed,draw,stock,waste,f[4],t[7],up[52],moves,time,counted,won}, hist:[JSON-string snapshots]}`
  - `klondike.stats` = `{played,won,best(sec),streak,bestStreak}` (not split by draw 1/3)
  - `klondike.pref` = `{draw}`
- `index.html` reads `klondike.game` to show "Weiterspielen".
- `sw.js` is a hand-made precache list with a manual `VERSION`. It is cache-first with background revalidate and calls `skipWaiting()` right away. Updates therefore show up only on the second launch, there is no prompt, and forgetting a `FILES` entry or a `VERSION` bump breaks offline use.
- Origin `moster803.github.io` is **shared by all of this user's GitHub Pages repos**. localStorage, IndexedDB and Cache Storage must be namespaced (the cache prefix `solitaer-` already is; the `klondike.*` keys are only loosely namespaced).

## 1. Options compared

| Criterion | A: Vanilla ES modules, no build (optionally JSDoc + `tsc --checkJs`) | **B: TypeScript + Vite + vite-plugin-pwa, deployed by GitHub Actions** | C: B + UI framework (Svelte 5 / Preact) |
|---|---|---|---|
| Offline/PWA | Hand-written `sw.js` and precache list; manual `VERSION`; no hashed names, so mixed old/new files are possible | Workbox precache manifest is generated at build time, with a revision for every file (hashed JS/CSS). No manual versioning. `registerType:'prompt'` gives a ready-made update hook. `injectManifest` still allows custom SW code | Same as B |
| Perf on mid-range Android | Best-case raw (no runtime) but many small module requests on first load | Same runtime code as A, bundled and minified and split per game (`import()`). Shell plus one game is about 25–40 KB gz | +3–15 KB gz runtime. Virtual-DOM/reactive diffing must be kept out of the board, which needs imperative transforms for 60 fps drag |
| Maintainability by Claude | Weak typing across many rule modules, so refactors are risky | Strict TS types act as executable documentation for `GameModule`; the compiler catches wrong pile ids and move shapes. One command (`npm run check`) gives clear feedback | Two paradigms (reactive shell + imperative board); more conventions to remember |
| Testability | Vitest/node work on plain JS too, but no shared build config for e2e | Vitest shares the Vite config; Playwright runs against `vite preview`; workers and wasm bundle cleanly | Same as B, plus component tests |
| Workers (solver) | Module workers work, but you resolve paths and share code by hand | `new Worker(new URL('./solver.worker.ts', import.meta.url), {type:'module'})` is bundled and precached automatically | Same as B |
| Deploy | Pages from branch, as today | `actions/deploy-pages` from an artifact; the Pages source must be switched to "GitHub Actions" once | Same as B |
| Dev on the phone | `python -m http.server` | `vite --host` gives LAN HMR on the Samsung phone | Same as B |

**Recommendation: B (strict TypeScript + Vite + vite-plugin-pwa with `injectManifest`, no UI framework).**
- The shell screens (launcher, settings, stats, dialogs) use native `<dialog>`, CSS custom properties and a ~40-line `h()` DOM helper.
- The board is a dedicated imperative renderer.
- Revisit Preact (shell only) if the shell grows past about 15 screens. The board never goes through a framework.
- Zero runtime dependencies in the app. Workbox lives only in the SW.

## 2. Module layout

```
src/
  main.ts                    boot: storage.migrate() → settings → router → registerSW
  app/
    router.ts                hash routes: #/ , #/play/:game?deal=…&opts=… , #/stats, #/settings
    shell/                   launcher.ts, settings-view.ts, stats-view.ts, dialogs.ts, toast.ts
    update-prompt.ts         SW update UX (section 7)
    i18n/de.ts (en.ts later) all UI strings; games reference keys
  engine/
    card.ts                  CardId = deck*52 + suit*13 + rank-1 (suit order ♠♥♦♣ = legacy); helpers suit/rank/color/label
    rng.ts                   mulberry32 (bit-identical to legacy), shuffle v1 (legacy order), dealNumber format/parse
    state.ts                 GameState: piles: Record<PileId, CardId[]>, faceUp: Uint8Array(nCards), counters, meta
    pile.ts                  PileSpec: kind, fan, layout position, empty-slot label
    rules/                   reusable predicates: buildAltColorDesc, buildSameSuitDesc, buildAnySuitDesc,
                             foundationSameSuitAsc, isRun(pred), maxMovable(freeCells, emptyCols) …
    moves.ts                 Move & Effect types; applyMove(): Effect[]; generic revertEffects()
    history.ts               undo/redo stacks of {move, effects}; supports legacy {t:'restore', snapshot} entries
    hints.ts                 ranks legalMoves() using game heuristics; prefers solver's first move if known
    autoplay.ts              "safe" auto-to-foundation, auto-complete runner (yields moves for the animator)
    solver/
      api.ts                 SolveRequest/SolveResult types
      search.ts              generic best-first/IDA* with transposition table, node + time budget
      solver.worker.ts       module worker; loads game module lazily by id
      client.ts              promise API, cancel = worker.terminate(), one worker reused
    scoring.ts               standard / timed / none (per-game hooks)
  games/
    registry.ts              [{id:'klondike', title, thumb, load:()=>import('./klondike')}, …]
    klondike/                index.ts (GameModule), rules.ts, layout.ts, solver.ts (heuristic, canonical key),
                             deals/klondike-d1.bin, klondike-d3.bin, klondike.test.ts
    freecell/ spider/ pyramid/ tripeaks/ …   (same shape)
  persist/
    kv.ts                    namespaced localStorage ("solitaire/…"), JSON, try/catch, quota handling
    schema.ts                CURRENT_SCHEMA, migrations[] runner (idempotent, transactional: write meta last)
    migrations/001-legacy-klondike.ts
    history-db.ts            IndexedDB "solitaire" → store "games" (finished-game log for stats/graphs)
    backup.ts                export/import JSON file (settings, stats, history)
  stats/stats.ts             per game+variant: played, won, streak, bestStreak, bestTime, fewestMoves, avg
  settings/settings.ts       typed defaults: global (theme, card back, large indices, left-hand, anim speed,
                             sound, haptics, tap-to-move, auto-flip, auto-complete, timer) + per-game options
  render/
    layout-engine.ts         pure: (LayoutSpec, viewport, state, settings) → Map<CardId,{x,y,z,faceUp}>
    board-view.ts            pool of card elements, slots, drop-zone rects; diff old/new positions
    card-art.ts              generates original SVG faces/backs per theme → cached data-URLs
    animator.ts              Web Animations API, FLIP, sequenced/staggered queues, cancel, reduced-motion
    themes/*.css             CSS custom properties (felt colours, card styles, dark/OLED)
    effects/win.ts           canvas overlay for the (original) win effect
  input/
    gestures.ts              pointer events → tap / drag / long-press (threshold ~8 px, pointer capture)
    hit-test.ts              overlap scoring against cached drop zones (expanded touch targets)
    select-mode.ts           tap-to-select then tap-target (setting)
    keyboard.ts              arrow/enter navigation, Ctrl+Z, N, H, Space
  feedback/sound.ts          WebAudio-synthesised original sounds (no samples needed), unlocked on 1st gesture
  feedback/haptics.ts        navigator.vibrate(8–15 ms) where supported
  sw.ts                      injectManifest service worker
public/  manifest.webmanifest, icons/, klondike/index.html (redirect stub, section 8)
scripts/ gen-deals.ts (node worker_threads), legacy-fixtures.ts
tests/   e2e/*.spec.ts, fixtures/legacy-*.json
CLAUDE.md                    commands, architecture map, conventions, "how to add a game" checklist
```

Engine rule: everything in `engine/` and `games/*/rules.ts` is DOM-free and runs in node, the worker and tests.

## 3. Adding a game: the contract

The interface must also fit non-"move a run" games (Pyramid pair removal, TriPeaks to-waste, Spider deal-row), so `Move` is a tagged union. Games implement **forward** application only. Undo is generic, because `applyMove` returns `Effect[]`, which the engine knows how to invert.

```ts
type CardId = number;            // deck*52 + suit*13 + (rank-1); suit 0♠ 1♥ 2♦ 3♣
type PileId = string;            // 'stock' | 'waste' | 'f0'… | 't0'… | 'c0' (cells) | 'r0' (reserve)

interface PileSpec {
  id: PileId;
  kind: 'stock' | 'waste' | 'foundation' | 'tableau' | 'cell' | 'reserve';
  fan: 'none' | 'down' | 'right' | 'waste3';
  at: { col: number; row: number };      // layout units (1 = card width / card height)
  emptyHint?: 'A' | 'K' | 'recycle' | 'none';
}
interface LayoutSpec { cols: number; rows: number; piles: PileSpec[] }

interface GameState {
  piles: Record<PileId, CardId[]>;
  faceUp: Uint8Array;                    // by CardId
  counters: Record<string, number>;      // passes, score, dealsLeft …
  moves: number; timeMs: number; started: boolean; won: boolean;
}

type Move =
  | { t: 'move'; from: PileId; index: number; to: PileId }
  | { t: 'draw' } | { t: 'recycle' } | { t: 'dealRow' }
  | { t: 'remove'; cards: CardId[] }      // Pyramid/Golf-style
  | { t: 'custom'; name: string; data?: unknown };

type Effect =
  | { t: 'move'; cards: CardId[]; from: PileId; to: PileId; at?: number }
  | { t: 'flip'; card: CardId; up: boolean }
  | { t: 'counter'; key: string; from: number; to: number }
  | { t: 'restore'; snapshot: GameState };          // legacy undo entries only

interface OptionSpec { key: string; label: string; choices: { value: unknown; label: string }[] }

interface GameModule<O = Record<string, unknown>> {
  id: string;                     // 'klondike'
  rulesVersion: number;           // bump when Move semantics change (save-game codec)
  dealVersion: number;            // bump only if the shuffle/deal changes (invalidates deal lists!)
  meta: { title: string; decks: 1 | 2; category: 'build' | 'pair' | 'freecell' | 'spider';
          difficulty: 1 | 2 | 3; minutes: number };
  options: OptionSpec[]; defaultOptions: O;
  variantKey(o: O): string;       // stats bucket, e.g. 'draw1' / 'draw3'

  layout(o: O, orientation: 'portrait' | 'landscape'): LayoutSpec;
  deal(seed: number, o: O): GameState;

  canPickUp(s: GameState, pile: PileId, index: number): boolean;
  canDrop(s: GameState, from: PileId, index: number, to: PileId): boolean;
  apply(s: GameState, m: Move, o: O): Effect[];        // mutates s; must auto-flip etc. via Effects
  legalMoves(s: GameState, o: O): Iterable<Move>;
  tapAction?(s: GameState, pile: PileId, index: number, o: O): Move | null; // default: best legal target
  safeAutoMove?(s: GameState, o: O): Move | null;      // e.g. rank ≤ min(opposite-colour foundations)+2
  canAutoComplete?(s: GameState): boolean;
  isWon(s: GameState): boolean;
  isStuck?(s: GameState, o: O): boolean;
  score?(s: GameState, e: Effect[], o: O): number;

  solver?: {
    key(s: GameState): string;                         // canonical (e.g. sorted tableau columns)
    heuristic(s: GameState): number;
    expand?(s: GameState, o: O): Iterable<Move>;       // pruned/macro moves (stock "reachable cards")
  };
  dealPool?(o: O): DealPool | null;                    // "Nur lösbare Spiele": the listed deals for these options (§5; first draft: `deals?`)
}
```

Checklist for a new game:
1. Create `games/<id>/` implementing `GameModule`.
2. Add a registry entry plus a launcher thumbnail (SVG generated from `layout()` + a fixed deal).
3. Write rules tests using the shared property-test harness.
4. Optionally add a solver heuristic and run `npm run gen-deals -- <id>`.
5. Add a Playwright smoke test (deal fixed seed → one drag → undo).
6. Add i18n strings.

Nothing else changes: the SW precache picks up the new chunk automatically.

### 3.1 Out of a dead end: "Zurück, bis es weitergeht" (Klondike)

FreeCell can prove a board lost and lead back to a solvable one ("Zurück bis lösbar"). Klondike has hidden cards: a hint
must not know them, so nothing can be proved. The stuck sheet therefore offers something weaker and says so.

- **Definition** (`engine/way-back.ts`, hook `GameModule.wayBack`). A game's progress is a list of events: a face-down
  card turned over, a stock card played. A dead end (`isStuck`) is remembered as the events that led to it. The button
  goes to the **latest earlier board from which an event is reachable that no dead end reached from the same stage
  contains**. So it skips moves that changed nothing, and it never offers the branch just played or one tried before.
- **Blind** (`games/klondike/way-back.ts`): breadth-first search over the visible columns, at most 400 boards per earlier
  board; face-down cards are opaque, a stock card counts only when the player has seen it in this game (moves taken back
  since included: `GameSession.seen`) and when the game goes on after it (at most 1000 boards for that check per earlier
  board, so one step never blocks the screen: without the limit deal 770006 with 3 cards needed 6 s for one step, now no
  step in 640 games took more than 54 ms, and every offer stayed the same). Permuting the unseen cards never changes the
  answer (`way-back.test.ts`).
- **No circle:** an offered way counts as tried from then on, whether the player took it or not. A round trip adds two
  entries, so 150 are kept (more than 70 trips). The dead ends, the way just offered with its moves, and the cards seen
  on moves taken back are saved with the game (at most about 18 KB in all), so the hint still leads there after Android
  closed the app; saves without the fields load as before, and older builds ignore them.
- **After it** the next hints lead to the other branch, even when the player or autoplay leaves the plan on the way there,
  as long as that branch is still open and found within the 400 boards (with 3 cards, one more draw can put the card out
  of reach: then the ordinary hints go on). The moves are ordinary undo steps: "Vor" replays them, move counter and score
  go back, the game counts as "with help". The message names the moves as the "Züge" counter shows them.
- **Nothing found:** nothing is taken back; the sheet says so and offers one undo, a look, restart or a new game.
- **Double tap:** the search takes about 50 ms, so the second tap meets the next sheet or the board. Both ignore taps for
  400 ms, and restart / new game are always in the last row, never where the button was.

Measured with a hint follower (autoplay "Sichere", deals 1–100) that presses the button at every dead end until nothing
is found (at most 60 times). Search times on a desktop core shared with other work; the screen runs it in 12 ms slices.

| Variant | Won without it | Dead ends: way back found the first time | Moves back (median / p90) | Won in the end | Search median / p95 / max |
|---|---|---|---|---|---|
| 1 card, unlimited | 49 | 50 of 51 | 14 / 43 | 73 | 36 / 185 / 329 ms |
| 3 cards, unlimited | 12 | 82 of 87 | 8 / 26 | 48 | 7 / 86 / 240 ms |
| 3 cards, 3 passes | 8 | 86 of 92 | 8 / 24 | 24 | 4 / 59 / 190 ms |

## 4. Rendering: DOM + transforms (not Canvas/WebGL)

- **Structure.** One persistent element per card (52–104), absolutely positioned, `transform: translate3d()` only. Use `contain: strict` and fixed size via CSS variables. Each card has a face child and a back child with `backface-visibility:hidden`, so a flip is a `rotateY` animation.
- **Faces.** Generate each card face once per theme as an SVG data-URL `background-image`. This is one rasterisation per size; today each card carries 3 inline SVG `<use>` subtrees. Re-rasterise only on resize or theme change.
- **Animation.** Use the Web Animations API (`el.animate`, FLIP from old to new layout) instead of CSS transitions.
  - Animations run on the compositor (smooth even during GC) and are awaitable/cancellable.
  - This enables sequences: auto-complete, deal animation, staggered Spider row deal.
  - It replaces the current z-index `setTimeout` hack. The animator raises z while a card is in flight and commits final z in `finished`.
- **Drag.**
  - Move the dragged run into a top "drag layer".
  - Update transforms in a `requestAnimationFrame` loop from the latest pointer position.
  - Cache drop-zone rects at drag start, so there are no layout reads during the drag.
  - `touch-action:none` on the board; `will-change: transform` only while a card is dragged or animating, to avoid holding 104 permanent GPU layers.
- **Why not Canvas/WebGL.** With ≤104 objects the DOM is comfortably 60 fps on mid-range Android. Canvas means re-implementing hit-testing, DPR handling, crisp text, accessibility (ARIA labels, keyboard focus) and theming. WebGL/Pixi adds 100+ KB for no visible gain.
- **Canvas where it helps.** Use one overlay canvas for particle-style win celebrations only. The win effect must be **our own design** (e.g. cards fly into a fan or spiral with suit-symbol particles), not the classic bouncing-card cascade.
- **Layout engine.** Pure function from layout units to pixels.
  - Portrait and landscape variants, left-hand mirroring.
  - Adaptive tableau compression (as today, but per pile spec).
  - Safe-area insets.
  - A "large index" card style for readability on phones.

## 5. Winnable deals

> **Built for Klondike (December 2026).** Details, numbers and commands: `app/README.md`, "Solvable deals and the daily
> list". What differs from the draft below:
> - One **bit per consecutive deal number** (deals 1 … 18,000; 60,000 for 3 cards with one pass) instead of `Uint32` seeds:
>   a fraction of the size, and short numbers in the menu. As text in a lazy chunk instead of `.bin` files: no fetch, no
>   second failure mode, precached like all code.
> - The solver is best-first with a transposition table, four sets of weights and a budget in **boards, not seconds**, so
>   a second run gives the same lists. "Solved" counts only after a replay through the real rules of that exact variant.
> - No Leicht/Mittel/Schwer buckets for the solvable games. "Not too hard" exists only for the daily list, and there it is
>   measured with a player who sees what a person sees (win rate of a simple blind player), not by the solver's effort.
>   (Since then built separately and for all games, see below.)
> - The daily deal is looked up by calendar day in its own list (1 January 2026 to 31 December 2045), each solvable with 1
>   card **and** with 3 cards.
> - CI replays stored solutions (fixture) instead of running the solver; `npm run deals:verify` solves every listed deal
>   again.
> - The secondary part (a solver at runtime for Klondike) is not built: it would know the hidden cards, and hints must not.

> **Levels for every game (December 2026).** Details, numbers and commands: `app/README.md`, "Levels".
> - A level (Leicht / Mittel / Schwer, default Zufällig) changes the cards, never a rule: `options.level`, additive, no part
>   of `variantKey`; an older build ignores it. Lists per game, variant and level, every deal proved by a line replayed
>   through the app's module. This also covers the "Per game" plans below: no solver at runtime for the quick games.
> - Difficulty is measured with a **blind** player (win rate, then cards left), never by solution length or nodes searched as
>   the draft says: both say little about a person who does not see every card. The easiest fifth, a fifth around the
>   average and the hardest fifth of the winnable deals are the levels (Spider and Yukon: the easiest, middle and hardest
>   tenth); the deals between them belong to none.
> - One generator frame for all games (`app/scripts/deals/`), into which a game plugs its solver and its blind player. The
>   quick games are small enough to look at every board (Pyramide with a budget: 54 of 116,000 deals stayed open).
> - FreeCell shows every card, so its "blind" player is short-sighted instead (two moves ahead). The daily deals in Mittel
>   and Schwer have lists of their own, measured with 1 **and** with 3 cards (Schwer without the hardest tenth); Leicht is the old list, unchanged.
> - Lists are sparse deal numbers as gaps (one or two characters per deal) in one lazy chunk per game (`play.ts`), never in
>   the start bundle or the solver worker.

**Seeds and deal numbers**
- Keep mulberry32 + legacy shuffle as Klondike `dealVersion 1`, bit-identical. A golden test, using fixtures generated by running the old code in node, guarantees old seeds reproduce.
- Every deal is addressable as "Spiel Nr. N" (enter or share a number).

**Primary: precomputed solvable seed lists, shipped and precached**
- `scripts/gen-deals.ts` runs the solver in node `worker_threads` with a generous budget (e.g. 30 s/deal). Only `solved` results are kept; `unknown` counts as not solvable, so the lists are conservative.
- Output is `Uint32LE` seeds per `variantKey`, bucketed by difficulty (solution length / nodes searched) into Leicht/Mittel/Schwer. 5,000 seeds is 20 KB per list.
- The lists live in `games/<id>/deals/*.bin` and are imported as assets, so Workbox precaches them and they work fully offline.
- Lists are tagged with `dealVersion`. CI re-verifies a sample of ~50 seeds per list with a short budget.
- Run manually or with a `workflow_dispatch` job; commit the output.
- A daily challenge falls out of this for free: `index = daysSinceEpoch % list.length` on a separate list, deterministic and offline.

**Secondary: runtime solver in a Web Worker with a time budget**
- Default 1.5 s for "Ist das noch lösbar?", 0.3 s in the background after each move to power smart hints (hint = first move of the found solution, else heuristic ranking).
- Cancel = `worker.terminate()`; never blocks the UI.
- Also covers "solvable random deal" when lists run out (generate → solve ≤2 s → retry).

**Per game**
- Klondike: lists are required, separately for draw 1 and draw 3 (and redeal limits). Solvability means a solution exists with perfect information, so the player can still lose; state this honestly in the UI.
- FreeCell: virtually all deals are solvable, so a runtime solver is fine.
- Spider 4-suit: offline lists only.
- Pyramid/TriPeaks/Golf: runtime DFS with memo is fast.

## 6. Testing and CI

**Unit (Vitest, node)**
- Table-driven rule tests per game (`canDrop`, `canPickUp`, `apply` effects).
- `rng`/deal golden tests against legacy fixtures.
- Migration tests using real legacy `klondike.game`/`stats`/`pref` JSON fixtures.
- Persistence round-trip (encode → decode).

**Property tests (fast-check, shared harness every game gets for free)**
- Play random legal-move sequences and check invariants:
  - Card count is conserved with no duplicates.
  - `revert(apply(m))` restores the state exactly.
  - Replay of seed + move log equals the live state.
  - `isWon` holds only when all foundations are full.
  - `legalMoves` only yields moves that `canDrop` accepts.

**Solver tests**
- Known solvable seeds: the returned solution replays to `isWon`.
- Known unsolvable FreeCell deal(s) return `unsolvable`.
- The budget is respected (returns `unknown` within budget + ε).
- Sample re-verification of the shipped lists.

**E2E (Playwright, Chromium, which matches Samsung Internet/Chrome engines)**
- Projects: `devices['Galaxy S9+']`, `devices['Pixel 7']` portrait + landscape, and one tablet.
- A test hook (`?seed=…&test=1` plus `window.__app` in test builds only) fixes the deal and disables timers.
- Scenarios:
  - Deal → drag a run (real pointer/touch events) → tap-to-move → undo/redo.
  - Reload keeps state.
  - Auto-complete.
  - **Offline:** wait for SW ready → `context.setOffline(true)` → reload → still playable.
  - **Update flow:** serve build v1, then v2 → prompt appears → reload → state intact.
  - **Legacy migration:** seed localStorage with fixtures → open app → game continues.

**Visual tests**
- `toHaveScreenshot()` for launcher, each game's initial fixed-seed deal, dialogs, and dark theme.
- Use `reducedMotion:'reduce'`, self-hosted fonts or the system stack, and run inside the official Playwright Docker image for stable pixels.
- Baselines are committed; an "update snapshots" `workflow_dispatch` regenerates them.

**Performance smoke**
- CDP `Emulation.setCPUThrottlingRate(4)`, scripted drag, then assert no long tasks > 50 ms and frame times from a trace.
- Bundle-size budget check with a fail threshold (e.g. initial JS ≤ 60 KB gz).

**CI**
- `.github/workflows/ci.yml` runs on PRs and pushes: `npm ci` → `tsc --noEmit` → eslint → vitest → `vite build` → playwright (upload HTML report + diffs on failure).
- `.github/workflows/deploy.yml` runs on push to `main` with permissions `pages: write, id-token: write`. Steps: same checks → build → `actions/upload-pages-artifact` (`dist/`) → `actions/deploy-pages`.
- The build stamps the git SHA and date into the app ("Version" in settings).

## 7. Service-worker update UX and data migration

**SW**
- vite-plugin-pwa with `strategies:'injectManifest'`, `registerType:'prompt'`, `filename:'sw.js'` (the same URL as today).
- `src/sw.ts`:
  - `precacheAndRoute(self.__WB_MANIFEST)`, plus a navigation fallback to `index.html`.
  - On the `SKIP_WAITING` message: `skipWaiting()`.
  - In `activate`: delete old `solitaer-*` caches and the outdated Workbox caches.
- Precache **all** game chunks and deal lists, so every game works offline even if it has never been opened. The total stays small.
- Call `navigator.storage.persist()` after the first finished game to reduce eviction risk.

**Update UX**
- Use `registerSW({ onNeedRefresh, onOfflineReady })` from `virtual:pwa-register`.
- `onOfflineReady`: one-time toast "Bereit für offline".
- `onNeedRefresh`: non-modal bar "Neue Version verfügbar – [Aktualisieren] [Später]". On tap: save the game → `updateSW(true)` → reload on `controllerchange`.
- Never auto-reload during a game. If dismissed, the new version activates at the next cold start.
- Check for updates explicitly on `visibilitychange` → visible and at most every 60 min (`registration.update()`), because an installed PWA on Android can stay resident for days.

**Storage schema**
- Namespaced keys:
  - `solitaire/meta` `{schema, migratedFrom?}`
  - `solitaire/settings`
  - `solitaire/stats`
  - `solitaire/game/<gameId>` (one slot per game, so parallel games are possible)
  - IndexedDB `solitaire` for the finished-game log
- Saved game format: `{game, rulesVersion, dealVersion, seed, opts, snapshot, log: Move[], undo, timeMs}`. If the snapshot can't be decoded after an update, the game is rebuilt by replaying seed + log.
- `migrations[]` run in order at boot, before any UI. Each is idempotent and unit-tested; `meta.schema` is written last.

**Migration 001 (legacy Klondike)**
- `klondike.game.S` → `solitaire/game/klondike`:
  - `stock→stock`, `waste→waste`, `f[i]→f{i}`, `t[i]→t{i}`.
  - `up[]→faceUp`; card ids are unchanged thanks to the same encoding.
  - `draw→opts.draw`; `moves`, `time→timeMs`, `counted→started`, `won`.
  - `seed` + `dealVersion:1` are kept, so "Partie neu starten" reproduces the same deal.
  - `hist` (JSON snapshots) → up to 150 `{t:'restore'}` undo entries, so undo keeps working for the migrated game. `log` starts empty (replay fallback disabled for that one game).
- `klondike.stats` → `stats.klondike.legacy` bucket (not split by draw mode; `best` sec→ms). Totals include it, labelled "inkl. frühere Spiele".
- `klondike.pref.draw` → `settings.games.klondike.draw`.
- Old keys are **not deleted**, which allows rollback; they are removed in a later release.

## 8. Keeping the live URL working during migration

- **Same identity.**
  - ~~Vite `base: '/Solit-r-Collection/'`~~ As built: `base: './'` (every asset URL relative, so the same build works at `/solit-r-collection/` and locally).
  - `manifest.webmanifest`, `sw.js`, `icons/*` keep the same paths and names.
  - `start_url:"./"`, `scope:"./"` stay unchanged.
  - ~~Add `"id":"./"`, which resolves to the same identity.~~ Wrong: an explicit `id` is resolved against the **origin** of `start_url`, so `"./"` means `https://moster803.github.io/` and would turn the installed icon into a different app. The legacy manifest has no `id` (identity = `start_url` resolved, `…/solit-r-collection/`), so the stable manifest has **no `id`** either (verified with Chromium's `Page.getAppId` in `app/tests/e2e/upgrade.spec.ts`).
  - Installed home-screen apps keep working and simply receive the new SW.
- **Old deep link.** `public/klondike/index.html` becomes a tiny precached stub: `location.replace('../#/play/klondike')`. Bookmarks and the old launcher link keep working.
- **Phase 1 (beta, no risk).** The deploy workflow's Pages artifact contains the **legacy files at the root, unchanged** plus the new build under `/next/` (built with base `/Solit-r-Collection/next/`, its own SW scope `/next/`, and the storage prefix `solitaire-beta/` so beta testing never touches real data). The user tests on the phone at `…/Solit-r-Collection/next/`.
  - The only switch needed is Pages source → "GitHub Actions": one click in Settings → Pages, or `gh api -X PUT repos/moster803/Solit-r-Collection/pages -f build_type=workflow`.
  - Keep the legacy files in `legacy/` in the repo (copied into the artifact root).
- **Phase 2 (cutover).** The artifact becomes the new app at the root. The new `sw.js` byte-differs, so old clients install it on their next navigation.
  - The old page has no prompt UI, so the new SW calls `skipWaiting()` + `clients.claim()` and deletes the legacy cache (`solitaer-v3`) whenever the active worker is the legacy one. After that, prompt mode applies. (As built this is a permanent condition, not a one-release switch: see Status.)
  - Migration 001 runs on first open; the old self-contained Klondike page still in memory is unaffected until reload.
- **Rollback.** Re-run deploy with the legacy artifact (as built: `fassung = alt`, see Status). ~~Or switch Pages back to "branch"~~: no longer possible, the legacy files moved from the repo root to `legacy/`, so a branch deploy would serve no app at the root. The old keys are still intact.

**Status (Umstieg done, live at the main address).** Implemented as planned above, with these details:
- The deployed root is the `APP_CHANNEL=stable` build; `app/scripts/assemble-site.mjs` builds the Pages artifact for `deploy.yml`, CI and the upgrade test (it refuses a non-stable manifest). The legacy files moved to `legacy/` (index.html, klondike/, sw.js, manifest.webmanifest, icons/, README.md).
- Takeover condition (`app/src/pwa/takeover.ts`): `skipWaiting()` at install only when the registration has an active worker that is not ours: a legacy `solitaer-*` cache of this app exists (one that holds the scope URL: `moster803.github.io` is shared by all of the owner's Pages sites, so the name alone could match another site's cache), or our precache (`solitaire-precache-v2-v1`: `setCacheNameDetails` suffix `'v1'` replaces workbox's scope suffix, so the name is not scope-specific; read before this version precaches) does not. At activate those legacy caches are deleted, `clients.claim()` runs, and afterwards the open legacy pages are navigated (`klondike/` → `./#/play/klondike`, start page → `./`). Pages of the new app answer a `SOLITAIRE_PING` and are not reloaded. The legacy Klondike page only shows its own "Neue Version geladen" toast on `controllerchange` before it is moved; it saves on every move and on `pagehide`, so the game continues in the new app with the same cards and its undo history. Later releases find our precache and keep the prompt. The condition is **permanent: never remove it**, a phone that skips releases still runs the legacy worker when it meets a later one.
- `klondike/` is `app/public/klondike/index.html` (precached stub, keeps the query). Offline, a navigation in the scope that is not precached (e.g. `klondike` without slash, which GitHub Pages only redirects online, or `next/`) is redirected by the SW to Klondike / the start page instead of the browser's error page (the legacy SW answered failed navigations with its start page).
- Boot watchdog (inline in `app/index.html`): the legacy SW is cache-first with background refresh, so on the first online start after the deploy it already caches the NEW `index.html` under `./`. If the new SW's install does not finish (bad connection, app closed), the next offline start would get that page without its scripts (white page). The watchdog notices (module script `error`, or `#app` still empty after 8 s while offline), goes back once per session to the legacy start page if a `solitaer-*` cache still holds the old `index.html` (works offline; the takeover moves it later), else shows a German message with "Neu laden" on the table colour (`de.staticPages.bootFailed`). It also answers `SOLITAIRE_PING` right away, so a new-app page that is still loading under the legacy SW is not navigated by the takeover.
- `/next/` is retired (`app/deploy/next/`, in the rollback artifact too): a page that unregisters the worker of exactly its own scope (not other sites' `/next/` workers on the shared origin), clears `solitaire-next-*` and goes to `../`, and a `sw.js` that replaces the beta worker where it is still installed (skipWaiting, clears its caches, unregisters itself, moves open pages to `../`).
- Migration 002 imports the beta's data (`solitaire-beta/`) once, never overwriting (legacy Klondike wins: its game and its `legacy` bucket; of the beta's Klondike stats only draw-mode buckets really played in the beta and missing in the real app come over, at most one game can be counted twice); see `app/src/persist/migrations/002-beta-import.ts`. `CURRENT_SCHEMA` is 2.
- Rollback: Actions → Deploy → Run workflow with `fassung = alt` (deploys `legacy/` to the root, `/next/` stays retired); details in `app/README.md`. The legacy SW installs, skips waiting and claims every page itself, so there is no update prompt: an open new-app page notices the unrequested controller change, sees the legacy cache and reloads into the legacy app at a quiet moment (game saved first). Rolling forward again does not re-import what was played in the legacy app during the rollback (migration 001 already ran; schema is 2).

## 9. Suggestions for the user (product side, all fit this architecture)

- **Games, in order:** Klondike (draw 1/3, Vegas/standard scoring), FreeCell, Spider (1/2/4 suits), Pyramid, TriPeaks, Golf, Yukon, Forty Thieves, Canfield, Scorpion. All are public-domain games; names, art and sounds are our own.
- **Gameplay:**
  - "Nur lösbare Spiele" toggle with three difficulties.
  - Daily challenge (offline).
  - Deal numbers you can replay or share.
  - Smart hints backed by the solver.
  - "Noch lösbar?" check.
  - Unlimited undo + redo.
  - Auto-complete.
  - Optional auto-flip and auto-to-foundation.
- **Comfort:**
  - Left-hand mode.
  - Large-index cards.
  - Portrait/landscape layouts.
  - Tap-to-move or tap-select-tap.
  - Animation speed setting.
  - Reduced motion.
  - Original synthesised sounds + haptics, both toggleable.
  - Dark/OLED table theme.
  - Several original card backs and table colours.
- **Stats and data:**
  - Per game and variant: win rate, streaks, best time and moves, history chart.
  - JSON backup export/import, so data survives a phone change without any account.
