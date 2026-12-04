# Game catalogue for the Solitaire Collection

Context checked: `/home/user/solit-r-collection/klondike/index.html` already has a seeded RNG (`rng(seed)` mulberry32), JSON-snapshot undo (`snap()`, max 300), a one-move hint (`findMove()`), auto-finish (`autoRun()`) and localStorage persistence. Everything below counts as "beyond Klondike" relative to that.

Win rates are approximate figures from published solver studies and community estimates. They vary with the exact rule options. Plan: measure our own rates with the offline solver (see section 3) and show them in the app ("~X % of deals are winnable").

---

## 1. Shared engine (do this before game #2)

Refactor Klondike into `engine/` ES modules (still no build step: `<script type="module">`). Each game then becomes a declarative **game definition** plus a few rule functions.

| Feature | Needed by |
|---|---|
| Card ids `0..n*52-1` with a `deck` index (104-card double deck) | Spider, Forty Thieves |
| Pile types: `stock`, `waste`, `foundation` (base rank, by suit or any, wrap K→A, build up or down), `tableau` (face-down/up, fan direction), `cell`, `reserve`, `discard` (removed runs or pairs) | all |
| Move validators: single card; valid sequence (alt-colour / same-suit / any suit); **any face-up group** (Yukon-style); **supermove capacity** `(freeCells+1) * 2^emptyCols` (halve it when the target is an empty column) | FreeCell, Spider, Yukon, Scorpion |
| **Coverage graph** (`blockedBy[]` per position, card is free when all blockers are gone) | Pyramid, TriPeaks |
| Tap-to-waste mechanic (±1 rank, optional K↔A wrap) | TriPeaks, Golf |
| Tap-to-pair mechanic (sum = 13, K alone) | Pyramid |
| Stock actions: draw N to waste; **deal one card to every column** (with "no empty column" rule as an option); limited/unlimited recycles; **gather-shuffle-redeal** | Spider, Scorpion, Easthaven, La Belle Lucie, Gaps |
| Run auto-removal (K→A same suit leaves the tableau) | Spider family |
| Safe auto-play to foundations (FreeCell rule: a card is safe if both opposite-colour cards of rank−1 are already up) | FreeCell, Yukon, Canfield |
| Scoring plug-ins: standard, Vegas-style, **streak multiplier** | Klondike, TriPeaks, Golf |
| Diff-based undo (move records instead of full JSON snapshots); keeps undo unlimited and cheap for 104 cards | all |
| Generic **hint** = enumerate legal moves, then rank them with per-game heuristic weights | all |
| Generic **solver** (DFS/IDA*/best-first with canonical state hash, transposition table, node/time budget) in a **Web Worker** | all |
| Responsive layout engine: column count drives card width; compact "large-index" card face for narrow cards (~34–40 px) | Spider, Forty Thieves, Scorpion |

**"Winnable deals" strategy.** Do not solve on the phone at deal time. Instead, a dev-only Node script (`tools/gen-seeds.mjs`) imports the same engine modules, solves seeds and writes `deals/<game>-<variant>.json` (for example 2,000 verified seeds, ~15 KB). Commit those files, so GitHub Pages still needs no build step. The in-browser worker solver is only used for "Is this game still winnable?" and for a "solve from here" hint, with a time limit of ≤1.5 s. Hidden-card games are solved with full information ("winnable if played perfectly"), which is the standard definition.

---

## 2. Game-by-game catalogue

Legend: **Fit** = portrait phone fit (360–412 CSS px wide). **Impl** = effort for rules / hints / solver (S/M/L). **Solver** = whether a fast in-browser solver is feasible.

### FreeCell
- **Rules:** 1 deck, all face up, 8 columns (4×7, 4×6). There are 4 free cells (1 card each) and 4 foundations (A→K by suit). Tableau builds down in alternating colours. You move one card at a time, but a sequence can move if it fits the supermove capacity. Any card may go into an empty column. You win when all 52 cards are on the foundations. **Options:** 1–4 free cells; Baker's Game (build by same suit); Eight Off (8 cells, same suit, empty column takes King only).
- **Fit:** Very good. Top row has 4 cells + 4 foundations (8 slots), and 8 columns give ~44 px cards. Long columns need adaptive vertical compression.
- **Win rate:** ~99.99 % of deals solvable (4 cells). Skilled humans win 80–95 %. Baker's Game ~75 % solvable.
- **Impl:** Rules S, hints M, solver S–M (well-studied; atomic moves plus auto-play; solves in milliseconds).
- **Solver:** Yes, very fast.
- **Engine needs:** Cells, supermove calculation, safe auto-play, "all face up" deal.

