# FreeCell: specification and integration plan (Phase 4)

Status: spec for the build. Nothing here is code yet. English like the other files in `docs/analyse/`; every German
UI string is quoted verbatim and goes into `app/src/app/i18n/de.ts` (game meta and option labels stay in
`games/freecell/`, the same exception Klondike uses).

FreeCell's rules are public domain (Paul Alfille, 1978). The numbered deals use the publicly documented linear
congruential "game number" algorithm, so "Spiel Nr. 11982" here is the same deal players know from elsewhere. Names,
art, texts, sounds and the win effect are our own. Nothing is copied from a commercial app.

---

## 0. Key decisions (short)

| # | Decision | Why |
|---|---|---|
| D1 | Classic rules: 8 columns (4×7, 4×6), all face up, 4 free cells, 4 foundations A→K by suit, build down in alternating colours, any card or run on an empty column. **No moves off a foundation.** | Classic rules, as players know them. Foundations being final keeps the solver exact and fast. |
| D2 | Supermove capacity `(freeCells + 1) · 2^emptyColumns`, where `emptyColumns` does not count the target. A move to an empty column therefore gets half. A supermove is **one** `Move` (`{t:'move', from, index, to}`), so it is one effect, one undo step and one animated block. | Standard formula. The engine already moves runs with one effect. |
| D3 | Deals: the classic LCG game numbers 1…1 000 000 (`dealVersion 1`). Seed = game number. The algorithm and golden data are in §3. "Neues Spiel" picks a random number. With 4 cells it never picks one of the 8 unsolvable deals; "Spiel wählen" still allows them. | Same deal = same number as everywhere. Random games are always winnable. |
| D4 | One option: **Freie Zellen 4 / 3 / 2**, default 4 ("klassisch"). Stats variant keys `cells4`, `cells3`, `cells2`. No Baker's Game or Eight Off now. | Small. Fewer cells is the classic way to make it harder (prototype: 3 cells about 98 % solvable, 2 cells about 85 %). |
| D5 | Foundations have **fixed suits**: `f0` ♠, `f1` ♥, `f2` ♣, `f3` ♦ (black/red alternating). The empty slot shows a faint suit symbol. A card dropped on the wrong foundation slot goes to its own suit's slot (generic "forgiving foundation drop", §7.4). | Clear targets and ghost glyphs. Simpler solver and validation. No fiddly drops. |
| D6 | Tap = smart move with a precise priority (§7.2). For a single card: foundation, then a non-empty column, then free cell vs empty column (a King prefers the empty column, any other card the free cell). For a run: non-empty column, then empty column. | Uses the scarce resource (empty column) last, except for Kings, where it is the natural home. |
| D7 | Too-long runs **can** be lifted. A refused drop or tap shakes the run and shows "Nur N Karten auf einmal – mach Zellen oder Spalten frei." Hook: `whyNot()` (§7.3). | The press feels responsive, and the player learns the rule at the moment it matters. |
| D8 | Autoplay reuses the global setting "Karten automatisch auf die Ablagen legen: Aus / Wenn sicher / Immer". FreeCell's "Wenn sicher" is the **extended safe rule** (§8.1). The same rule is used inside the solver. *Review fix:* in FreeCell "Immer" plays only safe cards too (like "Wenn sicher"; cards never come back from a foundation, and unsafe ones broke the solver's hint plans: 78 of 423 solvable test deals were lost by following the hints). The settings note says so. Auto-complete still plays every card. | Reuse, no new setting. The extended rule is provably safe and saves dull moves. |
| D9 | Hints come from a real solver: best-first search with supermoves, safe autoplay and a transposition table. It runs in a generic module **Web Worker** with a budget, plus a quick main-thread fallback. The hint shows the next move of the found solution. "Unsolvable" is only claimed when the search has **proved** it. A timeout falls back to heuristic hints and the existing wording. | 99.9 % of deals solve in well under the budget (prototype, Appendix A). Deal 11982 is proved unsolvable after 61 643 states. |
| D10 | No score (`score` hook absent, so the HUD shows no points). Stats are the generic ones: played, won, rate, streak, best streak, best time, fewest moves, average time. "Züge" counts every applied move, including automatic foundation moves. | Every card reaches the foundation exactly once (no take-back), so the 52 foundation moves are in every count and autoplay does not distort "Wenigste Züge". |
| D11 | The HUD tag shows the deal number: "Nr. 11.982", plus " · 3 Zellen" only for a non-default variant. Menu → "Spiel wählen …" opens a number dialog. Both are generic, enabled by the module's `dealRange` hook. Klondike does not set it and is unchanged. | Deal numbers are central to FreeCell culture. |
| D12 | Portrait: top row of 4 cells (left) and 4 foundations (right), aligned with the 8 columns (gap 0.07 cw). Landscape: cells as a vertical stack on the left edge, foundations as a vertical stack on the right edge, 8 columns between. Left-hand mode mirrors both. | Measured card widths in §11: 36 / 41 / 47 px on 320 / 360 / 412 px phones, 56 px landscape, 80–99 px tablets. |
| D13 | Deal animation: 52 cards rise face down from the bottom centre of the board, row by row, and turn over on arrival. Stagger `min(24, 900/n)` ms (FreeCell 17 ms, Klondike unchanged at 24). The deal sound has 26 ticks. | Generic, no stock needed. About 1.3 s in total. |

---

## 1. Audit: where shared code assumes Klondike

`file:line` refers to the tree at the start of Phase 4 (commit 7019426). "OK" means generic already and FreeCell needs
nothing. Every fix is additive: Klondike behaviour, saves, stats and settings stay as they are. The fix IDs (S1…S20)
are the shared builder's work items (§19).

