# Review of the draft roadmap

I checked the draft against the five reports and against the code in `/home/user/solit-r-collection` (`klondike/index.html`, `index.html`, `sw.js`, `manifest.webmanifest`, `README.md`; there is one commit, `4bb122c`). The draft is mostly faithful to the reports. Its main weaknesses are internal contradictions about which bugs get fixed when, a Phase 1 that is far too large, solver promises that are too strong, and a set of offline/PWA and Samsung-specific pitfalls it leaves out.

## 1. Items the draft dropped or under-weighted

### Real bugs missing from the bug table (audit B6, B13–B16)
- **B6, card drops under other cards mid-drag:** the `zt` timer at `klondike/index.html:237` resets z-index 230 ms after a render. A `ResizeObserver` → `render(false)` call during a drag (`:387`) also cancels the lift. Row 11 only covers the return animation (B5).
- **B15, input edge cases:**
  - `pointercancel` does not check `pointerId`, so a second finger aborts the first finger's drag.
  - Pressing the stock and lifting the finger anywhere still draws.
  - A card that is still animating can be grabbed, because hit-testing uses `e.target`.
- **B13 (partly), history and launcher:** "Alle Spiele" uses `location.href='../'` (`:379`), so history grows with every switch. The launcher can show a stale "Weiterspielen" from the back/forward cache because there is no `pageshow` handler (`index.html:71-72`).
- **B14, stats:**
  - "Partie neu starten" (`:377`) and setting a best time by replaying the same deal.
  - `streak` and `bestStreak` are stored but never shown.
  - Saves of up to about 80 KB are written on every move.
  - `navigator.storage.persist()` is never requested, so Android can evict the stats.
- **B16:**
  - The keyboard shortcuts (`:384`) still fire while the menu or win sheet is open, so `n` starts a new game without any check.
  - `user-scalable=no` (`:5`) blocks zoom, which is an accessibility problem.
  - `overscroll-behavior` is set on `body` instead of `html`, so pull-to-refresh can still trigger in browser mode.
- **Hint wording:** the hint never suggests moving part of a column, and its toast says "Stapel neu mischen" (`:316`), but the stock is turned over, not shuffled. The Design report repeats this wrong wording in its floating pill, so it should not be carried into the new app.

### Offline and PWA pitfalls
- **Shared origin.** `moster803.github.io` is shared by all of this user's Pages repos. localStorage, IndexedDB and caches need a clear namespace (`solitaire/…`). The draft never mentions this.
- **Root SW catches `/next/` traffic.** The legacy SW (scope `/Solit-r-Collection/`) also covers `/next/`. On the first visit to `/next/`, its fetch handler puts every `/next/` response into `solitaer-v1` and can serve stale beta files until the beta SW takes over. Phase 0 must make the legacy SW ignore `/next/` paths.
- **Beta cleanup at cutover.** The `/next/` SW must be unregistered, or `/next/` redirected, at cutover. Otherwise testers keep a zombie beta. If the user installs the beta as an app, it needs its own manifest name ("Solitär (Test)") and its own `id`.
- **Updates on a resident PWA.** An installed PWA that Android keeps in memory never navigates, so the Phase 0 SW fix only helps with a `registration.update()` call on `visibilitychange`. Without it, even the Phase 2 cutover may not reach the phone.
- **HTTP cache.** Install should fetch with `cache:'reload'` (`sw.js:18`), and runtime fetches with `cache:'no-cache'` (`sw.js:36`), because GitHub Pages sends `max-age=600`.
- **Old deep links.** `klondike/index.html` must stay as a redirect stub. Old installs, bookmarks and the old launcher link point there.
- **Workflow risk.** Once Pages deploys from GitHub Actions, a failing workflow takes the live site down. Phase 0 has to land before the switch, and after the switch legacy fixes go into `legacy/`.
- **Persistent storage.** Request `navigator.storage.persist()`.

### Data migration
- **Contradiction in Phase 1.** It says the beta "hat eigene Daten" and also "Dein altes Spiel und deine Statistik werden übernommen". Clarify: the beta reads the `klondike.*` keys read-only and copies them into a `solitaire-beta/` namespace for testing. The real migration happens at the Phase 2 cutover. Old keys are kept for rollback.
- **Old stats are not split by draw mode.** They go into a "frühere Spiele" bucket and cannot be split into Draw 1 and Draw 3. Tell the user.
- **Deal compatibility.** mulberry32 and the shuffle must stay bit-identical, checked by a golden test, or "Partie neu starten" on a migrated game deals a different game.
- **Undo after migration.** Only the last 150 undo snapshots of a migrated game survive.
- **Phase 0 should already write a schema version** (`v:1`) into saves, so the later migration has something to check.

