# Spider: specification and integration plan (Phase 5)

Status: spec for the build. Nothing here is code yet. English like the other files in `docs/analyse/`. Every German
UI string is quoted verbatim. Shared strings go into `app/src/app/i18n/de.ts`. Game meta, option and pile labels stay
in `games/spider/`, the same exception Klondike and FreeCell use.

Spider's rules are public domain. Names, art, texts, sounds, hint logic and animations here are our own. Nothing is
copied from a commercial app.

`file:line` refers to the tree at the start of Phase 5 (branch `claude/phase-5-spider`, after the FreeCell
integration). Measurements in §11 and Appendix A come from scratch code under
`/tmp/claude-0/s/787126080508/scratchpad/sp/spec/`. That code is not shipped.

---

## 0. Key decisions (short)

| # | Decision | Why |
|---|---|---|
| D1 | Classic Spider with two decks (104 cards) and 10 columns. Columns 1–4 get 6 cards and columns 5–10 get 5; only the top card is face up. The 50-card stock deals 5 rows of 10. Build down by rank in **any** suit. Only a **same-suit** descending run moves as a unit. Any card or run may go on an empty column. A complete K→A run of one suit leaves the board. There are 8 foundation slots, and the game is won when all 8 are full. | These are the classic rules players know. |
| D2 | Dealing a row is refused while a column is empty (classic rule). Exception: when fewer than 10 cards are left in the tableau, the deal is always allowed. This rule has no option. | The exception removes a classic dead end that has no real solution. Without it the endgame can softlock, which annoys players. |
| D3 | One option, **Farben: 1 / 2 / 4**, default 1. The 1-suit game is all ♠, the 2-suit game is ♠ and ♥, the 4-suit game is all four suits. A second option, **Punkte: Aus / Standard**, defaults to Aus. Stats keys are `suits1`, `suits2` and `suits4`; scoring is not part of the key. | These are the three standard difficulties. Scoring is a matter of taste and does not split the stats. |
| D4 | **Face table.** Card ids stay `0…103` (`newDeck(2)`, the same shuffle for every variant). A per-variant `FaceTable` maps id → displayed face `0…51`. Rules, rendering, the mini-board and ARIA names all use the face. Ids stay unique, so state, undo, saves and animations need no change. | The face table is one small, generic addition. A deal number gives the same card positions in every variant; only the faces differ. |
| D5 | **Finished runs leave by themselves** through a new generic hook, `followUp(s, o)`. It is forced, it does not depend on the autoplay setting, and the engine drains it after every move. Each follow-up is its own `Step` with `follow: true`. It does **not** count as a move (`applyMove(…, { count: false })`). Saves do not store it; replay re-derives it. Undo takes back the player move together with its follow-ups (one entry). | The game state is never "complete run still in a column". Klondike and FreeCell do not define the hook and stay byte-for-byte unchanged. |
| D6 | **Collect animation.** The run peels off the column from its top card (the Ace) to the King: 28 ms stagger, 320 ms travel, starting 140 ms after the move has landed. The King lands last and on top. Only the King gets the landing pulse and the king sweep, plus one `suitComplete` sound and buzz. | This is the high point of Spider, so it gets a clear, calm, readable moment. |
| D7 | **Deal-row animation.** The 10 cards fly from the stock to columns 1…10 in order, 40 ms apart, `dealTravel` 260 ms each, and turn over on arrival. There is one riffle sound (`deal`, count 10) and no vibration. Undo is generic: the cards fly back and turn face down. | This is the real dealing motion and order, and it reuses the deal tokens. |
| D8 | **Tap** chooses a target in this order: (1) a target of the same suit (a natural run forms; the longest resulting run wins, then the leftmost); (2) any other target (the longest descending sequence under the target top wins, then the leftmost); (3) the first empty column, unless the run is the whole column. A tap on the stock deals a row. Drag & drop is the generic mechanism. | The tap goes where a player would put the run. Empty columns are scarce, so they come last. |
| D9 | **Refusals with a reason.** A press on a face-up descending run of mixed suits shakes it and shows "Nur Karten einer Farbe lassen sich zusammen verschieben." A tap on the stock while a column is empty shakes the stock and shows "Erst alle leeren Spalten füllen – dann kannst du austeilen." Both come through `whyNot` with new `MoveRefusal` codes. | These are the two rules new players do not know. The game explains each one when it happens. |
| D10 | **Hints never cheat.** A visible-state lookahead (BFS with transpositions; face-down cards are opaque) finds the shortest plan to the next real progress: a revealed card or a finished run. It runs as the module's `solve` in the existing solver worker. When it finds nothing, the heuristic chain takes over: positive single moves, then "deal a row", then "fill the empty column, then deal". Spider never claims "unsolvable": its `solve` returns only `solved` or `unknown`. | With hidden cards a full solve is not possible, and a hint must not use hidden information. The prototype gives a plan in ~1–2 ms on average (Appendix A). |
| D11 | "Stuck" (`isStuck`) can only happen when the stock is empty, and then only when a bounded lookahead (500 states) finds no progress. The wording is the existing "keine sinnvollen Züge" dialog. | While the stock has cards a useful move always exists: deal, or fill a column and then deal. |
| D12 | **Scoring, Standard:** `max(0, 500 − moves + 100 × finished runs)`. Every player move and every deal counts as a move. The automatic removal of a finished run does not. The score is computed, not stored, so undo restores it for free. With scoring off, the HUD shows no points. | This is the familiar scheme, and it needs no counter or effect. |
| D13 | Numbered deals 1…1 000 000 (`dealRange`): seed = deal number, `shuffledDeckV1`, `dealVersion 1`. "Neues Spiel" picks a uniformly random number. Deals are not filtered for solvability. The HUD shows "Nr. 4.711", plus " · 2 Farben" or " · 4 Farben" for a non-default variant. | This reuses the FreeCell number UI ("Spiel wählen …", `?deal=`). Exact Spider solvability is not computable cheaply. |
| D14 | Portrait: 8 foundation slots in the top row from the left and the stock at the right. The stock is a grouped fan: one back per remaining deal. The 10 columns fill the board below. Landscape: the stock is a vertical group fan on the left edge, the 10 columns are in the middle, and the foundations sit in a 2 × 4 block on the right. Left-hand mode is generic mirroring. Cards are **29 / 33 / 38 px** wide on 320 / 360 / 412 px phones, 44 px on a 660 × 360 phone in landscape, and 65–77 px on tablets. | 10 columns is the binding constraint. All 8 foundations stay visible, because they are the progress display. |
| D15 | **Big index** under 48 px card width (`.board.bigix`): the rank is 0.50 cw instead of 0.44 cw and the pip 0.30 cw. The fanned step follows the larger rank. This is a layout flag, not a game-specific style. | At 29–33 px the normal index is 12.8–14.5 px tall. Spider shows the most fanned face-up cards of all games, so readability of the index decides playability. |
| D16 | No auto-complete and no autoplay hooks. The autoplay setting has no effect in Spider. The settings note says so. | No foundation building happens in Spider. Finished runs always leave by themselves (D5). |
| D17 | Win effect: only first-deck cards (ids < 52) form the rosette. Second-deck cards fade out in place. Particles use only the suits in play. | The rosette is designed for 52 positions. Two cards on one spot would look broken. |

---

## 1. Audit: where shared code breaks for Spider

"OK" means the code is already generic and Spider needs nothing. Every fix is additive: Klondike and FreeCell
behaviour, saves, stats and settings stay as they are. Fix IDs (S1…S20) are the SHARED builder's work items (§19.5).