### Spider (1 / 2 / 4 suits)
- **Rules:** 104 cards. For 1 or 2 suits, use 8 or 4 copies of the suits. There are 10 columns: the first 4 get 6 cards, the rest 5, top card face up (54 cards). The stock of 50 cards gives 5 deals of 10 cards (one per column). Any card may be placed on a card one rank higher, regardless of suit, but only same-suit descending runs move as a unit. A complete K→A same-suit run is removed automatically. Any card or valid run may go into an empty column. Classic rule: no stock deal while a column is empty (offer it as an option). You win when all 8 runs are removed. **Options:** suits 1/2/4; "relaxed" (deal allowed with empty columns); unlimited undo or not.
- **Fit:** Good with care. 10 columns give ~36 px cards, so the large-index face is mandatory. Show the stock as a stacked pile bottom-right with dot indicators for remaining deals, and completed runs as small badges.
- **Win rate:** 1 suit: virtually all deals winnable, humans >90 %. 2 suits: most deals winnable, good players with undo ~50–80 %. 4 suits: experts with undo ~30–50 %, casual players <10 %.
- **Impl:** Rules M, hints M (prefer same-suit joins and reveals), solver M (1 suit) to L (4 suits; huge branching, hidden cards).
- **Solver:** 1 suit yes. 2 suits mostly within budget. 4 suits only offline (precomputed seeds).
- **Engine needs:** 104-card deck, deal-to-all-columns stock, run auto-removal, same-suit-run movability, compact cards.

### Spiderette
- **Rules:** 1 deck, Spider rules, but a Klondike-shaped deal (7 columns of 1..7 cards, top face up). The 24-card stock deals 7 at a time (the last deal has 3). You win with 4 runs removed.
- **Fit:** Very good (7 columns, same widths as Klondike).
- **Win rate:** Hard: humans ~10–25 %, solvers considerably higher.
- **Impl:** S once Spider exists. **Solver:** Yes (smaller than Spider).
- **Engine needs:** Same as Spider. Nearly free as a Spider variant.

### Pyramid
- **Rules:** 28 cards in a 7-row pyramid. Each card is covered by the two cards below it, and the bottom row is free. The other 24 cards form the stock, which you draw one at a time to the waste. Remove two free cards (pyramid, stock top, waste top) whose ranks sum to 13 (A=1, J=11, Q=12); a King is removed alone. **Options:** 0 / 1 / 2 recycles (2 is common); win condition "clear the pyramid" (default) or "remove all 52"; Relaxed (a card covered only by its partner may pair with it).
- **Fit:** Excellent. The pyramid is 7 wide at the bottom (~50 px cards, overlap 50 % vertically), with stock and waste below it, near the thumb.
- **Win rate:** Strongly depends on recycles. With 2 recycles, clearing the pyramid is roughly 20–40 % solvable. Casual human rate is ~10–20 %.
- **Impl:** Rules S, hints S (list all valid pairs, prefer pairs that uncover more cards), solver M (state = removed bitmask + stock position + pass; memoised DFS is quick).
- **Solver:** Yes, fast.
- **Engine needs:** Coverage graph, tap-to-pair selection UI (select first card, second tap resolves), pair-sum rule.

### TriPeaks
- **Rules:** 28 cards in 3 overlapping peaks: rows of 3 / 6 / 9 / 10, bottom row of 10 face up, the rest face down until uncovered. One card starts the waste and 23 stay in the stock. Move any free tableau card to the waste if it is exactly ±1 rank from the waste top (K↔A wrap by default, option off). If you can't, draw from the stock (no recycle). You win when all 28 tableau cards are cleared. **Scoring:** a streak counter (chain length without drawing gives an escalating bonus), a peak-clear bonus, and a bonus for unused stock cards. **Options:** wrap on/off, show all cards face up ("open" mode).
- **Fit:** Very good. Width is 10 cards half-overlapping horizontally (~64 px cards at 50 % overlap), with stock and waste at the bottom.
- **Win rate:** With full information and wrap, roughly 85–95 % winnable. Humans see hidden cards, so ~30–60 %.
- **Impl:** Rules S, hints S, solver S–M.
- **Solver:** Yes, fast (small state).
- **Engine needs:** Coverage graph with face-down-until-free, tap-to-waste, streak scoring, satisfying chain animation (our own design).