| # | file:line | What it assumes | FreeCell impact | Generic fix |
|---|---|---|---|---|
| A1 | `app/game/game-screen.ts:11,165,594` | New deals use `randomSeed()` (0…2³¹−2). `newGame(seed = randomSeed(), …)` | FreeCell needs 1…1 000 000 and wants to skip the 8 unsolvable deals | `GameModule.randomSeed?(o, random)` and `dealRange?`. One helper `newSeed(opts)` in GameScreen (S8) |
| A2 | `app/game/game-screen.ts:154-165`, `app/router.ts:13`, `engine/rng.ts:81-90` | `?deal=` and `parseDealNumber` accept 0…2³¹−1 | Out-of-range FreeCell numbers would deal unknown games | Check against `game.dealRange` in `start()`. Out of range: toast `toast.noSuchDeal` and a random deal (S8) |
| A3 | `app/game/game-screen.ts:538-540` | HUD tag = `variantLabel` | FreeCell wants "Nr. 11.982" there | Games with `dealRange`: tag = `hud.dealTag(formatDealNumber(seed))`, plus `" · " + variantLabel` when the variant is not the default one (S9) |
| A4 | `app/game/game-screen.ts:734-760` | Menu shows "Spiel Nr. …" but offers no way to choose one | "Spiel wählen" wanted | Menu button "Spiel wählen …" and a number dialog, only when `game.dealRange` is set (S10) |
| A5 | `app/game/game-screen.ts:615-634` | Deal animation flies from the **stock** slot (`dealFrom`). Fixed 24 ms stagger, which would be 1.5 s for 52 cards | No stock: cards would fly from (0,0) | `RenderOptions.dealOrigin` (board px), used when no stock exists; `dealStaggerFor(n)` (S4–S6) |
| A6 | `fx/synth.ts:199`, `app/feedback.ts:25`, `app/feedback-player.ts:76` | The deal riffle is always `dealTicks(28)` (Klondike's 28 tableau cards) | 52 cards dealt: the riffle ends too early | `FeedbackDetail.count`, `SynthParams.count`, `dealTicks(p.count ?? 28)` (S7) |
| A7 | `app/game/game-screen.ts:365-377`, `engine/session.ts:124-148` | Hints are synchronous heuristics (`hintScore`, `hintPlan`) | FreeCell hints come from a solver that may take 10 ms–2 s | `GameModule.solve?`, generic solver worker + client, `GameSession.adoptPlan(moves)`, async hint flow with a busy state (S13) |
| A8 | `app/game/game-screen.ts:441-447`, `engine/session.ts:166` | `isStuck()` runs synchronously after **every** move | The FreeCell `isStuck` must be cheap | Contract (engine): ≤ 2 000 states, < 5 ms typical. No shared change; documented in `types.ts` (S1) |
| A9 | `app/game/game-screen.ts:269-272`, `input/board-input.ts:274-299` | A refused tap or drop only shakes / says "nope". No reason given | Players must learn the supermove limit | `GameModule.whyNot?`, `InputHost.refused?(from, index, to)`, toast `toast.tooMany` (S11) |
| A10 | `input/board-input.ts:211,274`, `render/layout-engine.ts:386-409` | Drops only consider **valid** targets. A drop over the wrong foundation is a miss | Fixed-suit foundations (D5) would cause misses | Forgiving foundation drop: if the pile under the dragged card is a foundation and exactly one valid target is a foundation, use it (preview and drop). Pure helper `resolveDrop()` in layout-engine (S12) |
| A11 | `engine/pile.ts:42`, `render/board-view.ts:250-262`, `styles/board.css:28-58` | `emptyHint` is only `'A' \| 'K' \| 'recycle' \| 'none'`. Slots carry no kind | Free cells must look like cells; foundations need suit ghosts | `emptyHint` adds `'cell' \| 'suit'`, `PileSpec.suit?: Suit`. Slots get `data-kind` and `data-hint`. Ghost suit SVG; cell well style (S2, S3) |
| A12 | `render/mini-board.ts:71,112` | All slots are drawn the same (`.ms`) | The cell row looks like foundations in the preview | Slot class `ms ms-<kind>`, with a darker fill for `cell` in `launcher.css` (S15) |
| A13 | `app/shell/launcher.ts:113-130`, `games/types.ts:150` | Tile art is cards only | It would be nice to show an empty free cell | Optional `GameShelf.artSlots?` (outline slots in the art) (S15) |
| A14 | `app/i18n/de.ts:168` | "Linkshänder-Modus (Stapel rechts)": Klondike wording | Wrong for FreeCell (there is no stack) | "Linkshänder-Modus (Spielfeld gespiegelt)". No test uses the text (checked) (S16) |
| A15 | `app/game/game-screen.ts:258-263` | Stock tap branch reads `s.piles.waste` by name | Not reached (no stock) | Optional: `pileOfKind('waste')`. Not needed for FreeCell |
| A16 | `app/game/game-screen.ts:378-386, 545-549, 801-808` | draw/recycle hints, stock "done" class, Space = stock | No-ops without a stock | OK |
| A17 | `render/board-view.ts:135-141` (`landFx`) | Landing sound by pile kind | A cell placement → 'place', a foundation → 'foundation' (rising notes) | OK |
| A18 | `render/layout-engine.ts:173-261, 297-322` | Sizing by `cols × rows`, fill compression, grabbing buried cards only in `tableau` fans | Cells are `fan:'none'` and give the top card. 8 columns fit (§11) | OK. FreeCell layout tests go in the engine builder's own test file |
| A19 | `render/motion.ts:160-176` | Comment says "Klondike's deal()"; the sort (row, then column) is generic | FreeCell deals card *i* to column *i mod 8*: the same order | OK (comment only) |
| A20 | `render/effects/win.ts:87-110` | Rosette of all cards by suit/rank, foundations pulse | Works for 52 cards on 4 foundations | OK |
| A21 | `engine/moves.ts:20,77-95` | `move` with `index` takes the whole run as one effect | A supermove is one effect, one undo step, one block animation | OK |
| A22 | `engine/autoplay.ts`, `engine/session.ts:76-104,178-184` | Autoplay chain and `planAutoComplete` via game hooks | FreeCell implements `autoMove`, `canAutoComplete`, `autoCompleteStep` | OK |
| A23 | `engine/hints.ts:41-50` (`movesFrom`) | Tries every pile with `canDrop` | Empty cells are all valid targets and all get the target outline | OK (accepted: all of them are real targets) |
| A24 | `persist/savegame.ts:150` | `isValidSeed` 0…2³¹−1 | FreeCell's `deal()` is total over that range; the UI limits it to 1…1 000 000 | OK |
| A25 | `stats/stats.ts`, `app/shell/stats-view.ts:9-23` | Buckets by `variantKey`; tabs by enumerating the options; `legacyNote` text mentions "1 oder 3 Karten" | Only shown for the legacy bucket, which FreeCell never has | OK |
| A26 | `settings/settings.ts:17,68` | `autoPlay` is global | Reused (D8) | OK |
| A27 | `app/shell/launcher.ts:69-78`, `launcher-model.ts:39-52` | Preview layout via `shelf.layout(opts,'portrait')`; "x von N Karten abgelegt" from `totalCards` | Generic: "17 von 52 Karten abgelegt" | OK |
| A28 | `app/shell/launcher.ts:234` | Fallback focus id `'klondike'` | Harmless | OK |
| A29 | `fx/spec.ts` | Events draw/recycle exist | FreeCell never emits them | OK |
| A30 | `games/types.ts:38-48` | `GameMeta.category` already has `'freecell'` | – | OK |
| A31 | `tests/unit/helpers.ts:33` (`board()`) | Builds Klondike states (`PILE_IDS`) | FreeCell tests need their own builder | The engine builder writes `tests/unit/freecell-helpers.ts` |
| A32 | `tests/unit/layout.test.ts`, `tests/e2e/helpers.ts:20` | Klondike-only layouts / `#/play/klondike` | FreeCell layout and E2E tests | Integration stage: `freecell.spec.ts`, a `game` parameter for the E2E helper |
| A33 | `vite.config.ts` (no `worker` section) | No workers yet | The generic solver worker uses `loadGame()` (dynamic import) | `worker: { format: 'es' }` (S13). The worker chunk is `.js`, so the existing `globPatterns` precache it |
| A34 | `tsconfig.engine.json` | `src/games` is DOM-free (no `Worker`, no `URL`) | A game module cannot create a worker | The worker and client live in shared `src/solver/`; games only expose the pure `solve()` (S13) |
| A35 | `app/README.md` "Adding a game" | No mention of the new hooks | – | Document `dealRange`, `randomSeed`, `solve`, `whyNot`, `emptyHint: 'cell'\|'suit'`, `artSlots` (S20) |

Not Klondike-specific and fine: undo/redo, saves (seed + options + move log + snapshot), rotation (`onResize`), reduced
motion, large print (`LARGE_PRINT_TUNING`), 4-colour suits (CSS classes per suit), the auto-complete pill, the
win/stuck dialogs, Back handling, and the keyboard shortcuts (`n`, `h`, Ctrl+Z/Y; Space is a no-op without a stock).

---

## 2. Rules

- **Deck:** 52 cards, one deck, all face up all the time (`faceUp` all 1 after the deal; there are no flips during play).
- **Piles:** 8 columns `t0…t7`, `n` free cells `c0…c{n-1}` (n = 4 by default, option 3 or 2), 4 foundations
  `f0…f3` with fixed suits `FOUNDATION_SUIT = [0 ♠, 1 ♥, 3 ♣, 2 ♦]` (index = foundation number, value = engine suit).
- **Deal:** §3, cards 0…51 of the dealt sequence go to column `i mod 8`, so columns 0–3 get 7 cards and 4–7 get 6.
- **Columns:** build down by one rank in alternating colours. An empty column takes any card or run.
- **Free cells:** one card each, any card. A card in a cell can go to a column, a foundation or (pointlessly but
  legally) another empty cell. Cell → cell moves are **not** offered: they are legal in some apps, but they are never
  useful and would only add noise to targets and the solver. `canDrop(cell→cell) = false`.
- **Foundations:** A→K, only the foundation of the card's own suit. **Cards never leave a foundation**
  (`canPickUp(f*) = false`).
- **Run (sequence):** cards `index…top` of a column where each card is one rank lower and of the other colour than the
  card below it.
- **Capacity:** let `F` = free cells, `E` = empty columns **other than the target**. Then
  `capacity = (F + 1) · 2^E`. A target that is an empty column is excluded from `E`, which halves the capacity compared
  with a non-empty target. The source column never counts as empty (it still holds the run).
- **Legal move** `{t:'move', from, index, to}`:
  - from a column: the cards `index…top` form a run of length `k`
    - to a non-empty column: `k ≤ capacity` and the run's bottom card builds on the target's top card
    - to an empty column: `k ≤ capacity(target empty)`
    - to a cell: `k = 1` and the cell is empty
    - to a foundation: `k = 1` and the card is the next of its suit, on that suit's foundation
  - from a cell (index 0): to a non-empty column it builds on, to any empty column, or to its foundation
  - from a foundation: never
- **Win:** all 52 cards on the foundations (each foundation holds 13).
- **Draw/recycle/dealRow/remove/custom:** never legal (`isLegal` → false).

---

## 3. Deals and game numbers

### 3.1 Algorithm (deal version 1)

Public, well-documented LCG. Pseudocode, with 32-bit unsigned arithmetic:

```
state = gameNumber
rand():  state = (state * 214013 + 2531011) mod 2^32;  return (state >> 16) & 0x7fff
deck  = [51, 50, …, 0]                  // "ms index" m: rank = floor(m/4)+1, msSuit = m % 4 (0 ♣, 1 ♦, 2 ♥, 3 ♠)
for i = 0 … 51:
    j = 51 − (rand() mod (52 − i))
    swap(deck[i], deck[j])
card i of deck (i = 0…51) goes to column (i mod 8), appended (bottom first; the first row is the deepest)
engine card = cardId(suit = 3 − msSuit, rank)   // ♣→3, ♦→2, ♥→1, ♠→0
```

In JS: `state = (Math.imul(state, 214013) + 2531011) >>> 0; return (state >>> 16) & 0x7fff`. `deal(seed)` must be
total and deterministic for any integer seed in 0…2³¹−1 (saved games and fuzzing). The UI only offers 1…1 000 000.

### 3.2 Golden data (verified with a scratch implementation)

Deal **#1**, columns bottom (deepest) first; T = 10. The last card of each column is the exposed one:

```
t0: JD KD 2S 4C 3S 6D 6S
t1: 2D KC KS 5C TD 8S 9C
t2: 9H 9S 9D TS 4S 8D 2H
t3: JC 5S QD QH TH QS 6H
t4: 5D AD JS 4H 8H 6C
t5: 7H QC AS AC 2C 3D
t6: 7C KH AH 4D JH 8C
t7: 5H 3H 3C 7S 7D TC
```

Rows as players print them (row 1 is the deepest row):

```
#617       7D AD 5C 3S 5S 8C 2D AH / TD 7S QD AC 6D 8H AS KH / TH QC 3H 9D 6S 8D 3D TC /
           KD 5H 9S 3C 8S 7H 4D JS / 4C QS 9C 9H 7C 6H 2C 2S / 4S TS 2H 5D JC 6C JH QH / JD KS KC 4H
#11982     AH AS 4H AC 2D 6S TS JS / 3D 3H QS QC 8S 7H AD KS / KD 6H 5S 4D 9H JH 9S 3C /
           JC 5D 5C 8C 9D TD KH 7C / 6C 2C TH QH 6D TC 4S 7S / JD 7D 8H 9C 2H QD 4C 5H / KC 8D 2S 3S
#1000000   2D 6H 6S TH JC 3C 4D TD / 9C 3D 7D 7C QC AC 2S 4C / KD 5H 5D QH JH 6C 9H KS /
           JD 7S QD 8D 2H AD 5C 8C / 3H 4S 3S KC KH 9D 7H 8S / TC AS 6D 8H 2C QS 5S JS / TS AH 9S 4H
```

**Unsolvable with 4 cells** (the well-known list for 1…1 000 000; each one was confirmed by the prototype solver
exhausting its search, with state counts): 11982 (61 643), 146692 (8 603), 186216 (16 606), 455889 (11 806),
495505 (27 688), 512118 (22 482), 517776 (67 016), 781948 (4 381).
`UNSOLVABLE_4 = [11982, 146692, 186216, 455889, 495505, 512118, 517776, 781948]` lives in `games/freecell/deal.ts`.

### 3.3 Numbers in the app

- `dealRange = { min: 1, max: 1_000_000 }`.
- `randomSeed(o, random)`: uniform in 1…1 000 000. With `o.cells === 4`, draw again while the number is in
  `UNSOLVABLE_4`. With 3 or 2 cells there is no filter (Phase 3 "Nur lösbare Spiele" can add one later).
- Shown as "Spiel Nr. 11.982" in the menu (existing `menu.dealNumber` with `formatDealNumber`, German grouping) and
  "Nr. 11.982" in the HUD tag. Input accepts "11982", "11.982", "Nr. 11982", "#11982" (existing `parseDealNumber`),
  then the range check.
- URL `#/play/freecell?deal=11982` works already (router). Sharing UI comes later; the URL is the share format.

---

## 4. Options, variants, stats

```ts
interface FreeCellOptions { cells: 2 | 3 | 4 }
DEFAULT_OPTIONS = { cells: 4 }
normalizeOptions(raw): cells ∈ {2,3,4} else 4
variantKey(o)   = `cells${o.cells}`              // 'cells4' | 'cells3' | 'cells2'
variantLabel(o) = `${o.cells} Zellen`            // "4 Zellen" (stats tabs, HUD only if not default)
options = [{ key: 'cells', label: 'Freie Zellen',
             choices: [{ value: 4, label: '4 (klassisch)' }, { value: 3, label: '3' }, { value: 2, label: '2' }],
             note: 'Weniger Zellen sind schwerer. Mit 4 Zellen ist jedes neue Spiel lösbar, mit 3 Zellen fast jedes, mit 2 Zellen nur etwa 4 von 5.' }]
```

A change applies from the next game (generic). A not-yet-started game is re-dealt at once with the **same number**
(generic `settingsChanged`; *review fix:* also when the rules were changed from the start page while an unstarted deal
was saved, `resumeChoice` in `app/game/deal-numbers.ts`). Stats per variant are generic: Gespielt, Gewonnen, Quote, Serie, Beste Serie, Bestzeit,
Wenigste Züge, Ø Zeit. There is no "Beste Punkte" (score is null).

---

## 5. Module shape (`games/freecell/`)

| File | Content |
|---|---|
| `rules.ts` | `FreeCellOptions`, pile ids (`CELLS(n)`, `FOUNDATIONS`, `TABLEAU`, `pileIds(o)`), `FOUNDATION_SUIT`, `foundationOf(card)`, predicates `buildsOn`, `runStart`/`runLength`, `freeCells`, `emptyColumns`, `capacity(s, o, toEmpty)`, `fitsColumn`, `fitsFoundation` |
| `deal.ts` | `msDeal(seed): CardId[][]` (8 columns), `deal(seed, o): GameState`, `UNSOLVABLE_4`, `randomDeal(o, random)` |
| `options.ts` | defaults, `normalizeOptions`, `variantKey`, `variantLabel` (shared with `shelf.ts`, like Klondike) |
| `layout.ts` | `freecellLayout(o, orientation)` (§11) |
| `analysis.ts` | `legalMoves` (canonical), `tapAction`, `whyNot`, `isSafeToFoundation`, `autoMove`, `canAutoComplete`, `autoCompleteStep`, `hintScore`, `isStuck` |
| `solver.ts` | `solve(s, o, budget): SolveResult` (§9) |
| `compat.ts` | Local copies of the new shared types (`SolveBudget`, `SolveResult`, `MoveRefusal`, hook interface) plus the two layout casts (`emptyHint 'cell'/'suit'`, `suit`). **Deleted at integration** (§19.4) |
| `shelf.ts` | launcher data (§13) |
| `index.ts` | `export const freecell: GameModule<FreeCellOptions> & FreeCellHooks<FreeCellOptions>` |

Module constants: `id 'freecell'`, `rulesVersion 1`, `dealVersion 1`, `nCards 52`,
`meta = { title: 'FreeCell', description: 'Alle Karten offen, vier freie Zellen: Fast jede Partie ist lösbar.', decks: 1, category: 'freecell', difficulty: 2, minutes: 7 }`.
No counters are needed (no passes, no score, no hold).

`validateState(s, o)`: all 52 face up. Each cell holds ≤ 1 card. Foundation `f_i` holds only suit
`FOUNDATION_SUIT[i]` in rank order 1, 2, 3, …. Columns: any order (dealt columns are arbitrary). Pile ids exactly
`pileIds(o)` (checked generically by `deserializeState`).

Pile labels (accessibility): `Zelle 1…n`, `Ablage Pik / Herz / Kreuz / Karo` (`SUIT_NAMES_DE`), `Spalte 1…8`.

---

## 6. Moves, canonical order, apply

`apply(s, m)` does one `moveCards(s, from, index, to)` and nothing else (no flips, no counters).

`legalMoves(s, o)` in canonical order, without duplicates that mean the same thing:
1. to foundation: cell tops, then column tops (each card has at most one foundation);
2. column → non-empty column (for each source, the single run length `k` whose bottom fits the target, if `k ≤ cap`);
3. cell → non-empty column;
4. column → **first** empty column: for `k = min(runLength, cap(toEmpty))` down to 1, skipping `k = column length`
   (moving a whole column to another empty column changes nothing);
5. cell → **first** empty column;
6. column top → **first** free cell.

`canDrop` remains true for *every* empty cell or empty column (players may drop where they like). Only the canonical
list is deduplicated.

---

## 7. Input

### 7.1 Drag
- `canPickUp(pile, index)`: column with a valid run `index…top` (any length, even longer than the capacity, D7), a
  cell's card, never a foundation.
- `targets()` = generic `movesFrom` → `canDrop`, which includes the capacity. Valid targets get the usual outline,
  magnet and snap.
- A drop that plays nothing: the cards fly back (existing), "nope" (existing), **plus** `host.refused(from, index,
  intended)`, where `intended` is the pile under the dragged card (any pile except the source, by `dropTarget` over all
  piles). GameScreen asks `game.whyNot(s, from, index, intended)`. For a capacity refusal it shows the toast and shakes
  the run's bottom card.
- A run moves as one block (one effect), flies together, sounds once ("place" or "foundation"), and undoes in one step.
- *Review polish:* a lifted run longer than the limit (`whyNot(…, null)` capacity) marks the cards that cannot come
  along while the drag lasts (class `excess`: dimmed, `--nope` edge; generic `InputHost.excess`), so the limit shows
  before the drop.

### 7.2 Tap (setting "Bewegt sie automatisch"): `tapAction(s, pile, index, o)`, precise
Let `run` = cards `index…top`, `k = run.length`, `c = run[0]`, `wholeColumn = (pile is a column && index === 0)`.

1. `k = 1` and `c` fits its foundation → foundation.
2. Non-empty columns where `c` builds on the top and `k ≤ cap(nonEmpty)`. There are at most two candidates (the two
   cards of the opposite colour one rank higher). Pick the one whose own run (counted from its top) is **longer**; on a
   tie, the one with fewer cards in total; then the leftmost.
3. If `k = 1`:
   - `c` is a King and not `wholeColumn`: first empty column, else first free cell; a King alone at the bottom of its
     column (`wholeColumn`) stays: `null` (*review polish*, it used to go to a free cell);
   - any other card: first free cell, else first empty column (not when `wholeColumn`).
4. If `k ≥ 2` and not `wholeColumn` and `k ≤ cap(toEmpty)`: first empty column.
5. Otherwise `null`. GameScreen then shakes and, if `whyNot(s, pile, index, null)` gives a capacity reason, shows the
   toast. *Review fix:* `null` really means "refuse": GameScreen used to fall back to any legal move
   (`bestMoveFrom`), which moved a whole column into another empty column. Now a game with `tapAction` decides alone
   (Klondike's bottom King no longer moves to another empty column either). A tap on a face-up column card that is not
   part of a movable run shakes too (it did nothing).

A tap on a cell card follows the same steps (it is `k = 1`; step 3 never moves a cell card into another cell). A tap on
a foundation does nothing (existing early return). A tap on an empty slot does nothing.

### 7.3 `whyNot(s, from, index, to | null, o): MoveRefusal | null`
`MoveRefusal = { code: 'capacity'; max: number; toEmpty: boolean }`. Returned only when the run is a valid run and
fits **by rank/colour** (non-empty target) or the target is an empty column, but `k > capacity` for that target. For
`to = null` (tap): look at every non-empty column the run fits by rank and at an empty column, if any. If none of them
is reachable and at least one fails only on capacity, return the refusal with the **largest** `max` among those
(`toEmpty` true only if the only such target is an empty column). Anything else returns null (no toast, shake only).

Toast (de.ts): `toast.tooMany(max, toEmpty)`:
- `toEmpty = false`: "Nur 3 Karten auf einmal – mach Zellen oder Spalten frei." (`max = 1`: "Nur 1 Karte auf einmal – mach Zellen oder Spalten frei.")
- `toEmpty = true`: "Auf eine leere Spalte nur 2 Karten auf einmal."

### 7.4 Forgiving foundation drop (generic, also improves Klondike)
In `board-input` (preview and final drop): when `magnetTarget` gives no valid pile, take the pile under the dragged
card among **all** piles (`dropTarget`). If that pile's kind is `foundation`, it is not a valid target, and exactly one
valid target has kind `foundation`, use that one. It is outlined as hot in the preview, and the drop plays it. Pure
helper `resolveDrop(L, targets, rect, prevHot)` in `layout-engine.ts`, unit-tested.

### 7.5 Tap-select-tap mode
This mode works through the generic `canDrop`. Selecting a run longer than the capacity: no valid targets → shake plus
the `whyNot(null)` toast.

### 7.6 Keyboard
Nothing new (`n`, `h`, Ctrl+Z / Ctrl+Y / Shift+Ctrl+Z). Space does nothing in FreeCell.

---

## 8. Autoplay and auto-complete

### 8.1 Safe rule ("Wenn sicher")
Card `c` with rank `r` that fits its foundation is **safe** if:
- `r ≤ 2`, or
- both foundations of the opposite colour hold ≥ `r − 1` cards, or
- both foundations of the opposite colour hold ≥ `r − 2` **and** the other foundation of `c`'s own colour holds
  ≥ `r − 3`.

Why it is safe: only opposite-colour cards of rank `r − 1` could ever need `c` as a base. With the second clause those
cards can themselves go home at any time, and the cards that could need *them* as a base (same colour as `c`, rank
`r − 2`) can go home too (own foundation ≥ `r − 1`, the other ≥ `r − 3`). This is the extended rule from the FreeCell
literature. It is also the solver's autoplay, so hints and play agree.

`autoMove(s, o, mode)`: among cell and column tops that fit their foundation and are safe, the lowest rank first.
Ties go to cells before columns, then left to right. The engine chains it (existing `chainAuto`). *Review fix (D8):*
`'always'` is treated like `'safe'` (the mode is ignored); only auto-complete plays unsafe cards.

### 8.2 Auto-complete
- `canAutoComplete(s, o)`: every column is non-increasing in rank from bottom to top (each card ≤ the one below it)
  **and** `planAutoComplete(freecell, s, o) !== null`. The first test is the quick filter. Why it suffices: the lowest
  remaining card is then always a column top or in a cell, and it is the next card of its suit.
- `autoCompleteStep(s, o)` = the internal `nextHome(s, o, false)`: the lowest card that fits home, safe or not.
- The generic pill "Automatisch ablegen" appears (setting `autoComplete`). It plays as one undo step and animates
  70 ms apart with rising notes (existing).

---

## 9. Hints, solver, "stuck"

### 9.1 Solver (`games/freecell/solver.ts`, DOM-free, sync)

```ts
interface SolveBudget { maxNodes: number; maxMs?: number }          // nodes = states expanded
type SolveResult =
  | { status: 'solved'; moves: Move[]; nodes: number }              // from s to the win, autoplay moves EXPLICIT
  | { status: 'unsolvable'; nodes: number }                         // search space exhausted = proof
  | { status: 'unknown'; nodes: number };                           // budget ran out
solve(s: GameState, o: FreeCellOptions, budget: SolveBudget): SolveResult
```

- **State:** 8 columns, `n` cells, 4 foundation heights. Work on real positions (moves must name real pile ids).
- **Canonical key** for the transposition table: cell cards sorted plus columns sorted (each column as a short string of
  char codes), so permutations of cells and of columns are the same state. Foundations follow from the remaining
  cards.
- **Moves:** exactly the canonical `legalMoves` set (§6), with supermoves as macro moves. Every single-card move is
  included, so the move set is complete and an exhausted search is a proof.
- **Autoplay:** after every move, apply the safe rule (§8.1) to a fixpoint, and record those moves explicitly in the
  solution. If the root state has safe cards not yet home (the player's autoplay is off), the solution starts with them.
- **Search:** best-first (binary heap), priority `f = h + 0.5 · g`, where
  `h = (52 − cards home) + Σ_columns #(cards lying above a card of lower rank) + 0.5 · occupied cells`.
  The prototype with these exact parameters solved 999 of deals 1…1 000 within 200k nodes (median 461 nodes); see
  Appendix A.
- **Budget:** stop with `unknown` when `nodes > maxNodes`, when `Date.now()` passes `start + maxMs` (checked every
  1 024 nodes), or when the table holds more than `4 · maxNodes` states (memory cap). Store parents in typed arrays or
  numbers: no state objects per stored node, only for nodes in the open list. Target: ≥ 150k expanded nodes/s in node on
  a desktop, under 64 MB at 200k nodes.
- **Output:** `moves` replay from `s` with `applyMove` to a won state under autoplay `'off'` (unit-tested).
- `n` = 4, 3 or 2 cells: the same code.

### 9.2 Generic hint flow (GameScreen, for any game with `solve`)
1. `hint()`: cancel the input, settle animations, clear marks (as today).
2. If `session.planHint()` returns a move (the board is still on an adopted plan) → show it at once. (`planHint()` is
   the plan part of today's `hint()`, split out; `hint()` calls it first, so Klondike is unchanged.)
3. Else, if a cached result for this board exists (by plan key, LRU 32) → use it.
4. Else ask the solver client: `{ maxNodes: 200_000, maxMs: 3_000 }`. After 150 ms without an answer the hint button
   shows a busy state (`aria-busy="true"`, class `busy`: a slow opacity pulse on the icon; static and dimmed with
   reduced motion). `aria-label` becomes `bar.hintBusy`. Any state change (move, undo, new game, leaving the screen)
   cancels the request and drops its result (version check).
5. Result:
   - `solved` → `session.adoptPlan(moves)` and show `moves[0]` exactly like today's single-move hint (outline + ghost).
   - `unsolvable` → no ghost. Toast `hint.unsolvableDeal` when the deal itself is lost: at move 0, a deal the game
     knows (`knownUnsolvable(seed, o)`, FreeCell: `UNSOLVABLE_4` with 4 cells) or one whose dealt board a cached solve
     proved unsolvable (*review fix*: #11982 after one move said "nimm ein paar Züge zurück"); otherwise toast
     `hint.unsolvable`.
   - `unknown` → today's path: `session.hint()` (heuristic `hintScore`), else `isStuck()` → stuck dialog, else
     `hint.none`.
6. **Pre-solve** (should, not must): 500 ms after the board settles (no drag, no animation, page visible), solve in the
   background with `{ maxNodes: 50_000, maxMs: 1_000 }` and cache the result. Cancelled by any change. Most hints are
   then instant. The result is **never** shown unasked: the app never says "nicht mehr lösbar" on its own.

`GameSession.planHint(): Move | null`: the plan lookup of `hint()` (returns the plan's move for this board, else drops
the plan and returns null). `GameSession.adoptPlan(moves: Move[]): Move | null`: simulates the moves on a clone with `applyMove`. On any illegal
step it returns null and keeps no plan. Otherwise it stores `{keys, moves}` in the existing `plan` field and returns
`moves[0]`. Because the plan includes the autoplay moves, `hint()` finds the board again after the player's own
autoplay (it looks up `planKey(state)` among all keys).

### 9.3 Solver worker and client (shared, `src/solver/`)
- `src/solver/worker.ts`: a module worker. On `{ id, game, opts, state: SerializedState, budget }` it runs
  `loadGame(game)` (cached), `normalizeOptions`, `deserializeState` (+ `validateState`), then `solve`, and posts
  `{ id, result }`. Errors become `{ id, result: { status: 'unknown', nodes: 0 } }`.
- `src/solver/client.ts`:
  `createSolverClient(): { solve(game: AnyGameModule, opts, state, budget): Promise<SolveResult>; cancel(): void; dispose(): void }`.
  It creates one lazy worker (`new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`).
  `cancel()` terminates the worker, rejects or resolves the pending request as `unknown`, and the next call
  re-creates the worker. If `Worker` is missing or throws, it falls back to the main thread:
  `setTimeout(0)` → `game.solve(state, opts, { maxNodes: min(maxNodes, 20_000), maxMs: 250 })`.
- `vite.config.ts`: `worker: { format: 'es' }`. A module worker with a dynamic import needs the `es` format.
- Type check: the worker file is in the main tsconfig (DOM libs). Type `self` through a minimal local interface
  (`postMessage(data: unknown): void`, `onmessage`).

### 9.4 `isStuck(s, o)` (sync, cheap)
True iff there is no legal move, **or** an exhaustive closure search over all reachable states (canonical moves,
**without** autoplay, foundation moves count as "progress found") ends within **2 000 states** without finding any
state from which a foundation move is legal. Budget exceeded → false. It runs after every move (existing call), so it
must stay under 5 ms in normal play. In stuck positions the closure is tiny. Wording stays "Keine sinnvollen Züge
mehr".

### 9.5 `hintScore` (heuristic fallback, `> 0` = worth suggesting)
| Move | Score |
|---|---|
| to foundation | 100 + (14 − rank) |
| a column move that exposes a card which can go home next | 80 |
| column → non-empty column that empties the source column | 70 |
| cell → non-empty column | 60 |
| column → non-empty column (other) | 30 + k |
| column → empty column, source keeps cards and exposes a card that fits somewhere | 20 |
| column → cell that exposes a card which can go home or build | 15 |
| everything else | 0 (not suggested) |

---

## 10. Scoring and statistics
No `score` hook. Records: best time and fewest moves (generic, not for restarted deals). Streaks are generic.
"Spiel wählen" games count normally (they are fresh games, not restarts).

---

## 11. Layout (`games/freecell/layout.ts`)

Measured board sizes (Klondike screen, same shell): Playwright Galaxy S9+ 320×552, 360×740 → 360×634,
412×915 → 412×809, landscape 740×360 → 660×360 (side rail 80 px), Galaxy Tab S4 712×1032, 800×1280 → 800×1174.
`padX = max(6, round(0.02·w))` portrait, 20 landscape; `padTop` 6/8, `padBottom` 6.

Constants: `CARD_ASPECT 1.4`, `GAP 0.07`, `PITCH 1.07`, tableau `fanStep { faceUp: 0.28, faceDown: 0.28 }` (*review:* a
wider portrait fan, `faceUp: 0.40`, was tried and dropped: beyond the index band the top of the centre pips and court
panels shows, card-art.ts `CENTRE.top` 0.425 cw, README "pictures must never peek out of a fanned card"),
`extent 'fill'`. The minimum face-up step `max(0.26·ch, 0.308·cw + 6 px)` keeps the index readable (generic).

**Portrait** (`cols = 8·1.07 − 0.07 = 8.49`, `rows = 3.4`):
```
[c0][c1][c2][c3]   [f0♠][f1♥][f2♣][f3♦]        row 0
[t0][t1][t2][t3][t4][t5][t6][t7]               row 1.18, fanned down to the bottom edge
```
- Cells at `col = i·PITCH` (i < n). With 3 or 2 cells, the remaining left slots stay empty (no slot drawn).
- Foundations at `col = (4 + i)·PITCH`. Columns at `col = i·PITCH`.
- Card width: 320 → 36.3 px, 360 → 40.8 px, 412 → 46.6 px, Tab S4 → 80.6 px (`lg` faces), 800 → 90.5 px.
- Height check at 360×634: `ch = 57`, the column area is ≈ 555 px. Minimum step 18.6 px gives room for ≈ 27 cards per
  column. The longest possible column (7 dealt + 12 built) fits without shrinking the cards. At 320×552 the room is
  ≈ 25 cards.

**Landscape** (`chooseOrientation` w > 1.3·h; `cols = 1 + 0.3 + 8.49 + 0.3 + 1 = 11.09`, `rows = 4·1 + 3·0.08 = 4.24`):
```
[c0]  [t0] … [t7]  [f0♠]
[c1]               [f1♥]
[c2]               [f2♣]
[c3]               [f3♦]
```
- Cells at `col 0`, `row = i·1.08`. Columns at `col = 1.3 + i·PITCH`, `row 0`. Foundations at `col 10.09`,
  `row = i·1.08`.
- 660×360: `cw = min(620/11.09, 346/(4.24·1.4)) = 55.9 px`. *Review fix:* the landscape spec sets
  `fill: { minUpStep: 0.2, indexPad: 4, minScale: 0.8 }` (generic `LayoutSpec.fill`): long columns first pack down to the
  rank's cap height + 4 px, and the cards never shrink below 80 % of the grid width (a column that still does not fit
  packs tighter). 13 / 16 / 19 cards now give 56 / 47.5 / 44.7 px cards (before 54 / 43 / 34 px); the rank stays fully
  visible (with Großdruck a 19-card column may cover its bottom 1–2 px).
- Tablet landscape (≈1138×600 board): `cw ≈ 99 px`.

Left-hand mode = generic `mirrorLayout`: portrait foundations on the left and cells on the right; landscape the
foundation stack on the left and the cells on the right. The foundations keep their reading order ♠ ♥ ♣ ♦ from left to
right (`LayoutSpec.keepOrder: [FOUNDATIONS]`). Pile specs:

```ts
{ id: 'c0', kind: 'cell', fan: 'none', at, emptyHint: 'cell', label: 'Zelle 1' }
{ id: 'f0', kind: 'foundation', fan: 'none', at, emptyHint: 'suit', suit: 0, label: 'Ablage Pik' }
{ id: 't0', kind: 'tableau', fan: 'down', at, fanStep: { faceUp: 0.28, faceDown: 0.28 }, extent: 'fill', emptyHint: 'none', label: 'Spalte 1' }
```

---

## 12. Visual (consistent with design.md "Kiefer")

- **Free cell slot** (`.slot[data-kind=cell]`): a recessed well. Background `rgba(var(--shadow-rgb), .24)` (deeper than
  the normal `.12`), a static `inset 0 1px 3px rgba(var(--shadow-rgb), .35)` (static, never animated), the border at
  70 % `--table-line`. Centre glyph: a small open "tray" (a rounded square with a slot line), stroke `currentColor` at
  35 % opacity, 36 % of the card width. Large print: 2 px border (generic rule). *Review fix (was an outer rim, invisible
  in the dark scheme):* a tray plate behind each cell (`::before`, theme token `--cell-tray`: dark
  `rgba(143,184,166,.3)`, light `rgba(18,52,40,.26)`), reaching exactly half the gap towards the neighbouring cells
  (0.035 cw across in portrait, 0.056 cw down in landscape, `.board.land`) and 0.12 cw on the free sides. The plates
  merge into one band behind the cells, so occupied cells never read like occupied foundations.
- **Foundation slot** (`emptyHint 'suit'`): today's slot plus the suit symbol from the sprite
  (`<svg class="suit-ghost"><use href="#s{suit}"/></svg>`; `.ghost` is taken by the hint ghost), 46 % of the width, `currentColor` = `--table-line`, opacity .5.
  It is monochrome on purpose: calm, and the same under the 4-colour presets. No letter "A".
- **Empty column:** the plain slot (`emptyHint 'none'`).
- **Ripple and pulse** on foundation landings, the **king sweep** and the **rosette win**: all generic.
- **HUD tag:** "Nr. 11.982" (tabular figures; the tag ellipsis already exists). *Integration:* when a deal number does
  not fit (320 px at 130 % text), the HUD first closes its gaps (`.hud.tight`, measured in `GameScreen.fitHud` only
  when the label or the size changes); the ellipsis is the last resort.
- **Forced colours:** the cell well gets the system outline like `.slot` (existing block in board.css), and the ghost
  uses `CanvasText`.

---

## 13. Launcher

`games/freecell/shelf.ts`:
```ts
export const freecellShelf: GameShelf (& { artSlots } until integration) = {
  description: 'Alle Karten offen, vier freie Zellen: Fast jede Partie ist lösbar.',
  // an open column in alternating colours, a card resting in a free cell, an empty cell, an ace going home
  art: [
    { card: cardId(0, 5), up: true, x: 0, y: 0.05 },            // ♠5 in a free cell
    { card: cardId(3, 13), up: true, x: 1.18, y: 0 },           // ♣K
    { card: cardId(1, 12), up: true, x: 1.18, y: 0.35 },        // ♥D
    { card: cardId(0, 11), up: true, x: 1.18, y: 0.7 },         // ♠B
    { card: cardId(2, 10), up: true, x: 1.18, y: 1.05 },        // ♦10
    { card: cardId(1, 1), up: true, x: 2.4, y: 0.16, rot: 6 },  // ♥A on its way home
  ],
  artSlots: [{ x: 0, y: 1.5, kind: 'cell' }],                   // an empty free cell below the occupied one (review: was 1.1, overlapped)
  nCards: 52,
  layout: (raw, orientation) => freecellLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
};
```
"Weiterspielen" works generically (preview via the portrait layout, "x von 52 Karten abgelegt", `boardFits`).
The registry entry is added at integration:
`{ id: 'freecell', title: 'FreeCell', shelf: freecellShelf, load: () => import('./freecell').then((m) => m.freecell) }`.

---

## 14. Sound and vibration
| Event | When | Sound / buzz (existing spec) |
|---|---|---|
| pick | a press becomes a drag | soft pick, 8 ms |
| place | card(s) land on a column **or a free cell** | place, 12 ms (once per render: a supermove is one sound) |
| foundation (+ suitComplete on a King) | landing on a foundation | rising pentatonic note per rank, 18 ms; autoplay/auto-complete: sound, no buzz |
| nope | refused tap / refused drop | nope, 10-40-10; the toast follows |
| deal | deal start | riffle with `count = 52` (26 ticks) |
| win | celebration start | win arpeggio + win buzz |
| flip | only the deal (silent there) | – |

No new events. draw/recycle never happen.

---

## 15. Deal animation
GameScreen collects the tableau cards as today (row = index, column = pile order). With no stock pile it uses
`dealOrigin = { x: L.width/2 − L.cw/2, y: L.height − L.ch }`: the cards rise face down from the bottom centre of the
board, then turn over on arrival (`flipOnArrival`). Stagger `dealStaggerFor(52) = min(24, round(900/52)) = 17` ms.
Total ≈ 51·17 + 260 + 160 ≈ 1.3 s. Reduced motion: the generic fade-in. Off: no motion. Any press skips the deal
(generic).

---

## 16. Edge cases
- **Undo/redo:** generic. A supermove plus its autoplay chain is one entry; undo flies the block back in one step.
  Long-press undo repeats (existing).
- **Saved games:** seed + options + move log + snapshot. `rulesVersion 1`. A broken log falls back to the snapshot
  ("Spielstand wiederhergestellt (ohne Zug-Verlauf)."). `validateState` (§5) guards loads.
- **Rotation / split screen:** generic re-layout. Portrait ↔ landscape changes the top row into the side stacks.
- **Reduced motion / Animationen aus:** generic. The hint busy pulse is static when reduced.
- **Large print:** generic tuning. Columns compress earlier; at 320 px the minimum step is ≈ 18.6 px, which still fits ≈ 23 cards.
- **Left-hand mode:** generic mirroring (§11).
- **4-colour suits:** generic card faces. Foundation ghosts are monochrome on purpose.
- **Option change mid-game:** applies next game; an unstarted game is re-dealt with the same number (also when the
  change was made on the start page and the unstarted deal was saved).
- **Corrupted save:** a saved seed outside `dealRange` (e.g. "Nr. 0") starts a new deal instead of resuming.
- **"Spiel wählen" while a game runs:** the existing confirm "Neues Spiel?" first.
- **Hint while a solve runs:** a second tap does not start a second solve. It waits for the same promise.
- **Leaving the screen during a solve:** `GameScreen.destroy()` → `client.cancel()`.
- **Won state:** hints, drops and taps are blocked (generic).
- **Deal 11982 (and the other 7):** playable via "Spiel wählen". The hint says it is not solvable.

---

## 17. German strings (new, verbatim, `de.ts`)

```ts
hud.dealTag: (n: string) => `Nr. ${n}`,
bar.hintBusy: 'Suche Tipp …',
menu.chooseDeal: 'Spiel wählen …',
chooseDeal: {
  title: 'Spiel wählen',
  text: (min: string, max: string) => `Gib eine Spielnummer von ${min} bis ${max} ein. Dieselbe Nummer ergibt immer dieselbe Verteilung.`,
  label: 'Spielnummer',
  placeholder: 'z. B. 617',   // not the famous unsolvable deal
  play: 'Spielen',
  random: 'Zufällige Nummer',
  cancel: 'Abbrechen',
  invalid: (min: string, max: string) => `Bitte eine Zahl von ${min} bis ${max} eingeben.`,
},
toast.tooMany: (n: number, toEmpty: boolean) =>
  toEmpty ? `Auf eine leere Spalte nur ${n} ${n === 1 ? 'Karte' : 'Karten'} auf einmal.`
          : `Nur ${n} ${n === 1 ? 'Karte' : 'Karten'} auf einmal – mach Zellen oder Spalten frei.`,
toast.noSuchDeal: (min: string, max: string) => `Diese Spielnummer gibt es nicht (${min} bis ${max}). Hier ist ein zufälliges Spiel.`,
hint.unsolvable: 'Von hier aus ist die Partie nicht mehr lösbar – nimm ein paar Züge zurück.',
hint.unsolvableDeal: 'Diese Verteilung ist nicht lösbar – starte ein neues Spiel.',
settings.leftHanded: 'Linkshänder-Modus (Spielfeld gespiegelt)',   // changed from "(Stapel rechts)"
```
Game-side strings (in `games/freecell/`): title "FreeCell", description, option label "Freie Zellen", choices
"4 (klassisch)", "3", "2", the option note (§4), variant labels "4 Zellen" / "3 Zellen" / "2 Zellen", pile labels
(§5). Numbers in UI strings use `formatDealNumber` (dot grouping).

---

## 18. Tests and acceptance

Engine (unit, owned by the engine builder):
- `freecell-deal.test.ts`: golden #1 (all 8 columns), #617, #11982, #1000000 (§3.2); determinism; 7/7/7/7/6/6/6/6;
  all face up; `pileIds` for 4/3/2 cells; `randomSeed` never returns `UNSOLVABLE_4` for 4 cells (seeded rng with
  forced hits) and stays within 1…1 000 000.
- `freecell-rules.test.ts`: a rules table for `canPickUp`/`canDrop`/`isLegal` (runs, colours, capacity with E/F
  combinations incl. halving on an empty target, source column not counted, cells, fixed-suit foundations, no take-back,
  no cell→cell); `whyNot` cases (drag and tap); `tapAction` priorities (each branch of §7.2, King vs non-King, whole
  column); safe rule cases incl. the extended clause; `autoMove` order; `canAutoComplete`; `isWon`; `validateState`;
  `normalizeOptions`/`variantKey`/`variantLabel`; `isStuck` (real stuck position → true; position with a reachable
  foundation move → false; budget exhaustion → false).
- `freecell-playout.test.ts`: a copy of `playout.test.ts` for FreeCell: random legal playouts on many seeds × options ×
  autoplay policies; invariants after every move (cards conserved, `validateState`, foundation order); exact undo/redo
  round trips; save → load (replay) equality.
- `freecell-solver.test.ts`: deals 1…100 (4 cells) solved, each within `maxNodes 200_000`, and every returned plan
  replays to a win; 11982 and 146692 → `unsolvable` within 200k; small budget → `unknown`; mid-game states (after 20
  random safe moves) solved or proved; 3 cells deals 1…20 give no wrong result (each `solved` plan replays). The whole
  file stays under 15 s in CI; a slow 1…1000 sweep only runs with `FC_SLOW=1`.
- `freecell-layout.test.ts`: `computeLayout` (shared, pure) at 320×552, 360×634, 412×809 (≥ 36 / 40 / 46 px),
  660×360 (≥ 54 px), 712×1032; all slots inside the board; a 19-card column keeps the minimum overlap or shrinks
  within bounds; left-hand mirror; cells and foundations don't overlap columns.

Shared (unit, owned by the shared builder): `dealStaggerFor`; `resolveDrop`; `dealTicks` count; `adoptPlan`
(valid / invalid plan, follow after autoplay); the solver client fallback with a fake module (no Worker in node);
`emptyHint` slot rendering is covered by E2E later. Klondike E2E must stay green unchanged.

Integration (E2E, later): `tests/e2e/freecell.spec.ts`: launcher tile → play; deal #1 layout via `state()`;
drag a run within capacity; refused long run → toast text; tap priorities; free cell use; undo of a supermove in one
step; hint shows a ghost (deal #1) and the unsolvable toast for #11982; "Spiel wählen" dialog (valid, invalid, confirm
while running); HUD "Nr. 1"; auto-complete pill on a near-won injected state; win → rosette → sheet; reload resumes;
landscape and tablet screenshots (deviceScaleFactor 2); `audit()` empty after interruptions; launcher "Weiterspielen"
preview for FreeCell.

---

## 19. Build plan: file ownership for two parallel builders, then integration

Both builders work in the same working tree at the same time. Neither commits, pushes, switches branches or touches
the legacy root app. Scratch files go to `/tmp/claude-0/s/787126080508/scratchpad/fc/<stage>/`.

### 19.1 Ownership

| Builder | Owns (may create/edit) | Must not touch |
|---|---|---|
| ENGINE | `app/src/games/freecell/**` (new), `app/tests/unit/freecell*.test.ts` (new), `app/tests/unit/freecell-helpers.ts` (new) | everything else (no shared file, not `registry.ts`, not `types.ts`, not `helpers.ts`) |
| SHARED | all of `app/src/**` outside `games/freecell/`, `app/tests/unit/**` except `freecell*`, `app/vite.config.ts`, `app/README.md`, `app/src/styles/**`, `app/index.html` (only if needed) | `app/src/games/freecell/**`, `freecell*` tests, `registry.ts` gets **no** FreeCell entry yet, no import of freecell anywhere |

### 19.2 Shared API the FreeCell module codes against (exact)

The SHARED builder adds these. The ENGINE builder mirrors them **locally** in `games/freecell/compat.ts` with
identical shapes, so both compile independently. At integration the local copies are deleted and imports point to
`games/types.ts` / `engine/pile.ts`.

```ts
// games/types.ts (additions)
export interface SolveBudget { maxNodes: number; maxMs?: number }
export type SolveResult =
  | { status: 'solved'; moves: Move[]; nodes: number }
  | { status: 'unsolvable'; nodes: number }
  | { status: 'unknown'; nodes: number };
export type MoveRefusal = { code: 'capacity'; max: number; toEmpty: boolean };
export interface DealRange { min: number; max: number }

interface GameModule<O> {
  // … existing …
  /** Numbered deals: seed = game number; enables the HUD number and Menu → "Spiel wählen". */
  dealRange?: DealRange;
  /** Seed for "Neues Spiel" (default: engine randomSeed()). Must lie in dealRange if set. */
  randomSeed?(o: O, random: () => number): number;
  /** Pure, synchronous solver; runs in the solver worker (or main thread with a small budget). */
  solve?(s: GameState, o: O, budget: SolveBudget): SolveResult;
  /** Why a tap (to = null) or a drop on `to` is refused, if there is a reason worth telling. */
  whyNot?(s: GameState, from: PileId, index: number, to: PileId | null, o: O): MoveRefusal | null;
}
// isStuck doc: "runs after every move: keep it under ~5 ms (bounded search)".

// engine/session.ts (additions)
planHint(): Move | null;                    // plan part of hint(), split out
adoptPlan(moves: Move[]): Move | null;      // validate by simulation, store as the hint plan, return moves[0]

export interface GameShelf {
  // … existing …
  /** Optional empty slots drawn in the tile art (positions in card widths, like ShelfCard). */
  artSlots?: readonly { x: number; y: number; kind: 'cell' | 'foundation'; suit?: Suit }[];
}

// engine/pile.ts (additions)
emptyHint?: 'A' | 'K' | 'recycle' | 'none' | 'cell' | 'suit';
/** For emptyHint 'suit': the suit whose symbol the empty slot shows. */
suit?: Suit;
```

The ENGINE builder's local mirror (`games/freecell/compat.ts`):
```ts
export interface FreeCellHooks<O> { dealRange: DealRange; randomSeed(o: O, random: () => number): number;
  solve(s: GameState, o: O, budget: SolveBudget): SolveResult;
  whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: O): MoveRefusal | null }
// layout casts until integration:
export const HINT_CELL = 'cell' as string as PileSpec['emptyHint'];
export const HINT_SUIT = 'suit' as string as PileSpec['emptyHint'];
export function withSuit(p: PileSpec, suit: Suit): PileSpec { return Object.assign(p, { suit }); }
```
`index.ts`: `export const freecell: GameModule<FreeCellOptions> & FreeCellHooks<FreeCellOptions> = { … }`.
`shelf.ts`: `GameShelf & { artSlots: … }`.

### 19.3 Gates while running in parallel
- ENGINE: `npx tsc --noEmit -p tsconfig.engine.json`, `npx tsc --noEmit -p tsconfig.json` (ignore errors only in files
  the SHARED builder is editing at that moment; re-run), `npx vitest run tests/unit/freecell` (all green). It does not
  run E2E or build; it must not leave its files in a non-compiling state between edits.
- SHARED: `npm run check`, `npm test`, `npm run build`, `npm run e2e -- --trace off` (all Klondike E2E green
  unchanged). Errors that come only from `src/games/freecell/**` or `tests/unit/freecell*` belong to the ENGINE builder
  and are reported, not fixed.

### 19.4 Integration stage (after both)
1. `registry.ts`: add the FreeCell entry (§13). `registry.test.ts` then checks shelf ↔ module automatically.
2. Delete `games/freecell/compat.ts`. Import `SolveBudget`, `SolveResult`, `MoveRefusal`, `DealRange` from
   `../types`. Use `emptyHint: 'cell' | 'suit'` and `suit` directly; `artSlots` from `GameShelf`. The module type
   becomes plain `GameModule<FreeCellOptions>`.
3. E2E: `tests/e2e/helpers.ts` `openGame(page, deal, game = 'klondike')` (the existing helper got the optional
   parameter); new `tests/e2e/freecell.spec.ts` (§18);
   extend the `look.spec.ts` screenshots with FreeCell portrait/landscape/tablet (deviceScaleFactor 2) and check by eye
   (cell wells, suit ghosts, 36 px cards readable at 320 px).
4. Performance check on a throttled page (CPU ×4): hint on deal #1 < 300 ms; pre-solve does not drop frames during
   drags (it runs in the worker); `launcherRenderMs()` still < 50 ms with two tiles.
5. Docs: `app/README.md` (layout list, `games/freecell/`, solver worker), `docs/ROADMAP.md` Phase 4 status.
6. All four gates green.

Done at integration, beyond the list: the statistics sheet gets a game switch on top (`data-setting="stats-game"`,
label `t.stats.game`) when more than one game is registered, and Settings opened from the start page shows one rules
section per game (so "Freie Zellen" is reachable without starting FreeCell). Tile-art cards drop their hidden
big-card picture group, which keeps `launcherRenderMs()` under 50 ms with FreeCell's three court cards in the art.
Klondike E2E selectors that clicked "the" play button now name the Klondike tile.

### 19.5 SHARED work items (referenced as S1…S20 in §1)

| ID | Files | Work |
|---|---|---|
| S1 | `games/types.ts` | Types and hooks of §19.2; doc comment on `isStuck` cost |
| S2 | `engine/pile.ts` | `emptyHint` += `'cell' \| 'suit'`, `suit?: Suit` (`mirrorLayout` keeps `suit`) |
| S3 | `render/board-view.ts` (`ensureSlots`), `styles/board.css` | Slots get `data-kind` and `data-hint`; `'suit'` → ghost `<svg class="ghost"><use href="#s{n}"/></svg>`; `'cell'` → tray glyph; well/ghost styles, large print, forced colours (§12) |
| S4 | `render/board-view.ts` | `RenderOptions.dealOrigin?: { x: number; y: number }`: like `dealFrom`, but from a point (face down, small random tilt) |
| S5 | `render/motion.ts` | `MOTION.dealMaxSpread = 900`; `dealStaggerFor(n) = min(MOTION.dealStagger, round(dealMaxSpread / n))` (28 → 24, 52 → 17); unit test |
| S6 | `app/game/game-screen.ts` (`deal()`) | No stock → `dealOrigin` (§15); stagger from S5; `feedback('deal', { context: 'deal', count: dealt.length })` |
| S7 | `app/feedback.ts`, `app/feedback-player.ts`, `fx/synth.ts`, `fx/sound.ts` types | `FeedbackDetail.count?`, `SynthParams.count?`, `dealTicks(p.count ?? 28)`; unit test |
| S8 | `app/game/game-screen.ts` | `newSeed(opts)` = `game.randomSeed?.(opts, Math.random) ?? randomSeed()`, used in `start()` and `newGame()`; a URL deal outside `game.dealRange` → toast `toast.noSuchDeal` + random deal |
| S9 | `app/game/game-screen.ts` (`updateUi`) | HUD tag for games with `dealRange` (§0 D11) |
| S10 | `app/game/game-screen.ts` (`openMenu`), `app/shell/dialogs.ts` if an input needs support, `styles/app.css` | "Spiel wählen …" button and dialog: input `type=text inputmode=numeric enterkeyhint=go autocomplete=off`, inline error (`aria-live`), "Zufällige Nummer" fills `newSeed`, "Spielen" → `parseDealNumber` + range → (confirm if in progress) → `newGame(n)`; `data-dialog="choose-deal"` |
| S11 | `input/board-input.ts`, `app/game/game-screen.ts` | `InputHost.refused?(from, index, to: PileId \| null)`: called after a failed drop (`to` = pile under the card, by `dropTarget` over all piles but the source). GameScreen `refused()` and the tap-shake path call `game.whyNot` → `toast(t.toast.tooMany(max, toEmpty))` + shake |
| S12 | `render/layout-engine.ts`, `input/board-input.ts` | `resolveDrop(L, targets, rect, prevHot): PileId \| null` = `magnetTarget(...).pile` ?? forgiving foundation rule (§7.4); used by preview and drop; unit tests (Klondike: 5♥ dropped on the ♠ foundation pile plays to the ♥ foundation) |
| S13 | `src/solver/worker.ts`, `src/solver/client.ts` (new), `vite.config.ts`, `engine/session.ts`, `app/game/game-screen.ts`, `styles/app.css` | §9.2–9.3: worker + client + fallback, `worker.format 'es'`, `planHint()`/`adoptPlan()`, async hint flow, busy state, LRU cache, pre-solve, cancel on destroy/new game |
| S14 | `app/i18n/de.ts` | Strings of §17 |
| S15 | `app/shell/launcher.ts`, `render/mini-board.ts`, `styles/launcher.css` | Draw `shelf.artSlots` as slot outlines in the tile art (fixed box, no layout shift); mini-board slot class `ms ms-<kind>` with a darker cell fill |
| S16 | `app/i18n/de.ts` | `settings.leftHanded` → "Linkshänder-Modus (Spielfeld gespiegelt)" |
| S17 | `tests/unit/*` (not `freecell*`) | Unit tests for S5, S7, S12, S13 (`adoptPlan`, `planHint`, client fallback with a fake module), S8 (`newSeed` with a fake module) |
| S18 | `tests/e2e/*` | Klondike E2E unchanged and green; optional E2E for the forgiving foundation drop in Klondike |
| S19 | `app/game/game-screen.ts:262` | Optional: `pileOfKind('waste')` instead of `s.piles.waste` |
| S20 | `app/README.md` | "Adding a game": the new hooks, `src/solver/`, slot hints, `artSlots` |

---

## Appendix A: prototype measurements (scratch, not shipped)

A plain-JS prototype (string keys, object clones, no optimisation) of exactly §9.1 ran in node 22 on the build
machine:

| Set | Budget | Solved | Unknown | Unsolvable | Median nodes | p90 | p99 | Max | Median solution length |
|---|---|---|---|---|---|---|---|---|---|
| deals 1…1000, 4 cells, w 0.5 | 200k | 999 | 1 (#738, solved at 276k) | 0 | 461 | 2 462 | 13 780 | 96 949 | 49 moves |
| deals 1…1000, 4 cells, w 0.2 | 200k | 997 | 3 | 0 | 396 | 2 732 | 24 664 | 138 079 | 56 |
| deals 1…300, 3 cells, w 0.2 | 200k | 294 | 3 | 3 | 1 044 | 9 047 | 78 307 | 183 143 | 60 |
| deals 1…100, 2 cells, w 0.5 | 200k | 84 | 2 | 14 | 1 498 | 11 028 | 40 767 | 178 122 | 53 |

The prototype averaged 25 ms per deal (worst 2.9 s for a 97k-node outlier). The 8 known unsolvable deals were all
proved within 68k states (§3.2). The prototype stores about 1.1–3 states per expanded node. Hence the memory cap
`4 · maxNodes` and the typed-array parent store.

---

## 20. Review fixes and polish (after integration)

Two reviews (rules/robustness and UX) of the integrated build. Fixed, each with a regression test that failed before:

| Finding | Fix | Test |
|---|---|---|
| "Immer" + hints lost solvable deals (78 of 423) | FreeCell `autoMove` plays only safe cards for "Immer" too (§0 D8) | `freecell-hints.test.ts`, E2E "Immer" deal 20 / 2 cells |
| Start-page settings did not reach an untouched saved deal | `resumeChoice()` → re-deal the same number with the new rules | `shared-hooks.test.ts`, E2E |
| Saved seed 0 resumed as "Nr. 0" | `resumeChoice()` → new deal when the seed is outside `dealRange` | `shared-hooks.test.ts` |
| Reduced motion / Animationen aus: a win by tap closed the win sheet at once (Klondike too) | `Dialogs`: a backdrop click closes only if the press also started on the backdrop | E2E reduced motion |
| A tap moved a whole column into another empty column | `tapAction` null = refuse (§7.2) | E2E + `freecell-rules.test.ts` |
| Landscape cards shrank to 34 px | `LayoutSpec.fill` (§11) | `freecell-layout.test.ts` |
| Dark scheme: full cells looked like full foundations | `--cell-tray` plate (§12) | screenshots |
| #11982 after one move: "nimm ein paar Züge zurück" | `knownUnsolvable` hook + cached start-board proof (§9.2) | E2E |

Polish: the win sheet of a numbered deal says "Spiel Nr. 617 gelöst" and offers
"Nächstes Spiel (Nr. 618)" (skips `knownUnsolvable` deals, `nextDeal()`); the very first win of a game says "Dein erster
Sieg in FreeCell!" instead of "Neue Bestzeit!" + "So wenige Züge wie noch nie!"; the summary reads "In 0:37 Min. mit 96
Zügen"; the "Weiterspielen" card names the deal like the HUD ("Nr. 617", `GameShelf.numbered`); the `excess` mark while
dragging (§7.1); a lone bottom King and non-run cards refuse a tap with a shake; autoplay cascades speed up to 70 ms per
card after the fifth; left-hand mode keeps ♠ ♥ ♣ ♦; a centred dialog with a text field sits in the upper part of the
screen (the Android keyboard only overlays the page); tile art cell slot at y 1.5.

Not done because it conflicts with the card art: a wider portrait fan (§11). Deferred: pre-solving "Neues Spiel" deals with 3 / 2 cells to skip unsolvable ones (proofs take up to ~85k nodes, so it
needs an async deal path; the option note now says "mit 2 Zellen nur etwa 4 von 5"); an action button on the capacity
toast; suit ghosts in the launcher preview's empty foundations. Done later ("Feinschliff", below): "Zurück bis lösbar"
and the natural first hints.

### 20.1 "Zurück bis lösbar" (Feinschliff)

Microsoft's collection only says a game cannot be won. Here, when a hint PROVES the board lost and the deal is not
(not `knownUnsolvable`, the dealt board not proved lost in the cache, something to undo), the toast "Von hier aus ist
die Partie nicht mehr lösbar – nimm ein paar Züge zurück." has the button **"Zurück bis lösbar"**. A tap keeps the
toast (`ToastAction.keep`) and turns the button into "Suche …" (`aria-busy`, the hint button's pulse). The search
walks the undo history newest first; each earlier board is solved in the worker with the pre-solve budget (50k nodes /
1 s, cached per board like every solve), the whole search at most 4 s (`GameScreen.backMaxMs`). The first board that
can still be won ends it: the moves are undone as ordinary undo entries (`GameSession.undoMany`, so "Vor" replays
them one by one and the move counter follows), the toast says "2 Züge zurückgenommen – von hier aus ist die Partie
lösbar." and that board's hint (its solution is cached) shows once the cards are back. An `unknown` board (budget out)
is skipped, so the target is the newest board PROVED solvable. Nothing in time → "Auf die Schnelle keine lösbare
Stellung gefunden – nimm selbst ein paar Züge zurück.", nothing undone; the walk reaches the dealt board and proves it
lost → "Diese Verteilung ist nicht lösbar – starte ein neues Spiel.". Every board change, a new hint, a sheet (it
closes the toast) and leaving the game end the search (`stopSolver` cancels the worker); every await checks the board
version, so nothing is undone late. The flow is generic (any game whose `solve` can prove "unsolvable").

E2E (`freecell.spec.ts` "Zurück bis lösbar", portrait): deal #1 after eight moves that lose it at move 7 (but leave
it not stuck) → the button undoes exactly to move 6 (piles, HUD, undo 6 / redo 2), its hint shows, "Vor" twice gives
the lost board back; the toast goes with the next undo; a move in the same moment as the tap, and leaving the game
during the search, undo nothing (the save keeps its 8 moves); a cap of 0 says "nichts gefunden"; #11982 and a 2-cell
deal whose start board is proved lost (#57) get no button, and on #57 the walk ends with "Diese Verteilung …".

### 20.2 Natural first hints (Feinschliff)

The best-first solver happily parks four cards in the free cells first (deal 4: 8♠, 7♥, 8♦, 4♥ into all four cells
after A♦). People play a card home, build on the columns, and use a cell last. The module's `solve` is now
`solveNatural` (solver.ts): it solves as before, then walks the first `NATURAL_STEPS` = 10 moves of the plan. Where
the plan's move is less natural than another legal move (`moveNature`: 0 home, 1 cell → column, 2 a whole run onto a
column, 3 into an empty column, 4 part of a run, 5 into a cell), the more natural moves are tried, best first (nature,
then the heuristic): a move the plan makes later anyway is simply played first when the reordered plan still wins (no
search); otherwise up to 3 candidates get a bounded search (≥ 1 000 nodes, 2 × the first solve) and the first one
proved solvable is taken, its search's plan continuing. All of it costs at most `NATURAL_NODES` = 12 000 nodes in all
(a hard deal whose plain solve needs more keeps its own plan) and stays inside the request's budget and time. The
result is always a complete, loop-free plan (a board met twice is cut out, so `planHint` never cycles); `unsolvable`
and `unknown` are exactly those of `solve`.

Measured (scratch, hint-follower as `freecell-hints.test.ts`, autoplay "safe" unless named, average number of
occupied free cells after each of the first 10 hinted moves):

| Set | Before (plain plan) | After (natural) | First hint into a cell (before → after) |
|---|---|---|---|
| deals 1…30, 4 cells | 2.71 | 1.24 | 11 → 4 |
| deals 1…100, 4 cells | 2.83 | 1.11 | 45 → 10 |
| deals 1…30, 4 cells, autoplay off / "Immer" | 2.32 / 2.71 | 1.04 / 1.24 | 11 → 4 |
| deals 1…30, 3 cells | 2.12 | 1.16 | 11 → 5 |
| deals 1…30, 2 cells | 1.44 | 0.92 | 6 → 2 |

The follower wins every deal it won before (4 cells: all 100; 3 cells: all but #12, `unknown` at 200k for both; 2
cells: all but #1, #9 (`unknown`) and #6, #21, #25 (unsolvable)). Plans get slightly longer (deals 1…30: 2 884 instead
of 2 783 moves in all). Cost: 4 cells, deals 1…100, 981 → 4 500 nodes on average (3 → 15 ms in node), worst 12 000.
Hint latency at 4× CPU throttling in Chromium (deals 1…12, a fresh page, no pre-solve yet): 50 → 75 ms on average,
worst 110 → 120 ms; after an own move that leaves the plan 20 → 35 ms (worst 60 → 65 ms). The busy state (150 ms) did
not show in any measured hint (two runs of 24 per build); most hints come from the pre-solve cache anyway. Tests:
`tests/unit/freecell-natural.test.ts` (deals 4, 5, 9, 13 start with a cell in the plain plan and not in the natural
one; the chosen move keeps the board solvable; fewer cells over deals 1…8; proofs and unknowns unchanged).

### 20.3 Fix round after the reviews (Feinschliff)

- **Not one run:** a tap on, or a drag of, two or more column cards that are not one descending run in alternating
  colours shakes and says "Nur absteigende Folgen in wechselnden Farben lassen sich zusammen verschieben." (`whyNot`
  code `notRun`, only with `to = null`; a drop never gets it). The drag says it once the press is no longer a possible
  slipped tap, before the finger lifts, like Spider's mixed suits.
- **No time-out on "Zurück bis lösbar":** a hint answer with a button stays until the next board change, hint, sheet or
  leaving the game (it used to go after 6 s): no decision against the clock (freecell.spec "no time-out").
