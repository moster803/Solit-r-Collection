# Yukon, Erfolge and Kurze Einführung: specification and build plan (Phase 7)

Status: **Erfolge and Kurze Einführung shipped first, for six games; Yukon followed as the seventh game** (rebuilt on
today's main from the draft on branch `claude/phase7-yukon`, which is history). Where the text below differs from this
section, this section is right.

**Yukon as built:**

- Search (§9; `search.ts`, `analysis.ts`). Before the breadth-first `lookahead` (at most 1 500 states) `cheapest` asks what
  is reachable if nothing gets in the way, which proves most dead ends at once; after it `guided` goes best-first by that
  measure for longer ways. `solve`: 6 000 states with face-down cards, 60 000 on an open board (`openWin`: `openSolve`
  without take-backs, then `guided` with them). `hintPlan`: 2 000 / 3 000 states.
- `isStuck` is a **proof** on what the player sees, cards taken back from the foundations included: 400 states / 5 ms after a
  move, 6 000 / 150 ms when a hint found nothing.
- Autoplay "Immer" sends up only safe cards while a card taken back from a foundation is still held (otherwise a way on that
  needs several of them would go round in circles). "Automatisch ablegen" (§8) is offered only when the plan to the win has
  at most `AUTO_COLUMN_MOVES` = 3 moves between columns left (take-backs count), not on every open board that can be won:
  otherwise the button came after a median of 35 moves and played 12 moves between columns by itself. Now, hint follower,
  deals 1–300: after 50 moves, 5 before the player would be done, in 174 of 183 won games.
- **Way back** (newer than this spec): "Zurück, bis es weitergeht" as in Klondike; the event is a face-down card turned over.
  The next hints lead to the other way (`GameSession.goalHint`). No hint and no proof (33 of 1 000 classic deals played by the
  hints, none in Russisch) → "Kein Tipp gefunden – probier es selbst weiter." with the button "Zug zurücknehmen".
  The sheet only offers the way back when there is one (`WayBackRules.quick`): the search runs before it opens, for at most
  150 ms (`GameScreen.backLookMs`). Dead ends without one (deals 1–400: Russisch 328 of 385, classic 38 of 143) say at once
  "Es gibt keinen Zug mehr, der dich weiterbringt. Auch in den früheren Stellungen war kein anderer Weg zu finden."; when
  the time ran out the sheet says "Vielleicht war in einer früheren Stellung noch ein anderer Weg offen. …" with the button.
- A card that would go to its foundation but has others on it is refused with `notFree`, before `kingOnly` and `sameSuit`:
  "Auf die Ablage geht nur die unterste Karte einer Spalte." (drop on a foundation, or tap).
- A tap one card beside the hinted one, on a card with no move of its own, plays the hint (a card shows only about 3 mm).
- Hints are outlines (`hint-frames.ts`), not ghost cards.
- Hint follower, deals 1–1000, safe autoplay: classic 594 won, Russisch 40; taking the way back at every dead end 756 / 50.
  Time per hint, median / p95 / max: classic 0.04 / 0.71 / 533 ms (22 of 19 104 above 300 ms), Russisch 0.03 / 0.21 / 7.4 ms.
- Layout as in §10 (`minPx` 34), sideways with a few card sizes only: 1, 0.72, 0.5 and 0.4 of the full width, not below 34 px
  (`fill.sizes`); smaller at once, larger again only with 15 % to spare. With a free size the board changed its size
  on 29–34 % of the moves; now on 11.4 % (740 × 360), 13.9 % (915 × 412) and 13.6 % (tablet sideways) (hint follower, classic,
  deals 1–200, 8 156 moves), and the cards glide to the new size. §10's landscape table is the one in
  `tests/unit/yukon-layout.test.ts`. Longest column on the boards of the hint follower (deals 1–500, classic, 19 979 positions):
  more than 25 cards in 6.8 %, more than 30 in 1.9 %, more than 35 in 0.4 %, at most 44. Open cards in one column whose
  indices are all whole (`computeLayout`; normal / Großdruck): phone upright 42 / 37 (320 px), 44 / 39 (360 px), sideways
  29 / 26, tablet 800 × 1280 upright 35 / 31. Beyond that the lower edge of the indices is covered, the rest stays visible.
- Launcher (§12): fourth Klassiker, "Wie Klondike ohne Stapel: Jede offene Karte nimmt mit, was auf ihr liegt." The variant
  `classic` is called "Klassisch" (not "Yukon", which stood twice in the Statistik); the key is unchanged. Both sections have the same columns, 1, 2 or 4, never 3. The art is as sketched, with one
  back and the lifted group on one tilted line. The preview leaves out indices that would be cut.
- Catalogue: the three Yukon achievements of §13, so **25** in all. `CATALOGUE_VERSION` stays 1. "Rundreise" stays with
  everyone who has it; for the others Yukon is a seventh game to win.
- Intro (§16.1): the second bullet and the Russisch note are reworded, because "die andere Farbe" also means the suit and
  contradicted the note: "Sie passt auf die nächsthöhere Karte, abwechselnd rot und schwarz, etwa eine rote 9 auf eine
  schwarze 10." and "Spielart Russisch: Hier passt statt rot auf schwarz nur dieselbe Farbe, zum Beispiel Herz 9 auf Herz
  10." The classic game has a note too: "Schwerer ist die Spielart Russisch: im Menü unter „Einstellungen“." Existing players
  see the sheet once as well. The note under the setting "Spielart" (§4) names the same example (Herz 9 auf Herz 10). "Los geht’s" stays in view on every screen, a longer text scrolls under it.
- Storage is additive (`game/yukon`, `stats.games.yukon`, `settings.games.yukon`, `yukon-*` ids, `intro.seen`): the build
  before Yukon leaves all of it alone, and the game goes on once the new one is back (checked with a script on both builds).

**Erfolge and Kurze Einführung as shipped**, with these deviations (the counts are those of the six games):

- Catalogue: **22** achievements (6 general, 3 each for Klondike, FreeCell, Spider and Golf, 2 each for TriPeaks and
  Pyramide). Dropped besides the three Yukon ones: `days-3` "Dranbleiben" and `days-7` "Eine ganze Woche" — runs of
  consecutive days are a pressure mechanic ("come back tomorrow or lose it"); `days-10` "Stammgast" (10 distinct win
  days, gaps cost nothing) stays. The store's `days` keeps only `{ last, count }`.
- `pyramid-pass1` also requires `!restarted` (a restarted deal has a known stock).
- The one-time summary card appears on **at most two app starts** until it is answered (store field `shown`,
  `SUMMARY_SHOWS = 2`; on its last start `pending` is cleared the moment it appears), so a first tap on
  "Weiterspielen" does not lose it. Within one start it stays on the start page until it is answered or a game is
  opened (`AppContext.takeAchievementsSummary`).
- Strip button: "Erfolge ›" (`aria-label` "Erfolge ansehen"), not "Ansehen" (the "Keine Züge mehr" sheet already has
  "Ansehen" for the board). The view opened from it tags the new ids "Neu" and scrolls the first into view.
- View: a locked item shows a status line only once it has progress (`have > 0`, muted, weight 500); with none the
  dashed badge says it and the `aria-label` says "Noch offen". Unlocked badges have a stronger accent fill.
- Win days: a day counts only when it is later than `days.last` (a clock or time zone going back never counts a day
  twice). Saves merge what another tab stored meanwhile (`mergeAchievements`). "Spiel wählen" with the number of the
  deal just played (counted) is a restart (`restarted`), like "Partie neu starten".
- Boot: `startAchievements(kv, stats, games)` (`src/achievements/boot.ts`) runs after the migrations, so the migrated
  legacy Klondike bucket (001) and the beta import (002) count for the retroactive grant (unit test on the captured
  legacy saves: `tests/unit/achievements-retro.test.ts`; the upgrade E2E checks it on the real legacy → new app path).
- Came with Yukon: the `kingOnly` / `sameSuit` / `notFree` refusal codes (A5), `fill.minPx` (A2) and `fill.sizes`, the capped drag trail
  `MOTION.stackTrailCap` (A1), the two-row Statistik switch (A10) and the intro's variant note.
- Settings toggle as specified (§16.3).

Original status: spec for the build. English like the other files in `docs/analyse/`. Every German
UI string is quoted verbatim. Shared strings go into `app/src/app/i18n/de.ts`. Game meta, option and pile labels stay
in `games/yukon/`, the same exception the other six games use.

Yukon's rules are public domain. Names, art, badge designs, texts, sounds, hint logic and animations here are our own.
Nothing is copied from a commercial app (no achievement names, no badge shapes, no wording).

`file:line` refers to the tree at the start of Phase 7 (branch `claude/phase7-yukon`, based on main `f25c24f`).
Measurements in §10 and Appendix A come from scratch code under `/tmp/claude-0/s/787126080508/scratchpad/p7/spec/`
(a Yukon prototype on the real `shuffledDeckV1`, the real `computeLayout`, and the real TriPeaks/Golf/Pyramide modules).
That code is not shipped.

Priority (the user's words): games first, extras after. If anything must be cut, Yukon ships and the extras shrink:
first drop the launcher summary card (§15.4), then the badge art (plain medallions), then the intro's settings toggle.

---

## 0. Key decisions (short)

| # | Decision | Why |
|---|---|---|
| D1 | **Classic Yukon**, one deck, 7 columns, no stock. Column 1: 1 face-up card. Columns 2–7: i−1 face-down + 5 face-up. Any face-up card moves **together with every card on top of it, ordered or not**, onto a card one rank higher of the opposite colour; only a King (with its pile) goes to an empty column; foundations Ace→King by suit (any empty slot takes any Ace, like Klondike); only a column's top card goes to a foundation; a foundation's top card may come back to a column (like our Klondike); a face-down card turns over when it becomes the top. | The rules players know. Same conventions as our Klondike, so nothing has to be relearned. |
| D2 | One option **Spielart: Yukon / Russisch**, default Yukon. Russisch builds down in the **same suit** (everything else equal). Stats keys `classic` / `russian`. No scoring option, no Alaska. | Russisch is the well-known hard sibling for one predicate. A hint follower wins ~5 % of Russisch deals vs ~50 % of Yukon (Appendix A): a real challenge for experts. Alaska (up or down in suit) adds rules text for little gain. Yukon has no stock, so points would only re-count foundation cards. |
| D3 | **Numbered deals 1…1 000 000** (`dealRange`), seed = number, `shuffledDeckV1(seed, newDeck(1))`, `dealVersion 1`. The deal pops like Klondike's (28 cards row by row), then the remaining 24 are popped onto columns 2–7, four rows of six, all face up. Unfiltered (no solvability filter, no `knownUnsolvable`). | Reuses "Spiel wählen …", `?deal=`, the HUD tag and `GameShelf.numbered`. A deal number gives the same cards in both variants. |
| D4 | **Hints never cheat** (like Spider): a visible-state BFS (face-down ids opaque, only their count) to the shortest plan that **reveals a face-down card**, best terminal = most face-down cards left in the source column. When **no card is face down** any more, a full-information solver plans to the win (fair: everything is visible). Both run as the module's `solve` in the existing worker. `solve` never returns `unsolvable`. | Prototype: the hint follower wins 47–52 % of classic deals (human rate ~30 %); a plan costs 0.1 ms median, 20k-node cap ≈ 300 ms worst case. |
| D5 | **"Keine sinnvollen Züge mehr"** (`isStuck`): with face-down cards: the bounded BFS proves no reveal is reachable (≤ 4 cards taken back from the foundations, like Klondike); with none face down: the open solver proves no win. 400 nodes after every move, 20 000 / 300 ms when the player asked for a hint (`thorough`). Budget out = not stuck. | Same honesty as Klondike and Spider. Never "verloren". |
| D6 | **Autoplay** = Klondike's: "Wenn sicher" with Klondike's safe rule in Yukon (in Russisch every foundation move is safe), "Immer" = any fitting top card; a card taken back from a foundation is left alone (`HOLD`, as Klondike). **Auto-complete** ("Automatisch ablegen") appears once no card is face down **and** the open solver finds a win within 3 000 nodes; it plays that plan (stack moves included). | A greedy runner fails on ~half of the all-face-up endgames (Appendix A); the solver never failed. |
| D7 | **Tap** = foundation first (top card only), then the best column: the target whose top ends the longest correctly built run, then the leftmost; a King with cards below it goes to the first empty column last; a King at the bottom of a column never moves to another empty one. A tap on a face-down card does nothing. | Klondike's tap order; "longest run" keeps built sequences together. |
| D8 | **Refusals with a reason** (new `MoveRefusal` codes): `kingOnly` "Auf eine leere Spalte passt nur ein König." (a non-King dropped on an empty column, or tapped without a target while a column is empty), `sameSuit` "Bei Russisch passt nur dieselbe Farbe, zum Beispiel Herz 7 auf Herz 8." (Russisch: rank fits, suit does not). Everything else just shakes. | The two rules a newcomer gets wrong. |
| D9 | **Layout**: portrait like Klondike without stock/waste (foundations top right, 7 fill columns), `fill: { indexPad: 3, minScale: 0.85 }`; landscape: 7 columns + 2 × 2 foundations on the right, `fill: { minUpStep: 0.16, indexPad: 2, minPx: 34 }` (new generic `minPx`, §1 A9). Readable index for every face-up card up to 28 cards per column on a 360 px phone (30 at 412 px), up to ~25 cards in phone landscape. Longer columns (< 2 % of positions) pack below the index only in landscape. | Measured with the real layout engine on deals (§10, Appendix A). |
| D10 | **Launcher**: Yukon joins "Klassiker" as its 4th tile → a 2 × 2 grid on phones (no spanning tile; "Schnelle Spiele" keeps its 3 tiles with the spanning last one). | The user's wish. CSS already spans only an odd last tile. |
| D11 | **Erfolge**: 27 original achievements (8 general, 3 per classic game, 2–3 per quick game), all goals visible (no secret ones), highest count 100 wins in total. Pure DOM-free engine over a **game-end event** + the existing stats. Stored additively under `achievements` (`v: 1`). Existing players get what their stats already prove **silently**, plus one calm launcher card "Neu: Erfolge" once. | Motivating without pressure: no coins, no timers, no notifications, no "streak lost" messages. |
| D12 | **Unlock feedback** inside the win / "Keine Züge mehr" sheet: one compact row above the buttons ("Neuer Erfolg: Ohne Netz" or "3 neue Erfolge", up to 3 badges, "Ansehen"), plus one soft chime and a light buzz (`feedback('achievement')`). No toast, nothing over the board, nothing over buttons. | The win sheet is the calm moment that already exists. |
| D13 | **Where**: a slim "Erfolge · 9 von 27" row on the start page below the games, an "Erfolge" button in the Statistik sheet, and the strip's "Ansehen". The view is its own lazily loaded sheet (chunk precached). | Discoverable, launcher stays fast. |
| D14 | **Kurze Einführung**: on the first start of a game a bottom sheet "So geht’s: <Spiel>" with the goal and 3–4 bullets (verbatim §16), button "Los geht’s". Shown once per game, never on resume, never for a game with stats or a save, never in e2e (`?test=1` suppresses it unless `&intro=1`). Menu → "So geht’s" shows it any time. Settings → Steuerung → "Kurze Einführung beim ersten Start" (default on). | Helps new players, invisible to existing ones, deterministic in tests. |
| D15 | Generic fixes Yukon needs (§1): long-stack drag trail capped (`board-view.ts:1037`), `fill.minPx`, 7-game Statistik switch in two rows, `kingOnly` / `sameSuit` texts, `SessionFlags.assisted`. Everything else works unchanged. | Yukon is the first game that drags 15–25 cards at once. |

---

## 1. Audit: what Yukon (and the extras) break in shared code

| # | Where | Assumption today | Yukon / extras | Generic fix |
|---|---|---|---|---|
| A1 | `render/board-view.ts:1026–1038` (drag loop) | Child cards trail with `kj = k^(1 + (j−1)·0.35)` (k = `MOTION.stackLerp` 0.6 per frame). Fine for ≤ 13 cards. | A 20-card Yukon group: card 20 moves ~2 % per frame toward its place, the tail lags ~50 frames — the stack visibly tears apart. | Cap the trail: `kj = k^(1 + min(j − 1, MOTION.stackTrailCap) · 0.35)` with `MOTION.stackTrailCap = 4` (new token, motion unit test). Cards beyond the 5th move like the 5th. Spider/FreeCell runs over 5 cards trail slightly less (improvement, no test depends on it). |
| A2 | `render/layout-engine.ts:220` (`packTight`) | The shrink floor is relative: `gridCw · minScale`. | Tablet landscape (grid 108 px) would pack Yukon columns under the index from 25 cards with 67 px cards although 48 px cards would still be readable. | `LayoutSpec.fill.minPx?: number` (px): floor = `min(gridCw, max(gridCw·(minScale ?? 0), minPx ?? 0))`; `packTight = floor > 0 && cw < floor`. FreeCell (minScale only) is unchanged. Unit test in `layout-engine.test.ts`. |
| A3 | `render/layout-engine.ts:420–476` (`hitTest`) | In a fanned tableau pile every card owns the strip from its top edge to the next card's top edge. | Works for mid-pile grabs. Strips are 17.6 px (360 px phone), 20.1 px (412 px), ≥ 15.6 px everywhere in portrait (§10). | None. The lift on press (`board-input.ts:190`) already shows which group was grabbed before it moves; a wrong grab is released in place (no move) or undone. A "near-miss" tap (try the neighbour when the hit card has no move) was considered and deferred until the phone test. |
| A4 | `input/board-input.ts:160–165` | `cards = pile.slice(hit.index)` when `canPickUp`. | Exactly the Yukon move. | None. |
| A5 | `app/game/refusal.ts:9–27`, `games/types.ts:84` | Eight `MoveRefusal` codes. | Yukon needs `kingOnly`, `sameSuit`. | Add both codes + `t.toast.kingOnly` / `t.toast.sameSuit` (§17). `refusal.ts` switch stays exhaustive. |
| A6 | `app/game/game-screen.ts:420–443` (tap), `:512` (`refuse`), `:530–552` (select mode) | `tapAction` decides; `whyNot(…, null)` explains refused taps; select mode re-selects another index of the same pile. | All fit. A face-down card: `canPickUp` false and not face up → nothing (`:432–436`). | None. |
| A7 | `app/game/game-screen.ts:1236` (`updateUi`) | `canAutoComplete` runs after every move. | Yukon's needs a solver. | Yukon guards with "no face-down card" (O(52)) and memoises the plan by board key (§8). No shared change. |
| A8 | solver flow (`src/solver/*`, game-screen hint) | `solve` → `solved` / `unknown`; `unsolvable` enables "Zurück bis lösbar", which treats `solved` on older boards as "solvable". | A progress plan on a board with hidden cards is not a proof. | Yukon never returns `unsolvable` (like Spider); the open-board dead end is reported by `isStuck(thorough)` → stuck sheet. No shared change. |
| A9 | `render/board-view.ts:1096` (`hintGhost`) | Clones every card of the run. | Up to ~20 clones for a long group: fine for 1.8 s; measure at integration (4× CPU, no dropped frames). | If it drops frames: ghost only the bottom 6 cards (generic, `MOTION.hintGhostMax`). Not planned up front. **Obsolete since the hint draws outlines only (`render/hint-frames.ts`, one frame per run): nothing to do.** |
| A10 | `app/app.ts:242–262`, `styles/app.css:913–916` (Statistik game switch) | 6 buttons at `flex-basis: 30%` → rows 3 + 3. | 7 games → 3 + 3 + 1 with "Pyramide" alone across the sheet. | Render a line break between the groups (`<span class="seg-break" aria-hidden="true">`, `flex-basis: 100%; height: 0`) and `flex-basis: 22%` → "Klondike FreeCell Spider Yukon" / "TriPeaks Golf Pyramide". At 320 px a 4-row may wrap 3 + 1: acceptable, check by screenshot. |
| A11 | `styles/launcher.css:287–345` (`.tiles`, `.tile:last-child:nth-child(odd)`) | Lone odd last tile spans the row (per section grid, `launcher.ts:305`). | Klassiker gets 4 tiles → 2 × 2, no span; Schnelle Spiele unchanged. | None for phones. Check tablets (800 × 1280, 1280 × 800): both sections' tiles must be the same width; if auto-fit gives 4 vs 3 different widths, set `grid-template-columns: repeat(4, minmax(0, 1fr))` from the container width where 4 fit, with the quick section's 4th cell empty. |
| A12 | Launcher perf (`tests/e2e/launcher.spec.ts:380–408`, < 50 ms lower quartile at 4×) | 6 tiles. | 7th tile + "Erfolge" row + maybe the summary card. | Tile art ≤ 8 cards, covered cards `bare`, art cache (existing); the row reads the store already in memory. Never loosen the test; if it fails, trim the Yukon art. |
| A13 | `render/mini-board.ts:68` (`MINI_TUNING`) | Preview uses the real layout; `previewCrop` for short columns. | Yukon columns start 11 cards tall: no crop. Long columns compress in the preview; `minPx` (px) applies to the preview too and is harmless there. | None. |
| A14 | Deal animation (`RenderOptions.dealOrigin`, `dealStaggerFor(n)`) | No-stock deals fly from the bottom centre; cards turn on arrival per final face. | 52 cards, 31 face up at the start → 31 fronts built at open (`ensureFront`) instead of Klondike's 7. | Measure game-screen open at 4× CPU at integration: longest task < 200 ms. |
| A15 | `engine/session.ts:25–29`, `persist/savegame.ts:162–164` | Flags `restarted`, `counted`. | "Ohne Netz" needs to know whether undo or a hint was used. | `SessionFlags.assisted: boolean` (§14.4), set by `undo`/`undoMany` and by GameScreen when it shows a hint; saved in the flags; a save without the field counts as assisted if it was started (conservative). |
| A16 | `app/game/game-screen.ts:1406` (`onWin`), `:1518` (`onOver`) | Record stats, open the sheet. | Achievements must be evaluated there. | Build a `GameEndEvent` (§14.2) after the stats are recorded, `ctx.recordEnd(e)`, add the strip to the sheet (§15.1). |
| A17 | `app/game/game-screen.ts:242–275` (`start`) | Deal or resume. | Intro on first start. | §16.3. |
| A18 | `app/feedback.ts:24`, `fx/spec.ts:14,25,60`, `fx/synth.ts` | 11 events. | Unlock chime. | `'achievement'` event, recipe, haptic pattern (§15.6). |
| A19 | `tsconfig.engine.json` include list | Engine-checked dirs. | The achievements engine is DOM-free. | Add `src/achievements`. |
| A20 | Precache (`vite.config.ts:89`, `globPatterns`) | Every `.js` chunk is precached. | `games/yukon` chunk and the lazy achievements view chunk. | None (check `dist/` lists both chunks in the precache manifest at integration). |
| A21 | Stats view (`stats-view.ts`), Settings per game, HUD fit, "Spiel wählen", `GameShelf.numbered` | Registry-driven. | Yukon: 8 classic stats tiles, one rules section "Yukon: Spielregeln", tag "Nr. 12.345 · Russisch". | None. |

---

## 2. Yukon rules (module `games/yukon/rules.ts`)

- Piles: `f0`…`f3` (foundations), `t0`…`t6` (columns). `PILE_IDS = [...FOUNDATIONS, ...TABLEAU]`. No stock, no waste.
- `YukonOptions = { variant: 'classic' | 'russian' }`.
- `builds(a, b, o)`: card `b` may lie on `a`: `rank(b) === rank(a) − 1` and (classic: `isRed(a) !== isRed(b)`; russian:
  `suit(a) === suit(b)`).
- `canPickUp(s, pile, index)`: column: `p[index]` is face up (everything above it comes along, ordered or not);
  foundation: top card only (take back); else false.
- `canDrop(s, from, index, to, o)`: `from !== to`, `canPickUp`; to a foundation: only the top card of a column
  (`index === p.length − 1`), never foundation → foundation, `fitsFoundation`; to a column: top `tc` face up and
  `builds(tc, c, o)`, or the column is empty and `c` is a King.
- `fitsFoundation(s, c, f)`: empty → Ace; else same suit, rank + 1. `foundationFor(s, c)`: the matching suit pile,
  else for an Ace the first empty one (Klondike's rule and code shape).
- `apply`: `moveCards(s, from, index, to)`; then if `from` is a column whose new top is face down → `flipCard`.
  `HOLD` counter exactly as Klondike (`games/klondike/index.ts:146–152`): a card taken back from a foundation is not
  sent up again by autoplay until it is covered or goes up by hand.
- `isLegal`: `t === 'move'` and `canDrop`; nothing else (no draw, no recycle).
- `isWon`: all four foundations hold 13.
- `validateState`: foundations Ace-up by suit, face up; every column = a (possibly empty) face-down prefix, then only
  face-up cards; a non-empty column shows its top card; `HOLD` a valid card id + 1 or 0. No order check on the face-up
  part (Yukon stacks are unordered).
- `firstFaceUp(s, t)`, `hiddenCount(s)` (sum of face-down prefixes), `kingWaiting(s)` (a face-up King at index > 0 of
  a column, or on top of a foundation — the latter only matters for take-backs).

## 3. Deals and numbers (`games/yukon/deal.ts`)

```ts
export function deal(seed: number, o: YukonOptions): GameState {
  const d = shuffledDeckV1(seed, newDeck(1));
  const s = createState(52, PILE_IDS);
  for (let i = 0; i < 7; i++) for (let j = i; j < 7; j++) {          // Klondike's 28: row i fills t_i…t6
    const c = d.pop()!; s.piles[TABLEAU[j]].push(c); if (j === i) s.faceUp[c] = 1;
  }
  for (let r = 0; r < 4; r++) for (let j = 1; j < 7; j++) {          // 24 more, face up, onto t1…t6
    const c = d.pop()!; s.piles[TABLEAU[j]].push(c); s.faceUp[c] = 1;
  }
  s.counters[HOLD] = 0;                                              // d is empty now
  return s;
}
```

Options do not change the deal. `dealRange = { min: 1, max: 1_000_000 }`, `randomSeed(o, random) = 1 + floor(random() · 1e6)`.

Golden data (prototype, `#` = face down, ids in brackets; the engine test must reproduce them exactly):

```
deal 1
  t0: 7d                                         [32]
  t1: #As Kc Kd 8d 10h 6d                        [0,51,38,33,22,31]
  t2: #Ad #6h 3h 7c Jc 10d 5c                    [26,18,15,45,49,35,43]
  t3: #10c #4c #10s 9c 2d 4s 4d Js               [48,42,9,47,27,3,29,10]
  t4: #8c #7h #Ac #Kh 2s 5s Qs 7s Jh             [46,19,39,25,1,4,11,6,23]
  t5: #Ah #8h #5h #Qd #Ks 9h 2h 9d 3c 6c         [13,20,17,37,12,21,14,34,41,44]
  t6: #3d #6s #3s #Jd #4h #8s 5d 9s 2c Qc Qh     [28,5,2,36,16,7,30,8,40,50,24]
deal 617
  t0: 2s                                         [1]
  t1: #7d Ah 9d Qd 8h Jc                         [32,13,34,37,20,49]
  t2: #Qc #9h 3h Qh 10c 3c 9c                    [50,21,15,24,48,41,47]
  t3: #2h #Jh #8s Jd Kd 4c 6h Kc                 [14,23,7,36,38,42,18,51]
  t4: #As #2c #3d #9s 10h Js Kh Ac 4d            [0,40,28,8,22,10,25,39,29]
  t5: #Ad #6c #Ks #8d #5c 5h 5d 5s 3s Qs         [26,44,12,33,43,17,30,4,2,11]
  t6: #7s #8c #10s #2d #10d #6d 4h 7h 6s 7c 4s   [6,46,9,27,35,31,16,19,5,45,3]
deal 1000000
  t0: 2h                                         [14]
  t1: #4c 4d Qc Ks 2c 7s                         [42,29,50,12,40,6]
  t2: #9s #9c 4h 3c 10h 8h 6h                    [8,47,16,41,22,20,18]
  t3: #10d #7h #8c 8s Qd 6c 5d 2s                [35,19,46,7,37,44,30,1]
  t4: #Kh #Kc #3d #4s 8d 9h 10s Jd Js            [25,51,28,3,33,21,9,36,10]
  t5: #7d #Qs #5c #9d #As Ad 6s 7c 2d 6d         [32,11,43,34,0,26,5,45,27,31]
  t6: #Kd #Jc #3h #Qh #3s #5h 5s 10c Jh Ac Ah    [38,49,15,24,2,17,4,48,23,39,13]
```

The first 28 cards of a Yukon deal equal Klondike's tableau for the same seed (shared shuffle and pop order); the test
asserts this too.

## 4. Options, variants, stats (`games/yukon/options.ts`)

```ts
export const DEFAULT_OPTIONS: YukonOptions = { variant: 'classic' };
export function normalizeOptions(raw: unknown): YukonOptions;          // anything but 'russian' → 'classic'
export const variantKey = (o) => o.variant;                             // 'classic' | 'russian'
export const variantLabel = (o) => (o.variant === 'russian' ? 'Russisch' : 'Yukon');
export const YUKON_DESCRIPTION = 'Kein Stapel: Jede offene Karte zieht mit allem um, was auf ihr liegt.';
```

Option spec (German, in the module like the other games):

```ts
{ key: 'variant', label: 'Spielart',
  choices: [{ value: 'classic', label: 'Yukon' }, { value: 'russian', label: 'Russisch' }],
  note: 'Russisch: Eine Karte passt nur auf die nächsthöhere Karte derselben Farbe, zum Beispiel Herz 9 auf Herz 10. Deutlich schwerer: Mit Zufällig sind nur etwa 7 von 100 Spielen lösbar. Leicht, Mittel und Schwer sind immer lösbar, darum ist hier selbst Schwer oft leichter als Zufällig.' }
```

Meta: `{ title: 'Yukon', description: YUKON_DESCRIPTION, decks: 1, category: 'build', difficulty: 3, minutes: 8 }`.
No `score`. Records: best time and fewest moves (generic). The HUD tag reads "Nr. 4.711", or "Nr. 4.711 · Russisch".

## 5. Module shape (`games/yukon/`)

| File | Contents |
|---|---|
| `rules.ts` | ids, `YukonOptions`, predicates of §2, `HOLD`, `heldCard`, `hiddenCount`, `firstFaceUp`, `kingWaiting` |
| `deal.ts` | §3 |
| `options.ts` | §4 (no rules import, for the shelf) |
| `analysis.ts` | `legalMoves`, `tapAction`, `whyNot`, `hintScore`, `autoMove`, `isSafeToFoundation`, `canAutoComplete`, `autoCompleteStep`, `isStuck`, `hintPlan` |
| `search.ts` | `lookahead` (visible state), `openSolve` (no face-down card), `solve`, the open-plan memo |
| `layout.ts` | §10 |
| `shelf.ts` | §12 |
| `index.ts` | `export const yukon: GameModule<YukonOptions>` (`id 'yukon'`, `rulesVersion 1`, `dealVersion 1`, `nCards 52`, `pileIds`, `dealRange`, `randomSeed`, all hooks above) |
| `compat.ts` | parallel phase only (§19.2), deleted at integration |

## 6. Moves, canonical order, apply

`legalMoves(s, o)` in this order (all `{ t: 'move', from, index, to }`):

1. To a foundation: the top card of each column `t0…t6` that fits (`foundationFor`).
2. Column → non-empty column: for each target `to` in `t0…t6` with a face-up top `tc`, every face-up card
   `p[i]` of every other column with `builds(tc, p[i], o)` (at most two cards per target in Yukon, one in Russisch).
3. Column → empty column: only the **first** empty column; every face-up King at `index > 0` of another column.
   A King at index 0 never moves to another empty column (pointless; `canDrop` still allows it for drags).
4. Foundation → column (take back): each foundation top that `canDrop`s on a column (non-empty target first; an empty
   column only for a King, first empty only).

`apply` per §2. No `followUp`.

## 7. Input

### 7.1 Drag (generic)

Pressing a face-up card lifts it with everything above it (`board-input.ts:160–196`); targets light up per drag frame
(`resolveDrop`, magnet, forgiving foundation drop: only the top card ever targets a foundation). A long group trails at
most 5 cards deep after A1. A drop that plays nothing asks `whyNot` (§7.3). No `dragRefused` (every face-up card moves).

### 7.2 Tap: `tapAction(s, pile, index, o)`

1. `s.won` or the card is not face up → `null`.
2. A foundation card → `null` (the shell only plays a shown hint from there).
3. The column's top card and `foundationFor(s, c)` → that foundation.
4. Non-empty targets that `canDrop`: the one whose top ends the **longest built run** (count back from the top while
   `builds(p[k−1], p[k], o)` and face up), ties → leftmost.
5. A King at `index > 0` → the first empty column.
6. Else `null` → shake + `whyNot(…, null)`.

### 7.3 `whyNot(s, from, index, to, o)`

- Drop (`to` set): `to` an empty column and the card is not a King → `{ code: 'kingOnly' }`; Russisch, `to`'s top
  face up with rank + 1 and another suit → `{ code: 'sameSuit' }`; else `null`.
- Tap (`to` null), only when `tapAction` refused a face-up card: Russisch and some column top has rank + 1 with
  another suit → `sameSuit`; else an empty column exists and the card is not a King → `kingOnly`; else `null`.
- Never reads a face-down id.

### 7.4 Hit-testing deep in a fan

Generic `hitTest` (strip per card, top card owns its whole face). Portrait strips: ≥ 15.6 px on a 320 px phone,
17.6 px at 360, 20.1 px at 412 (Großdruck 19–24 px) for columns up to 28 cards (§10). The index band sits at the top
of each strip, which is where a player aims. Acceptance (§18.3): an e2e touch at the index of the 4th face-up card of a
16-card column lifts exactly that card and the 12 above it.

## 8. Autoplay and auto-complete

- `autoMove(s, o, mode)`: lowest-rank top card that `foundationFor` accepts, skipping `heldCard(s)`; `'safe'` also
  needs `isSafeToFoundation`: classic = Klondike's rule (ranks ≤ 2, or both opposite-colour foundations ≥ rank − 1);
  russian = always true (the card below it in its suit is already home, nothing can need it as a base).
- `canAutoComplete(s, o)`: `hiddenCount(s) === 0` (cheap guard first) and `openPlan(s, o, 3000) !== null`.
- `autoCompleteStep(s, o)`: the next move of `openPlan(s, o, 3000)`.
- `openPlan` memo (module-level, pure from the caller's view): when `openSolve` finds a plan, every board along it
  (`boardKey` = piles JSON) is stored → next move; a lookup hit returns at once; cleared when it exceeds 512 entries.
  So `planAutoComplete` (up to ~60 steps after every move while the button shows) costs one solve.

## 9. Hints, lookahead, open solver, "stuck" (`games/yukon/search.ts`)

### 9.1 `lookahead(s, o, maxNodes, maxMs?)` — while cards are face down

- Compact copy per column: face-down count + face-up ids; foundations as 4 heights. Face-down ids are never read.
- Moves: `legalMoves` order, pruned: never move a card off a face-up parent it already `builds` on, unless that
  parent then fits a foundation (A prototype: +8 % wins, −40 % budget runs). Foundation take-backs allowed while the
  foundation total stays ≥ the root's − 4 (`MAX_TAKE_BACK`, like Klondike).
- BFS by depth with a seen-set (key: the columns' `down:ids` strings, sorted, + foundation heights; implementations
  may hash like Spider's `search.ts`).
- Terminal = a move that turns a face-down card (column → column, column → foundation). The first depth with
  terminals returns the best: `100 + 20·emptyColumnsAfter + 10·faceDownLeftInSource + 10·(move goes to a foundation)`,
  ties → earlier in canonical order. (Weight +10 per face-down card left: 52 % vs 44 % wins with −5.)
- Result `{ status: 'found', moves }` | `{ status: 'none' }` (space exhausted: no reveal reachable) |
  `{ status: 'budget' }`.

### 9.2 `openSolve(s, o, maxNodes, maxMs?)` — no card face down

DFS with a seen-set over full information. Move order: foundation moves (lowest rank first), then moves whose source
index sits directly above the lowest card still needed by a foundation, then the rest in canonical order; take-backs
excluded. Result `solved(moves)` | `none` (proved: no win) | `budget`. Prototype: median 74 nodes / 0.34 ms, 90 % ≤ 94
nodes, worst seen 176k nodes / 0.9 s (so: bounded).

### 9.3 Hooks

- `solve(s, o, budget)`: face-down cards → `lookahead(min(budget.maxNodes, 20_000), budget.maxMs)`; none →
  `openSolve(min(budget.maxNodes, 200_000), budget.maxMs)`. `found`/`solved` → `{ status: 'solved', moves }`;
  everything else → `{ status: 'unknown' }`. **Never `unsolvable`** (A8).
- `hintPlan(s, o)`: the same with 3 000 nodes (main-thread fallback path).
- `hintScore(s, m, o)` (single moves, > 0 = worth suggesting): to a foundation: safe 85, +25 if it turns a card,
  unsafe 0 unless it turns a card (100); column move that turns a card: `90 + faceDownLeftInSource`; a move that
  empties a column while `kingWaiting`: 60; everything else 0 (take-backs, sideways shuffles). Following positive
  scores never loops (each strictly increases foundation cards, revealed cards or empty columns).
- `isStuck(s, o, thorough)`: won → false. Face-down cards: `lookahead(400 | thorough 20 000, 5 ms | 300 ms)` →
  `none` = true. None face down: `openSolve(400 | 20 000)` → `none` = true. `budget` → false.
- Fairness: tests permute the ids of face-down cards (keeping the face-up ones) and assert identical `tapAction`,
  `hintScore`, `hintPlan`, `solve`, `isStuck` results.

## 10. Layout (`games/yukon/layout.ts`)

Constants: `CARD_ASPECT 1.4`, `GAP 0.12`, `PITCH 1.12`; columns `fan 'down'`, `fanStep { faceUp: 0.28, faceDown: 0.11 }`
(0.28 is the most that keeps court/pip art hidden, `look.spec.ts` `centreClearance`), `extent 'fill'`,
`emptyHint 'K'`, label `Spalte n`; foundations `fan 'none'`, `emptyHint 'A'`, label `Ablage n`.

**Portrait** (`cols = 7.72`, `rows = 4.2` so the 11-card start columns fit on square boards):
```
                  [f0][f1][f2][f3]          row 0, cols 3·1.12 … 6·1.12
[t0][t1][t2][t3][t4][t5][t6]                row 1.2, fanned to the bottom edge
```
`fill: { indexPad: 3, minScale: 0.85 }`.

**Landscape** (`cols = 7.72 + 0.3 + 2.12 = 10.14`, `rows = 2.6`):
```
[t0] … [t6]   [f0][f1]     columns at col i·1.12, row 0; foundations at col 8.02 / 9.14, rows 0 / 1.1
              [f2][f3]
```
`fill: { minUpStep: 0.16, indexPad: 2, minPx: 34 }` (A2; during the parallel phase `minScale: 0.62` instead of
`minPx`, §19.2). Left-hand mode = `mirrorLayout` (foundations to the left). No `keepOrder` (any-suit slots).

Measured with the real `computeLayout` (board sizes of `freecell.md` §11; one column of d face-down + u face-up cards;
"step" = face-up step px, "cap" = rank cap height px; ✗ = step < cap + 1, i.e. packed under the index):

| Board | 6+5 (deal) | 2+18 | 0+22 | 2+25 | 0+28 | 2+30 | 0+34 |
|---|---|---|---|---|---|---|---|
| 320×552 | 39.9 / 15.6 | 39.9 / 15.6 | 39.9 / 15.6 | 39.9 / 15.6 | 39.9 / 15.4 | 37.1 / 14.4 | 33.9 / 13.2 |
| 360×634 | 44.8 / 17.6 | 44.8 / 17.6 | 44.8 / 17.6 | 44.8 / 17.6 | 44.8 / 17.6 | 43.8 / 16.5 | 39.5 / 15.2 |
| 412×809 | 51.3 / 20.1 | 51.3 / 20.1 | 51.3 / 20.1 | 51.3 / 20.1 | 51.3 / 20.1 | 51.3 / 20.1 | 51.3 / 19.4 |
| 800×1174 | 99.5 / 39.0 | 99.5 / 39.0 | 99.5 / 39.0 | 96.7 / 35.2 | 90.0 / 32.8 | 84.6 / 30.5 | 84.6 / 27.3 |
| 660×360 land | 61.1 / 24.0 | 45.7 / 16.1 | 38.6 / 13.9 | 34.0 / 12.2 | 34 / 11.1 ✗ | 34 / 10.1 ✗ | 34 / 9.0 ✗ |
| 560×360 land (640 phone) | 51.3 / 20.1 | 45.7 / 16.1 | 38.6 / 13.9 | 34.0 / 12.2 | 34 / 11.1 ✗ | 34 / 10.1 ✗ | 34 / 9.0 ✗ |
| 1138×600 land | 108.3 / 42.4 | 80.8 / 26.9 | 69.1 / 23.3 | 59.9 / 20.4 | 54.8 / 18.9 | 50.2 / 17.4 | 45.0 / 15.8 |

(cells: card width px / face-up step px; landscape rows with `minPx 34`.)

- Portrait: every face-up index stays readable up to 28 cards (320 and 360 px at full card size), 34 cards at 412 px;
  only 40-card columns pack at 320 px (never seen while cards are face down; Appendix A).
- Phone landscape: readable to ~25–27 cards (34 px cards); longer columns pack under the index. While cards are face
  down, a column longer than 25 occurs in 4.5 % of positions, longer than 28 in 1.9 % (Appendix A). Portrait is the
  orientation to recommend; nothing to say in the UI.
- Großdruck: portrait 360 px readable to 34 cards (cards 38 px), landscape to ~22.
- Tablet: readable to 40 cards in both orientations.

## 11. Visual and motion

Nothing game-specific. Deal: 52 cards from the bottom centre (`dealOrigin`), `dealStaggerFor(52)` = 17.3 ms, face-up
cards turn on arrival (31 of them). Win: generic rosette (52 cards). Collect/follow-ups: none.

## 12. Launcher (`games/yukon/shelf.ts`, registry entry at integration)

```ts
export const yukonShelf: GameShelf = {
  description: YUKON_DESCRIPTION,
  art: [ /* ≤ 8 cards, see below */ ],
  nCards: 52,
  layout: (raw, orientation) => yukonLayout(normalizeOptions(raw), orientation),
  variantLabel: (raw) => variantLabel(normalizeOptions(raw)),
  numbered: { isDefaultVariant: (raw) => normalizeOptions(raw).variant === 'classic' },
};
// registry.ts (integration), after Spider:
{ id: 'yukon', title: 'Yukon', shelf: yukonShelf, group: 'classic', load: () => import('./yukon').then((m) => m.yukon) }
```

Tile art idea (the Yukon move in one picture; width ≤ 3.5 cw, height ≤ 2.6 cw, like Klondike's): a column at x 0 with
two backs (y 0, 0.15) and an unordered face-up stack K♣ (y 0.3), 4♦ (y 0.7), J♥ (y 1.1); a target 10♠ face up at
x 1.25, y 0.1; a lifted group in flight at x 1.55, y 0.75, rot 5°: 9♥ with Q♣ and 3♠ fanned on it (y +0.4 each).
Covered cards `bare: true`. The builder may adjust positions by eye (light and dark, 360 and 412 px).

Default progress on "Weiterspielen": cards on foundations ("26 von 52 Karten abgelegt"); `previewCrop` no.

## 13. Erfolge: the catalogue (verbatim)

Kinds: **S** = holds from the statistics alone (checked at every game end **and** granted retroactively);
**E** = holds for one game end (never retroactive). "Klassiker" = registry entries with group `classic`
(Klondike, FreeCell, Spider, Yukon). A def with `game` is hidden (and not counted) while that game is not registered.
`T(g)` = `totals(stats, g)`; `B(g, k)` = bucket `stats.games[g][k]`.

| Id | Game | Title | Description | Kind: rule | Progress (locked) | Badge glyph · mark |
|---|---|---|---|---|---|---|
| `first-win` | – | Erster Sieg | Gewinne ein Spiel. | S: Σ `T(g).won` ≥ 1 | – | star |
| `wins-25` | – | Eingespielt | Gewinne insgesamt 25 Spiele. | S: Σ won ≥ 25 | Σ won / 25 | laurel · 25 |
| `wins-100` | – | Hundert Siege | Gewinne insgesamt 100 Spiele. | S: Σ won ≥ 100 | Σ won / 100 | laurel · 100 |
| `all-games` | – | Rundreise | Gewinne jedes Spiel der Sammlung mindestens einmal. | S: every registered game `T(g).won` ≥ 1 | games won / registered | compass |
| `no-help` | – | Ohne Netz | Gewinne einen Klassiker, ohne „Zurück“ oder einen Tipp zu nutzen. | E: won, classic game, `!assisted`, `!restarted` | – | feather |
| ~~`days-3`~~ (not shipped, see Status) | – | Dranbleiben | Gewinne an 3 Tagen hintereinander. | E: won and `store.days.run` ≥ 3 after this win | "Gerade n Tage in Folge" | sun · 3 |
| ~~`days-7`~~ (not shipped, see Status) | – | Eine ganze Woche | Gewinne an 7 Tagen hintereinander. | E: run ≥ 7 | same | sun · 7 |
| `days-10` | – | Stammgast | Gewinne an 10 verschiedenen Tagen. | E: `store.days.count` ≥ 10 | count / 10 | calendar · 10 |
| `klondike-win` | klondike | Goldrausch | Gewinne Klondike. | S: `T.won` ≥ 1 (legacy bucket included) | – | game glyph |
| `klondike-draw3` | klondike | Drei auf einmal | Gewinne Klondike mit 3 Karten vom Stapel. | S: Σ won of buckets `draw3*` ≥ 1 | – | game · 3 |
| `klondike-fast` | klondike | Flinke Finger | Gewinne Klondike in weniger als 3 Minuten. | S: `T.bestTimeMs` < 180 000 | best time | clock |
| `freecell-win` | freecell | Freie Bahn | Gewinne FreeCell. | S: won ≥ 1 | – | game |
| `freecell-10` | freecell | Zellenkunde | Gewinne FreeCell zehnmal. | S: won ≥ 10 | won / 10 | game · 10 |
| `freecell-2cells` | freecell | Mit wenig Platz | Gewinne FreeCell mit nur 2 freien Zellen. | S: `B('cells2').won` ≥ 1 | – | game · 2 |
| `spider-win` | spider | Erstes Netz | Gewinne Spider. | S: won ≥ 1 | – | game |
| `spider-2` | spider | Zweifarbig | Gewinne Spider mit 2 Farben. | S: `B('suits2').won` ≥ 1 | – | game · 2 |
| `spider-4` | spider | Vierfarbig | Gewinne Spider mit 4 Farben. | S: `B('suits4').won` ≥ 1 | – | game · 4 |
| `yukon-win` | yukon | Am Yukon | Gewinne Yukon. | S: won ≥ 1 | – | game |
| `yukon-10` | yukon | Goldgräber | Gewinne 10 Partien Yukon. | S: won ≥ 10 | won / 10 | game · 10 |
| `yukon-russian` | yukon | Russische Schule | Gewinne Yukon in der Spielart Russisch. | S: `B('russian').won` ≥ 1 | – | game · R |
| `tripeaks-win` | tripeaks | Gipfelstürmer | Räume in TriPeaks alle drei Gipfel ab. | S: won ≥ 1 | – | game |
| `tripeaks-chain` | tripeaks | Lange Kette | Spiele in TriPeaks eine Kette aus 10 Karten. | E: `e.maxChain` ≥ 10 (won **or** over) | "Längste Kette bisher: n" (`store.bestChain.tripeaks`) | chain · 10 |
| `golf-win` | golf | Eingelocht | Räume in Golf alle sieben Spalten ab. | S: won ≥ 1 | – | game |
| `golf-under` | golf | Unter Par | Räume in Golf alle Spalten ab, während noch mindestens 3 Karten im Stapel liegen. | S: `totals(golf, lowerIsBetter).bestResult` ≤ −3 | – | game · −3 |
| `golf-round` | golf | Neun Löcher | Spiele eine Runde Golf über 9 Löcher zu Ende. | S: `T.rounds` ≥ 1 | – | flag · 9 |
| `pyramid-win` | pyramid | Ganz oben | Räume die Pyramide ab. | S: won ≥ 1 | – | game |
| `pyramid-pass1` | pyramid | Im ersten Anlauf | Räume die Pyramide ab, ohne den Stapel umzudrehen. | E: won and `(e.counters.pass ?? 1) === 1` | – | game · 1 |

27 in total (24 before Yukon is registered). Calibration (Appendix A, hint followers on the real modules): TriPeaks
chain ≥ 10 in 7.5 % of games; Golf ≥ 3 cards left in the stock in 8 % of games; Pyramide won without turning the stock
in 1.3 % of games (the rare one, but always reachable with the "1 Durchgang" option); Yukon Russisch ~5 % of games.
Records exclude restarted deals (as the stats do).

Badge glyphs (original line drawings, 24 × 24 viewBox, 2 px round strokes, `currentColor`): `star`, `laurel` (two
leaf arcs), `compass` (circle + 4-point rose), `feather`, `sun` (circle + 8 rays), `calendar`, `clock`, `chain` (two
links), `flag` (pin + pennant), and one per game: Klondike = nugget (rounded irregular polygon), FreeCell = tray
(open box), Spider = web (3 arcs + 4 spokes), Yukon = river under a peak, TriPeaks = three peaks, Golf = flag (same as
`flag`), Pyramide = stepped triangle. "mark" = a small pill at the lower right with that text in the rank font.

## 14. Erfolge: data model, storage, engine

### 14.1 Files (all DOM-free, `src/achievements/`, added to `tsconfig.engine.json`)

`catalogue.ts` (defs of §13), `engine.ts` (evaluation, retro, progress, days), `store.ts` (Kv), `facts.ts`
(`lineMaxChain`), `index.ts` (barrel). UI lives in `src/app/achievements/`.

### 14.2 The game-end event

```ts
export interface GameEndEvent {
  game: string;                 // GameModule.id
  variant: string;              // game.variantKey(opts)
  outcome: 'won' | 'over';      // 'over' = GameModule.isOver ended it (quick games); stuck/abandoned games are no event
  timeMs: number;
  moves: number;
  restarted: boolean;           // SessionFlags.restarted
  assisted: boolean;            // SessionFlags.assisted (undo or hint used)
  result: number | null;        // session.score() for result games (points / cards left), else null
  maxChain: number;             // longest chain of this game's line (0 when the game has no `chain`)
  counters: Readonly<Record<string, number>>;  // final state counters (Pyramide 'pass', …)
  day: string;                  // local calendar day 'YYYY-MM-DD' (localDay(new Date(at)))
  at: number;                   // Date.now()
}
```

`lineMaxChain(game, seed, opts, entries)` (facts.ts): replays `session.history.undoEntries()` from
`game.deal(seed, opts)` with `applyMove` (follow steps uncounted) and returns the max of `game.chain` after each step;
stops early (returning what it has, at least the final state's chain) at a legacy entry or an illegal move. No new
`GameModule` hook is needed: chains come from `chain`, passes from the counters.

### 14.3 Store (Kv key `achievements`, prefix `solitaire/` or `solitaire-beta/`)

```ts
export interface AchievementStore {
  v: 1;
  /** id → unlock time (ms). 0 = granted from earlier games (date unknown). Unknown ids are kept (newer builds). */
  unlocked: Record<string, number>;
  /** Win days: last local day with a win, current run of consecutive days, best run, distinct days. */
  days: { last: string | null; run: number; best: number; count: number };
  /** Longest chain per game (progress line). */
  bestChain: Record<string, number>;
  /** Catalogue version whose retroactive grants were applied (0 = never). */
  retro: number;
  /** Retroactively granted ids not yet shown in the one-time launcher card ([] = no card). */
  pending: string[];
}
```

Validator repairs field by field (like `normalizeVariant`); `v > 1` → null and left in place (Kv rule). Read-only Kv
(rollback): nothing is written and no strip/summary is shown. `CURRENT_SCHEMA` stays 1 (additive key).

### 14.4 Assist flag

`SessionFlags.assisted: boolean` (default false). `GameSession.undo()` and `undoMany()` set it; GameScreen sets it
when it **shows** a hint (not for the silent pre-solve). Saved with the flags (`encodeSession` spreads them). Loading:
`assisted = raw.assisted === true || (raw.assisted === undefined && counted)` — a game saved by an older build that
had started counts as assisted (it may have used undo). "Partie neu starten" deals with `assisted: false` but
`restarted: true` (excluded from `no-help` anyway).

### 14.5 Engine API (pure)

```ts
export const CATALOGUE_VERSION = 1;
export type AchievementId = (typeof ACHIEVEMENTS)[number]['id'];
export interface GameRef { id: string; group: 'classic' | 'quick' }
export interface EvalContext { stats: StatsData; games: readonly GameRef[]; store: AchievementStore }
export interface AchievementDef {
  id: string; game?: string; glyph: Glyph; mark?: string;
  stats?(x: EvalContext): boolean;
  event?(e: GameEndEvent, x: EvalContext): boolean;
  progress?(x: EvalContext): { have: number; need: number } | null;
}
export function visibleAchievements(games: readonly GameRef[]): readonly AchievementDef[];
export function localDay(d: Date): string;
/** Days (wins only: same day → nothing; next day → run + 1; else run = 1; count + 1 on a new day) and chains. */
export function applyEnd(store: AchievementStore, e: GameEndEvent): AchievementStore;
/** applyEnd, then every visible locked def whose `stats` or `event` holds → unlocked[id] = e.at (catalogue order). */
export function evaluateEnd(store: AchievementStore, e: GameEndEvent, stats: StatsData, games: readonly GameRef[]):
  { store: AchievementStore; unlocked: string[] };
/** Visible locked defs whose `stats` holds → unlocked[id] = 0; sets retro = CATALOGUE_VERSION. */
export function retroGrant(store: AchievementStore, stats: StatsData, games: readonly GameRef[]):
  { store: AchievementStore; granted: string[] };
export function progressOf(def: AchievementDef, x: EvalContext): { have: number; need: number } | null;
```

Stats passed to `evaluateEnd` already include this game (GameScreen records first). Cost: 27 predicates, totals cached
per call; < 1 ms.

### 14.6 Boot and retroactive grant

`AppContext` (after `loadStats`): `this.achievements = loadAchievements(kv)`; if `store.retro < CATALOGUE_VERSION`:
`retroGrant` with the registry's games; `pending = granted` only when this is the store's first creation and
`granted.length > 0` (later catalogue versions grant silently); save. A brand-new player has no stats: nothing granted,
no card. `ctx.recordEnd(e): string[]` runs `evaluateEnd`, saves, and returns the new ids (none when read-only).

## 15. Erfolge: UI

### 15.1 Strip in the win and "Keine Züge mehr" sheets

`src/app/achievements/strip.ts`: `achievementStrip(ids): HTMLElement | null`, one row (`.ach-strip`,
`data-win="achievements"` / `data-over="achievements"`) appended to the sheet body after the existing lines, before
the actions: up to 3 badges (1.75rem) side by side, the text `t.achievements.stripOne(title)` (one) or
`stripMany(n)` (several), and a small text button `t.achievements.stripShow` that opens the view **on top of** the sheet
(dialog stack; closing returns to the sheet). Normal motion: the badges scale in once (240 ms, `--ease-spring`),
reduced/off: none. The row is ≤ 48 px tall; check 740 × 360 that the primary button stays visible without scrolling.

Shown only when `recordEnd` returned ids and not suppressed (§15.7). One `feedback('achievement')` when the sheet opens
with a strip (after the celebration; the 'win' sound has long finished).

### 15.2 The view (`src/app/achievements/view.ts`, lazy `import()`, precached)

`app.openAchievements(replace?)` → dialog `name: 'achievements'`, title "Erfolge":

- Head: `t.achievements.count(a, n)` + a thin meter (`--p`).
- Sections in registry order: "Allgemein", then each registered game's title. Each item (`<li data-ach="<id>">`): badge
  (2.75rem), title (600), description (muted), status line: unlocked → `unlockedOn(date)` (`toLocaleDateString('de-DE',
  { day: 'numeric', month: 'long', year: 'numeric' })`) or `earlier` for 0; locked → progress text if any
  (`progress(have, need)`, `dayRun(n)`, `bestChain(n)`) else `locked`.
- Foot: `t.achievements.note`. Action: "Schließen".
- Locked items: badge at 45 % opacity with a dashed ring; text in full colour (the goal must be readable).
- Two columns from 34rem container width.

### 15.3 Launcher row

Below the game sections, above the footer: `<button class="ach-row" data-action="achievements">` with a medal icon
(`ICONS.medal`, new), `t.achievements.launcherLabel`, right-aligned `launcherCount(a, n)` and a chevron;
`aria-label = launcherAria(a, n)`; fixed min-height 3.25rem (no layout shift). Reads `ctx.achievements` (in memory).

### 15.4 One-time summary card (existing players)

In the launcher's "ask" slot (`launcher.ts:262–280`), only when `store.pending.length > 0`, not in TEST_MODE without
`&ach=1`, and the sound question is not showing (it waits for the next visit): `data-ask="achievements"`, title
`summaryTitle`, text `summaryText(a, n)`, buttons `summaryShow` (opens the view) and `summaryClose`. Either button sets
`pending = []` and saves. Never shown again.

### 15.5 Statistik

The Statistik sheet (`app.ts:237–270`) gets a second action `t.stats.achievements` ("Erfolge", `id: 'stats-achievements'`,
keepOpen, replaces the sheet with the view).

### 15.6 Sound and vibration

`FeedbackEvent 'achievement'`, context `'player'`. `fx/spec.ts`: vibrates `[12, 50, 18]` (scaled by the level, ≥ 10 ms
pulses); recipe `'achievement'` in `synth.ts`: two soft bell tones a fourth apart (e.g. MIDI 81 → 86, 90 ms apart,
0.5 s decay) at `LEVEL.achievement` ≈ the foundation note level (well below 'win'). Measured offline like the others.

### 15.7 Test determinism, accessibility, performance

- `TEST_MODE` (`?test=1`) without `&ach=1`: achievements are evaluated and stored, but no strip, no chime, no summary
  card. The launcher row is always shown. Test hooks: `__solitaire.achievements()` (store), `__solitaire.lastEnd()`
  (last `GameEndEvent`).
- Accessibility: the view is a `<ul>` per section; each item's `aria-label` = `itemAria(title, status)`; badges
  `aria-hidden`; the strip's text is real text; forced colours: badges in CanvasText.
- Performance: no change to launcher work except one button; the view chunk loads on demand.

## 16. Kurze Einführung

### 16.1 Texts (verbatim, `t.intro.games[id]`; "Ziel: " is prepended by the sheet in bold)

**klondike** — goal: "Lege alle Karten nach Farben geordnet von Ass bis König auf die vier Ablagen."
- "In den Spalten legst du absteigend und abwechselnd rot und schwarz an, zum Beispiel eine rote 9 auf eine schwarze 10."
- "Auf eine leere Spalte passt nur ein König."
- "Tippe auf den Stapel für neue Karten. Ist er leer, tippe noch einmal, um ihn umzudrehen (so oft es die Spielregeln erlauben)."
- "Antippen legt eine Karte an die beste Stelle. Ziehen geht auch."

**freecell** — goal: "Lege alle Karten nach Farben geordnet von Ass bis König auf die vier Ablagen."
- "Alle Karten liegen offen. Fast jede Partie ist lösbar."
- "In den Spalten legst du absteigend und abwechselnd rot und schwarz an."
- "Jede freie Zelle oben nimmt eine Karte auf. Auf eine leere Spalte passt jede Karte."
- "Mehrere Karten auf einmal ziehst du nur, wenn genug Zellen oder Spalten frei sind."

**spider** — goal: "Bilde in den Spalten Folgen vom König bis zum Ass in einer Farbe. Fertige Folgen räumen sich selbst ab."
- "Du legst absteigend an, egal in welcher Farbe. Zusammen ziehen lassen sich nur Karten einer Farbe."
- "Auf eine leere Spalte passt jede Karte."
- "Tippe auf den Stapel, um auf jede Spalte eine Karte auszuteilen. Dafür darf keine Spalte leer sein."

**yukon** — goal: "Lege alle Karten nach Farben geordnet von Ass bis König auf die vier Ablagen."
- "Du darfst jede offene Karte bewegen, auch mitten aus einer Spalte. Alles, was auf ihr liegt, zieht mit – egal in welcher Reihenfolge."
- "Sie muss auf eine Karte passen, die einen Wert höher ist und die andere Farbe hat, zum Beispiel eine rote 9 auf eine schwarze 10."
- "Auf eine leere Spalte passt nur ein König, mit allem, was auf ihm liegt."
- "Einen Stapel gibt es nicht. Verdeckte Karten drehen sich um, sobald sie frei liegen."
- variant note `russian` (shown as an extra paragraph when the variant key is `russian`): "Spielart Russisch: Eine Karte passt nur auf die nächsthöhere Karte derselben Farbe, zum Beispiel Herz 9 auf Herz 10."

**tripeaks** — goal: "Räume alle Karten der drei Gipfel ab."
- "Tippe eine freie Karte an (auf ihr liegt keine andere), die einen Wert höher oder niedriger ist als die offene Karte unten. Sie wird zur neuen offenen Karte."
- "Ass und König schließen aneinander an (änderbar in den Spielregeln)."
- "Geht nichts mehr, tippe auf den Stapel. Lange Ketten ohne neue Stapelkarte bringen mehr Punkte."

**golf** — goal: "Räume alle sieben Spalten ab."
- "Tippe die unterste Karte einer Spalte an, wenn sie einen Wert höher oder niedriger ist als die offene Karte unten."
- "Ass und König schließen aneinander an (änderbar in den Spielregeln)."
- "Geht nichts mehr, tippe auf den Stapel."
- "Je weniger Karten in den Spalten liegen bleiben, desto besser. Räumst du alle ab, zählt jede Karte im Stapel als Minuspunkt."

**pyramid** — goal: "Räume die Pyramide ab."
- "Zwei freie Karten, die zusammen 13 ergeben, verschwinden. Bube zählt 11, Dame 12. Ein König geht allein."
- "Frei ist eine Karte, auf der keine andere mehr liegt. Auch die offene Karte neben dem Stapel und die oberste Karte des Abwurfstapels sind frei."
- "Tippe auf den Stapel für eine neue Karte. Wie oft du ihn umdrehen darfst, stellst du in den Spielregeln ein."

### 16.2 Sheet

`src/app/intro/intro-sheet.ts`: `openIntro(app, game: AnyGameModule, variant: string, opts: { first: boolean;
replace?: DialogHandle })` → dialog `name: 'intro'`, kind sheet, title `t.intro.title(game.meta.title)`; body: `<p
class="goal"><b>Ziel:</b> goal</p>`, `<ul>` bullets, optional variant note, and with `first` the note `t.intro.later`;
action `t.intro.ok` (primary, `id: 'intro-ok'`). No illustration in v1 (allowed later: a clone of the tile art).

### 16.3 When it shows (`src/app/intro/intro-model.ts`, pure)

```ts
export const INTRO_KEY = 'intro';                        // Kv: { v: 1, seen: string[] }
export function shouldShowIntro(x: { game: string; enabled: boolean; seen: readonly string[]; played: number;
  hasSave: boolean; resumed: boolean; testMode: boolean; forced: boolean }): boolean
// = !resumed && enabled && !seen.includes(game) && played === 0 && !hasSave && (!testMode || forced)
```

GameScreen.start: the decision is taken before dealing (`played = totals(stats, id).played`, `hasSave` = a save
existed, `forced` = URL has `intro`). If it shows: after the deal's sequence settles and `state.moves === 0` and no
dialog is open, `openIntro(…, { first: true })`; the game id goes into `seen` (saved) when the sheet opens. If the
player has stats or a save for the game, the id is added to `seen` silently. The timer does not run while a dialog is
open (generic).

Menu → new row `[{ label: t.menu.howTo, id: 'menu-howto', keepOpen: true, onClick: () => openIntro(…, { first: false,
replace: handle }) }]` above "Einstellungen · Statistik". Settings → Steuerung → `t.settings.intros` (An/Aus,
`GlobalSettings.intros`, default true, additive like `soundAsked`) with `t.settings.introsNote`.

---

## 17. German strings (new, verbatim, in `de.ts`)

```ts
toast: {
  kingOnly: 'Auf eine leere Spalte passt nur ein König.',
  sameSuit: 'Bei Russisch passt nur dieselbe Farbe, zum Beispiel Herz 7 auf Herz 8.',
},
menu: { howTo: 'So geht’s' },                                    // U+2019
stats: { achievements: 'Erfolge' },
settings: {
  intros: 'Kurze Einführung beim ersten Start',
  introsNote: 'Erklärt Ziel und Regeln, wenn du ein Spiel zum ersten Mal öffnest. Im Spiel jederzeit über Menü → „So geht’s“.',
},
intro: {
  title: (game: string): string => `So geht’s: ${game}`,
  goal: 'Ziel:',
  ok: 'Los geht’s',
  later: 'Diese Hilfe findest du jederzeit im Menü unter „So geht’s“.',
  games: { /* §16.1, keyed by game id: { goal, bullets, variants?: { russian } } */ },
},
achievements: {
  title: 'Erfolge',
  count: (a: number, n: number): string => `${a} von ${n} erreicht`,
  general: 'Allgemein',
  unlockedOn: (date: string): string => `Erreicht am ${date}`,
  earlier: 'Aus früheren Spielen',
  locked: 'Noch offen',
  progress: (have: number, need: number): string => `${have} von ${need}`,
  dayRun: (n: number): string => (n === 1 ? 'Gerade 1 Tag in Folge' : `Gerade ${n} Tage in Folge`),
  bestChain: (n: number): string => `Längste Kette bisher: ${n}`,
  bestTime: (time: string): string => `Bestzeit bisher: ${time}`,
  note: 'Erfolge sind nur für dich. Sie laufen nicht ab, du kannst sie in Ruhe sammeln.',
  close: 'Schließen',
  stripOne: (title: string): string => `Neuer Erfolg: ${title}`,
  stripMany: (n: number): string => `${n} neue Erfolge`,
  stripShow: 'Ansehen',
  launcherLabel: 'Erfolge',
  launcherCount: (a: number, n: number): string => `${a} von ${n}`,
  launcherAria: (a: number, n: number): string => `Erfolge: ${a} von ${n} erreicht`,
  summaryTitle: 'Neu: Erfolge',
  summaryText: (a: number, n: number): string => `Mit deinen bisherigen Spielen hast du schon ${a} von ${n} Erfolgen erreicht.`,
  summaryShow: 'Ansehen',
  summaryClose: 'Schließen',
  itemAria: (title: string, status: string): string => `${title}. ${status}`,
  items: { /* §13: id → { title, desc } */ },
},
```

`klondike-fast` progress uses `bestTime(fmtTime(ms))` when a best time exists. Option label/note and the meta
description of Yukon live in `games/yukon/` (§4).

## 18. Tests and acceptance

### 18.1 ENGINE (Yukon) unit tests (`tests/unit/yukon-*.test.ts`)

- `yukon-deal`: the three golden deals (§3), 52 unique ids, the face pattern, determinism, first 28 = Klondike's.
- `yukon-rules`: a rules table (both variants): mid-pile pickup with the stack; opposite colour / same suit; empty
  column King only; foundation top only; Ace in any empty slot; take-back; flip on uncover; `isLegal` rejects
  everything else; `validateState` accepts unordered face-up parts and rejects face-down over face-up; `whyNot` codes.
- `yukon-tap`: §7.2 priorities, never a King from index 0 to another empty column, null on face-down.
- `yukon-playout`: random playouts (both variants, 200 deals) with invariants, undo/redo, save → load replay
  round-trips (`encodeSession` / `loadSavedGame`).
- `yukon-hints`: fairness permutation test (§9.3); plans replay legally and end in a reveal (or a win when nothing is
  face down); `solve` never `unsolvable`; `isStuck` on a crafted dead position (true) and on deal #1 (false);
  `isStuck` p95 < 5 ms over 300 positions from playouts; `openSolve` solves the all-face-up positions reached by the
  bot; `canAutoComplete` false while any card is face down; `planAutoComplete` from the memo equals the solver plan.
- `yukon-bot`: a hint follower (autoplay safe, `solve` plans, `hintPlan` fallback) on deals 1–100 wins ≥ 38 (prototype
  47), < 15 s; Russisch deals 1–50 complete without errors.
- `yukon-layout`: spec (ids, bounds, no overlap, mirrored, keepOrder absent), and the §10 table cells with the real
  `computeLayout` (portrait: step ≥ cap + 1 for the listed sizes at 320/360/412/800; landscape with the phase's fill).

### 18.2 SHARED unit tests

- `achievements-catalogue`: ids unique, 27 defs, every id has `items[id]` text, glyphs known, visible set filters
  unregistered games.
- `achievements-engine`: each def's rule with a fake stats object; `retroGrant` grants exactly the S defs that hold
  (Klondike legacy bucket counts for `klondike-win` and `wins-*`, not `klondike-draw3`), sets `pending` only on first
  creation; `applyEnd` day logic across month/year ends and DST (local days); `evaluateEnd` idempotent (an unlocked id
  never re-unlocks, its time never changes); `no-help` respects `assisted`/`restarted`/group; `pyramid-pass1` with the
  real Pyramide module's counter name (import `PASS` from `games/pyramid/rules`).
- `achievements-store`: validator repairs, keeps unknown ids, `v: 2` left alone, read-only Kv.
- `achievements-facts`: `lineMaxChain` with the real TriPeaks module on a scripted line; legacy/illegal entries stop.
- `intro-model`: the decision table of §16.3.
- `session-assist`: undo/undoMany set `assisted`; save round-trip; old save without the field → assisted iff counted.
- `shared-yukon-hooks`: `refusalText` for `kingOnly`/`sameSuit`; `fill.minPx` floor (and FreeCell's spec unchanged);
  `MOTION.stackTrailCap` mirrored in tokens if exposed; fx spec for `'achievement'` (pattern, no vibration outside
  player context).

### 18.3 E2E

- SHARED: `tests/e2e/intro.spec.ts` (`?test=1&intro=1`: first start shows the sheet, "Los geht’s" closes it, reload →
  not again; menu "So geht’s"; setting off → none; seeded stats or a save → none; resume → none; 320 px overflow;
  light/dark screenshots). `tests/e2e/achievements.spec.ts` (`&ach=1`: seeded stats → summary card once → view shows
  "Aus früheren Spielen"; near-won Klondike → strip in the win sheet, primary button visible at 360×740 and 740×360,
  `fx()` last event 'achievement' with sound on; launcher row count; Statistik → "Erfolge"; 320 px overflow;
  dark/light). All existing specs stay green **unchanged** except for minimal locator updates if the new launcher row
  shifts an index-based selector (no loosened assertion, perf thresholds untouched).
- INTEGRATION: `tests/e2e/yukon.spec.ts`: layout by `state()`; tap of a mid-pile card plays its group; a touch drag
  from the index of the 4th face-up card of a 16-card column lifts that card and the 12 above and drops on a target;
  `kingOnly` toast on a drop onto an empty column; Russisch `sameSuit`; undo; hint ghost and a hint that turns a card;
  auto-complete on a crafted all-face-up board; stuck sheet on a crafted dead board; win; resume; "Spiel wählen";
  launcher 2 × 2 Klassiker at 360/412 (no spanning tile), 320 single column, tablet widths equal; `look.spec`
  screenshots + `centreClearance` for Yukon in portrait and landscape, light and dark, Großdruck.

## 19. Build plan: two parallel builders, then integration

Both builders work in the same tree at the same time. Neither commits, pushes, switches branches or touches the legacy
root app (`index.html`, `klondike/`, `sw.js`, `manifest.webmanifest`, `icons/`). Scratch files go to
`/tmp/claude-0/s/787126080508/scratchpad/p7/<stage>/`. Never run `playwright install`.

### 19.1 Ownership

| Builder | Owns (may create or edit) | Must not touch |
|---|---|---|
| ENGINE (Yukon) | `app/src/games/yukon/**` (new); `app/tests/unit/yukon-*.test.ts` and `app/tests/unit/yukon-helpers.ts` (new) | Everything else: no `registry.ts`, `types.ts`, shared tests, de.ts, CSS. |
| SHARED | All of `app/src/**` outside `games/yukon/`; `app/tests/unit/**` except `yukon-*`; `app/tests/e2e/**` (new intro/achievements specs, minimal locator fixes); `app/src/styles/**`; `app/tsconfig.engine.json`; `app/README.md` (shared parts) | `games/yukon/**`, `yukon-*` tests. **No Yukon import anywhere, no registry entry.** The six games' rules/analysis/layout stay byte-identical (Pyramide/TriPeaks/Golf are only read by tests). |

### 19.2 Shared API (exact) and the ENGINE mirror

SHARED adds:

```ts
// games/types.ts
export type MoveRefusal = /* existing 8 */ | { code: 'kingOnly' } | { code: 'sameSuit' };
// engine/pile.ts
interface LayoutSpec { fill?: { minUpStep?: number; indexPad?: number; minScale?: number; /** px floor */ minPx?: number } }
// engine/session.ts
export interface SessionFlags { restarted: boolean; counted: boolean; /** undo or a shown hint */ assisted: boolean }
// render/motion.ts
MOTION.stackTrailCap = 4;
// app/feedback.ts, fx/spec.ts
FeedbackEvent |= 'achievement'; FxName |= 'achievement'; recipe 'achievement'
// src/achievements/* — §14 (GameEndEvent, AchievementStore, engine API)
// src/app/intro/intro-model.ts — §16.3
// settings: GlobalSettings.intros: boolean (default true)
// de.ts — §17 incl. intro.games.yukon and achievements.items['yukon-*']
```

ENGINE mirrors what it needs in `games/yukon/compat.ts` (deleted at integration):

```ts
export type YukonRefusal = { code: 'kingOnly' } | { code: 'sameSuit' };
export type YukonModule = Omit<GameModule<YukonOptions>, 'whyNot'> & {
  whyNot(s: GameState, from: PileId, index: number, to: PileId | null, o: YukonOptions): YukonRefusal | null;
};
```

- `index.ts`: `export const yukon: YukonModule = { … }`. Landscape fill during the phase:
  `{ minUpStep: 0.16, indexPad: 2, minScale: 0.62 }` (a valid type today; ≈ `minPx 38` on phones).
- Contract strings both sides rely on: id `'yukon'`, title `'Yukon'`, group `'classic'`, option key `variant`,
  values/variant keys `'classic' | 'russian'`, labels `'Yukon' | 'Russisch'`, `dealRange { 1, 1 000 000 }`.

### 19.3 Gates while running in parallel

- ENGINE, in `app/`: `npx tsc --noEmit -p tsconfig.engine.json`, `npx tsc --noEmit -p tsconfig.json` (errors in files
  SHARED is editing right now are ignored, re-run), `npx eslint src/games/yukon tests/unit/yukon-*`,
  `npx vitest run tests/unit/yukon` (green, the bot test < 15 s). No E2E, no build.
- SHARED, in `app/`: `npm run check`, `npm test`, `npm run build`, `npm run e2e -- --trace off`. All six games' unit and
  E2E tests green; launcher perf unchanged (< 50 ms lower quartile at 4×, never loosened). Errors only in
  `games/yukon/**` / `yukon-*` are reported, not fixed.

### 19.4 SHARED work items

| ID | Files | Work |
|---|---|---|
| S1 | `games/types.ts`, `app/game/refusal.ts`, `de.ts` | `kingOnly`, `sameSuit` (A5) |
| S2 | `engine/pile.ts`, `render/layout-engine.ts` | `fill.minPx` (A2) + tests |
| S3 | `render/motion.ts`, `render/board-view.ts` | `stackTrailCap` (A1) + test |
| S4 | `engine/session.ts`, `persist/savegame.ts`, `app/game/game-screen.ts` | `assisted` (§14.4) |
| S5 | `src/achievements/**`, `tsconfig.engine.json` | catalogue, engine, store, facts (§13–14) + tests |
| S6 | `app/context.ts`, `app/app.ts` | load + retro at boot, `recordEnd`, `openAchievements`, test hooks |
| S7 | `app/game/game-screen.ts` | `GameEndEvent` in `onWin`/`onOver`, strip in both sheets, chime |
| S8 | `src/app/achievements/**`, `styles/app.css`, `app/dom.ts` | strip, view (lazy), badges sprite/glyphs, `ICONS.medal` |
| S9 | `app/shell/launcher.ts`, `launcher-model.ts`, `styles/launcher.css` | row, one-time summary card |
| S10 | `app/app.ts`, `styles/app.css` | Statistik: "Erfolge" action; 7-game switch in two rows (A10) |
| S11 | `app/feedback.ts`, `fx/spec.ts`, `fx/synth.ts`, `app/feedback-player.ts` | `'achievement'` (§15.6) |
| S12 | `src/app/intro/**`, `game-screen.ts` (start, menu), `settings/settings.ts`, `shell/settings-view.ts` | §16 |
| S13 | `de.ts` | all of §17, all intro texts incl. Yukon, all 27 achievement texts |
| S14 | `tests/e2e/intro.spec.ts`, `tests/e2e/achievements.spec.ts` | §18.3 |
| S15 | `app/README.md` | hooks table (`kingOnly`/`sameSuit`, `fill.minPx`, `assisted`), achievements and intro sections, test URL flags |

### 19.5 Integration stage (after both)

1. `registry.ts`: Yukon entry after Spider (§12); `registry.test.ts` passes (shelf vs module, `numbered`).
2. Delete `games/yukon/compat.ts`: `whyNot` returns `MoveRefusal`, the module is `GameModule<YukonOptions>`; landscape
   fill → `{ minUpStep: 0.16, indexPad: 2, minPx: 34 }`; update `yukon-layout` landscape expectations to §10.
3. E2E `tests/e2e/yukon.spec.ts`, Yukon in `look.spec.ts`; check by eye (360, 412, 740×360, 640×360, tablet;
   light/dark; Großdruck; left-hand): index readable, no art peeking, foundations placement, 2 × 2 Klassiker.
4. Achievements: Yukon's three appear (24 → 27 visible), `all-games` progress counts 7; intro for Yukon shows on first
   start (with `&intro=1`), Russisch note when that variant is set.
5. Performance (CPU ×4): launcher lower quartile < 50 ms with 7 tiles + row; Yukon game-screen open longest task
   < 200 ms; hint on deal #1 < 300 ms; `isStuck` after each move < 5 ms; `canAutoComplete` < 5 ms on an all-face-up
   board after the first solve; a 20-card drag without dropped frames; hint ghost with a long group (A9).
6. Precache: `dist/` manifest lists the yukon chunk and the achievements view chunk.
7. Docs: `app/README.md` (layout list `games/yukon/`), `docs/ROADMAP.md` Phase 7 status (Yukon, Erfolge, Kurze
   Einführung; screen reader/keyboard still open).
8. All four gates green.

---

## Appendix A: prototype measurements (scratch, not shipped)

Prototype: `p7/spec/proto.ts` (rules of §2 on plain arrays, deal of §3 on the real `shuffledDeckV1`), a hint follower
(safe autoplay → `lookahead` 20 000 nodes → follow the plan; all face up → `openSolve` 200 000 nodes).

| Run | Wins | Stuck (no reveal reachable) | Budget out | Notes |
|---|---|---|---|---|
| classic, 200 deals, no pruning, value −5/face-down | 77 | 53 | 69 | lookahead p99 370 ms |
| classic, 300 deals, pruning, −5 | 131 (44 %) | 125 | 42 | |
| classic, 300 deals, pruning, **+10** per face-down left | **157 (52 %)** | 118 | 25 | chosen (§9.1) |
| classic, 100 deals, pruning, +10, lookahead 3 000 | 47 | 38 | 15 | 2.2 s total (unit test budget) |
| Russisch, 300 deals, pruning, +10 | 14 (4.7 %) | 286 | 0 | lookahead p99 5 ms |

Lookahead cost (classic, pruned): nodes median 13, p90 175, p99 16 872; time median 0.07 ms, p90 1.7 ms, p99 330 ms
(20k cap). → `isStuck` 400 nodes ≈ 4 ms worst case.

All-face-up endgames reached by the bot (209 of 400 deals): a greedy runner (lowest needed card; move the stack above
it) won 95, the open solver all 209: nodes median 74, p90 94, max 175 882; ms median 0.34, p90 0.61, max 920; plan
length median 68.

Column lengths while cards are face down (classic, 300 deals, 9 507 positions): longest column per game median 22, p90
30, p99 36, max 37 (max face-up run 35). Share of positions whose longest column exceeds 20 / 22 / 25 / 28 / 30 / 33
cards: 17.5 % / 10.6 % / 4.5 % / 1.9 % / 1.0 % / 0.15 %. Russisch: p90 22, max 32; > 25 in 0.9 %.

Quick-game calibration (real modules, `GameSession.hint()` follower, 400 deals each, default options): TriPeaks wins
184, longest chain ≥ 8 / 10 / 12 in 25.5 % / 7.5 % / 2.3 % of games (max 13); Golf wins 86, result ≤ −5 in 2.8 %, ≤ −3
in 8.0 % of games; Pyramide wins 145, by pass: 1st 5, 2nd 59, 3rd 81.