### Golf
- **Rules:** 7 columns of 5 face-up cards (35). One card starts the waste and 16 stay in the stock (17 total incl. waste start, depending on convention). Move the top card of any column to the waste if it is ±1 rank from the waste top. Classic: no wrap, nothing may be played on a King (option: K→A / A→K allowed). If you can't play, draw one card from the stock (no recycle). You win when all 35 tableau cards are cleared. Score is the cards left in the tableau (lower is better), with an optional 9-"hole" round mode with a cumulative score (nice, original framing).
- **Fit:** Excellent (7 short columns of 5).
- **Win rate:** Roughly 30–45 % solvable depending on the King rule. Humans ~10–25 %.
- **Impl:** S/S/S once TriPeaks exists. **Solver:** Yes, trivial.
- **Engine needs:** Same as TriPeaks (tap-to-waste).

### Yukon
- **Rules:** Klondike-shaped deal (7 columns, column i has i face-down cards under 1 face-up card). The remaining 21 cards are dealt face up onto columns 2–7 (4 each). There is no stock. You may move **any face-up card together with all cards on top of it** (the group does not need to be in order) if that card goes onto a card one rank higher of the opposite colour. Empty column: King (with its group) only. Foundations A→K by suit. You win when all 52 cards are on the foundations.
- **Fit:** Very good (7 columns; columns get long, so compression is needed).
- **Win rate:** Most deals are winnable with perfect play (estimates ~80–90 %). Humans ~20–40 %.
- **Impl:** Rules S (reuse Klondike), hints M, solver M (large branching, no stock).
- **Solver:** Yes with budget. Precompute for "winnable" mode.
- **Engine needs:** Any-face-up-group moves.

### Russian Solitaire
- **Rules:** Yukon, but you build down **by same suit**.
- **Fit:** Same as Yukon.
- **Win rate:** Much harder: humans ~5–15 %, solvers well below Yukon.
- **Impl:** Free as a Yukon variant. **Solver:** Yes, but deals are harder (offline seeds).
- **Engine needs:** None beyond Yukon.

### Scorpion
- **Rules:** 1 deck, 7 columns of 7. In the first 4 columns the top-most 3 cards are face down, everything else face up. The 3 remaining cards form the stock, which deals one card each onto the first 3 columns in a single deal. You build down **same suit**. You may move any face-up card with everything on top of it (Yukon-style) onto the next-higher card of the same suit. Empty column: King only. Completed K→A same-suit runs stay in or leave the tableau (removing them is the better UX). You win with 4 runs.
- **Fit:** Good (7 columns, long fans).
- **Win rate:** Humans ~10–25 %. Solvers estimate a clear majority is solvable (estimates vary).
- **Impl:** S given Yukon and Spider (run removal). **Solver:** Yes with budget.
- **Engine needs:** Group moves, run removal, single-deal stock.

### Forty Thieves
- **Rules:** 104 cards, 10 columns of 4 face up, 8 foundations (A→K by suit). Build down by suit, one card at a time. Optional rule: sequence moves with empty-column supermove. Empty column: any card. The stock deals one card at a time to the waste, with no redeal; the waste top is playable. You win with all 104 cards on the foundations. **Options:** Lucas (Aces pre-placed, 13×3), 1 redeal.
- **Fit:** Tight. 10 columns plus 8 foundations: put the foundations in 2 rows of 4 or as a compact strip. Columns stay short (4 + few), so it works.
- **Win rate:** Humans ~5–15 %. Solvers ~1/3 to 1/2 depending on rules.
- **Impl:** Rules S, hints M, solver L (104 cards, long games).
- **Solver:** Offline only.
- **Engine needs:** 104 cards, 8 foundations, waste-from-stock without recycle.

### Canfield
- **Rules:** 13-card reserve (top face up). The 4 tableau columns start with 1 card each. One card goes to a foundation and its rank becomes the **base rank** for all 4 foundations, which build up by suit and wrap K→A. Tableau builds down alternating colour, wrapping (A on 2, K on A). Whole columns move as a unit. Empty tableau columns are filled from the reserve (auto) or, once the reserve is empty, from the waste. Stock: draw 3, unlimited recycles (option: draw 1). You win with all 52 on the foundations.
- **Fit:** Excellent (4 columns, large cards).
- **Win rate:** Humans ~25–35 %. Solvers estimate higher (~70 % with full information, draw 3).
- **Impl:** Rules M (base rank, wrap), hints M, solver M.
- **Solver:** Yes with budget.
- **Engine needs:** Variable base-rank foundations, wrap building, reserve auto-fill.

