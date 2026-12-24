# Quick games: TriPeaks, Golf, Pyramide – specification and integration plan (Phase 6)

Status: spec for the build. Nothing here is code yet. English like the other files in `docs/analyse/`. Every German
UI string is quoted verbatim. Shared strings go into `app/src/app/i18n/de.ts`. Game meta, option and pile labels stay
in `games/<id>/`, the same exception Klondike, FreeCell and Spider use.

The rules of TriPeaks, Golf and Pyramid are public domain. Names of screens, texts, scoring numbers, art, sounds,
hint logic and animations here are our own. Nothing is copied from a commercial app; "TriPeaks" is used only as the
generic name of the game.

`file:line` refers to the tree at the start of Phase 6 (branch `claude/phase-6-schnelle-spiele`, after the Spider
integration). Measurements in §15 and Appendix A come from scratch code under
`/tmp/claude-0/s/787126080508/scratchpad/p6/spec/`. That code is not shipped.

Lessons taken from the FreeCell and Spider reviews (their §20): every hidden-information hint must be provably blind
(property test), "stuck" must never be said when a useful move exists (here: an exact end test), a hinted card must
play when tapped, flights must never pass under resting cards (z budget), the launcher must stay fast (cache, measure
with the real number of tiles), and a saved board must never freeze or resurrect a finished game.

---

## 0. Key decisions (short)

| # | Decision | Why |
|---|---|---|
| D1 | Three games, ids `tripeaks`, `golf`, `pyramid`; titles "TriPeaks", "Golf", "Pyramide". One deck each (`nCards 52`), numbered deals 1…1 000 000 (`dealRange`), seed = number, `shuffledDeckV1(seed, newDeck(1))`, `dealVersion 1`, `rulesVersion 1`. | Same number UI as FreeCell and Spider ("Spiel wählen …", `?deal=`, "Nächstes Spiel (Nr. …)"). |
| D2 | **Positions are piles.** Every place of the pyramid and of the three peaks is its own pile (`p0…p27`) that holds 0 or 1 card. Golf's columns are normal fanned piles (`t0…t6`). A card is free when every pile that covers it is empty. The coverage graph is a static table per game (§2). No new state type, no new effect. | `GameState`, effects, undo, saves, replay and animation stay exactly as they are; only layout, hit-testing and slots learn about overlapping piles. |
| D3 | **TriPeaks:** 3 peaks (rows 3 / 6 / 9 / 10 = 28 cards), only the base row face up; a covered card turns face up in the same move that frees it. One card starts the waste, 23 stay in the stock, no recycle. A free face-up card goes onto the waste when it is one rank higher or lower, **any suit**. Option **Rundlauf** (K↔A) **on by default**. Won when all 28 are gone. | Full-information solvability 97 % with wrap vs 77 % without; a blind hint player wins 50 % vs 19 % (§15). Wrap is the familiar, friendlier default. |
| D4 | **TriPeaks scoring** (always on): the k-th card of a chain scores 10·k; a chain is the run of cards played since the last draw. First and second peak cleared +150 each, third peak (= board cleared) +300 and +50 per stock card left. No penalties. | Rewards long chains, our own numbers, never negative, undo restores it (counters). |
| D5 | **Golf:** 7 columns of 5 face-up cards, one card starts the waste, 16 in the stock, no recycle. The top card of a column goes onto the waste when it is one rank higher or lower. Option "Auf einen König passt": **Dame oder Ass (Rundlauf)** (default) / Nur eine Dame / Nichts (klassisch). Result = cards left in the columns; a cleared board scores −(stock cards left). Lower is better. | Blind play wins 23 % with wrap, 3.8 % with "queen", 1.2 % classic (§15); the classic rule stays one tap away. |
| D6 | **Golf round:** option "Spielart: Einzelspiel / Runde über 9 Löcher". A round is 9 finished deals (any number each); the result of each hole goes onto a scorecard; the total is the round's score. The round lives in its own small record (`round/golf`), not in the save; each hole is a normal game (own save, own stats entry). Abandoned holes are re-dealt and do not count. | The classic Golf framing without changing saves; a round survives app restarts. |
| D7 | **Pyramide:** 7 rows (28 cards, all face up). Talon: `stock` (face down), `open` (one face-up card, the "aufgedeckte Karte") and `waste`. A draw moves the open card onto the waste and turns the next stock card into `open`. The deal starts with one open card. Remove two **free** cards that sum to 13 (A = 1, B/J = 11, D/Q = 12) or one King alone; free = an uncovered pyramid card, the open card, the waste top. Option "Durchgänge durch den Stapel": 1 / **3** (default) / Unbegrenzt. Won when the pyramid (28) is cleared. | Two playable talon cards make it less of a lottery; 3 passes: ≥ 54 % solvable with full information, 33 % for a blind hint player (§15). |
| D8 | **Pyramide scoring** (always on): a pyramid card in row r (1 = apex … 7 = base) scores (8 − r)·5; a talon card 5. Pyramid cleared +500, plus +100 per unused pass (not with "Unbegrenzt"). | Clearing upwards is worth more; a lost game still has a meaningful number. |
| D9 | **Tap first.** All three games play by tap in BOTH "Antippen" settings (new `GameModule.ownTap`): TriPeaks/Golf: a tap on a free card plays it to the waste or shakes. Pyramide: a King goes at once; a card with exactly one free partner pairs at once; with several partners it is **selected** (`tapAction` may return `'select'`) and the next tap on a glowing partner pairs. Drag & drop works too (a card onto the waste; in Pyramide a card onto its partner, a King onto "Abgeräumt"). | One tap per move where the choice is unique, two where it is not. Drag is the generic mechanism, no extra code. |
| D10 | **The end is exact and normal.** New hook `isOver(s, o)`: no move is left at all (TriPeaks/Golf: stock empty and nothing plays; Pyramide: no pair now and none ever while only drawing/recycling). Then the game is **finished**: the result is recorded at once (`recordFinished`), the save is cleared, undo is off, and the sheet "Keine Züge mehr" shows the result with "Neues Spiel" first. Never "verloren". | Losing is the common outcome of these games; it must feel like a finished round with a score, not like a dead end. The test is exact, so the sheet is never wrong. |
| D11 | **Results and stats.** New `GameModule.result: 'points' \| 'left'` (TriPeaks/Pyramide points, higher is better; Golf cards left, lower is better). Stats get additive fields `results`, `resultSum`, `bestResult`, `rounds`, `bestRound`; won and finished games both count a result; "Bestes Ergebnis", "Ø Ergebnis", Golf also "Runden", "Beste Runde". Variant keys: `wrap`/`nowrap`, `wrap`/`queen`/`stop`, `p1`/`p3`/`pu`. | Score-based best and average are what these games are played for; Klondike/FreeCell/Spider stats stay byte-identical. |
| D12 | **Hints never cheat.** Visible-information planners (sync, < 2 ms): TriPeaks over face-up free cards (a reveal ends the plan), Golf over the column tops, Pyramide over the face-up cards; the stock order is never used. No `solve` hook, no worker, never "nicht lösbar". A property test proves the hint is blind (same hint when face-down identities or the stock order are permuted). | Face-down peak cards and the stock are hidden from the player; a hint that knows them is cheating. |
| D13 | **Chain feedback.** New feedback event `'chain'` with a rising pitch: the n-th card of a chain plays the n-th note of the foundation scale (C5 … E7). A pill "Kette 5" next to the waste (TriPeaks, Golf) pops on every link; a small "+50" rises from the waste in points games. The waste of TriPeaks/Golf and Pyramide's "Abgeräumt" are `land: 'chain'` piles: a landing pulses (no ripple, never the King sweep). | Streaks are the heart of TriPeaks; the existing foundation melody makes them sing. |
| D14 | **Layouts** in card units with free 2D positions (`fan 'none'`), new layout fields: `overlapping` (topmost card wins hit-tests), `slack` (fixed shapes on tall screens: stock group near the thumb, the rest centred), `PileSpec.noSlot` (no outline for an empty position), automatic z stride for > 19 piles. Card widths in portrait: TriPeaks 30/33/38 px (big index), Golf 40/45/51 px, Pyramide 41/46/52 px on 320/360/412 px phones. | TriPeaks' 10-card base row is the binding constraint (≈ screen/10.5); the big index of Spider keeps it readable. |
| D15 | **Launcher:** two sections, "Klassiker" (Klondike, FreeCell, Spider) and "Schnelle Spiele" (TriPeaks, Golf, Pyramide), via `GameEntry.group`. Quick tiles show "Rekord 1.240 Punkte" / "Bestes Ergebnis −2" / "Beste Runde 21". The < 50 ms render budget (4× throttle, lower quartile) is kept with 6 tiles: cached art, `content-visibility`, cheap art (≤ 6 cards, `ShelfCard.bare`), measured; the test is not loosened. | Six tiles in one grid read as a list; two short groups of three read as a choice. |
| D16 | **Win:** the winning move also turns the remaining stock face up (plain flip effects), so the existing rosette celebration gets 52 face-up cards with no change to `win.ts`. | No special case in the celebration; the stock bonus is visible as the cards turn. |

---

## 1. Audit: where shared code breaks for the quick games

"OK" means the code is already generic. Every fix is additive: Klondike, FreeCell and Spider behaviour, saves, stats
and settings stay as they are. Fix IDs (S1…S20) are the SHARED builder's work items (§16.5).