### Mobile UX missing from the draft
- **Tap-select-tap mode and choosing between targets.** Today a tap always picks the first legal target (`:247-252`).
- **Auto-move to the foundation** as a setting: off / safe only / always. This is a must-have in the benchmark and absent from the draft.
- **Dragged card held above the finger,** so the finger does not hide the target.
- **Bigger hit targets:**
  - Hit-test by column rectangle, not by the card `div`.
  - Today buried face-up cards have only an 18 px strip to touch and face-down cards 7 px.
  - Set a minimum face-up overlap before compression.
- **Baseline accessibility from Phase 1**, not Phase 7: `rem` text, no zoom lock, `prefers-reduced-motion` (the current code already respects it at `:73`; do not regress), contrast, and ARIA labels on buttons.
- **DE/EN strings in one file.** The benchmark rates this must-have. It costs little if done from the start.
- **Samsung-specific checks the reports do not mention:**
  - Samsung Internet's own dark mode can recolour pages. Add `<meta name="color-scheme">` and CSS `color-scheme`.
  - Android edge-swipe Back can trigger while dragging outer-column cards. Keep a margin from the screen edge, especially in landscape, and make Back close sheets instead of leaving.
  - Samsung Internet runs an older Chromium than Playwright. Do a manual device check before cutover and check support for `<dialog>`, container queries and similar features.

## 2. Over-scoped, unrealistic or badly ordered

- **Phase 1 is not 1–3 sessions.** It bundles the toolchain, CI and Actions deploy, the generic engine, the property tests, the `/next/` dual deploy, the migration, a new card design (fonts, court-card SVGs, back), five animation types, hint and dead-end detection, the auto-complete rework and split stats. Split it:
  - **1a:** toolchain, engine, Klondike port in the current look, tests, `/next/`.
  - **1b:** Kiefer design and motion.
- **Bugs 7–12 stay in the live app until Phase 2.** Bug 8 (landscape) and bug 12 (Back) are Phase 2 work. Bug 7 (win sheet: clear the `setTimeout` at `:352` in `newGame`) and the Back history fix (`location.replace` at `:379`) are one-liners and belong in Phase 0.
- **"Keine Züge mehr" before any solver.** Phase 1 promises this, but deciding that a game is *lost* needs a solver. Define it in Phase 1 as "no productive move": no tableau or foundation move, and one simulated pass through the stock brings no playable card. Do not call that "verloren".
- **Klondike solver is the hardest one in the catalogue.** Phase 3 needs it for "nur lösbar" with three difficulty levels, especially for draw 3. FreeCell's solver is simple and fast. Either prototype the solver infrastructure on FreeCell first, or plan Phase 3 as clearly larger and make the difficulty levels optional. Bucketing difficulty by solution length is only a rough guide.
- **Spider 4-suit winnable lists (Phase 5)** are close to a research task. Mark them as a stretch goal.
- **Landscape layout should not wait until Phase 2.** It is a confirmed bug (2–3 px cards, upward stacking at small heights). Put a basic landscape layout into Phase 1's layout engine.

## 3. Claims that contradict the reports or the code

- **Section 2 contradicts itself.** It says "Die ersten fünf flicke ich gleich", but Phase 0 lists bugs 1–6 (six items, including the SW). It also says "Der Rest verschwindet mit dem Neubau in Phase 1", but bugs 8, 12 and the update notice from bug 6 are Phase 2.
- **"Updates kommen beim nächsten Start an" (Phase 0)** is already how the current stale-while-revalidate SW behaves. The new part would be the `update()` call and `cache:'reload'`. Also, the Phase 0 SW itself reaches devices one launch late.
- **"Garantiert lösbare Spielnummern" and "Du weißt sofort" ("Ist das noch lösbar?").**
  - A winnable Klondike deal is winnable with full knowledge of the hidden cards, so the player can still lose. The Architecture report asks to state this honestly.
  - A 1.5 s budget on the phone often returns "unbekannt", so the answer needs three states: Ja / Nein / Unklar.
  - The answer also gives away information about hidden cards, so consider marking such games as "mit Hilfe" in the stats.
- **Golf over 9 holes as "eigenes, originelles Format".** Scoring Golf solitaire over 9 holes is a traditional rule. Call it "klassische Wertung".
- **"Ablagestapel" is ambiguous** in the bug-5 row and in the Phase 1 "Puls" item. The app calls the foundations "Ablagen" (`index.html` tile text: "vier Ablagen"), while "Ablagestapel" usually reads as the waste. Use "Ablage (Zielstapel)".
- **Default labels.** Decision 4a (A/B/D/K) is already what the app uses (`LBL` at `:130`). Say "wie bisher".
- **"Per Befehl erledigen" (switching the Pages source)** needs a token with admin rights on the repo and the user's explicit OK. Do not imply it is automatic.
- **Bug 4 wording.** The audit reproduced it with a second finger tapping a *button* (or the keyboard) during a drag. Any state change mid-drag causes it, not just a second finger on the board. Minor.
- **Everything else checks out against the reports and the code:** rules correct, no confirm on new game, the auto-run leak, restore checking only `g.S.t` (`:389-390`), the win `setTimeout`, `user-scalable=no`, the SW strategy.