| # | file:line | Assumption | Spider impact | Generic fix |
|---|---|---|---|---|
| A1 | `engine/card.ts:6,43,47,51` | `CardId = deck·52 + suit·13 + rank−1`; `suitOf = floor(c/13) % 4`, `rankOf = c % 13 + 1` | OK for ids 0…103. In 1- and 2-suit Spider, though, the **displayed** suit is not `suitOf(id)`. | S2: `FaceTable`, `suitFaces()`, `faceOf()` in `engine/card.ts`. Ids are unchanged. |
| A2 | `engine/card.ts:78` `cardName`, `:83` `newDeck(decks)` | One deck per name | `cardName(id)` names the wrong suit in 1- and 2-suit games | S2/S8: callers pass `faceOf(faces, c)` |
| A3 | `engine/rng.ts` `shuffledDeckV1(seed, cards)` | — | OK, works on a 104-card array. **Never change `mulberry32`/`shuffleV1`.** | none |
| A4 | `engine/state.ts` `createState(nCards, pileIds)`, `deserializeState` | Checks that every id 0…nCards−1 appears exactly once | OK for 104 | none |
| A5 | `engine/moves.ts:24–26` Move union | Already has `{ t: 'dealRow' }`; `isMove` accepts it | OK | none |
| A6 | `engine/moves.ts:203` `applyMove` | Every applied move adds a `moves` effect (+1) | The removal of a finished run would count as a move and cost a point | S3: `applyMove(game, s, m, o, opts?: { count?: boolean })`; `count: false` adds no `moves` effect |
| A7 | `engine/history.ts` `Step { move, effects }` | Every step is a move the player or autoplay chose | Follow-up steps must be recognisable for saves and animation | S3: `Step.follow?: true` |
| A8 | `engine/session.ts:76–81` `play`, `:84` `autoPlayNow`, `:98–104` `autoComplete`, `:162` `storePlan`, `:210` `chainAuto` | After a move only optional autoplay (policy) runs | No forced follow-ups. A finished run would stay in the column, and plans would simulate a different board than play produces. | S3: `drainFollowUps()` after **every** applied move (player, autoplay, auto-complete, plan simulation) |
| A9 | `engine/autoplay.ts:42` `planAutoComplete` | Simulates with `applyMove` only | Not used by Spider, but must stay consistent | S3: drain follow-ups in the simulation |
| A10 | `persist/savegame.ts:62` `toSaved`, `:104` `decodeEntries`, `:123–128` `replayEntry` | Stores every step's move; replay is `applyMove` per stored move | Storing follow-ups would double-apply them on replay (with the hook on) or need a count flag | S4: `toSaved` skips `follow` steps; `replayEntry` drains follow-ups after each replayed move. Old saves are unaffected (no follow steps exist). |
| A11 | `games/types.ts:69` `MoveRefusal` | Capacity is the only refusal reason | Spider needs `mixedRun` and `dealBlocked` | S1: union of three codes |
| A12 | `games/types.ts:58–66` `SolveResult` doc | `solved.moves` lead to a win; `unsolvable` is a proof | Spider's lookahead plans lead to the next progress point and never prove anything | S1: doc only. Games with hidden cards may return a plan to progress and never return `unsolvable`. No type change. |
| A13 | `games/types.ts:76ff` `GameModule` | No face table, no forced follow-ups | — | S1: `faces?(o)`, `followUp?(s, o)` |
| A14 | `games/types.ts:185–206` `GameShelf` | Faces = ids; progress counted in cards | The mini-board would draw wrong suits; "52 von 104 Karten abgelegt" reads oddly | S1: `faces?(raw)`, `progressUnit?: 'card' \| 'run'` |
| A15 | `games/types.ts` `GameMeta.category`, `decks` | — | OK (`'spider'`, `2` exist) | none |
| A16 | `engine/pile.ts` `PileSpec` fixed-extent fan | One fan step per card, or only the top `fanLimit` | The stock should show one back per remaining **deal** (groups of 10) | S5: `PileSpec.fanGroup?: number` |
| A17 | `render/layout-engine.ts:50–61` `DEFAULT_TUNING.indexCap`, `minFaceUpStep:64` | One index size | At 29–33 px the rank is too small for the many face-up fans of Spider | S5: `LayoutSpec.bigIndex?: { below: number }`, `LayoutTuning.bigIndexCap`, `BoardLayout.bigIndex` |
| A18 | `render/layout-engine.ts:220–227` fixed-extent branch | Steps for `fanLimit` | Needs the group step (A16) | S5 |
| A19 | `render/layout-engine.ts:198` `gap = cw·0.12` | Reported gap | Only reported (magnet/hit slack), not used for positions | OK, none |
| A20 | `render/layout-engine.ts` `hitTest`, `buriedCards`, `resolveDrop` | Buried grabs only on tableau; the forgiving foundation rule only for foundations that accept drops | OK: Spider foundations refuse every drop (`canDrop` false), so the forgiving rule never fires | none |
| A21 | `render/board-view.ts:116–129` `createCardElement(c, labels)` | Suit, colour, court class and title from the id | Wrong faces in 1- and 2-suit games | S8: `createCardElement(c, labels, face = c)` |
| A22 | `render/board-view.ts:202–222` constructor builds `nCards` elements once | Faces fixed for the screen's life | The variant (and so the faces) can change with a new game on the same screen | S8: constructor param `faces?: FaceTable` and `setFaces(faces)` (rebuilds only the fronts that change) |
| A23 | `render/board-view.ts:226` `setLabels` → `relabelCard(el, c, labels)` | Label from the id | Must use the face | S8 |
| A24 | `render/board-view.ts:338` `.lg` toggle | Size class only | — | S8: also toggle `.bigix` from `layout.bigIndex` |
| A25 | `render/board-view.ts:152` `landFx`, `:361` `arrive`, `:529` `landed` (king sweep `:547`), `:586/591` `flushLandings` | Every card landing on a foundation sounds `foundation`; a King on a foundation sounds `suitComplete` and sweeps | A collected run would give 12 `foundation` sounds plus a sweep per card | S9: `RenderOptions.collect?: PileId[]`: stagger, travel, and landing effects on the top card only (§15.2) |
| A26 | `render/board-view.ts:838` `shake(c)` | Returns early for cards not shown face up | The stock top is face down, so "deal blocked" could not shake it | S10: `shake(c, { faceDown?: boolean })` shakes a face-down card too |
| A27 | `render/mini-board.ts:55` `MINI_TUNING`, `:74` foundation cards, `:123` `suitOf(c.card)` | Faces = ids | Wrong faces in the "Weiterspielen" preview | S11: `miniBoard(…, faces?)`, `MiniCard.face`; `MINI_TUNING.bigIndexCap` |
| A28 | `render/effects/win.ts:87–113` gather + rosette by `suitOf`/`rankOf` | 52 cards, 4 foundations, 4 suits | 104 cards → two cards per rosette slot; 8 foundations; 1-suit games use ♠ only | S12: rosette only for ids < 52, other cards fade out (restored on stop); `celebrate(board, { suits? })` |
| A29 | `app/shell/launcher.ts:78` `L.progress` | Progress in cards | "26 von 104 Karten abgelegt" | S13: `progressUnit: 'run'` → `launcher.progressRuns` |
| A30 | `app/shell/launcher.ts:113–128` `art()` + `createCardElement` | — | OK: Spider's art uses ids < 52 with the right faces | none (perf: S14) |
| A31 | `app/shell/launcher-model.ts:41` `boardFits` | Generic | OK | none |
| A32 | launcher grid `repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr))`; `tests/e2e/launcher.spec.ts:364–386` perf (< 50 ms lower quartile at 4× throttle) | Two tiles | A third tile with 7 art cards; on 2-column phones it sits alone in its row | S14: measure; cache art markup; let a lone last tile span the row on 2-column grids. **Do not loosen the test.** |
| A33 | `app/game/game-screen.ts:153` `new BoardView(…, game.nCards)` | — | Faces missing | S8: pass `game.faces?.(opts)`; call `setFaces` on every session change (new game, resume, rules change, `debugLoadState`) |
| A34 | `app/game/game-screen.ts:328–336` stock tap | A null stock action only means "no passes" (Klondike) | A refused deal must say why | S10: stock tap → `whyNot(s, stock, top, null)` → toast + face-down shake |
| A35 | `app/game/game-screen.ts:372–376` `refuse()` | Only `capacity` gets a toast | `mixedRun`, `dealBlocked` | S10: `switch (why.code)` |
| A36 | `app/game/game-screen.ts:358` `excess()` | `capacity` only | OK (checks the code) | none |
| A37 | `app/game/game-screen.ts:520–530` solver hint | `unsolvable` is told to the player | Spider never returns it | OK (S1 doc) |
| A38 | `app/game/game-screen.ts:622–645` `showHint` | Handles `draw`, `recycle`, `move` | A `dealRow` hint would show nothing | S15: `dealRow` → mark the stock top (or the slot) and toast `hint.dealRow` |
| A39 | `app/game/game-screen.ts:704–727` `animateEntry` | Later steps are autoplay flights (170 ms, `context 'auto'`); a single step renders once | Collect steps and the deal-row step need their own timing | S9: per step, `dealRow` → deal-row options (§15.1); `follow` → wait for the previous flight, then a collect render (§15.2) |
| A40 | `app/game/game-screen.ts:880–905` `deal()` | Tableau cards dealt from the stock in row order; `dealStaggerFor(n)` | OK: 54 cards → 17 ms stagger, cards fly from the stock | none |
| A41 | `fx/spec.ts` `soundFor` / `vibrationFor` | `deal` sound only for cause `deal`; vibration only for `player` (and win) | The deal-row riffle must not buzz; the collect must buzz once | OK with the contexts of §14 |
| A42 | `fx/spec.ts` `dealTicks(count)` | Count from `FeedbackDetail.count` | OK (count 10 → short riffle) | none |
| A43 | `input/board-input.ts` | A press on an unpickable card → no lift → tap | OK: the tap path tells `mixedRun` | none |
| A44 | `stats/stats.ts` | Generic per `variantKey`; best score when not null | OK | none |
| A45 | `app/i18n/de.ts:195` `settings.autoPlayNote` | Mentions FreeCell | Spider ignores the setting | S16: one more sentence |
| A46 | `app/i18n/de.ts:231` `settings.suitColorChoices` "2 Farben"/"4 Farben" (colour scheme) | — | Name clash with Spider's "2 Farben"/"4 Farben" (number of suits) | Accepted: different sections ("Farben der Kartensymbole" vs "Regeln: Spider"); Spider's note says what "Farbe" means. No change. |
| A47 | `tests/unit/registry.test.ts` | Checks shelf vs module | Must also check `faces` and `progressUnit` | S17 |
| A48 | `app/README.md` "Adding a game", hooks table | — | New hooks | S18 |
| A49 | `engine/session.ts:33` `MAX_AUTO_CHAIN = 104` | — | OK | none |

---

## 2. Rules

- **Cards:** 104 = `newDeck(2)` (ids 0…103). The displayed face is `faceOf(faces, id)` (§4).
- **Piles:** `stock`; foundations `f0…f7`; tableau `t0…t9`.
- **Deal:** see §3.
- **Moves in the tableau:**
  - The movable unit is the card at `index` and everything above it. Every card in it must be face up, and the unit
    must be a **natural run**: same face suit, each card one rank lower than the card below it. A single face-up top
    card is always a natural run.
  - **Target:** any other column whose top card is one rank higher than the run's bottom card, **in any suit**, or an
    empty column (any run, any rank).
  - After a move, a face-down card left on top of the source column turns face up (as part of the same move).
- **Dealing a row** (`{ t: 'dealRow' }`):
  - The 10 top stock cards go to `t0, t1, …, t9`. The **last element** of the stock array goes to `t0`. Each card
    turns face up.
  - Legal when the stock is not empty and **either** no column is empty **or** the tableau holds fewer than 10
    cards (D2).
- **Finished runs:**
  - When a column's top 13 cards are K, Q, …, A of one face suit, all face up, they move to the first empty
    foundation (lowest index) as a follow-up (§8).
  - They land Ace at the bottom and King on top (`moveCards(…, { reversed: true })`).
  - A face-down card left on top of the column turns face up in the same follow-up.
  - Several finished runs (for example after a deal) leave one after another, from `t0` to `t9`.
- **Foundations are final.** No drag, tap or move ever takes a card from a foundation.
- **Win:** all 8 foundations hold 13 cards (`isWon`).
- **Moves counter:** every player move and every dealt row adds 1. Follow-ups add nothing (D5).

---

## 3. Deals and game numbers

### 3.1 Algorithm (deal version 1)

```
d = shuffledDeckV1(seed, newDeck(2))        // 104 ids, mulberry32 Fisher–Yates
for i in 0..53: push d[i] onto t(i % 10)    // t0..t3 get 6 cards, t4..t9 get 5
the top card of every column is face up, all others face down
stock = d[54..103] (array order; the last element is the top), all face down
foundations empty, moves 0
```

The deal does not depend on the options. The 1-, 2- and 4-suit versions of "Nr. 4711" have the same id layout and
differ only in faces.