| # | file:line | Assumption | Impact | Generic fix |
|---|---|---|---|---|
| A1 | `engine/state.ts:143` `GameState.piles` | Piles are lists | OK: a pyramid position is a pile of 0/1 cards; removed cards live on a real pile (waste / "Abgeräumt"), so `deserializeState`'s "every card exactly once" holds | none |
| A2 | `engine/moves.ts:18` `Move` | — | OK: TriPeaks/Golf play `{ t: 'move', from, index, to: 'waste' }`; a Pyramide pair is `{ t: 'move', from: A, index, to: B }` = "pair A with the top of B" (both go to `out`); a King is `{ t: 'move', from, index, to: 'out' }`; draw/recycle exist. Generic drag, drop targets, select mode and hint ghost work unchanged | none (doc comment on `Move` in S1) |
| A3 | `engine/pile.ts:18` `PileSpec` | Every pile has a visible slot | Empty pyramid/peak positions would show 28 outlines | S2: `PileSpec.noSlot?: true` |
| A4 | `engine/pile.ts:64` `LayoutSpec`; `render/layout-engine.ts:211` `y0 = vp.padTop` | Boards fill their height ('fill' columns) | Fixed shapes sit at the top of a tall phone, the stock far from the thumb | S3: `LayoutSpec.slack` (§10.1) |
| A5 | `render/layout-engine.ts:254` `z: order * 200 + j + 1`; `render/board-view.ts:77–82` (FLY_Z 4000, "up to 19 piles") | ≤ 19 piles | Pyramide has 32 piles, TriPeaks 30: resting z up to 6 200 > FLY_Z, flights would pass under pyramid cards | S3: `zStrideFor(n)` = 200 for n ≤ 19, else ⌊3800 / n⌋; `BoardLayout.zStride`; S4: count badge uses it (`board-view.ts:364` hard-codes 200) |
| A6 | `render/layout-engine.ts:323–348` `hitTest` | Piles do not overlap; nearest slot centre wins; an empty pile's slot is a target | Overlapping rows: the covered card can win a tap on the covering card; a tap on an emptied position hits nothing useful | S3: with `LayoutSpec.overlapping`, among piles whose top card contains the point the highest z wins; `noSlot` piles are never hit by their slot |
| A7 | `render/layout-engine.ts:304` `buriedCards` | — | OK (single cards are never buried) | none |
| A8 | `render/board-view.ts:385` `ensureSlots` | A slot per pile | A3 | S4: skip `noSlot` piles |
| A9 | `render/board-view.ts:189` `landFx`, `:588` landing effects only on `kind === 'foundation'`, `:183` King → `suitComplete` | A card on the waste is a "place"; a King landing on a foundation completes a suit | Chains need a rising pitch; Pyramide's "Abgeräumt" would play the suit sweep for every King | S4: `PileSpec.land: 'chain'` + `RenderOptions.chain`: landing → `'chain'` event (count) + pulse, no ripple, no sweep (§11.3) |
| A10 | `app/feedback.ts:22`, `fx/spec.ts:14,25,35,48`, `app/feedback-player.ts:77–80` | Ten events | No chain sound | S9: event `'chain'`, `chainHz(n)`, vibration `[14]` |
| A11 | `games/types.ts:69` `MoveRefusal` | capacity / mixedRun / dealBlocked | Needs `covered`, `kingStop`, `noPair`, `stockEmpty` | S1 + `app/game/refusal.ts` texts |
| A12 | `games/types.ts` `tapAction(): Move \| null` | A tap is a move or a refusal | Pyramide needs "select this card, wait for the partner" | S1: return type `Move \| null \| 'select'` (additive) |
| A13 | `app/game/game-screen.ts:373` select mode for every game | "Antippen: Auswählen, dann Ziel" applies to all games | A TriPeaks card would need two taps (card, waste) | S1/S5: `GameModule.ownTap` → the game's `tapAction` decides in both settings |
| A14 | `app/game/game-screen.ts:392` `hintedMove` | The hinted run is the `from` card | Pyramide: tapping the hinted partner should play the hint too | S5: with `ownTap`, a tap on the top of `m.to` also plays it |
| A15 | `app/game/game-screen.ts:354–371` stock tap | A refused stock tap is `dealBlocked` or "no passes" | TriPeaks/Golf have no passes at all ("Keine Durchgänge mehr" is wrong) | S5: any other `whyNot` code on the stock → its toast (no shake) |
| A16 | `app/game/game-screen.ts:755` `isStuck` after every play → stuck dialog | A dead end is rare and heuristic; the dialog offers undo | In quick games the end is common and exact; the result must be recorded; "Keine sinnvollen Züge" is the wrong frame | S6: `isOver` → `onOver()` (finished state, result, sheet "Keine Züge mehr") |
| A17 | `app/game/game-screen.ts:947` `inProgress`, `:315` `canInteract`, `:498` `undo`, `:1385` `saveNow` | Only `won` ends a game | A finished (over) game would ask "Neues Spiel?", accept moves/undo, and be re-saved (launcher "Weiterspielen" of a dead game) | S6: `finished` flag (§8.2) |
| A18 | `app/game/game-screen.ts:1044` `onWin` | Score line only as "n Punkte" | Golf result reads differently; best result and round | S6: result lines, round scorecard |
| A19 | `app/game/game-screen.ts:138,924` HUD "Punkte" | Score = points | Golf shows cards left | S6: label `t.hud.left` "Rest" when `result === 'left'` |
| A20 | `app/game/deal-numbers.ts:26` `hudTag` | Number + variant | Golf round: "Loch 3/9" | S6: optional hole argument |
| A21 | `app/game/game-screen.ts:1019` `deal()` animates tableau piles only | A waste is empty at the deal | The starting waste/open card would fly first | S7: cards on `waste`-kind piles join the schedule after the tableau |
| A22 | `render/motion.ts:185` `dealSchedule` | index then column | OK: positions are all index 0, so they deal in pile order: apex/peaks first, row by row; Golf row by row | none |
| A23 | `render/effects/win.ts` rosette from every card's position | All 52 face up | OK when the winning move turns the stock face up (D16); gather pulses `out` (Pyramide) only | none (ENGINE rule) |
| A24 | `stats/stats.ts:14,120,159` | A score is recorded only on a win, higher is better (`maxN`) | Losses carry a result; Golf is lower-is-better; no average; no rounds | S10: additive fields + `recordFinished`, `recordWin(…, { result })`, `recordRound`, `totals(…, lowerIsBetter)` |
| A25 | `app/shell/stats-view.ts:25–40` grid | Fixed cells (+ best points) | Needs result cells | S12 |
| A26 | `render/mini-board.ts:78,81` slots for all piles; progress = foundation cards | — | 28 empty outlines; TriPeaks/Golf have no foundation (progress 0) | S14: skip `noSlot` slots; `MiniBoard.tableauCards`; `progressUnit 'cleared'` + `GameShelf.tableauCards` → "12 von 28 Karten abgeräumt" |
| A27 | `app/shell/launcher-model.ts:105` `heroProgress` | card / run | A26 | S14 |
| A28 | `app/shell/launcher.ts:284–292` one section "Spiele"; `:195` tile extras = best time, streak; `styles/launcher.css:276–296` | 3 tiles | 6 tiles: grouping, result extras, render time | S13 |
| A29 | `app/shell/launcher.ts:167` covered-art check only for cards at the same x | — | Pyramid art overlaps diagonally: hidden centre art would be built | S13: `ShelfCard.bare` drops `.ctr` |
| A30 | `games/types.ts:43` `category` | — | Add `'chain'` (TriPeaks, Golf); Pyramide is `'pair'` | S1 |
| A31 | `app/shell/settings-view.ts:192` rules per game | Generic | OK (6 sections); notes on "Antippen" and "Automatisch ablegen" | S15 |
| A32 | `engine/autoplay.ts`, auto-complete button | — | OK: no `autoMove`/`autoCompleteStep` → the button never shows, the setting does nothing | none |
| A33 | `engine/session.ts:129` `hint()` | plan → `hintScore` > 0 → `hintPlan` | OK if the games return `hintScore` 0 and give `hintPlan` (§9) | none |
| A34 | `app/game/game-screen.ts:674` `showHint` | move / draw / recycle / dealRow | OK: a pair hint is a `move`, both cards are outlined; a King's outline glides onto "Abgeräumt" | none |
| A35 | `app/game/game-screen.ts:1278` keys | Space taps the stock | OK (draw / recycle) | none |
| A36 | `persist/savegame.ts`, `engine/history.ts` | Generic | OK: counters `chain`, `score`, `pass` live in `state.counters` and are saved; no follow-ups | none |
| A37 | `tests/e2e/freecell.spec.ts:71` expects 3 tiles | — | Becomes 6 at integration | integration edits the number |

---

## 2. Common model

### 2.1 Coverage

Each game exports `COVERED_BY: readonly (readonly number[])[]` (positions that cover position `i`) and its inverse
`COVERS`. A position `i` is **free** when every position in `COVERED_BY[i]` is an empty pile. A free card is
**playable** when it is face up (TriPeaks turns a card face up in the move that frees it, so free ⇔ face up after
any legal move; face-down free cards never exist in a valid state).

**Pyramide** (row r = 0…6 has r + 1 cards; position `p = r(r+1)/2 + i`):
`COVERED_BY[(r, i)] = [(r+1, i), (r+1, i+1)]` for r < 6; the base row (positions 21…27) is free.

**TriPeaks** (positions 0–2 row 0, 3–8 row 1, 9–17 row 2, 18–27 row 3):
- row 0, peak k (k = 0…2): covered by row-1 positions `3+2k`, `4+2k`;
- row 1, peak k, i ∈ {0,1} (position `3+2k+i`): covered by row-2 positions `9+3k+i`, `10+3k+i`;
- row 2, j = 0…8 (position `9+j`): covered by row-3 positions `18+j`, `19+j`;
- row 3: free.

**Golf** uses plain columns: only the top card of a column is free.

### 2.2 Ranks

`rankOf(c)` 1…13. "One rank apart": `|a − b| = 1`, or with wrap also `|a − b| = 12` (A↔K). Suits never matter.

### 2.3 Pile ids and kinds