### Baker's Dozen
- **Rules:** 13 columns of 4 face up. Kings are moved to the bottom of their column at deal time. Build down regardless of suit, one card at a time. Empty columns can **not** be filled. Foundations A→K by suit. You win with all 52 on the foundations. **Options:** Spanish Patience (build any suit, empty columns any card), Good Measure.
- **Fit:** Poor as 13 columns. Use 2 rows (7 + 6 columns) of short fans, which works because columns are short.
- **Win rate:** Very high: the vast majority of deals are solvable, humans ~60–80 %.
- **Impl:** S/S/S. **Solver:** Yes, very fast.
- **Engine needs:** Two-row tableau layout, deal post-processing (Kings to bottom).

### La Belle Lucie
- **Rules:** 17 fans of 3 cards plus 1 fan of 1, all face up. Only the top card of a fan moves. Build down by same suit, one card at a time. Empty fans are not refilled. Foundations A→K by suit. 2 redeals: gather the tableau, shuffle, deal again in fans of 3. Classic extra: one "draw" (a buried card may be pulled out once in the last deal). You win with all 52 on the foundations.
- **Fit:** OK. 18 fans in a 3×6 or 4×5 grid of horizontal mini-fans.
- **Win rate:** Humans ~10–20 %. With full information, higher.
- **Impl:** Rules S (redeal adds M), hints S, solver M (redeals are random, so solve within one deal only).
- **Solver:** Only per deal phase.
- **Engine needs:** Fan grid layout, gather-shuffle-redeal.

### Easthaven
- **Rules:** 7 columns of 3 (2 down, 1 up). The 31-card stock deals one card to each of the 7 columns (the last deal has 3). Build down alternating colour. Valid alt-colour sequences move as a unit. Empty column: any card or sequence (option: King only). Foundations A→K by suit. You win with all 52 on the foundations.
- **Fit:** Very good (7 columns).
- **Win rate:** Roughly 50 % solvable (estimates vary). Humans ~25–40 %.
- **Impl:** S (Klondike plus Spider-style stock). **Solver:** Yes.
- **Engine needs:** Deal-to-all-columns stock.

### Gaps / Montana
- **Rules:** All 52 dealt in 4 rows of 13, then the Aces are removed, leaving 4 gaps. Fill a gap with the card of the **same suit, one rank higher** than the card to its left. A gap in the first position takes any 2. A gap right of a King is dead. Goal: each row reads 2→K of one suit. 2 redeals: cards not yet in sequence from the row start are gathered, shuffled and redealt with one gap after each correct run. You win when all 4 rows are complete.
- **Fit:** Bad as 4×13. **Transpose it to 4 columns × 13 rows** of compact horizontal cards, which fits portrait well and is a distinctive, original look.
- **Win rate:** Humans ~5–15 %. Solvers higher per deal.
- **Impl:** Rules S, hints S, solver M (huge state, but moves are few).
- **Solver:** Per deal phase, with budget.
- **Engine needs:** Grid/slot board with no piles, tap-to-fill.

### Clock
- **Rules:** 13 piles of 4 face down: 12 piles in a circle as clock hours plus a centre pile for Kings. Turn the top of the centre pile, put it face up under the pile of its rank and turn that pile's top. Continue until the 4th King appears. You win if all cards get turned before that.
- **Fit:** Perfect (circle).
- **Win rate:** Exactly 1/13 ≈ 7.7 %. **No decisions.**
- **Impl:** S, no hints or solver needed.
- **Engine needs:** None (animation showcase). A low-priority "relax" extra; label it honestly as luck-only.

### Accordion
- **Rules:** Cards are dealt one at a time into a row (option: all face up). A pile may be moved onto its left neighbour or onto the pile **three to the left** if the top cards match in suit or rank. Empty slots close up. You win when everything is in one pile (variant: ≤ N piles as a "score").
- **Fit:** Good as a wrapping grid (row-major, 6–7 per row).
- **Win rate:** Humans <1–5 %. With full information solvers find most deals winnable, but solving is expensive.
- **Impl:** Rules S, hints S, solver L (deep search).
- **Solver:** Offline only.
- **Engine needs:** Linear-sequence board with collapse animation.

### Extra suggestions that fit phones well
- **Simple Simon:** Spider without a stock. 1 deck, 10 columns (8, 8, 8, 7, 6, 5, 4, 3, 2, 1), all face up, Spider rules. Very high solvable rate, fun "pure skill" puzzle. Free given Spider.
- **Seahaven Towers:** 10 columns of 5 face up, 4 cells (2 pre-filled), same-suit building, King-only empty columns. High solvable rate. Free given FreeCell.
- **Aces Up:** 4 columns. Discard a card if a higher card of the same suit is on another column top; empty columns are fillable; deal 4 at a time. You win with only the 4 Aces left. Win rate ~10–20 %. A 30-second quick game; fits phones perfectly.
- **Beleaguered Castle:** Aces pre-placed, 8 columns of 6 open, build down any suit, one card at a time. Pure skill, fast solver.