### 3.2 Golden data (scratch implementation of §3.1; the engine test must reproduce it)

Notation: rank + suit of the **4-suit face** (= the id's own suit), `'` = second deck (id ≥ 52). Ids in brackets.

| Seed | Column tops t0…t9 | `t0` ids bottom→top | Next row (t0…t9) | `stock[0]` |
|---|---|---|---|---|
| 1 | 8H QD AS' AC' 3C 6D TD' 2C' 8D' 6S' | 72, 6, 93, 97, 1, 20 | AH' AS 2S' 9C' 6C' 2D 9S' 5H' 2C 4C' | 79 |
| 4711 | TC' JH 6S' 9S' AH' AD' 7D' QH' 9S 6S | 97, 77, 88, 28, 99, 100 | QD TH' 7S 4S' 5S KD 9C KS 8C' 2D' | 75 |
| 1000000 | KC KC' 9C TC 7C' 4S 9H' 5D 6H 3S' | 44, 71, 38, 94, 7, 51 | 3D 8D' 5H 8H' 2S' 3H' 4D' QS' 4S' 4C | 93 |

### 3.3 Numbers in the app

- `dealRange = { min: 1, max: 1_000_000 }`.
- `randomSeed(o, random) = 1 + floor(random() · 1_000_000)`.
- No `knownUnsolvable`.
- The HUD tag, "Spiel wählen …", `?deal=` and the win dialog's "next deal" are all generic (FreeCell machinery).
- `GameShelf.numbered.isDefaultVariant(raw) = normalizeOptions(raw).suits === 1`.

---

## 4. Options, variants, faces, stats

```ts
export interface SpiderOptions { suits: 1 | 2 | 4; scoring: 'none' | 'standard' }
defaultOptions = { suits: 1, scoring: 'none' }
```

| Option key | `label` | Choices (value → label) | `note` |
|---|---|---|---|
| `suits` | 'Farben' | 1 → '1 Farbe', 2 → '2 Farben', 4 → '4 Farben' (without '(leicht)' and so on since there are levels, `app/README.md` "Levels") | 'Farbe heißt hier Kartenfarbe (Pik, Herz, Karo, Kreuz). Mit 1 Farbe sind alle Karten Pik, mit 2 Farben Pik und Herz. Je mehr Farben, desto schwerer. Leicht, Mittel und Schwer gelten jeweils für die Zahl der Farben, die du hier wählst: Mit 4 Farben ist auch Leicht nicht einfach.' |
| `scoring` | 'Punkte' | 'none' → 'Aus', 'standard' → 'Standard' | 'Standard: Start mit 500 Punkten. Jeder Zug und jedes Austeilen kostet 1 Punkt, jede fertige Folge bringt 100 Punkte.' |

- **`normalizeOptions(raw)`:**
  - `suits` must be one of 1, 2 or 4. Numeric strings "1", "2" and "4" are accepted. Anything else → 1.
  - `scoring` must be one of the two values. Anything else → `'none'`.
- **`variantKey(o)`:** `` `suits${o.suits}` ``.
- **`variantLabel(o)`:** '1 Farbe' | '2 Farben' | '4 Farben' (with a non-breaking space ` ` between number and
  word, like the existing settings strings).
- **Faces:** `faces(o) = suitFaces(104, SUIT_SETS[o.suits])`, where `SUIT_SETS = { 1: [0], 2: [0, 1], 4: [0, 1, 2, 3] }`
  (♠ / ♠♥ / ♠♥♦♣).
  - `suitFaces(n, suits)[c] = suits[floor(c/13) % suits.length] · 13 + c % 13`.
  - For 4 suits this is `c % 52`, the same as `suitOf`/`rankOf` today.
  - The table is cached per variant (the same array instance every call).
- **Rules use faces:** `fs(c) = suitOf(faces[c])`, `fr(c) = rankOf(c)` (the rank never changes).
- **Stats:** generic. "Bestes Ergebnis" appears for games with scoring on, mixed in one bucket per suit count (scoring
  off records no score). "Wenigste Züge" counts player moves and deals.
- **Option changes during a game:** generic behaviour. The new options apply from the next game, and faces always
  come from `session.opts`, never from the settings.

---

## 5. Module shape (`games/spider/`)

| File | Content |
|---|---|
| `rules.ts` | Pile ids (`STOCK`, `FOUNDATIONS`, `TABLEAU`), `SUIT_SETS`, face helpers, `isNaturalRun`, `runStart`, `completeRunAt`, `firstEmptyFoundation`, `canPickUp`, `canDrop`, `isLegal`, `apply`, `legalMoves`, `followUp`, `isWon`, `score`, `validateState`, `pileIds` |
| `deal.ts` | `deal(seed, o)` (§3.1) |
| `options.ts` | `SpiderOptions`, `defaultOptions`, `options` (OptionSpec[]), `normalizeOptions`, `variantKey`, `variantLabel`, `faces` |
| `layout.ts` | `spiderLayout(o, orientation)` (§11) |
| `analysis.ts` | `tapAction`, `whyNot`, `hintScore`, `hintPlan`, `isStuck` |
| `search.ts` | `lookahead(s, o, budget)`, `solve(s, o, budget)` (§9) |
| `shelf.ts` | `spiderShelf: GameShelf` (§13) |
| `compat.ts` | Local mirrors of the not-yet-existing shared API (§19.2). **Deleted at integration.** |
| `index.ts` | `export const spider = { … }` |

Module fields:

| Field | Value |
|---|---|
| `id` | `'spider'` |
| `rulesVersion` | 1 |
| `dealVersion` | 1 |
| `nCards` | 104 |
| `meta.title` | 'Spider' |
| `meta.description` | 'Baue Folgen von König bis Ass in einer Farbe – mit 1, 2 oder 4 Farben.' |
| `meta.decks` | 2 |
| `meta.category` | `'spider'` |
| `meta.difficulty` | 2 |
| `meta.minutes` | 12 |

`pileIds(o)` is `['stock', 'f0', …, 'f7', 't0', …, 't9']`, independent of the options.

Pile labels: 'Stapel', 'Ablage 1' … 'Ablage 8', 'Spalte 1' … 'Spalte 10'.

Spider defines no `autoMove`, no `canAutoComplete`/`autoCompleteStep` and no `knownUnsolvable`.

---

## 6. Moves, canonical order, apply

- **`canPickUp(s, pile, index, o)`:** true when `pile` is a tableau column, `0 ≤ index < len`, `pile[index]` is face
  up, and `pile[index…]` is a natural run (face suits).
- **`canDrop(s, from, index, to, o)`:** true when `canPickUp` holds, `to` is a tableau column other than `from`, and
  `to` is empty or `fr(top(to)) === fr(pile[index]) + 1`. Foundations and the stock: false.
- **`isLegal(s, m, o)`:**
  - `move` to a tableau column: as `canDrop`.
  - `move` to a foundation (the follow-up only): `from` is a tableau column, `index === len − 13`, the 13 cards form
    a natural run starting with a K, and `to === firstEmptyFoundation(s)`. A player cannot produce it: `canDrop` is
    false, and `tapAction`/`legalMoves` never return it.
  - `dealRow`: as §2.
  - Anything else: false.
- **`apply(s, m, o)`** uses only the effect helpers:
  - **Tableau move:** `moveCards(from, index, to)`. If the new top of `from` is face down, `flipCard(top, true)`.
  - **Foundation move:** `moveCards(from, index, to, { reversed: true })`, then the same flip.
  - **`dealRow`:** for i = 0…9: `moveCards('stock', stock.length − 1, t_i)` and `flipCard(card, true)`. The effects
    alternate move, flip, move, flip.
  - No score effect (§10).
- **`legalMoves(s, o)`** is canonical:
  - Tableau moves in source order `t0…t9`, index from the top down, target order `t0…t9`.
  - Only the **first** empty column is used as an empty target.
  - A whole column never moves to an empty column.
  - `dealRow` is listed last when legal.
  - Foundation moves are never listed.
- **`followUp(s, o)`:** for `t0…t9` in order, the first column whose top 13 cards are a complete run gives
  `{ t: 'move', from, index: len − 13, to: firstEmptyFoundation }`. Otherwise null.
- **`isWon(s)`:** all `f0…f7` have length 13.
- **`validateState(s, o)`** (loaded games):
  - **Stock:** all face down, length in {0, 10, 20, 30, 40, 50}.
  - **Foundations:** each one is empty, or holds exactly 13 face-up cards of one face suit, A…K from bottom to top.
    They are filled contiguously: if `f_k` is non-empty, then `f_{k−1}` is non-empty.
  - **Columns:** face-down cards come first, then face-up cards. A non-empty column has a face-up top. No column ends
    in a complete run.
  - (Ids and their count are already checked by `deserializeState`.)

---

## 7. Input

### 7.1 Drag

Generic. A press on a natural run lifts it. A press on a face-up card that is not part of a natural run up to the top
does not lift; it becomes a tap and is refused (`mixedRun`, §7.3). Drops follow `canDrop`. Foundations never highlight
as targets. The magnet and preview are generic.

### 7.2 Tap: `tapAction(s, pile, index, o)`

1. **`stock`:** `dealRow` if legal, else null (GameScreen then asks `whyNot`).
2. **Foundation**, or a face-down or unpickable card: null.
3. **Tableau run R = pile[index…]**. Candidate targets are all other columns that accept R:
   1. Non-empty targets whose top card has R's face suit. Pick the one with the **longest natural run ending at the
      target top**. Ties go to the leftmost column.
   2. Other non-empty targets. Pick the one whose top card ends the **longest descending (rank-only) face-up
      sequence** in that column. Ties go to the leftmost column.
   3. The first empty column, if `index > 0`.
   4. Otherwise null.

"Leftmost" means pile order (`t0` first). This is independent of left-hand mirroring, because the mirrored board keeps
the columns in reading order. The tap-select-tap mode (setting off) is generic.

**Tap follows the shown hint (§20, generic):** while a hint move is shown for this board (`GameScreen.shownHint`,
cleared on every change), a tap on exactly that run's bottom card plays the hint, not `tapAction`. Without this, a
"fill the empty column" hint was undone by the tap's own rule (the run went to another column and back).

### 7.3 `whyNot(s, from, index, to, o)`

| Case | Result |
|---|---|
| `from === 'stock'`, `to === null`, stock not empty, a column is empty, and the tableau holds ≥ 10 cards | `{ code: 'dealBlocked' }` |
| `from` is a tableau column, `pile[index]` face up, `pile[index…]` descending by rank with every card face up, but with more than one face suit | `{ code: 'mixedRun' }` (for taps and drops) |
| Everything else | null (shake only) |

### 7.4 Keyboard

Generic. Space taps the stock (deal). The arrow and Enter selection is the existing one.

---

## 8. Follow-ups (generic, new)

```ts
// games/types.ts
/**
 * A forced move the game makes by itself after every applied move (Spider: a finished K→A run goes to
 * a foundation). Not a player choice and independent of the autoplay setting. The engine applies it
 * with `applyMove(…, { count: false })` as its own Step (`follow: true`) and repeats until null
 * (at most MAX_FOLLOW_UPS). Never part of saves, plans or solver output: they are re-derived.
 */
followUp?(s: GameState, o: O): Move | null;
```

- `engine/autoplay.ts`: `export const MAX_FOLLOW_UPS = 16;`
- `export function drainFollowUps<O extends object>(game: GameModule<O>, s: GameState, o: O): Step[]` loops
  `followUp` until null, an illegal move, a won state or the cap is reached. Each step is
  `{ ...applyMove(game, s, m, o, { count: false }), follow: true }`.
- **Where it runs:**
  - after the player move in `session.play`;
  - after each autoplay move in `chainAuto`;
  - after each move in `session.autoComplete` and `planAutoComplete`;
  - after each move in `storePlan` (plan keys are taken before each plan move, after the previous follow-ups);
  - after each replayed move in `replayEntry`.
  - `autoPlayNow` does not start with a drain. A valid loaded state never needs one (`validateState`).
- **Saves:** `toSaved` writes `m: steps.filter((st) => !st.follow).map((st) => st.move)`. An entry always has at least
  one non-follow move. `encodeSession`'s base state reverts all steps, follow-ups included. The format is unchanged
  (`v: 1`).
- **Undo/redo:** generic. One entry is the player move plus its follow-ups.
- **Games without `followUp`:** `drainFollowUps` returns `[]`. Klondike and FreeCell histories, saves and animations
  are identical to today.

---

## 9. Hints, lookahead, "stuck"

### 9.1 Lookahead (`games/spider/search.ts`, DOM-free, sync)

```ts
export function lookahead(s: GameState, o: SpiderOptions, maxNodes: number, maxMs?: number):
  { status: 'found'; moves: Move[]; nodes: number } | { status: 'none' | 'budget'; nodes: number };
```

- **Searches the visible state only.**
  - Face-down cards are opaque: their count matters, their ids are never read.
  - The stock and `dealRow` are excluded.
  - The state key is, per column, the face-down count plus the face ids of the face-up cards. The columns are sorted,
    so symmetric boards collapse.
- **Moves:** `legalMoves` without `dealRow`, plus one pruning rule: never move a card off a face-up parent that has
  the same face suit and rank + 1 (breaking a natural run never helps here). **Exception (§20, R1):** a split of the
  run onto its own natural parent elsewhere (the target top has the split card's face suit and rank + 1) is generated
  when it completes a run (terminal) or builds a natural run longer than the whole source run was. Without it a run
  that only a split completes was invisible, and `isStuck` said "keine sinnvollen Züge" with a run one move away
  (3 of 60 hint-driven 1-suit games).
- **Breadth-first by depth with a seen-set.** A child is **terminal** when its move reveals a face-down card or
  completes a run (13 natural cards headed by a K at the target top). The first depth that has terminals returns the
  best terminal of that depth.
- **Terminal value:**
  `150·run + 100·reveal + 20·emptyColumns − 5·faceDownLeftInSource + w·naturals`, `w` = 2 with 1 suit and 40 with 2 or
  4 suits (§20 Feinschliff; a finished run keeps its 12 links in the count).
  - It is computed **before** the revealed card is looked at.
  - Ties go to the earlier candidate in canonical order.
- **Plan:** the path of player moves to the terminal. Follow-ups are not listed; the session re-derives them.
- **Fairness test:** permuting the ids of face-down cards (in 4-suit games) never changes the result.

### 9.2 `solve(s, o, budget)` → generic worker flow

- `solve` (in `analysis.ts`) with at most `min(budget.maxNodes, 40_000)` states:
  - 1 suit: the plain `lookahead`; 2 and 4 suits: the planner of §21 (its plan may end with `dealRow`).
  - a plan → `{ status: 'solved', moves, nodes }`; none → `{ status: 'unknown', nodes }`.
  - It **never** returns `unsolvable`.
- GameScreen's existing flow:
  - presolve in the worker;
  - `solved` → `adoptPlan` → show the first move;
  - `unknown` → `heuristicHint()` = `session.hint()` (plan, then `bestHint` by `hintScore`, then `hintPlan`).

### 9.3 `hintScore(s, m, o)` (single moves; > 0 = worth suggesting)

With 2 and 4 suits only a move that completes a run scores (§21: the plan judges everything else). 1 suit:

```
+200  the move completes a run
+100  the move reveals a face-down card
 +60  the move empties its source column (only once the stock is empty, §20 Feinschliff)
 +40 + run length   the target top has the run's face suit (a natural forms)
 −60  the move breaks a natural run at the source (the run's parent card is face up with the same face suit and rank + 1)
   0  dealRow, moves to an empty column that reveal nothing, any other move
```

A move scores > 0 only when it strictly increases (finished runs, revealed cards, naturals, empty columns) in that
lexicographic order. So following positive hints can never loop. §20 Feinschliff: a join that empties its column while
the stock has cards scores 0 when only a split of a natural run could fill that column for the deal (`fillSplits`).

### 9.4 `hintPlan(s, o)`

2 and 4 suits: the planner of §21 with a smaller beam. 1 suit:

1. `lookahead(s, o, 3000)`. If it finds a plan, return it.
2. Else, if the stock is empty → null. Else `tidy(s, o, 3000)` (§20 Feinschliff: "tidy before dealing"). If it finds a
   plan, return it.
3. Else, if `dealRow` is legal → `[dealRow]`.
4. Else, if the deal is blocked by an empty column → `[fill, …, fill, dealRow]` (one fill per empty column). `fill`
   moves the maximal natural run at the top of a column with ≥ 2 cards into the first empty column. Prefer runs headed
   by a King (+10), then longer runs, then the leftmost source; −20 for a run that rests on a face-up card one rank
   higher (it already builds there). A whole-column run is split only as the last resort.
5. Else null.

`showHint(dealRow)` marks the stock top and toasts `hint.dealRow` (S15).

### 9.5 `isStuck(s, o, thorough?)` (runs after every move, < 5 ms)

- Stock not empty → false. A deal is possible, or a fill makes it possible: with ≥ 10 cards in ≤ 9 columns, some
  column has ≥ 2 cards.
- Otherwise, no legal move at all → true.
- Otherwise, `lookahead(s, o, 500)` (15 ms guard):
  - `found` → false;
  - `budget` → false;
  - `none` → true.
- `thorough` (§20, D3; generic hook parameter, `GameSession.isStuck(true)`): only when the player asked for a hint
  and none was found. Same rules with 20 000 states / 300 ms. A proof (nothing reachable) opens the stuck sheet
  instead of the toast `hint.none`; a budget gives the toast `hint.noWayForward` with the button "Zug zurücknehmen"
  when the stock is empty (§20 Feinschliff), else `hint.none`.

The UI keeps "keine sinnvollen Züge" wording; it never says "verloren".

---

## 10. Scoring

```ts
score(s, o) = o.scoring === 'none' ? null : Math.max(0, 500 − s.moves + 100 · finishedRuns(s))
finishedRuns(s) = number of non-empty foundations
```

There is no counter and no effect, so undo and redo restore the score automatically. Follow-ups do not count as moves
(D5), so a finished run is exactly +100. The win dialog and stats are generic.

---

## 11. Layout (`games/spider/layout.ts`)

Constants: `CARD_ASPECT 1.4`, `GAP 0.06`, `PITCH 1.06`. Columns: `fan 'down'`, `extent 'fill'`, `emptyHint 'none'`.
Foundations: `fan 'none'`, `emptyHint 'none'`. Stock: `emptyHint 'none'`, `fanGroup 10`.

**Portrait** (`cols 10.54`, `rows 4`)

```
[f0][f1][f2][f3][f4][f5][f6][f7]   [stock ▸▸▸▸]     row 0
[t0][t1][t2][t3][t4][t5][t6][t7][t8][t9]         row 1.15, filled down to the bottom edge
```

| Pile | Position and fan |
|---|---|
| `f_i` | `{ col: i·1.06, row: 0 }` |
| `stock` | `{ col: 9.54, row: 0 }`, `fan 'left'`, `fanStep { faceUp: 0.2, faceDown: 0.2 }`, `extent 1.8`, `fanGroup 10` |
| `t_i` | `{ col: i·1.06, row: 1.15 }`, `fanStep { faceUp: 0.28, faceDown: 0.12 }` |

Layout-level fields: `keepOrder: [FOUNDATIONS]`, `fill: { indexPad: 4 }`, `bigIndex: { below: 48 }`.

**Landscape** (`cols 14.2`, `rows 4.24`)

| Pile | Position and fan |
|---|---|
| `stock` | `{ col: 0, row: 0 }`, `fan 'down'`, `fanStep { faceUp: 0.14, faceDown: 0.14 }`, `extent 1.56`, `fanGroup 10` |
| `t_i` | `{ col: 1.3 + i·1.06, row: 0 }`, `fanStep { faceUp: 0.28, faceDown: 0.12 }` |
| `f_i` | `{ col: 12.14 + (i % 2)·1.06, row: floor(i/2)·1.08 }` |

Layout-level fields: `keepOrder: [FOUNDATIONS]`, `fill: { minUpStep: 0.2, indexPad: 4, minScale: 0.8 }`,
`bigIndex: { below: 48 }`.

**Grouped stock fan (S5):**
- Cards `j` and `j+1` are offset by one step only when `floor(j/10) ≠ floor((j+1)/10)`.
- `groups = ceil(n/10)`; `step = min(fanStep.faceUp, (extent − 1)/(groups − 1))`.
- 50 cards show 5 backs, 10 cards show 1, an empty stock shows the empty slot.
- In portrait the next group to deal is the leftmost back; in landscape it is the lowest. A tap anywhere on the stock
  deals.

**Big index (S5):** `bigIndex` is decided from the **grid** card width (before fill shrinking), so it does not
flicker. When `gridCw < below`:
- the layout uses `tuning.bigIndexCap` in place of `indexCap` in `minFaceUpStep`;
- `BoardLayout.bigIndex = true`;
- BoardView sets `.board.bigix`.

| Setting | Normal print | Large print (Großdruck) | Mini-board |
|---|---|---|---|
| `bigIndexCap` | 0.35 (0.50 × 0.70) | 0.374 (0.56 × 0.668) | `MINI_TUNING`: = its `indexCap` |
| CSS rank size | 0.50 cw | 0.56 cw | — |
| CSS pip size | 0.30 cw | 0.30 cw | — |

Acceptance criteria:
- "10" never touches the pip (pixel check in `look.spec`).
- The centre art never peeks out from under a fanned card (existing `centreClearance` test run on a Spider board at
  320 × 552 and 360 × 640, normal and large print). If it would, the builder lowers `indexPad` or the CSS rank size,
  **not** the test.

**Measured (scratch run of the real `computeLayout` with this spec):**

| Board (px) | Card width | Face-up cards that fit under 5 face-down (normal / bigIndex / bigIndex + large print) |
|---|---|---|
| 320 × 552 | 29.2 | 30 / 27 / 26 |
| 360 × 634 | 32.8 | 32 / 30 / 28 |
| 412 × 809 | 37.6 | 38 / 35 / 34 |
| 712 × 1032 tablet | 64.9 | 31 / 28 / 26 |
| 800 × 1174 tablet (`.lg`) | 72.9 | 32 / 29 / 27 |
| 660 × 360 landscape | 43.7 | ≈ 15 before shrinking; 18 face-up → 39.0, 22 face-up → 34.9 |
| 1138 × 600 tablet landscape | 77.3 | — |

A Spider column rarely holds more than ~20 face-up cards, so portrait never shrinks in practice.

---

## 12. Visual

- **Faces** come from the face table. 1-suit games are all ♠, 2-suit games ♠ and ♥. The suit-colour setting ("Farben
  der Kartensymbole") applies as usual.
- **Empty foundation slots** are plain wells (`emptyHint 'none'`). They fill left to right, so the row reads as
  "progress: 3 of 8". An empty column is a plain slot. An empty stock is a plain slot without the recycle arrow.
- **Big index** under 48 px (§11).
- **The stock** shows one back per remaining deal.
- **Hints:** the existing outlines. For a `dealRow` hint, the outline goes on the stock top.
- **104 card elements:** the game screen must still open within the existing budget. The integration stage measures
  it (§19.4). If needed, fronts are created lazily on the first face-up render. That is optional, and only if the
  measurement asks for it.

---

## 13. Launcher (`games/spider/shelf.ts`)

```ts
spiderShelf: GameShelf = {
  description: meta.description,
  nCards: 104,
  layout: (raw, orientation) => spiderLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  faces: (raw) => faces(normalizeOptions(raw)),
  progressUnit: 'run',
  numbered: { isDefaultVariant: (raw) => normalizeOptions(raw).suits === 1 },
  art: [
    // the stock: two backs
    { card: 40, up: false, x: 0, y: 0.12, rot: -3 },
    { card: 41, up: false, x: 0.14, y: 0.06, rot: -1 },
    // a column: two backs, then a natural run ♠K ♠D ♠B ♠10
    { card: 42, up: false, x: 1.3, y: 0 },
    { card: 43, up: false, x: 1.3, y: 0.14 },
    { card: 12, up: true, x: 1.3, y: 0.28 },
    { card: 11, up: true, x: 1.3, y: 0.66 },
    { card: 10, up: true, x: 1.3, y: 1.04 },
    { card: 9, up: true, x: 1.3, y: 1.42 },
    // a finished run, shown by its King
    { card: 25, up: true, x: 2.5, y: 0.16, rot: 6 },
  ],
}
```

- **Registry entry** (integration only):
  `{ id: 'spider', title: 'Spider', shelf: spiderShelf, load: () => import('./spider').then((m) => m.spider) }`.
- **"Weiterspielen" card:**
  - progress "3 von 8 Folgen fertig" (`progressUnit 'run'`: done = foundation cards / 13, total = nCards / 13);
  - the deal number "Nr. 4.711" plus the variant only if it is not the default;
  - the mini-board with faces.
- **Grid:** three tiles. On a 2-column phone grid, a lone last tile spans the row, so there is no empty half cell
  (container query or `:last-child:nth-child(odd)` limited to the 2-column width). Wide grids are unchanged.
- **Performance:** `launcherRenderMs()` must keep the lower quartile < 50 ms at 4× CPU throttle with three tiles
  (`tests/e2e/launcher.spec.ts:364–386`). SHARED measures this with a temporary local third shelf entry and removes it
  again. Options: cache the art markup per (game, labels); skip front markup for face-down art cards.

---

## 14. Sound and vibration

| Event | Feedback | Context |
|---|---|---|
| Player move | generic (pick, land) | `player` |
| `dealRow` | one `deal` riffle, `count: 10`; per-card landings silent | `deal` (no buzz) |
| Collect | one `suitComplete` sound + its vibration pattern, on the King's landing; no per-card `foundation` sounds | `player` |
| Refusal (shake) | generic `nope` | `player` |
| Win | generic | — |

---

## 15. Animations

### 15.1 Deal-row step (`animateEntry`, step with `move.t === 'dealRow'`)

```ts
render(stateAfterStep, {
  duration: MOTION.dealTravel,                   // 260
  delay: (c) => colIndexOf(c) * MOTION.dealRowStagger,  // 40 ms, t0 first; 0 for cards that do not move
  flipOnArrival: true, land: false, context: 'deal',
});
feedback('deal', { context: 'deal', count: 10 });
```

- This applies on every path, including a single-step entry.
- Reduced motion: the generic fade.
- The initial deal of a new game is the generic `deal()` (A40).

### 15.2 Collect step (`step.follow`)

- Wait for the previous step's flights to land, then wait `MOTION.collectPause` (140 ms).
- Then call `render(stateAfterStep, { collect: [foundationId], context: 'player' })`.
- In BoardView, for cards moving into a `collect` pile:
  - delay = index in the target pile × `MOTION.collectStagger` (28 ms), so the Ace (index 0) leaves first;
  - duration `MOTION.collectTravel` (320 ms);
  - landing effects (pulse, ripple, king sweep, `suitComplete`) only for the pile's top card;
  - other arrivals are silent.
- A flip that the same follow-up causes starts after the last landing (generic `flipAt`).
- Reduced or off motion: generic single render.
- New tokens in `MOTION`: `dealRowStagger 40`, `collectStagger 28`, `collectTravel 320`, `collectPause 140`.
- Undo of an entry with a collect: the generic reverse render (all cards back at `undoMs`).

---

## 16. Edge cases

1. A move completes a run in the target **and** reveals a card in the source. The source flip belongs to the move.
   The collect follows. One undo restores both.
2. A deal completes runs in several columns. Follow-ups run `t0…t9`, each with its own collect, one after another.
3. A run finishes on top of other face-up cards. Nothing flips after the collect.
4. The win comes on a follow-up (the 8th run, possibly after a deal). `commit` checks `isWon` after all steps, and
   the generic win flow runs after the animation.
5. Endgame deal exception: the tableau holds 9 cards, one column is empty, and the stock is not empty. The deal is
   legal and `whyNot` returns null.
6. Stock empty: a tap on the empty stock slot does nothing (no toast).
7. A press on a mixed run → no lift → tap → `mixedRun` toast + shake (drags too, because a non-lifted press is a tap).
8. A drop of a natural run on a column with the wrong rank → generic return + shake, no toast.
9. A drag onto a foundation is never highlighted and returns.
10. Save and resume mid-game with finished runs: replay re-derives the follow-ups. The snapshot fallback works as
    usual.
11. A loaded state with a complete run in a column, a stock that is not a multiple of 10, or foundations not filled
    contiguously → `validateState` false → the generic fallback (a new game).
12. Options change during a game: faces stay those of the running game. New faces come with the next game
    (`setFaces`).
13. Left-hand mode: generic mirroring. Foundations keep their order (`keepOrder`), and the stock moves to the left.
14. Hint while a plan is active: the generic `planHint`. If the board leaves the plan, the plan is dropped.
15. A hint never relies on face-down ids (§9.1 test).
16. Tap-select-tap mode: generic. A selected run plus a tap on the stock clears the selection and deals.
17. `?deal=0` or `?deal=1000001`: the generic "no such deal" toast and a random deal.

---

## 17. German strings (new, verbatim)

`app/i18n/de.ts`:

| Key | Text |
|---|---|
| `hint.dealRow` | 'Teile neue Karten aus – tippe auf den Stapel' |
| `toast.mixedRun` | 'Nur Karten einer Farbe lassen sich zusammen verschieben.' |
| `toast.dealBlocked` | 'Erst alle leeren Spalten füllen – dann kannst du austeilen.' |
| `launcher.progressRuns` | `(done: number, total: number): string => \`${done} von ${total} Folgen fertig\`` |
| `settings.autoPlayNote` | Append ' In Spider kommen fertige Folgen immer von selbst auf die Ablage.' to the existing text |

`games/spider/` holds the meta, options, variant labels and pile labels quoted in §4–§5.

---

## 18. Tests and acceptance

**ENGINE (`tests/unit/spider-*.test.ts`)**
- **deal:** the golden data of §3.2; 54 + 50 cards; the face-up pattern; the deal is independent of options; every id
  appears exactly once.
- **faces:** the table per variant (1: all ♠, 2: ♠♥, 4: `c % 52`); the same instance on repeated calls.
- **rules:**
  - `canPickUp` (natural runs by face suit, so a 1-suit board picks any descending run);
  - `canDrop` (any suit; empty column; never a foundation);
  - `isLegal` for all three move kinds, including the endgame deal exception;
  - `apply` effects order;
  - the reversed foundation order (King on top);
  - flip after a move and after a removal;
  - `legalMoves` canonical (first empty column only, no whole-column moves, no foundation moves);
  - `followUp` order `t0…t9`;
  - `isWon`;
  - `score` (500 − moves + 100 per run, clamp 0).
- **validateState:** each rule in §6, accepting and rejecting.
- **tap/whyNot:** each priority of §7.2 with crafted boards; `mixedRun` and `dealBlocked` cases.
- **search:**
  - lookahead finds a 1-move reveal, a 3-move reveal and a run completion;
  - it respects the budget;
  - it returns `none` on a dead visible board;
  - the hidden-id permutation test;
  - `solve` never returns `unsolvable`.
- **hints:** `hintScore` signs; no loop when following only positive single moves for 200 steps on random deals;
  `hintPlan` order (lookahead → deal → fill + deal).
- **isStuck:** false with stock; true on a crafted dead endgame; median < 5 ms over 200 random mid-game states
  (measured, logged).
- **playout:** 50 seeds × 3 variants. Hint-driven play (with the local follow-up helper) never makes an illegal move,
  every intermediate state passes `validateState`, and moves and score match the formula.
- **layout:** pile ids and positions for both orientations. Stock geometry is **not** asserted until `fanGroup` exists
  (integration).

**SHARED (`tests/unit/*`, using `fake-game.ts` extended with an optional `followUp` and `faces`)**
- `applyMove({ count: false })`.
- `drainFollowUps`: cap, stops on a win, `follow` flag.
- Session: `play`, `autoComplete`, `storePlan` with follow-ups; undo/redo of follow entries.
- Savegame round trip: follow steps are not stored, are re-derived on load, and Klondike/FreeCell saves are byte-equal
  to before.
- `suitFaces`/`faceOf`.
- Layout: `fanGroup` steps; `bigIndex` threshold and the step formula.
- Mini-board faces; `MoveRefusal` toast mapping; `MOTION` tokens; `progressUnit`.

**Integration (E2E, `tests/e2e/spider.spec.ts`)**
- Open Spider from the launcher; the deal number in the HUD.
- Deal a row by tap and by keyboard.
- The `dealBlocked` toast.
- The `mixedRun` toast.
- Complete a run with a prepared state (`debugLoadState`): collect, foundation filled, one undo restores it.
- Win from a prepared state.
- Save and resume mid-game with a finished run.
- Variant change → new faces.
- Hint shows a move, and "deal" on a board without moves.
- `look.spec` screenshots (portrait 360, 320, landscape 660 × 360, tablet; deviceScaleFactor 2) plus `centreClearance`
  on a Spider board.

---

## 19. Build plan: file ownership for two parallel builders, then integration

Both builders work in the same working tree at the same time. Neither commits, pushes, switches branches or touches
the legacy root app (`index.html`, `klondike/`, `sw.js`, `manifest.webmanifest`, `icons/`). Scratch files go to
`/tmp/claude-0/s/787126080508/scratchpad/sp/<stage>/`. Never run `playwright install`.

### 19.1 Ownership

| Builder | Owns (may create or edit) | Must not touch |
|---|---|---|
| ENGINE | `app/src/games/spider/**` (new); `app/tests/unit/spider-*.test.ts` and `app/tests/unit/spider-helpers.ts` (new) | Everything else. No shared file, not `registry.ts`, not `types.ts`, not `helpers.ts`. |
| SHARED | All of `app/src/**` outside `games/spider/`; `app/tests/unit/**` except `spider-*`; `app/src/styles/**`; `app/README.md`; `app/vite.config.ts` (only if needed) | `app/src/games/spider/**` and `spider-*` tests. **No Spider entry** in `registry.ts` and no import of spider anywhere. No E2E for Spider. |

### 19.2 Shared API (exact)

SHARED adds these. ENGINE mirrors them in `games/spider/compat.ts` with identical shapes, so both compile
independently.

```ts
// engine/card.ts
export type FaceTable = readonly CardId[];
/** Face of every card id: suits[floor(c/13) % suits.length]·13 + c % 13 (4 suits = c % 52). */
export function suitFaces(nCards: number, suits: readonly Suit[]): FaceTable;
/** The displayed face of `c` (no table: the id itself). */
export function faceOf(faces: FaceTable | null | undefined, c: CardId): CardId;

// engine/moves.ts
export function applyMove<O extends object>(game: GameModule<O>, s: GameState, m: Move, o: O,
  opts?: { count?: boolean }): { move: Move; effects: Effect[] };   // count false → no 'moves' effect

// engine/history.ts
export interface Step { move: Move; effects: Effect[]; /** Forced follow-up (games' followUp). */ follow?: true }

// engine/autoplay.ts
export const MAX_FOLLOW_UPS = 16;
export function drainFollowUps<O extends object>(game: GameModule<O>, s: GameState, o: O): Step[];

// games/types.ts
export type MoveRefusal =
  | { code: 'capacity'; max: number; toEmpty: boolean }
  | { code: 'mixedRun' }
  | { code: 'dealBlocked' };
interface GameModule<O> {
  /** Displayed face per card id for these options (1-/2-suit Spider). Absent = ids are faces. */
  faces?(o: O): FaceTable;
  /** §8 doc comment. */
  followUp?(s: GameState, o: O): Move | null;
}
interface GameShelf {
  /** = module.faces?.(normalizeOptions(raw)). */
  faces?(rawOpts: unknown): FaceTable;
  /** Launcher progress: cards on foundations (default) or finished 13-card runs. */
  progressUnit?: 'card' | 'run';
}

// engine/pile.ts
interface PileSpec { /** Consecutive cards sharing one fan position (Spider stock: 10 = one deal). */ fanGroup?: number }
interface LayoutSpec { /** Below this grid card width (px) the board uses the big index. */ bigIndex?: { below: number } }

// render/layout-engine.ts
interface LayoutTuning { bigIndexCap: number }   // DEFAULT 0.35, LARGE_PRINT 0.374, MINI = its indexCap
interface BoardLayout { bigIndex: boolean }

// render/board-view.ts
export function createCardElement(c: CardId, labels?: readonly string[], face?: CardId): { el: HTMLElement; inner: HTMLElement };
constructor(el: HTMLElement, specFor: (o: Orientation) => LayoutSpec, nCards: number, faces?: FaceTable);
setFaces(faces: FaceTable | null): void;
shake(c: CardId, opts?: { faceDown?: boolean }): void;
interface RenderOptions { /** Foundation piles that receive a collected run (§15.2). */ collect?: PileId[] }

// render/motion.ts
MOTION.dealRowStagger = 40; MOTION.collectStagger = 28; MOTION.collectTravel = 320; MOTION.collectPause = 140;

// render/mini-board.ts
export function miniBoard(spec, board, width, height, leftHanded = false, faces?: FaceTable): MiniBoard;
interface MiniCard { face: CardId }

// render/effects/win.ts
export function celebrate(board: BoardView, opts?: { suits?: readonly Suit[] }): Celebration;
```

ENGINE's local mirror, `games/spider/compat.ts`, is deleted at integration:

```ts
export type FaceTable = readonly CardId[];
export function suitFaces(nCards: number, suits: readonly Suit[]): FaceTable;          // same formula
export type SpiderRefusal = { code: 'mixedRun' } | { code: 'dealBlocked' };
export interface SpiderHooks<O> {
  faces(o: O): FaceTable;
  followUp(s: GameState, o: O): Move | null;
  whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: O): SpiderRefusal | null;
}
/** Local stand-in for drainFollowUps + applyMove({count:false}) (tests and plan checks only). */
export function applyFollowUps<O extends object>(game: GameModule<O> & SpiderHooks<O>, s: GameState, o: O): Move[];
/** Layout fields the shared types do not have yet. */
export function withFanGroup(p: PileSpec, n: number): PileSpec;     // Object.assign(p, { fanGroup: n })
export function withBigIndex(l: LayoutSpec, below: number): LayoutSpec;
```

- `applyFollowUps` calls `game.apply` directly for each follow-up, so the `moves` counter is not touched.
- `index.ts`: `export const spider: Omit<GameModule<SpiderOptions>, 'whyNot'> & SpiderHooks<SpiderOptions> = { … }`.
- `shelf.ts`: `GameShelf & { faces(raw: unknown): FaceTable; progressUnit: 'run' }`.

### 19.3 Gates while running in parallel

- **ENGINE**, in `app/`:
  - `npx tsc --noEmit -p tsconfig.engine.json` and `npx tsc --noEmit -p tsconfig.json`. Errors in files SHARED is
    editing at that moment are ignored; re-run.
  - `npx eslint src/games/spider tests/unit/spider-*`.
  - `npx vitest run tests/unit/spider` (all green).
  - No E2E, no build.
- **SHARED**, in `app/`: `npm run check`, `npm test`, `npm run build`, `npm run e2e -- --trace off`. All Klondike and
  FreeCell unit and E2E tests must stay green and unchanged. Errors only in `games/spider/**` or `spider-*` tests are
  reported, not fixed.

### 19.4 Integration stage (after both)

1. `registry.ts`: add the Spider entry (§13). `registry.test.ts` checks shelf vs module, including `faces` and
   `progressUnit`.
2. Delete `games/spider/compat.ts`.
   - Import `FaceTable`/`suitFaces` from `engine/card`, `MoveRefusal` from `../types`, and `drainFollowUps` from
     `engine/autoplay` (in tests).
   - Set `fanGroup` and `bigIndex` directly in `layout.ts`.
   - The module type becomes plain `GameModule<SpiderOptions>`; the shelf type becomes plain `GameShelf`.
   - Engine tests switch from `applyFollowUps` to `session.play` / `drainFollowUps`. The playout test then also
     checks the moves counter (follow-ups uncounted).
   - Add the stock geometry tests (5 backs, step).
3. Wire the game-screen details that need the real module: `setFaces` paths, deal-row and collect rendering,
   `celebrate(…, { suits })`, `showHint(dealRow)`.
4. E2E `tests/e2e/spider.spec.ts` (§18), the `look.spec` Spider screenshots and `centreClearance`. Check by eye:
   index readable at 29 px, no art peeking, the stock groups, the empty foundation row.
5. Performance (CPU ×4):
   - `launcherRenderMs()` lower quartile < 50 ms with three tiles;
   - game-screen open with 104 cards — no long task over 200 ms;
   - hint on deal #1 < 300 ms;
   - `isStuck` after each move < 5 ms;
   - no dropped frames during the collect (performance trace).
6. Docs: `app/README.md` (layout list, `games/spider/`, the new hooks), `docs/ROADMAP.md` Phase 5 status.
7. All four gates green.

### 19.5 SHARED work items

| ID | Files | Work |
|---|---|---|
| S1 | `games/types.ts` | `MoveRefusal` union; `faces?`, `followUp?` on `GameModule`; `faces?`, `progressUnit?` on `GameShelf`; `SolveResult` doc (progress plans, never `unsolvable` for hidden-card games) |
| S2 | `engine/card.ts` | `FaceTable`, `suitFaces`, `faceOf` + unit tests |
| S3 | `engine/moves.ts`, `engine/history.ts`, `engine/autoplay.ts`, `engine/session.ts` | `applyMove` `count`; `Step.follow`; `MAX_FOLLOW_UPS`, `drainFollowUps`; drain in `play`, `chainAuto`, `autoComplete`, `planAutoComplete`, `storePlan` (§8) |
| S4 | `persist/savegame.ts` | `toSaved` skips follow steps; `replayEntry` drains after each move |
| S5 | `engine/pile.ts`, `render/layout-engine.ts` | `fanGroup` (fixed-extent branch), `bigIndex` (grid width threshold, `bigIndexCap`, `BoardLayout.bigIndex`), `mirrorLayout` keeps both; tests |
| S6 | `styles/board.css`, `styles/tokens.css` | `.board.bigix`: rank 0.50, pip 0.30; large print rank 0.56; the index must not touch the pip |
| S7 | `render/motion.ts` | The four new tokens |
| S8 | `render/board-view.ts`, `app/game/game-screen.ts` | Faces: `createCardElement(c, labels, face)`, constructor `faces`, `setFaces`, `relabelCard` by face, title by face, `.bigix` toggle; GameScreen passes faces and calls `setFaces` on new game, resume, rules change and `debugLoadState` |
| S9 | `render/board-view.ts`, `app/game/game-screen.ts` | `RenderOptions.collect` (§15.2); `animateEntry` handles `dealRow` steps (§15.1, also for single-step entries) and `follow` steps |
| S10 | `render/board-view.ts`, `app/game/game-screen.ts` | `shake(c, { faceDown })`; stock tap asks `whyNot` → `dealBlocked` toast + stock shake; `refuse()` switches on `why.code` (`capacity` / `mixedRun` / `dealBlocked`) |
| S11 | `render/mini-board.ts`, `app/shell/launcher.ts` | Faces in the preview (`shelf.faces?.(opts)`); `MINI_TUNING.bigIndexCap` |
| S12 | `render/effects/win.ts`, `app/game/game-screen.ts` | Rosette only ids < 52, the rest fade (restore on stop); gather pulses every non-empty foundation; `celebrate(board, { suits })` |
| S13 | `app/shell/launcher.ts` | `progressUnit 'run'` → `t.launcher.progressRuns` |
| S14 | `app/shell/launcher.ts`, `styles/launcher.css` | Three-tile grid (lone last tile spans on 2 columns); art markup cache; perf measured with a temporary local third shelf, then removed; test unchanged |
| S15 | `app/game/game-screen.ts` | `showHint(dealRow)`: mark the stock top (or slot) + `toast(t.hint.dealRow)` |
| S16 | `app/i18n/de.ts` | Strings of §17 |
| S17 | `tests/unit/*` (not `spider-*`), `tests/unit/fake-game.ts` | Fake game with optional `followUp`/`faces`; tests for S2–S5, S7, S9 (pure parts), S11, S13; `registry.test.ts` checks `faces` and `progressUnit` when present |
| S18 | `app/README.md` | Hooks table: `faces`, `followUp`, `MoveRefusal` codes, `fanGroup`, `bigIndex`, `progressUnit` |
| S19 | `tests/e2e/*` | Klondike and FreeCell E2E unchanged and green |
| S20 | `app/game/game-screen.ts` | Optional: `pileOfKind` for the stock everywhere instead of literal ids |

## 20. Review fixes and polish (after integration)

Two reviews (rules/robustness and UX) of the integrated build. Every finding was reproduced first. Fixed, each with a
regression test that failed before:

| Finding | Fix | Test |
|---|---|---|
| R1 "Keine sinnvollen Züge mehr" with a run one split move away (deal 6, 1 suit, move 72) | Lookahead split moves (§9.1). Full-search check over 40 hint-driven games per variant: 0 false "stuck" (was 2 / 23 and 5 / 76) | `spider-review-fixes.test.ts` (constructed board, deal 6) |
| D1 Tapping the hinted card looped (a "fill the empty column" hint vs. `tapAction`) | Tap follows the shown hint (§7.2) | E2E D1 |
| D2 HUD tag cut when a counter gains a digit (scoring on, 2 / 4 suits) | `fitHud()` re-runs when a counter's length changes; a new last step before "…": `.hud.bare` hides "Zeit / Züge / Punkte" visually (screen readers keep them) | E2E D2 |
| D3 "Kein Tipp gefunden" on a board where the search had proved nothing reachable | `isStuck(…, thorough)` after a failed hint (§9.5) | unit (deal 8, 2 suits) + E2E D3 |
| R2 A tap 100–250 ms after a finished run swallowed the collect (no sound, the run jumped) | `GameScreen.pendingCollect`: a press that ends the step chain lets the waiting collect fly with its `suitComplete`; undo drops it silently | E2E R2 (60 / 200 ms; undo) |
| R3 Win with 104 cards: 52 second-deck fades plus their shadows (`.win` re-enabled the buried cards' `::before`) | Only the second-deck card that shows on each spot fades (≤ 8); the cards under it get `.win-gone` (`visibility: hidden`) in the same style pass; no `.win` on them | spider.spec win test |
| R4 Launcher with Spider running: the 104-card preview was rebuilt on every render | `heroPicture()` caches the built picture and progress line per (save time, moves, seed, options, labels, left hand) and clones it; a Spider-running variant of the launcher perf test | launcher.spec perf |
| R5 Holding Space dealt all five rows | Space key repeats are ignored when the stock tap would deal a row | E2E R5 |
| R6 Select mode: a mixed-suit run gave no feedback | Tap-select refuses like tap-to-move (shake + `mixedRun` toast) | E2E R6 |
| R7 A save with `won: true` on an unfinished board froze it (generic, older than Spider) | `won` is recomputed from the board on load | `spider-review-fixes.test.ts` |
| D4 "Weiterspielen" picture half empty early in a game | `GameShelf.previewCrop`: the picture is cut to its cards (at least the tableau top + 2.5 card heights); Klondike and FreeCell keep the full box | E2E D4 |
| C1 (completeness check) The collect flew **under** the columns in portrait: flights used z = 1000 + final z, but resting z is pile order × 200 + index (tableau 1800+), so the run passed under the card it uncovered and the columns it crossed; the waiting run also showed in reverse order (King over Queen). Generic: FreeCell moves to the free cells and Klondike moves to the foundations could slip under later columns too | `FLY_Z` 4000 (drags 8000, hint ghost 8600, auto-complete button 9000, celebration 9100); a collected card waits at 4000 + its column z and takes 4000 + 3800 + index when it leaves | spider.spec "completing a run" (run above all resting cards; King under Queen while waiting) |

Polish (UX review top items):
- the hint of a fill says why: "Erst die leeren Spalten füllen – dann austeilen." (`t.hint.fillFirst`, whenever a
  hint moves a run to an empty column while `whyNot(stock)` is `dealBlocked`);
- the stock shows the deals left as a number (`PileSpec.countBadge`, `.count-badge` in the top back's corner);
- the win sheet names a non-default variant: "Spiel Nr. 1 gelöst · 2 Farben".

Not done because it conflicts with the card design: a taller portrait fan (0.42·ch). Measured at 320–412 px, the
court picture panel and the centre pip peek out 2.7–3.5 px under the next card (design.md §2: centre art on top cards
only; look.spec `centreClearance`). The largest step that keeps them covered (≈ 0.33·ch) gains about 1 px.

Deferred: a better `fillMove` order (a fill that reveals a card already scores as a single hint, so only the
whole-column fallback would change); the HUD variant as suit symbols (design.md names the chip with words); a whole
column dragged onto another empty column stays legal by drag (it costs a move, nothing else); a lighter preview SVG
(covered backs as plain rects). (The mixed-run toast at the drag threshold and "tidy before dealing" are done: see
"Feinschliff" below.)

### Feinschliff: hints like a sensible player, an honest end, feedback at the drag threshold

The user played Klondike on the phone and chose "Feinschliff". For Spider: following "Tipp" in 2 and 4 suits dealt too
early, a dead-looking board with an empty stock said "Kein Tipp gefunden – probier es selbst weiter.", and a mixed run
gave its feedback only when the finger lifted.

**1. Tidy before dealing** (`search.ts` `tidy`, `hintLookahead`; `analysis.ts` `hintPlan`, `hintScore`, `fillMove`).
Since §21 this holds for 1 suit only; `hintLookahead` is gone:

- `tidy(s, o, 3000)`: the lookahead's breadth-first search on the visible board with one more terminal, a board with
  more natural links than the root (a run joined onto its same-suit parent; before it any moves that make room, e.g. a
  swap of two runs through an empty column). Reveals and finished runs stay terminal and outrank any tidy gain. Blind
  like the lookahead. `hintPlan` asks it after the lookahead found nothing and before `dealRow` / the fill plan, so the
  deal hint comes only when nothing is left to tidy.
- No ping-pong: a tidy gain (or a single join, `hintScore` → 0) that leaves an empty column which only a split of a
  natural run could fill for the deal (`fillSplits`) does not count: the fill would take the join back. "+60 empties
  its column" counts only once the stock is empty (before that the column is filled again, and the bonus let the
  follower move a run back and forth: 17 repeated boards in 400 games without this rule). Every tidy plan raises the
  natural links; every other hint is irreversible progress (reveal, finished run, deal) or keeps them, so hints never
  loop.
- `hintLookahead` (the worker's `solve` and `hintPlan`), 2 and 4 suits: first a plan that never moves a run into an
  empty column (half the budget), else the plain lookahead with the rest (never more than the budget in all). The
  terminal value weighs a natural link 40 instead of 2 (a finished run keeps its 12 links). With 1 suit both cost wins
  (1-suit deal 3 was lost), so 1 suit keeps the plain lookahead.
- `fillMove`: −20 for a run that rests on a face-up card one rank higher (it already builds there).
- Budgets unchanged: hint searches ≤ 20 000 states (`solve`), `HINT_NODES` / `TIDY_NODES` 3000; `isStuck` still uses
  the plain 500-state lookahead (median < 5 ms, spider-hints.test).

Measured (scratch hint follower = the app's flow: the adopted plan, else `solve` with 20 000 states, else
`session.hint()`; deals by number; "repeats" = a board seen twice in one game):

| Variant | Deals | Before: wins / runs per game / moves | After: wins / runs per game / moves | Repeats |
|---|---|---|---|---|
| 2 suits | 1–12 | 4 / 2.83 / 90 | 4 / 3.33 / 100 | 0 |
| 2 suits | 1–400 | 49 / 1.80 / 81 | **99 / 2.74 / 92** | 1 → 0 |
| 1 suit | 1–6 | 6 / 8.00 | 6 / 8.00 | 0 |
| 1 suit | 1–200 | 185 / 7.54 / 119 | 185 / 7.54 / 120 | 0 |
| 4 suits | 1–200 | 0 / 0.03 / 57 | 1 / 0.11 / 64 | 0 |

- 2 suits: wins × 2, finished runs + 52 % on 400 deals. On deals 1–12 the wins stay at 4 (others: deals 6, 7, 8, 12
  instead of 6, 7, 11, 12) and the runs rise by 18 %; 12 deals are too few to tell more (on 400 deals single changes
  moved the 1–12 count by ± 3 wins while the total moved the other way).
- Ablations on 2 suits, 400 deals: without `tidy` 53 wins; without "keep the empty columns" 75 (with the natural
  weight 2: 79–81); the weight 40, 60 or 100: 89–90 before the finished-run fix, 99 after it.
- 4 suits: the follower plays longer before it is stuck (57 → 64 moves on average).

**2. Dead-looking board with an empty stock** (`GameScreen.heuristicHint`, `hint.noWayForward`, `hint.undoMove`):
the captured position (4 suits, deal 8, move 85 of the old hints; `spider-positions.ts` `DEAL8_4SUITS`) is NOT dead:
the plain lookahead finds a 13-move plan to a reveal after about 400 000 states (3 s on a desktop), far beyond any hint
budget. A cheaper proof of "stuck" is therefore impossible here (and the stuck sheet would be false). So when no hint
is found, `isStuck(thorough)` proves nothing, and the stock and waste are empty, the hint says "Kein Weg mehr gefunden –
der Stapel ist leer." with a button "Zug zurücknehmen" (undo; left out when there is nothing to take
back; `hintToast(message, action)`, no time-out since the Feinschliff: closed by the next board change, hint or sheet like every hint answer). "Kein Tipp gefunden"
stays for games and boards where the stock still has cards. In the follower runs this replaces 16 of 400 "Kein Tipp"
ends with 2 suits and 28 of 200 with 4 suits.

**3. Mixed run at the drag threshold** (`InputHost.dragRefused`, `board-input.ts`): a press on a face-up column card
that `canPickUp` refuses asks the host once it is no longer a possible slipped tap (past max(12 px, 0.3·cw), or held
250 ms past the drag threshold); when `whyNot` has a reason (mixedRun) the run shakes (one "nope") and the toast shows
while the finger is still down; the release does nothing more. Without a reason, or before that point, the release
still counts as a tap. Quick games (`ownTap`) keep their tap flow. Tap-select (R6) is unchanged: while a run is
selected the host never refuses (the press is the tap on its target, so a slightly slipped tap on a mixed card of the
target column still plays the selected run; regression review finding 1). FreeCell got the same feedback for cards
that are not one run (`notRun`, freecell.md §20.3).

Tests: `spider-tidy.test.ts` (swap through the empty column before the deal; join before the deal, blind; no
ping-pong; hint sequences without a repeated board; finished run over reveal; keep the empty column; the deal-8 4-suit
fixture: no hint, no stuck; hint follower smoke test: 2-suit deal 8 won, deals 1–2 without repeats), spider.spec
"Feinschliff" (drag threshold toast before release, one "nope", natural run lifts; select mode: a 10 px slipped tap
on a mixed target card plays the selected run; the honest toast and its undo button on the fixture).


## 21. Verbesserungen: the hint with 2 and 4 suits plans ahead (`strategy.ts`)

After §20 the hints won about every fourth game with 2 suits and almost none with 4. They knew only "the shortest way to
the next card" and "tidy up"; whether that way ruined the board did not count. Now the hint rates whole boards.

**How it works** (1 suit is unchanged: §9 and §20; nothing here reads a face-down card or the stock's order):

1. **Rating** of a visible board, a sum over the columns: face-down cards (the first of a column costs less than the
   second), columns without any, same-suit links (longer runs more), breaks (another suit, a higher card on a lower one),
   Aces and Kings in the way; plus empty columns and finished runs. `WEIGHTS` holds the 28 numbers.
2. **Beam search** over the moves of §9.1: up to 25 moves deep, the 300 best boards of each level are kept (8000 boards
   per search). A card turned over on the way is unknown and blocks its column; the search may look past it, but the plan
   ends there and the next hint starts with the known card.
3. **Every plan ends with something final**: a card turned over, a finished run, or a deal. A better board without that is
   only a step: the search goes on from it. So the hints cannot go in circles (this replaces the potential argument of
   §9.3 / §20), and tidying up is never shown for its own sake.
4. **Dealing** comes when nothing better is in reach. With empty columns a second search finds the best board without
   them; tidying, filling and the deal are one plan. Tidying that the filling would take back is left out. The toast
   "Erst die leeren Spalten füllen – …" shows only for a run that stays in the empty column until the deal.
5. **Empty stock**: no plan → the lookahead of §9.1 (any way to a card or a finished run) → else no hint, and the honest
   answers of §9.5 / §20 (stuck sheet when proved, "Kein Weg mehr gefunden – der Stapel ist leer." otherwise).

`hintScore` is 0 with 2 and 4 suits except for a move that finishes a run. `hintPlan` (main thread, only when the worker
has no answer) uses the same plan with a smaller beam (80 boards, 20 moves).

**Tuning.** CMA-ES over whole games of the hint follower, scored by wins, finished runs and cards turned over; every
generation on new deals between 10 001 and 26 000. Weights tuned with 4 suits also played better with 2 suits than
weights tuned with 2 suits (64 % against 49 % of 400 deals), so there is one set. With 1 suit an early set of weights,
not tuned for it, won 22 % where the lookahead wins 92 %; it was not pursued, so 1 suit keeps the lookahead. Sampling
the hidden cards and playing the samples to the end (8 samples) did not help at an affordable cost (23 of 60 games won
against 26 without it) and was dropped.

**Measured** with the hint follower of §20 (the app's flow: plan, else `solve`, else the session's hint). "Held out" =
deals looked at only once, with the final code; every number is over 200 deals.

| Suits | Deals | Won: before → now | Finished runs per game | Face-down cards left at the end | Moves (median) |
|---|---|---|---|---|---|
| 2 | 1–200 (development) | 59 → **147** (29.5 → 73.5 %) | 3.02 → 6.39 | 12.6 → 5.7 | 80 → 150 |
| 2 | 900 001–900 200 (held out) | 46 → **141** (23 → 70.5 %) | 2.50 → 6.09 | 14.0 → 6.5 | 75 → 150 |
| 4 | 1–200 (development) | 1 → **69** (0.5 → 34.5 %) | 0.11 → 3.05 | 21.0 → 14.2 | 62 → 111 |
| 4 | 900 001–900 200 (held out) | 2 → **52** (1 → 26 %) | 0.13 → 2.40 | 22.0 → 15.7 | 59 → 106 |
| 1 | both sets | 185 / 172 → 185 / 172 | unchanged | unchanged | unchanged |

- Not one board seen twice in these games, before and now. Held out, 2 suits: 101 deals only the new hints win, 6 only
  the old ones; 4 suits: 51 and 1.
- Deals come a little later: median move of the five deals, 2 suits held out: 9/22/35/48/63 → 10/25/44/68/107.
- Time for a new plan on a desktop core (4 games at once), held out: 2 suits median 6.5 ms, p95 35 ms, max 250 ms; 4 suits
  3.4 / 39 / 297 ms (before: p95 21 and 50 ms, max 257 and 280 ms). The next moves of a plan cost nothing, and the worker
  usually has the plan ready before "Tipp" is pressed. A larger beam (600 boards, 30 moves) won no more games with 2 suits
  (124 of 200, both) at 3.4 times the cost.

Tests: `spider-strategy.test.ts` (hidden cards shuffled: same plan and hint, on boards of real games; every plan ends
with something final; no detours; budgets; 12 deals each with 2 and 4 suits: no board twice, no move and its reverse, a
floor for wins and runs), `spider-tidy.test.ts`, `spider-hints.test.ts`, spider.spec "Feinschliff".


---

## Appendix A: prototype measurements (scratch, not shipped)

A plain-JS prototype of §2, §3.1 and §9.1 (string keys, array clones, no optimisation) ran in node 22. It played
100 deals per variant greedily: follow the lookahead plan (3000 nodes); else fill an empty column; else deal.

| Suits | Lookahead calls | Nodes avg / max | ms avg / max | `budget` (unknown) | Greedy wins | Runs per deal |
|---|---|---|---|---|---|---|
| 1 | 4725 | 226 / 3001 | 0.97 / 22.5 | 186 (3.9 %) | 6 % | 3.53 |
| 2 | 2868 | 329 / 3001 | 1.49 / 24.6 | 179 (6.2 %) | 0 % | 0.14 |
| 4 | 2331 | 412 / 3001 | 1.90 / 35.5 | 218 (9.4 %) | 0 % | 0.00 |

- The greedy player is deliberately naive: it never consolidates suits or plans around the deals. Its win rate says
  nothing about how winnable the deals are.
- The numbers that matter are the hint costs:
  - about 1–2 ms per lookahead on average and ≤ 36 ms in the worst case on a desktop CPU;
  - so ~150 ms at 4× throttle in the worker for a 3000-node hint;
  - at ~12 µs per node, the 500-node `isStuck` costs ~6 ms worst case unthrottled. The engine builder must keep its
    measured median < 5 ms. If it does not, lower the budget; never raise the call frequency.