| Game | Pile ids (in this order = z order) | Kinds |
|---|---|---|
| TriPeaks | `p0…p27`, `stock`, `waste` | `p*` 'tableau' (`fan 'none'`, `noSlot`), `stock` 'stock', `waste` 'waste' (`land 'chain'`) |
| Golf | `t0…t6`, `stock`, `waste` | `t*` 'tableau' (`fan 'down'`), `stock`, `waste` (`land 'chain'`) |
| Pyramide | `p0…p27`, `stock`, `open`, `waste`, `out` | `p*` 'tableau' (`noSlot`), `stock`, `open` 'waste', `waste` 'waste', `out` 'foundation' (`land 'chain'`) |

`pileIds(o)` returns exactly these (options do not change the piles).

German pile labels (`PileSpec.label`): `p*` "Reihe {r}, Karte {i}" (1-based); TriPeaks/Golf `stock` "Stapel",
`waste` "Abwurfstapel"; Golf `t*` "Spalte {n}"; Pyramide `open` "Aufgedeckte Karte", `waste` "Abwurfstapel",
`out` "Abgeräumt".

### 2.4 Counters (in `state.counters`, changed only by `setCounter` / `addScore`)

| Counter | Games | Meaning |
|---|---|---|
| `chain` | all three | TriPeaks/Golf: cards played to the waste since the last draw; Pyramide: removals (pairs or Kings) since the last draw or recycle. A draw sets 0 |
| `score` (`SCORE`) | TriPeaks, Pyramide | Points (D4, D8) |
| `pass` | Pyramide | Passes started (1 at the deal; +1 per recycle) |

Golf's result is computed: `score(s) = cards in t0…t6`, or `−(stock length)` when they are all gone.

---

## 3. TriPeaks

### 3.1 Rules

- **Deal** (§6): positions `p0…p27` get `d[0…27]` (row by row, left to right), the base row `p18…p27` face up, the
  rest face down. `waste` = `[d[28]]` face up. `stock` = `d[29…51]` face down, the **last element is the top**.
- **Play** `{ t: 'move', from: p_i, index: 0, to: 'waste' }`: legal when `p_i` holds a card, the position is free, the
  card is face up, and its rank is one apart from the waste top (wrap per option). Effects: `moveCards(p_i → waste)`;
  then every face-down card that this removal freed turns face up (`flipCard`), lowest position first; `chain + 1`;
  score `+10·chain` (new value); a peak top removed (`p0`, `p1`, `p2`): +150, or +300 when it is the last of the three;
  on the winning move also +50 per stock card and every stock card turned face up (D16).
- **Draw** `{ t: 'draw' }`: legal when the stock is not empty. The stock top goes face up onto the waste; `chain` = 0.
- **No recycle.** `{ t: 'recycle' }` is never legal.
- **Won** (`isWon`): `p0…p27` all empty.
- **Over** (`isOver`): not won, stock empty and no play is legal.
- **Moves counter:** every play and every draw counts 1.

### 3.2 Options, variants

| Key | Label | Choices | Default |
|---|---|---|---|
| `wrap` | "König und Ass" | `true` "Rundlauf (Ass auf König, König auf Ass)", `false` "Kein Rundlauf" | `true` |

Note (verbatim): "Mit Rundlauf passt ein Ass auf einen König und ein König auf ein Ass."
`variantKey`: `wrap` / `nowrap`. `variantLabel`: "Rundlauf" / "Ohne Rundlauf". `normalizeOptions` accepts booleans and
the strings `'true'`/`'false'`.

### 3.3 Meta, shelf

`meta`: title "TriPeaks", description "Räume drei Gipfel ab: Karten eins höher oder niedriger, in langen Ketten.",
`decks 1`, `category 'chain'`, `difficulty 1`, `minutes 3`. `result: 'points'`, `ownTap: true`.

Shelf (`games/tripeaks/shelf.ts`): `progressUnit 'cleared'`, `tableauCards 28`, `result 'points'`, `numbered` (default
variant = wrap). Art (≤ 6 cards, positions in card widths): three small face-down peak tops at `(0,0.1)`, `(1.05,0)`,
`(2.1,0.1)` rotated −4/0/4°, two face-up base cards `(0.5,0.75)` ♥7 and `(1.6,0.75)` ♣8 (`bare`), and one waste card
♠9 `(1.05,1.45)`. The builder may tune positions by eye (tile box is fixed).

---

## 4. Golf

### 4.1 Rules

- **Deal:** `d[i]` → column `t(i mod 7)` for i < 35 (row by row), all face up; the top of `t_c` is `d[28 + c]`.
  `waste` = `[d[35]]` face up; `stock` = `d[36…51]` face down (last = top).
- **Play** `{ t: 'move', from: t_c, index: top, to: 'waste' }`: the top card of a non-empty column, legal when it may
  go on the waste top:
  - `kings 'wrap'` (default): ranks one apart, with K↔A;
  - `kings 'queen'`: ranks one apart, no wrap (a Queen may go on a King);
  - `kings 'stop'` (classic): ranks one apart, no wrap, and **nothing** goes on a King.
  Effects: `moveCards`, `chain + 1`. On the winning move every stock card turns face up (D16).
- **Draw**: stock top face up onto the waste, `chain` = 0. No recycle.
- **Won**: all seven columns empty. **Over**: not won, stock empty, no play legal.
- **Result** (`score`): cards left in the columns; when won, −(stock cards left). Lower is better.

### 4.2 Options, variants

| Key | Label | Choices | Default |
|---|---|---|---|
| `kings` | "Auf einen König passt" | `'wrap'` "Dame oder Ass (Rundlauf)", `'queen'` "Nur eine Dame", `'stop'` "Nichts (klassisch)" | `'wrap'` |
| `round` | "Spielart" | `false` "Einzelspiel", `true` "Runde über 9 Löcher" | `false` |

Notes (verbatim): kings: "Mit Rundlauf passt auch ein Ass auf einen König und ein König auf ein Ass. Klassisch ist
ein König auf dem Abwurfstapel eine Sackgasse: Erst die nächste Karte vom Stapel geht weiter."
round: "Jede Karte, die liegen bleibt, zählt als Schlag – wenig ist gut. Räumst du alles ab, zählt jede Karte, die noch
im Stapel liegt, als Minuspunkt. Neun Spiele ergeben eine Runde."

`variantKey`: `wrap` / `queen` / `stop` (the round option is not part of it). `variantLabel`: "Rundlauf" / "Ohne
Rundlauf" / "Klassisch". `holes(o)` = 9 when `round`, else 0.

### 4.3 Meta, shelf

title "Golf", description "Sieben offene Spalten: Lege Karten eins höher oder niedriger ab – je weniger übrig bleiben,
desto besser.", `decks 1`, `category 'chain'`, `difficulty 2`, `minutes 3`, `result 'left'`, `ownTap: true`.
Shelf: `progressUnit 'cleared'`, `tableauCards 35`, `result 'left'`, `numbered` (default = wrap). Art: two short fanned
columns of three face-up cards (x 0 and 1.1, step 0.32; buried cards `bare`), a waste card at (2.3, 0.9) rotated 5°.

---

## 5. Pyramide

### 5.1 Rules

- **Deal:** `p0…p27` = `d[0…27]` (row by row, left to right), all face up. `stock` = `d[28…51]` face down (last =
  top); then the stock top goes face up into `open`. `waste`, `out` empty. `pass` = 1.
- **Free cards:** a pyramid card whose two covering positions are empty; the `open` card; the `waste` top.
- **Pair** `{ t: 'move', from: A, index: top(A), to: B }`: A ≠ B, both piles' top cards free, ranks sum to 13.
  Effects: `moveCards(A → out)`, then `moveCards(B → out)` (B lands on top); score per card (D8); `chain + 1`; on
  the winning move (pyramid empty) also +500, the pass bonus, and every card in `stock` turned face up (D16).
  Either direction is legal (drag A onto B or B onto A); `legalMoves` lists each pair once (from = the pile earlier in
  `pileIds`).
- **King** `{ t: 'move', from: A, index: top(A), to: 'out' }`: A's top card is a free King. Same bookkeeping.
- **Draw** `{ t: 'draw' }` (stock not empty): the `open` card (if any) moves onto `waste`; the stock top moves face up
  into `open`; `chain` = 0.
- **Recycle** `{ t: 'recycle' }` (stock empty, `waste` or `open` not empty, `pass < passes` or passes unlimited):
  `open` → `waste`; the whole waste goes back to the stock face down **in reverse** (`moveCards(…, { reversed: true })`
  so the first card drawn in the last pass is drawn first again); the new stock top turns face up into `open`;
  `pass + 1`; `chain` = 0.
- **Won**: `p0…p27` all empty (talon cards may remain).
- **Over** (`isOver`, exact): not won, no pair/King move is legal now, and simulating only draws and recycles from here
  (all remaining passes; with unlimited passes one full cycle of the talon) never reaches a state where a pair or a
  King move is legal. (Without a removal nothing but the talon order changes, so this is a proof.)
- **Moves counter:** every pair, King, draw and recycle counts 1.

### 5.2 Options, variants

| Key | Label | Choices | Default |
|---|---|---|---|
| `passes` | "Durchgänge durch den Stapel" | `1` "1", `3` "3", `0` "Unbegrenzt" | `3` |

Note (verbatim): "Nach dem letzten Durchgang lässt sich der Stapel nicht mehr umdrehen."
`variantKey`: `p1` / `p3` / `pu`. `variantLabel`: "1 Durchgang" / "3 Durchgänge" / "Unbegrenzt".

### 5.3 Meta, shelf