## 4. Risk of copying a commercial product

Overall the risk is low. Names ("Nur lösbare Spiele", "Tagesaufgabe", "Kassen-Modus", "Häkchen"), the synthesised sounds, the original court-card symbols and the rosette win effect all avoid the "Winning Deals", "Crowns" and card-cascade traps. Remaining points:
- **App name.** "Solitär-Sammlung" is the literal German translation of "Solitaire Collection" (Microsoft's product). The words are generic, but the draft's "eigener Name + Logo" suggestion should be a decision before the Phase 2 cutover. Changing the manifest `name` afterwards renames the installed icon again.
- **Avoid known product looks.** Keep the Kiefer theme and the HUD away from known products: no green-felt-plus-gold-crown look, no "Vegas" casino styling.
- **Card tilt as "Erkennungsmerkmal".** Similar effects exist in other apps. Present it as a nice detail, not a unique claim.
- **Use our own deal numbers** (our seeds). Do not advertise compatibility with another product's game numbering.
- **Ship the font licence files** (OFL `.txt`) and an "Über / Lizenzen" screen, as the Design report requires. The draft never mentions licensing.

## 5. Concrete edits

1. **Section 2:** say "Die ersten sechs (plus 7 und 12) flicke ich sofort". Add rows for B6, B15 (second finger, stock), the keyboard shortcuts while sheets are open, and zoom lock / text size. Fix "Ablagestapel" as described in section 3.
2. **Phase 0, add:**
   - clear the win timer (bug 7);
   - `location.replace` + `pageshow` (bug 12, partly);
   - cancel the drag on any state change, and in `drop` check that the card at `pile(loc)[idx]` is still the dragged card;
   - block `n` and Space while a sheet is open; confirm also for "Partie neu starten";
   - schema `v:1` and validation (52 unique ids, `draw` ∈ {1,3}), and validate `stats`/`pref`;
   - SW: `cache:'reload'`, `registration.update()` on `visibilitychange`, ignore `/next/`;
   - `storage.persist()`, `<meta name="color-scheme">`, remove `user-scalable=no`.
   - Note: Phase 0 must land before Pages switches to Actions.
3. **Split Phase 1 into 1a and 1b.** Move basic landscape into 1a. Add tap-select-tap, auto-move-to-foundation (off/safe/always), the dragged card held above the finger, column hit areas and minimum overlap. Fix the data sentence: "Die Testversion liest deine alten Daten nur (Kopie). Übernommen wird beim Umstieg; alte Daten bleiben als Rückfall erhalten. Alte Statistik kann nicht nach 1/3 Karten getrennt werden."
4. **Section 3:**
   - Add a point "Speicher sauber getrennt (eigener Namensraum, weil alle GitHub-Seiten des Kontos denselben Speicher teilen)".
   - Item 6: "lösbar = mit perfektem Spiel und Kenntnis aller Karten; du kannst trotzdem verlieren", and "Ja / Nein / Unklar".
   - Add a decision option 1c: ES modules with no build step, JSDoc + `tsc --checkJs` in CI, and a precache list generated by a script. This keeps Pages-from-branch and needs no settings switch.
5. **Phase 2:** add unregistering or redirecting `/next/`, the `klondike/` redirect stub, a manual check on the Samsung phone (Samsung Internet + installed app, Back swipe, dark mode), and fixing name and logo before the switch.
6. **Phase 3 and 5:** mark the Klondike solver as a big work item, maybe prototyped on FreeCell first. Make Leicht/Mittel/Schwer optional. Mark Spider 4-suit lists as a stretch goal. Mark solver-assisted wins in the stats.
7. **Phase 7:** move baseline accessibility (`rem`, zoom, reduced motion, contrast, ARIA on buttons) to Phase 1. Keep screen reader and keyboard play in Phase 7.
8. **Change the time estimate** "1–3 Sitzungen pro Phase" to per-phase estimates. Phase 1 and Phase 3 are clearly larger.
9. **Suggestions table:** Golf "klassische 9-Loch-Wertung". Card tilt: drop "Erkennungsmerkmal". Promote Redo and long-press undo into Phase 1. Both are cheap with the effects-based undo.