---

## 3. Summary matrix

| Game | Portrait fit | Approx. win (human / solvable) | Impl. effort | In-browser solver | Key new engine feature |
|---|---|---|---|---|---|
| FreeCell | ★★★★★ | 85 % / 99.99 % | S | fast | cells + supermove |
| Spider 1/2/4 | ★★★★ | 90/60/15 % / ~100/most/? | M–L | 1–2 suits yes, 4 offline | 104 cards, deal-to-all, run removal |
| TriPeaks | ★★★★★ | 45 % / ~90 % | S | fast | coverage graph, streaks |
| Golf | ★★★★★ | 20 % / ~40 % | S | trivial | tap-to-waste (shared w/ TriPeaks) |
| Pyramid | ★★★★★ | 15 % / 20–40 % | S–M | fast | pair-sum, coverage graph |
| Yukon / Russian | ★★★★ | 30 % / ~85 % (Russian far lower) | S–M | budgeted | group moves |
| Scorpion | ★★★★ | 15 % / majority | S | budgeted | group moves + run removal |
| Spiderette | ★★★★★ | 15 % / higher | S | yes | (Spider) |
| Simple Simon | ★★★★ | high / very high | S | yes | (Spider) |
| Canfield | ★★★★★ | 30 % / ~70 % | M | budgeted | base-rank wrap foundations |
| Easthaven | ★★★★★ | 30 % / ~50 % | S | yes | (deal-to-all) |
| Baker's Dozen | ★★★ | 70 % / very high | S | fast | 2-row layout |
| Forty Thieves | ★★★ | 10 % / 30–50 % | M | offline | 8 foundations |
| La Belle Lucie | ★★★ | 15 % / higher | M | per phase | redeal-shuffle |
| Gaps | ★★★★ (transposed) | 10 % / higher | M | per phase | grid board |
| Accordion | ★★★★ | <5 % / most | S (solver L) | offline | linear board |
| Clock | ★★★★★ | 7.7 % (luck) | S | n/a | none |

---

## 4. Recommended order and v1 shortlist

**Build order:** engine refactor (Klondike ported onto it) → FreeCell → Spider → TriPeaks → Golf → Pyramid → Yukon (+ Russian variant) → Scorpion / Spiderette / Simple Simon. Later: Canfield, Easthaven, Baker's Dozen, Seahaven, Forty Thieves, Gaps, La Belle Lucie, Aces Up, Accordion, Clock.

**v1 shortlist (8 games, ranked):**

1. **Klondike (draw 1/3)**: already exists; port it to the engine as the reference implementation.
2. **FreeCell**: the cheapest high-value game. Almost every deal is winnable, so it is ideal for daily challenges and "deal #" sharing. It proves out cells and supermove, and its solver serves as a template for the rest.
3. **Spider (1/2/4 suits)**: the most-played game after Klondike. It forces the 104-card, deal-to-all and run-removal features that later give Spiderette, Simple Simon and Scorpion almost for free. Ship 4-suit "winnable" mode from precomputed seeds.
4. **TriPeaks**: a different genre (casual, streaky, short rounds) that broadens the app's appeal. It introduces the coverage graph and streak scoring, which is where we can make it *nicer* than commercial apps with our own animations and no ads.
5. **Pyramid**: reuses the coverage graph and adds the pair mechanic. Excellent portrait fit; quick games.
6. **Golf**: nearly free after TriPeaks (same tap-to-waste core). An original "9-hole round" mode gives it a distinctive identity.
7. **Yukon (+ Russian as an option)**: a "Klondike for experts" variant with no stock and group moves. Low cost, adds depth for strong players.
8. **Spiderette or Scorpion** (pick one; Spiderette is cheaper, Scorpion more distinctive): low marginal cost after Spider and Yukon, and fills out the "hard" tier.

**Why this set:** it covers the four main mechanic families (builder/stock, open-information/cells, double-deck runs, ±1 or pair removal), so later games are mostly configuration. It matches or exceeds the core catalogue of commercial collections (Klondike, Spider, FreeCell, Pyramid, TriPeaks). Every v1 game fits portrait well, and each has a feasible "winnable deals" mode, either via the in-browser solver or offline seed lists, which keeps deployment on GitHub Pages build-free.

**Leave out of v1:** Clock (no decisions), Accordion (solver cost), and the 13-column games (Baker's Dozen, Gaps) until the alternative layouts (two-row and transposed) are designed.