title "Pyramide", description "Nimm Paare weg, die zusammen 13 ergeben, bis die Pyramide abgetragen ist.", `decks 1`,
`category 'pair'`, `difficulty 2`, `minutes 4`, `result 'points'`, `ownTap: true`. Shelf: `progressUnit 'cleared'`,
`tableauCards 28`, `result 'points'`, `numbered` (default = p3). Art: a three-row pyramid of 6 face-up cards (rows
1/2/3, column pitch 1.05, row step 0.5; the covered three `bare`) and nothing else.

---

## 6. Deals and game numbers

`d = shuffledDeckV1(seed, newDeck(1))` (ids 0…51, engine `rng.ts`, never changed). Numbers 1…1 000 000
(`dealRange`), `randomSeed` uniform in the range (like Spider's `randomDeal`). The deal does not depend on the options.
HUD "Nr. 4.711", plus " · Ohne Rundlauf" etc. for a non-default variant (generic `hudTag`).

Golden data (scratch implementation of the three deal rules; `T` = 10, ranks A 2…9 T J Q K, suits S H D C; the
engine tests must reproduce these):

```
#1 TriPeaks  rows QH 6C JH / JS 5C 6D QC 3C 7S / 4D TD TH 2C 9D QS 4S JC 8D / 9S 2H 5S 2D 7C KD 5D 8S 9H 4H
             waste KS | stock top 7D, bottom 2S
#1 Golf      t0 QH 3C QS 2D KS / t1 6C 7S 4S 7C 2S / t2 JH 4D JC KD JD / t3 JS TD 8D 5D QD / t4 5C TH 9S 8S KH /
             t5 6D 2C 2H 9H 9C / t6 QC 9D 5S 4H 3S   (bottom → top) | waste 5H | stock top 7D, bottom AC
#1 Pyramide  QH / 6C JH / JS 5C 6D / QC 3C 7S 4D / TD TH 2C 9D QS / 4S JC 8D 9S 2H 5S / 2D 7C KD 5D 8S 9H 4H
             open 7D | stock top AS, bottom KS
#617 TriPeaks rows 4S QS 4D / KC 9C JC 7C 3S AC / 6H 3C 8H 6S 5S KH 4C TC QD / 7H 5D JS KD QH 9D 4H 6D 5H TD
             waste 5C | stock top 2S, bottom TH
#1000000 Pyramide AH / 6D JS / 2S 6H 7S / AC 2D JD 5D / 8H 2C JH 7C TS / 6C TH KS TC 6S 9H / QD 3C QC 5S 5H AD 3S
             open 2H | stock top 4C, bottom AS
```

No deal filtering ("nur lösbare Spiele" is Phase 3). No `knownUnsolvable`.

---

## 7. Input

### 7.1 `canPickUp` / `canDrop`

- TriPeaks/Pyramide: `canPickUp(s, p_i, 0)` = free and face up; `open`/`waste` top = always (Pyramide); `stock`, `out`
  never. Golf: the top card of a column.
- TriPeaks/Golf `canDrop(s, from, index, 'waste')` = the play is legal; every other target false.
- Pyramide `canDrop(s, A, top, B)`: B ∈ {`p*`, `open`, `waste`} with a free top card that sums to 13 with A's card;
  `canDrop(s, A, top, 'out')` for a free King. Drag highlights then show exactly the partners.

### 7.2 Tap (`ownTap: true`, both "Antippen" settings)

`tapAction(s, pile, index, o): Move | null | 'select'`:
- **TriPeaks/Golf:** a playable card → its move to the waste, else null. The stock → `draw`, or null when empty.
- **Pyramide:** a free King → King move. Otherwise the free partners of the card (other free cards that sum to 13):
  exactly one → that pair; two or more → `'select'`; none → null. The stock → `draw`, else `recycle` if legal, else
  null.

GameScreen flow for `ownTap` games (S5), in this order:
1. Stock: unchanged path (clear selection, `tapAction`, refusal via `whyNot` → toast; `dealBlocked` still shakes).
2. A selection exists (only Pyramide creates one): a tap on the selected card clears it; a tap on a pile that
   `canDrop` accepts plays `{ from: sel, to: pile }`; any other tap clears it and continues as a fresh tap.
3. `index < 0` or a foundation (`out`): nothing.
4. `!canPickUp`: a face-up tableau card → refuse (shake + `whyNot`, e.g. `covered`).
5. `hintedMove(pile, index)` (with `ownTap` it also matches a tap on the top card of the hint's `to` pile) → play.
6. `tapAction`: a move → play; `'select'` → mark the card `selected` and its partners `target` (existing classes,
   `tapSelect` code path); null → refuse.

### 7.3 `whyNot(s, from, index, to | null, o)`

| Code | When | Toast (`app/game/refusal.ts`) |
|---|---|---|
| `covered` | Pyramide: a face-up pyramid card that is not free; Golf: a column card below the top | "Diese Karte ist noch bedeckt – erst die Karten darauf abräumen." |
| `kingStop` | Golf `kings 'stop'`: a Queen (the only rank one apart) tapped/dropped while a King is on the waste | "Auf einen König passt hier nichts – zieh eine Karte vom Stapel." |
| `noPair` | Pyramide: a free non-King card without any free partner | "Keine freie Karte ergibt mit dieser zusammen 13." |
| `stockEmpty` | TriPeaks/Golf: stock tap with an empty stock (before the end) | "Der Stapel ist leer." |
| null | a plain rank mismatch in TriPeaks/Golf (too frequent for a toast: shake + "nope" only), face-down cards (no reaction) | — |

Pyramide's refused stock tap (no passes left) keeps the existing "Keine Durchgänge mehr …" toast (`whyNot` → null).

### 7.4 Keyboard

Unchanged generic keys: Space = stock tap (draw / recycle), H = hint, N = new game, Ctrl+Z / Ctrl+Y. Holding Space
repeats draws (no burst guard needed: one card per draw). Full keyboard play is Phase 7.

---

## 8. End of game, results, stats, rounds

### 8.1 Win

As today (`onWin`), plus for `result` games: `recordWin(…, { result: { score, lowerIsBetter, countsForRecords } })`;
the sheet adds the result line ("1.240 Punkte"; Golf "Alles abgeräumt – Ergebnis −3" / "Alles abgeräumt – Ergebnis
0") and "Neuer Rekord!" when the best result improved (not on the first result of the game, not for restarted deals).
In a Golf round the scorecard (§8.4) follows, and the primary button reads "Nächstes Loch (4 von 9)" or, after hole 9,
"Neue Runde".

### 8.2 Over ("Keine Züge mehr")

After every `play` / `redo` whose animation finished: `game.isOver?.(state, opts)` → `onOver()`:
- `this.finished = true` (reset by `deal`, `debugLoadState`); `inProgress`, `canInteract`, undo, redo and hint are off
  while finished; `saveNow` writes nothing; the save is cleared (`clearSavedGame`) — the launcher never offers a
  finished game.
- Stats: `recordFinished(stats, id, variant, { score, lowerIsBetter, countsForRecords: !restarted, timeMs, moves })`:
  streak 0, result fields updated.
- Round (Golf): the hole result is added (§8.4).
- Wait for the running flights, then `MOTION.overDelay` (300 ms), then the sheet:
  - title "Keine Züge mehr";
  - numbered: "Spiel Nr. 4.711" (+ " · <variant>" for a non-default variant);
  - result, big: "1.240 Punkte" (points) / "Noch 6 Karten übrig" (Golf, "Noch 1 Karte übrig");
  - progress: "22 von 28 Karten abgeräumt" (TriPeaks, Pyramide);
  - "Neuer Rekord!" (rules as §8.1) or "Wiederholung – zählt nicht für Rekorde." for a restarted deal;
  - Golf round: scorecard;
  - actions: [**Neues Spiel**] (round: "Nächstes Loch (n von 9)" / "Neue Runde"), [Partie neu starten], [Alle
    Spiele] [Ansehen]. "Ansehen" closes the sheet; the board stays (no input) until "Neu" or the menu.
- No sound or vibration for the end; no celebration.

There is no undo after the end: the test is exact, so nothing was missed, and the result is already in the stats.
Klondike/FreeCell/Spider (no `isOver`) keep the "Keine sinnvollen Züge mehr" dialog.

### 8.3 Stats (`stats/stats.ts`, additive, schema `v: 1` unchanged)

New `VariantStats` fields (defaults in `emptyVariant`, repaired by `normalizeVariant`):

| Field | Meaning |
|---|---|
| `results: number` | Finished games with a result (won or over) |
| `resultSum: number` | Sum of those results (for "Ø Ergebnis") |
| `bestResult: number \| null` | Best result (direction given by the caller) |
| `rounds: number` | Finished rounds (Golf) |
| `bestRound: number \| null` | Lowest round total |

`totals(data, game, lowerIsBetter = false)` merges `bestResult` with min/max accordingly, `bestRound` with min, sums
the counts. Klondike/FreeCell/Spider never touch the new fields (their stats JSON gains zero-valued fields on the next
save; an older build drops them again — harmless, those games do not show them). Stats view for `result` games adds:
"Bestes Ergebnis", "Ø Ergebnis" (one decimal for Golf, integer for points), and for Golf with rounds "Runden",
"Beste Runde". "Wenigste Züge" stays.

### 8.4 Golf round (`stats/round.ts`, DOM-free, new)

```ts
export interface RoundData { v: 1; variant: string; holes: number; results: { seed: number; score: number }[] }
export const roundKey = (gameId: string): string => `round/${gameId}`;      // via the namespaced Kv
export function loadRound(kv: Kv, gameId: string): RoundData | null;         // invalid → null
export function saveRound(kv: Kv, gameId: string, r: RoundData): void;
export function clearRound(kv: Kv, gameId: string): void;
/** Hole number (1-based) the next finished game will be, for these options. */
export function currentHole(r: RoundData | null, variant: string, holes: number): number;
/** Adds a finished hole; starts a new round when r is null, complete, or of another variant/length. */
export function addHole(r: RoundData | null, variant: string, holes: number, seed: number, score: number): RoundData;
export const roundTotal = (r: RoundData): number => r.results.reduce((a, x) => a + x.score, 0);
export const roundComplete = (r: RoundData): boolean => r.results.length >= r.holes;
```

- Active when `game.holes?.(opts) > 0`. HUD tag "Loch 3/9" (`hudTag(…, { hole, holes })`; changed in §17, D5).
- A hole ends on win or over → `addHole`; when complete → `recordRound(stats, id, variant, total)` (rounds + 1,
  bestRound min) and the sheet says "Runde beendet – Gesamt 23" (+ "Beste Runde bisher!").
- Scorecard (sheet, `table.scorecard`): header "Loch" 1…9, row "Ergebnis" with the played holes, "Gesamt" so far;
  negative numbers with "−" (U+2212).
- Abandoning a hole ("Neues Spiel" mid-game, a new deal from the launcher) re-deals the same hole; nothing is added.
  "Partie neu starten" retries the hole. Turning the option off keeps the record; a later round of another variant
  starts fresh.

---

## 9. Hints (no worker, no `solve`)

All three games: `hintScore()` returns 0 for every move (so `GameSession.hint()` always asks `hintPlan`, and follows
the stored plan step by step); `hintPlan(s, o)` returns the best visible plan, or `[{ t: 'draw' }]` / `[{ t: 'recycle'
}]` when nothing plays, or null when over. A plan never uses a face-down card's identity or the stock order.

**TriPeaks** (`games/tripeaks/analysis.ts`): DFS with memo `(removed mask, waste top)` over plays of **face-up** free
cards only. A move that frees face-down cards scores `+2` per freed card and ends that branch (its card is unknown).
Value = cards played + 2·reveals + 3·peak tops removed; ties → the plan whose final waste card has more face-up free
cards one rank apart, then the lower position. The returned plan stops after its first revealing move (the player
then sees the new card, the next hint re-plans). Budget 20 000 nodes; measured max 55 nodes / 1.2 ms (Appendix A).

**Golf:** DFS with memo `(column heights, waste top)` over column tops: value = cards played; ties → take from the
taller column, then the one whose next card is one rank apart from more remaining tops. Budget 20 000 nodes.

**Pyramide:** DFS with memo `(pyramid mask, which of open/waste-top used, waste depth)` over pair/King removals among
face-up free cards (pyramid, `open`, the waste cards from the top down — all face up, the player has seen them).
Value = Σ pyramid card weights (row r: 8 − r) + 1 per talon card; ties → keep a pyramid card's partner in the talon.
Budget 20 000 nodes / 10 ms; stops early when it clears the pyramid.

**Blindness test (ENGINE, required):** for 200 random positions per game, permuting the identities of all face-down
cards (TriPeaks: face-down tableau + stock; Golf/Pyramide: stock) must not change `hintPlan`'s first move.

---

## 10. Layouts (`games/<id>/layout.ts`)

Constants: `CARD_ASPECT 1.4`. All positions in card widths (`col`) / card heights (`row`). Left-hand mode is the
generic `mirrorLayout` (stock to the other side). Board sizes used for the numbers: phone portrait board 320×520,
360×620, 412×795; landscape 660×360; tablet portrait 800×1170, landscape 1180×740 (pads as `board-view.ts:321`).

### 10.1 New shared layout fields (S2/S3)

```ts
interface PileSpec {
  /** No slot outline and no hit area of its own when empty (pyramid and peak positions). */
  noSlot?: true;
  /** Cards landing here from a non-stock pile are chain links (sound 'chain', pulse, no ripple, no King sweep). */
  land?: 'chain';
}
interface LayoutSpec {
  /** Piles overlap (pyramid rows): a hit goes to the topmost card under the point. */
  overlapping?: true;
  /**
   * Fixed shapes on tall boards: free = H − rows·ch (≥ 0). Piles in `bottom` move down by
   * gap = min(free, maxGap·ch) (default maxGap ∞); then every pile moves down by (free − gap)·share
   * (default share 0.5). Hit rects follow.
   */
  slack?: { bottom?: readonly PileId[]; share?: number; maxGap?: number };
  /** Centre of the chain pill in card units (mirrored with the layout). Absent = no pill. */
  chainAt?: { col: number; row: number };
}
```

### 10.2 TriPeaks

Pitch `P = 1.05` (gap 0.05), row step `V = 0.5` (both orientations). `cols = 9P + 1 = 10.45`.
Positions: row 3, j = 0…9: `(j·P, 3V)`; row 2, j = 0…8: `((j + 0.5)·P, 2V)`; row 1, peak k, i: `((3k + i + 1)·P, V)`;
row 0, peak k: `((3k + 1.5)·P, 0)`. All `fan 'none'`, `noSlot`, `emptyHint 'none'`.

| | Portrait | Landscape |
|---|---|---|
| rows | 3.95 | 3.95 |
| `waste` | `(4.725, 2.95)` (centred) | same |
| `stock` | `(6.1, 2.95)`, `fan 'right'`, `fanStep { 0.12, 0.12 }`, `extent 3.2`, `fanGroup 1`, `countBadge` | same |
| `chainAt` | `(3.65, 3.45)` (left of the waste; tuned by eye at integration, was 3.2) | same |
| slack | `{ bottom: ['stock','waste'], share: 0.5, maxGap: 2.5 }` | same (little free height) |
| `bigIndex` | `{ below: 48 }` | same |

Card widths: **30 / 33 / 38 px** (320/360/412), landscape 59 px, tablet 74 / 109 px (all width-bound).

### 10.3 Golf

`P = 1.12`, 7 columns `t_c` at `(c·P, 0)`, `fan 'down'`, `fanStep { faceUp: 0.36, faceDown: 0.36 }`, `extent 2.44`
(fixed, never 'fill'; 0.36·ch keeps the index readable incl. Großdruck), `emptyHint 'none'`.

| | Portrait | Landscape |
|---|---|---|
| cols / rows | 7.72 / 3.89 | 9.12 / 2.44 |
| `waste` | `(3.36, 2.89)` (under the middle column) | `(8.12, 0)` |
| `stock` | `(4.72, 2.89)`, `fan 'right'`, `fanStep 0.12`, `extent 2.9`, `fanGroup 1`, `countBadge` | `(8.12, 1.2)`, `fan 'none'`, `fanGroup 1`, `countBadge` |
| `chainAt` | `(2.1, 3.39)` | `(8.62, 2.32)` (under the stock) |
| slack | `{ bottom: ['stock','waste'], share: 0.5, maxGap: 2 }` | none |

Card widths: **40 / 45 / 51 px**, landscape 68 px, tablet 100 / 118 px.

### 10.4 Pyramide

`P = 1.1`, `cols = 7.6`. Position (r, i): `((6 − r)·P/2 + i·P, r·V)`, `fan 'none'`, `noSlot`. Portrait `V = 0.5`,
landscape `V = 0.42`.

| | Portrait | Landscape |
|---|---|---|
| cols / rows | 7.6 / 5.4 | 9.0 / 3.52 |
| talon | `waste (3.3, 4.4)`, `open (4.4, 4.4)`, `stock (5.5, 4.4)` — the stock under the thumb, cards flow towards the centre | side column right: `stock (8.0, 0)`, `open (8.0, 1.15)`, `waste (8.0, 2.3)` |
| `out` | `(6.6, 0)` top-right corner (free beside the apex) | `(0, 0)` top-left corner |
| `stock` extras | `fanGroup 1`, `countBadge`, `emptyHint 'recycle'` (or `'none'` with 1 pass) | same |
| slack | `{ bottom: ['stock','open','waste'], share: 0.5, maxGap: 1.5 }` | none |

No pill (`chainAt` absent); the chain still sings. Card widths: **41 / 46 / 52 px**, landscape 67 px (height-bound),
tablet 101 / 118 px. `bigIndex { below: 44 }` (320 px phones).

### 10.5 Mini-board ("Weiterspielen")

Generic: the real layout engine at 320×212 incl. `slack`; `noSlot` piles draw no slot; covered cards are drawn under
the covering ones (pile order). Progress line "12 von 28 Karten abgeräumt" (`progressUnit 'cleared'`). No crop.

---

## 11. Visual, animation, sound

### 11.1 Look

Cards as everywhere (Kiefer, courts A, Gitter back). Covered pyramid/peak cards show their upper part; the centre art
is under the covering cards (opaque), so nothing peeks. Free cards get no extra marking (the rules are visible).
Selected Pyramide card: existing `.selected` (lift + hue); partners: `.target`.

### 11.2 Motion (`render/motion.ts`, new tokens)

`MOTION.pairStagger 50` (second card of a pair starts later), `MOTION.chainPop 160`, `MOTION.scorePop 650`,
`MOTION.overDelay 300` (800 since §17, D9).
- Play to the waste: tap travel by distance (generic), landing pulse (`land 'chain'`), revealed cards flip 60 ms
  after (generic flip).
- Pair: both cards fly to `out`, the second `pairStagger` later (`RenderOptions.delay`), one chain note when the top
  card lands. King: one flight.
- Draw: generic (stock → waste / open, flip). Recycle (Pyramide): generic "recycle" riffle.
- Deal: generic schedule from the stock (apex/peaks first, row by row, `dealStaggerFor(28 or 35)`), base row / all
  face-up cards turn on arrival, then the starting waste/open card (S7).
- Chain pill (`.chain-pill` in the board, at `chainAt`): text "Kette 5" from 2 on; scale 1 → 1.15 → 1 over `chainPop`
  on every increase; fades out (200 ms) when the chain resets; hidden while ≤ 1. Reduced/off: no pop, plain text.
- Score pop (`.score-pop`, points games, normal motion only): "+50" rises 0.4·ch from the receiving pile and fades
  over `scorePop`.
- Win: rosette (D16). Over: no effect.

### 11.3 Sound and vibration

New event `'chain'` (`FeedbackDetail.count` = chain after the move), emitted by BoardView when the top card of a
`land 'chain'` pile lands from a non-stock pile, once per render (pairs: once). `soundFor('chain')` → recipe
`'foundation'` at `chainHz(n)` = note `FOUNDATION_NOTES[min(n, 13) − 1]` (no suit detune); auto/undo rules as
foundation. Vibration `chain: [14]` (player only). Draw = "draw", recycle = "recycle", deal riffle generic, invalid tap
"nope". The King sweep (`suitComplete`) never plays on a chain pile.

---

## 12. Launcher

- `GameEntry.group?: 'classic' | 'quick'` (absent = classic). Two sections, each its own `.tiles` grid: "Klassiker"
  (`data-group="classic"`, heading id `games-h` kept for the first section) and "Schnelle Spiele"
  (`data-group="quick"`, subline "Kurze Runden für zwischendurch."). With three tiles per section the existing rule
  lets the third span the row on two-column phones.
- Tile extras for `result` games (shelf `result`): "Rekord 1.240 Punkte" / "Bestes Ergebnis −2"; Golf with rounds also
  "Beste Runde 21" (one extra since §17, D1: the best result, else the best round, else a streak).
- Performance (S13): keep `launcherRenderMs()` lower quartile < 50 ms at 4× throttling with six tiles and a running
  Spider game; no layout shift. Ladder, in order, stop when green: (1) art cache (exists) + `bare` cards + ≤ 6 art
  cards per quick tile; (2) `content-visibility: auto` with `contain-intrinsic-size` on sections below the fold; (3)
  build below-the-fold tile art lazily (fixed-size box filled on first intersection — no shift). SHARED measures with
  a temporary local six-entry list (not committed), integration measures the real one.

---

## 13. German strings (new, verbatim, `de.ts`)

```ts
launcher: {
  groupClassic: 'Klassiker',
  groupQuick: 'Schnelle Spiele',
  groupQuickNote: 'Kurze Runden für zwischendurch.',
  progressCleared: (done, total) => `${done} von ${total} Karten abgeräumt`,
  bestPoints: (n) => `Rekord ${fmtInt(n)} Punkte`,
  bestLeft: (n) => `Bestes Ergebnis ${fmtSigned(n)}`,
  bestRound: (n) => `Beste Runde ${fmtSigned(n)}`,
},
hud: { left: 'Rest', hole: (n, of) => `Loch ${n}/${of}` },
board: { chain: (n) => `Kette ${n}` },
over: {
  title: 'Keine Züge mehr',
  deal: (n, variant = '') => `Spiel Nr. ${n}${variant ? ` · ${variant}` : ''}`,
  points: (n) => `${fmtInt(n)} Punkte`,
  left: (n) => (n === 1 ? 'Noch 1 Karte übrig' : `Noch ${n} Karten übrig`),
  cleared: (done, total) => `${done} von ${total} Karten abgeräumt`,
  newBest: 'Neuer Rekord!',
  newGame: 'Neues Spiel',
  restart: 'Partie neu starten',
  home: 'Alle Spiele',
  look: 'Ansehen',
},
win: { cleared: (n) => `Alles abgeräumt – Ergebnis ${fmtSigned(-n)}`, newBest: 'Neuer Rekord!' },
round: {
  caption: 'Runde über 9 Löcher',
  hole: 'Loch', result: 'Ergebnis', total: 'Gesamt',
  next: (n, of) => `Nächstes Loch (${n} von ${of})`,
  done: (total) => `Runde beendet – Gesamt ${fmtSigned(total)}`,
  newRound: 'Neue Runde',
  newBest: 'Beste Runde bisher!',
},
toast: {
  covered: 'Diese Karte ist noch bedeckt – erst die Karten darauf abräumen.',
  kingStop: 'Auf einen König passt hier nichts – zieh eine Karte vom Stapel.',
  noPair: 'Keine freie Karte ergibt mit dieser zusammen 13.',
  stockEmpty: 'Der Stapel ist leer.',
},
settings: {
  tapNote: 'In TriPeaks, Golf und Pyramide spielt Antippen die Karte immer sofort. Passen in Pyramide mehrere Karten, tippst du danach die zweite an.',
  // autoPlayNote gets one more sentence:
  // 'TriPeaks, Golf und Pyramide legen nichts automatisch ab.'
},
stats: { bestResult: 'Bestes Ergebnis', avgResult: 'Ø Ergebnis', rounds: 'Runden', bestRound: 'Beste Runde' },
fmtSigned: (n) => (n < 0 ? `−${fmtInt(-n)}` : fmtInt(n)),   // U+2212
```

Game-side strings (meta, options, notes, variant and pile labels) are in §3–§5 and stay in `games/<id>/`.

---

## 14. Edge cases

| Case | Behaviour |
|---|---|
| TriPeaks move frees two face-down cards at once | Both flip in the same move (lower position first); undo turns both back |
| Last tableau card played while the stock still has cards | Win; stock bonus; stock turns face up |
| Golf `stop` and a King on the waste | Only a draw continues; tapping a Queen gives `kingStop` |
| Golf A on waste without wrap | Only 2s play |
| Pyramide pair open + waste top | Legal; both leave the talon; `open` stays empty until the next draw |
| Pyramide draw with `open` empty | Stock top goes straight into `open` (nothing to the waste) |
| Pyramide recycle | `open` first onto the waste, then the reversed waste becomes the stock, its top opens |
| Pyramide, unlimited passes, nothing can ever pair | `isOver` proves it (one full cycle) → "Keine Züge mehr" |
| Pyramide, a selected card and the board changes | `changed()` clears the selection (generic) |
| Tap on the hinted pair's partner | Plays the hint (`hintedMove` matches `to`) |
| Drag a Pyramide card onto a non-partner | Springs back ("nope"), drop `refused` → `whyNot(…, to)` → null (no toast) |
| Resize / rotation mid-chain | Generic settle; the pill re-anchors (layout) |
| Save restored mid-game | Counters (chain, score, pass) restored; no finished games are ever saved |
| Win/over during the deal animation | Impossible (no move before the first tap ends the deal) |
| Golf round, app killed mid-hole | The hole's save resumes; the round record is separate and intact |
| Golf round, options changed to another variant | Next finished hole starts a new round |
| `?deal=` out of range | Generic toast + random deal |
| Large print | No fans except Golf columns (step 0.36 ≥ index); pill and pop scale with `--cw` |
| 4-colour / labels B,D,K vs J,Q,K | Generic (faces = ids) |

---

## 15. Tests and acceptance

**ENGINE (unit, `tests/unit/{tripeaks,golf,pyramid}*`):**
- deal golden data (§6) incl. face flags, pile ids, `validateState` true; every option yields the same deal;
- rules tables: free/covered, ±1 with and without wrap, Golf king rules, Pyramide sums incl. open+waste and Kings,
  draw/recycle effects, passes, win, `isOver` (incl. the unlimited-pass proof case and a "pair exists only after two
  draws" case that must NOT be over);
- random playouts (copy `playout.test.ts`): invariants, undo/redo/replay round-trips, save/load;
- scoring tables (chain points, peak bonuses, stock bonus, Pyramide weights and pass bonus);
- hint: legal, plan replays, blindness property (§9), budget (max nodes, < 5 ms);
- tap: `'select'` only with ≥ 2 partners, unique partner pairs, Kings at once; `whyNot` codes;
- layout: card widths of §10 with the real `computeLayout` (via compat until integration), no overlap of non-covering
  positions, `out`/talon inside the board, mirrored layout keeps everything in bounds.

**SHARED (unit):** z stride, slack offsets, overlapping hit-test (topmost wins, `noSlot` empty piles never hit),
mini-board without `noSlot` slots and `tableauCards`, `heroProgress('cleared')`, stats new fields (normalize old data,
win/finished/round, totals both directions), round model, refusal texts, chain pitch/vibration spec, fake-game tests
of `ownTap` / `'select'` / `isOver` flow helpers where pure; all existing tests unchanged and green.

**Integration (E2E, new `tripeaks.spec.ts`, `golf.spec.ts`, `pyramid.spec.ts`):** deal by URL, tap plays, covered
refusal, chain pill and score, draw, win via `debugLoadState`, over sheet + stats + no "Weiterspielen", Pyramide
select/pair/King/drag, round scorecard over 2 holes (loaded states), resume, launcher groups and extras, left hand,
landscape, tablet; `look.spec` screenshots of all three (both schemes); `launcherRenderMs` < 50 ms (6 tiles; Spider
running); game open long task < 200 ms at 4×; `audit()` empty after interrupted chains.

**Measured (scratch, Appendix A):** see below. Acceptance: all four gates green; Klondike/FreeCell/Spider unit and E2E
tests unchanged except the tile count.

---

## 16. Build plan: file ownership for two parallel builders, then integration

Both builders work in the same working tree at the same time. Neither commits, pushes, switches branches or touches the
legacy root app (`index.html`, `klondike/`, `sw.js`, `manifest.webmanifest`, `icons/`). Scratch files go to
`/tmp/claude-0/s/787126080508/scratchpad/p6/<stage>/`. Never run `playwright install`.

### 16.1 Ownership

| Builder | Owns (may create or edit) | Must not touch |
|---|---|---|
| ENGINE | `app/src/games/tripeaks/**`, `app/src/games/golf/**`, `app/src/games/pyramid/**` (new); `app/tests/unit/tripeaks*`, `golf*`, `pyramid*` (new tests and helpers) | Everything else: no shared file, not `registry.ts`, not `types.ts`, not `fake-game.ts`, no E2E |
| SHARED | All of `app/src/**` outside the three folders; `app/tests/unit/**` except the files above; `app/tests/e2e/**` (existing games only); `app/src/styles/**`; `app/README.md` | The three game folders and their tests. **No registry entry, no import of the new games**, no E2E of them |

### 16.2 Shared API (exact; SHARED adds it, ENGINE mirrors what it needs in `compat.ts`)

```ts
// games/types.ts
export type MoveRefusal =
  | { code: 'capacity'; max: number; toEmpty: boolean }
  | { code: 'mixedRun' }
  | { code: 'dealBlocked' }
  | { code: 'covered' }
  | { code: 'kingStop' }
  | { code: 'noPair' }
  | { code: 'stockEmpty' };
export type TapResult = Move | null | 'select';
export type ResultKind = 'points' | 'left';
interface GameMeta { category: 'build' | 'pair' | 'freecell' | 'spider' | 'chain' }
interface GameModule<O> {
  /** null = refuse; 'select' = mark this card and wait for a second tap on a `canDrop` target (Pyramide). */
  tapAction?(s: GameState, pile: PileId, index: number, o: O): TapResult;
  /** The game's tapAction decides in both "Antippen" settings (quick games). */
  ownTap?: true;
  /** Quick games: what the score means ('points' higher is better, 'left' = cards left, lower is better). */
  result?: ResultKind;
  /** Exact: not won and no move can ever be made again. Cheap (runs after every move). */
  isOver?(s: GameState, o: O): boolean;
  /** Current chain length (0 = none): sound pitch, pill. */
  chain?(s: GameState, o: O): number;
  /** Holes of a round for these options (Golf: 9 with "Runde"), 0/absent = single games. */
  holes?(o: O): number;
}
interface ShelfCard { /** Never shows its centre art (covered in the art): drop `.ctr`. */ bare?: true }
interface GameShelf {
  progressUnit?: 'card' | 'run' | 'cleared';
  /** With 'cleared': cards dealt to the tableau (28 / 35 / 28). */
  tableauCards?: number;
  /** = module.result (tile extras, stats direction). */
  result?: ResultKind;
}

// games/registry.ts
interface GameEntry { /** Launcher section; absent = 'classic'. */ group?: 'classic' | 'quick' }

// engine/pile.ts  (§10.1)
interface PileSpec { noSlot?: true; land?: 'chain' }
interface LayoutSpec {
  overlapping?: true;
  slack?: { bottom?: readonly PileId[]; share?: number; maxGap?: number };
  chainAt?: { col: number; row: number };
}

// render/layout-engine.ts
export function zStrideFor(nPiles: number): number;   // nPiles <= 19 ? 200 : Math.floor(3800 / nPiles)
interface BoardLayout { zStride: number; chainAt: { x: number; y: number } | null }  // px centre after slack/mirror

// render/board-view.ts
interface RenderOptions { /** Chain length after this move: landings on a `land 'chain'` pile sound 'chain' with it. */ chain?: number }

// render/mini-board.ts
interface MiniBoard { tableauCards: number }

// app/feedback.ts, fx/spec.ts
type FeedbackEvent = … | 'chain';  type FxName = … | 'chain';
export function chainHz(n: number): number;            // midiToHz(FOUNDATION_NOTES[min(max(n,1),13) − 1])
VIBRATION.chain = [14];

// stats/stats.ts
interface VariantStats { results: number; resultSum: number; bestResult: number | null; rounds: number; bestRound: number | null }
export interface ResultInfo { score: number; lowerIsBetter: boolean }
interface WinInfo { result?: ResultInfo }
interface WinRecords { newBestResult: boolean }
export function recordFinished(d: StatsData, game: string, variant: string,
  info: ResultInfo & { countsForRecords?: boolean }): { newBestResult: boolean };
export function recordRound(d: StatsData, game: string, variant: string, total: number): { newBestRound: boolean };
export function totals(d: StatsData, game: string, lowerIsBetter?: boolean): VariantStats & { includesLegacy: boolean };

// stats/round.ts — §8.4
// render/motion.ts — MOTION.pairStagger 50, chainPop 160, scorePop 650, overDelay 300
// app/game/deal-numbers.ts
export function hudTag(game: AnyGameModule, opts: object, seed: number, hole?: { n: number; of: number }): string;
```

ENGINE mirror, one `compat.ts` per game folder (identical content allowed; deleted at integration):

```ts
import type { GameModule, GameShelf } from '../types';
import type { LayoutSpec, PileSpec } from '../../engine/pile';
import type { GameState, PileId } from '../../engine/state';
import type { Move } from '../../engine/moves';
export type QuickRefusal = { code: 'covered' } | { code: 'kingStop' } | { code: 'noPair' } | { code: 'stockEmpty' };
export type TapResult = Move | null | 'select';
export interface QuickHooks<O> {
  ownTap: true;
  result: 'points' | 'left';
  tapAction(s: GameState, pile: PileId, index: number, o: O): TapResult;
  whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: O): QuickRefusal | null;
  isOver(s: GameState, o: O): boolean;
  chain(s: GameState, o: O): number;
  holes?(o: O): number;
}
export type QuickModule<O extends object> = Omit<GameModule<O>, 'tapAction' | 'whyNot'> & QuickHooks<O>;
export const pileExtra = (p: PileSpec, x: { noSlot?: true; land?: 'chain' }): PileSpec => Object.assign(p, x);
export const layoutExtra = (l: LayoutSpec, x: { overlapping?: true; slack?: { bottom?: readonly PileId[]; share?: number; maxGap?: number }; chainAt?: { col: number; row: number } }): LayoutSpec => Object.assign(l, x);
export type QuickShelf = GameShelf & { progressUnit: 'cleared' | 'card'; tableauCards: number; result: 'points' | 'left' };
/** meta.category 'chain' before the union has it. */
export const CHAIN = 'chain' as unknown as GameModule['meta']['category'];
```

Each game's `index.ts`: `export const tripeaks: QuickModule<TriPeaksOptions> = { … }` (likewise `golf`, `pyramid`),
plus `export default`. `shelf.ts`: `export const tripeaksShelf: QuickShelf`. `ShelfCard.bare` is set with a local cast
until integration (`{ …, bare: true } as ShelfCard`).

### 16.3 Gates while running in parallel

- **ENGINE**, in `app/`: `npx tsc --noEmit -p tsconfig.engine.json` and `-p tsconfig.json` (errors in files SHARED is
  editing right now are ignored; re-run); `npx eslint src/games/{tripeaks,golf,pyramid} tests/unit/{tripeaks,golf,pyramid}*`;
  `npx vitest run tests/unit/tripeaks tests/unit/golf tests/unit/pyramid` green. No E2E, no build.
- **SHARED**, in `app/`: `npm run check`, `npm test`, `npm run build`, `npm run e2e -- --trace off`. All Klondike,
  FreeCell, Spider unit and E2E tests green and unchanged. Errors only in the three new folders are reported, not
  fixed.

### 16.4 Integration stage (after both)

1. `registry.ts`: entries `tripeaks`, `golf`, `pyramid` with `group: 'quick'` (titles "TriPeaks", "Golf", "Pyramide").
   `registry.test.ts`: shelf vs module incl. `result`, `progressUnit`, `tableauCards`; launcher order.
2. Delete the three `compat.ts`: import `MoveRefusal`/`TapResult` from `../types`, set `noSlot`/`land`/`overlapping`/
   `slack`/`chainAt`/`bare` directly, module type plain `GameModule<O>`, shelf plain `GameShelf`, `category 'chain'`.
3. Wire what needs the real modules: over sheet with Golf round, chain pill positions, pair stagger, deal of the
   starting card; fix by eye.
4. E2E specs (§15), `look.spec` screenshots (360×740 and 412×915 portrait, 740×360, tablet, both schemes, large print,
   left hand); `freecell.spec.ts:71` tile count 3 → 6.
5. Performance (CPU ×4): launcher < 50 ms lower quartile (both perf tests), game open < 200 ms long task, hint < 5 ms,
   `isOver` < 1 ms, no dropped frames in a 10-card chain (trace).
6. Docs: `app/README.md` (layout list, games, hooks table), `docs/ROADMAP.md` Phase 6 status.
7. All four gates green.

### 16.5 SHARED work items

| ID | Files | Work |
|---|---|---|
| S1 | `games/types.ts`, `games/registry.ts` | §16.2 types; `Move` doc: Pyramide pair = `move` onto the partner; `GameEntry.group` |
| S2 | `engine/pile.ts` | `noSlot`, `land`, `overlapping`, `slack`, `chainAt`; `mirrorLayout` mirrors `chainAt.col` (cols − col) |
| S3 | `render/layout-engine.ts` | `zStrideFor` + `BoardLayout.zStride`; slack offsets; `BoardLayout.chainAt`; `hitTest` for `overlapping` + `noSlot`; tests |
| S4 | `render/board-view.ts`, `styles/board.css` | no slots for `noSlot`; count badge z via `zStride`; `land 'chain'` landings (event, pulse, no ripple/sweep, once per render); `RenderOptions.chain`; FLY_Z doc |
| S5 | `app/game/game-screen.ts`, `app/game/refusal.ts` | `ownTap` tap flow (§7.2) incl. `'select'`; `hintedMove` on `to`; stock refusals by code; texts for the four codes |
| S6 | `app/game/game-screen.ts`, `app/game/deal-numbers.ts` | `isOver` → `onOver` + `finished` gating + over sheet; win sheet result/record lines; HUD "Rest"; hole tag; round flow; record calls |
| S7 | `app/game/game-screen.ts` | deal schedule: waste-kind cards after the tableau |
| S8 | `app/game/game-screen.ts` (or `app/game/chain-pill.ts`), `styles/board.css`, `render/motion.ts` | chain pill + score pop (§11.2), tokens |
| S9 | `app/feedback.ts`, `fx/spec.ts`, `app/feedback-player.ts` | `'chain'` event, `chainHz`, vibration; tests |
| S10 | `stats/stats.ts` | new fields, `recordFinished`, `recordWin` result, `recordRound`, `totals` direction; tests incl. old data |
| S11 | `stats/round.ts` (new) | §8.4 + tests |
| S12 | `app/shell/stats-view.ts` | result cells for `result` games (module known there) |
| S13 | `app/shell/launcher.ts`, `styles/launcher.css` | sections by group, result extras, `bare`, perf ladder (§12); test unchanged |
| S14 | `render/mini-board.ts`, `app/shell/launcher-model.ts` | `noSlot`, `tableauCards`, `heroProgress('cleared')`, `tileStats` best result |
| S15 | `app/shell/settings-view.ts` | `tapNote` under "Antippen", autoplay note sentence |
| S16 | `app/i18n/de.ts` | §13 |
| S17 | `tests/unit/*` (not the new games), `tests/unit/fake-game.ts` | fake game with optional `ownTap`/`isOver`/`result`/`chain`/`holes`; tests for S2–S14 pure parts; `registry.test.ts` checks `result`/`progressUnit`/`tableauCards` when present |
| S18 | `app/README.md` | hooks table and layout extras |
| S19 | `tests/e2e/*` | existing games unchanged and green |

## 17. Review fixes and polish (after integration)

Two reviews of the integrated build: rules/robustness (R) and UX (D = defects, P = polish). Every finding was
reproduced first; every fix has a regression test that failed before it (`tests/e2e/quick-review.spec.ts`,
`tests/unit/quick-review-fixes.test.ts`, plus the files named).

| Finding | Fix | Test |
|---|---|---|
| R1 (medium) Golf round: "Partie neu starten" on the "Keine Züge mehr" sheet dealt the finished deal again as the next hole (a round could be one deal nine times) | The sheet's restart retries the hole: `removeLastHole` takes its result off the stored round, then the same deal is dealt (same hole); the menu's "Partie neu starten" after the end (e.g. after "Ansehen") does the same. After hole 9 the round is already counted, so that sheet has no restart. A hole that was a restarted deal (menu or sheet) marks the round `retried`: it counts as a round, never as "Beste Runde" (`recordRound(…, countsForRecords)`) | E2E R1 ×3; unit (round, recordRound) |
| R2 Pyramide: stock tap with no passes left and an empty open card: no feedback | The "Keine Durchgänge mehr" check looks at every waste-kind pile (open and waste) | E2E R2 |
| R3 / D2 Golf landscape: the chain pill covered the stock's lower edge and its count | Landscape stock at row 1.08, pill at 2.46, `rows` 2.66 (width-bound: the cards stay as wide) | `golf-layout.test.ts` (pill below the stock at four sizes, same `cw`) |
| R4 `quick-perf` "chain of ten taps" failed once under heavy load | Each measurement up to three times, the first good one counts (as the cold-open test already did); limits unchanged | the test itself |
| R5 "Neuer Rekord!" on the first result of a not yet played variant, even when worse than another variant's best | `beatsBest(prev, score, lowerIsBetter)` against `totals(…).bestResult` before recording (all variants, the tile's "Rekord") | E2E R5 ×2; unit |
| R6 Golf `bestScore` stored the worst cleared result | `recordWin(…, { score: null })` for `result: 'left'` | E2E R6 |
| D1 (medium) Launcher at 360 px: quick-tile stats broke into 6–7 narrow lines | Result games show one extra (best result, else best round, else a streak; never a best time); tiles under 13rem stack a smaller ring above the text (all tiles, so a row looks alike) | E2E D1; unit `tileExtras` |
| D3 Win sheet: the result was plain text, plus time/move records | Quick games: `p.result` right after the deal line (as on the over sheet); no "Neue Bestzeit!" / fewest-moves lines | E2E D3 |
| D4 Pyramide draw: two sounds and two buzzes | `landFx`: a card between two talon piles (open → waste) is part of the draw ('draw', merged) | E2E D4; unit `landFx` |
| D5 HUD lost its words ("0:21 50 1.150"); round tag "Loch 2/9 · Nr. 911.863" | Quick games hide the move counter first (`.hud.lean`, screen readers keep it); a round's tag is "Loch 2/9" (+ a non-default variant) | E2E D5, R1; unit `hudTag` |
| D6 A tap on the TriPeaks/Golf waste shook with "nope" | `ownTapDecision`: a waste card that cannot be picked up → nothing | E2E D6; unit |
| D7 No hit slop: 6 px below a 33 px base-row card missed | Overlapping layouts: no card under the point → the nearest top card within `HIT_SLOP` 0.2 cw | unit `hitTest` |
| D8 Covered cards with much showing looked blank ("covered" hid the centre art) | `.covered` only while less than half of `CENTRE_BOX` (x 0.12–0.88, y 0.38–0.92) shows (8 × 8 samples); the full pyramid and peaks still hide it | `quick-integration.test.ts` (both orientations) |
| D9 The over sheet came abruptly | `MOTION.overDelay` 800 ms | unit motion tokens |

Polish (UX review top items): P1 = D3; P2 = D1; **P3 "draw now"**: when the visible board has no move but the stock,
the stock's top card (or its empty slot) glows after the board has rested 1.2 s (`GameScreen.armNudge`, `.nudge`;
legal moves of the visible board only; normal motion pulses the glow's opacity, reduced/off a steady glow; ended by
any change; `audit()` ignores it); P4 = D9; **P5 "Abgeräumt"**: `PileSpec.spent` (cards tinted with the table edge
colour once landed), `PileSpec.caption` ("Abgeräumt" under the slot) and a count badge; "+n" rises where a removed card
lay; **P6 chain end**: a chain of 3 or more that a draw ends holds its pill 600 ms with a small emphasis, then fades
(reduced motion: 600 ms unchanged); P7 = D5; P9 = D6 + D7; **P10 Golf**: columns are `noSlot` (an emptied column
leaves no outline), the description says "Sieben offene Spalten".

Not done:
- the compact one-row over sheet (D9): "Partie neu starten" does not fit a third of a 360 px row without breaking;
  "Ansehen" already shows the board;
- "Nächstes Spiel (Nr. N+1)" on the over sheet: one more full-width row would cover even more of the talon (D9);
- ~~P8 the pass indicator~~ done later (Feinschliff): "Durchgang 1 von 3" (1 pass: "1 von 1"; unlimited: none) under
  the stock in portrait (`rows` 5.7), and in landscape BESIDE the stock towards the pyramid, vertically centred (below
  it there are only 0.15 ch to the open card; beside it rows 0–1 end at col 4.85 and rows 2+ start lower); see
  `PileSpec.passCaption`, `captionSide` in app/README.md;
- the slightly rotated "Abgeräumt" stack: resting transforms belong to the layout engine (`audit()` checks them);
- Golf "Neues Spiel" mid-hole re-deals the hole with a new random deal (unlimited mulligans, as §8.4 intends);
- a rules/help sentence that a Pyramide card never pairs with the card lying on it (design note, rules as §5.1).

Feinschliff (fix round after the regression and UX reviews):
- the hint for a King alone lights only the King: "Abgeräumt" (`PileSpec.spent`) is never lit as a partner (its top
  card read as "pair K♣ with 4♠"); the dashed outline still glides there (`GameScreen.showHint`, polish.spec "what glows");
- while the rosette turns, the empty slot outlines fade too (`.board.celebrating .slot`): the empty "Abgeräumt" frame
  no longer stays half off-screen behind the win sheet (pyramid.spec "win");
- launcher tiles: the buttons of a row line up at the bottom, "+ Neues Spiel" never wraps, and the result line keeps
  its unit ("1.150 Punkte") and breaks before the dot ("· 0 % gewonnen");
- landscape rail: the HUD tag's parts are stacked one per line without the dot ("Nr. 7" / "Unbegrenzt", "Loch 1/9" /
  "Ohne Rundlauf").

---

## Appendix A: prototype measurements (scratch, not shipped)

Plain JS, node 22, deals by the §6 rules. "Full info" = DFS with memo that sees every card (not shippable as a hint,
only to judge rules). "Blind" = a player that follows the §9 planners (never reads face-down cards or the stock).

| Game, rule | Deals | Full info solvable | Blind player wins | Avg result (blind) |
|---|---|---|---|---|
| TriPeaks, wrap | 500 | 97.2 % | 50.2 % | — |
| TriPeaks, no wrap | 500 | 76.8 % | 18.6 % | — |
| Golf, wrap | 5 000 | — | 22.9 % | 2.3 cards |
| Golf, queen | 1 000 / 5 000 | 48.1 % (+2.2 % unknown at 3 M nodes) | 3.8 % | 6.5 cards |
| Golf, stop (classic) | 1 000 / 5 000 | 28.8 % (+0.9 % unknown at 3 M nodes) | 1.2 % | 8.8 cards |
| Pyramide, 1 pass | 100 / 2 000 | ≥ 7 % (65 unknown at 300 k) | 1.1 % | — |
| Pyramide, 2 passes | 100 / 2 000 | ≥ 47 % | 15 % | — |
| Pyramide, 3 passes | 100 / 2 000 | ≥ 54 % | 33 % | — |
| Pyramide, unlimited | 100 / 2 000 | ≥ 43 % (budget) | 37 % | — |

- TriPeaks blind planner: 14 575 calls over 300 games, avg 0.001 ms, max 1.2 ms, max 55 memo nodes (desktop).
- The Pyramide full-information search needs far more than 300 k nodes for many deals (string keys, unpruned pairs);
  this is why no full solver ships and hints stay blind and small.
- Golf full-information search with "stop" took 0.5 s per unsolvable deal worst case; again not shippable, not needed.
