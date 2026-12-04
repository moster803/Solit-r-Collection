# Audit: Solitär-Sammlung (repo at `/home/user/solit-r-collection`, no files changed)

I read every file: `index.html`, `klondike/index.html`, `sw.js`, `manifest.webmanifest`, `README.md`, and checked the icon sizes (192, 512, maskable 512, apple 180: all fine). I tested the suspected bugs with Playwright against a scratch copy served from `/tmp/claude-0/s/787126080508/scratchpad/site`. Results are marked **[PW]** (reproduced with Playwright) or **[code]** (confirmed by reading the code). The scripts are in `/tmp/claude-0/s/787126080508/scratchpad/t/` (`b.js`, `d.js`). I could not fetch the live GitHub Pages site because the proxy blocks it, so the remarks about GitHub Pages HTTP caching rely on its documented behaviour (`Cache-Control: max-age=600`).

The Klondike rules themselves are correct:
- Only kings go to empty columns.
- Colours alternate when building down.
- Foundations build up by suit from the ace.
- Moving a foundation card back to the tableau is allowed.
- The turned-over stock comes back in the right order.
- The top face-down card is turned over automatically and that is included in undo.

The bugs are in input handling, concurrency, layout and robustness.

## 1. Bugs and edge cases

### High

**B1. Tapping a button with a second finger while dragging leads to an illegal move [PW].** `klondike/index.html:257-296`, with the nav handlers at `:371-372`.
- `drag` keeps `loc`, `idx` and the card `c` from the moment of pointerdown. "Neues Spiel" (`bNew` only checks `busy`), "Zurück", the keyboard `n`/Ctrl+Z, or any other state change can run while a finger is still down.
- On pointerup, `drop()` calls `canT(c,…)` for the **old** card and then `move(src, d.loc.idx, best)` splices **whatever card is now at that index**.
- Reproduced in 5 of 5 runs: drag the top of column 7, tap "Neues Spiel" with a second finger, drop on a valid target. The game moved card 32 (red 7) instead of the dragged card 44 (black 6), so a red 7 ended up on a red 7.
- Fix: cancel `drag` (and render) at the start of any state-changing action. Also check in `drop`/`tapMove` that the card at `pile(loc)[idx]` is still `d.c`.

**B2. Auto-complete keeps running in the next game [PW].** `autoRun` is at `:324-337`; the menu new/restart handlers at `:376-377` and the `n` key at `:384` don't check `busy`.
- Start "Automatisch ablegen", then choose Menü → Neues Spiel. The pending `setTimeout(step)` keeps going on the fresh deal: 0 moves became 46 moves within 4 s, aces and twos were played and the stock was cycled, until the "Hier geht es nicht automatisch weiter" toast appeared.
- While this runs, `busy` blocks all input.
- Fix: cancellable auto-run (keep the timer id, clear it in `newGame`), or use a game/session token.

**B3. A broken or old-format save makes the game unusable until site data is cleared [PW].** Restore is at `:389-390`; it only checks that `g.S.t` exists.
- Any save with missing fields, or one that doesn't cover all 52 cards, throws `Cannot read properties of undefined (reading 'forEach' / 'x')` inside `render()` on every load.
- Nothing ever deletes the bad key, so the board stays empty permanently. This will happen with the first schema change in a future version.
- `klondike.stats` and `klondike.pref` are not validated either. A partial stats object turns into `NaN`, and `pref.draw=2` would deal 2 cards per draw.
- Fix: add a schema version, validate the state (52 unique ids, `up` has length 52, `draw` is 1 or 3), and fall back to a new game with try/catch around the restore.

**B4. "Neues Spiel" sits in the thumb bar with no confirmation [code].** `:371`, plus the `n` key at `:384`.
- One accidental tap throws away the running game. It also counts as a loss (`streak=0` at `:341`), and undo can't bring it back because `hist=[]`.
- The button sits right next to "Zurück". "Partie neu starten" also resets the streak.

### Medium

**B5. A rejected drop slides back under other cards [PW].** `render()` at `:233-234` only boosts z-index when the model position changed. After a failed drop the model position is the same, so the waste card gets `z=100` straight away while the tableau has `z≈306`. The card animates back underneath the columns.

**B6. Dragging a card soon after it moved puts it under other cards mid-drag [PW].** The `zt` timeout at `:237` resets the z-index of every "boosted" card 230 ms after the last render. If you draw and start dragging that waste card within 230 ms (normal speed for fast players), z goes from 3000 to 101 during the drag. `ResizeObserver` → `render(false)` during a drag (`:387`, e.g. the browser address bar moving) also drops the lift and the z-index.

**B7. The win sheet can appear over a new game [code].** `win()` (`:352`) shows `#win` with an un-cancelled `setTimeout(…,1300)`. Tapping "Neues Spiel" during the win animation deals a new game, and 1.3 s later "Geschafft!" appears over it. The 230 ms `zt` timer also overrides the win-circle z-order (`:350` vs `:237`).

**B8. Long columns are unreadable in landscape and on short screens [PW].** `geo()` and the column compression are at `:201-227`.
- At 800×360 (phone landscape), a 13-card face-up column is squeezed to **3 px per card**; at 740×300 it is 2 px. Only the bottom card can be read or touched.
- At heights around 120 px (split screen), `avail` goes negative, so `k<0` and cards stack *upward*.
- The layout always places the top row above the tableau, with no side layout for landscape.

**B9. The auto button appears even when auto-complete can't finish, and it fills the undo history [PW].**
- `canAuto` (`:323`) only checks that every tableau card is face up. In draw-3 with stock = [3♥, 2♥] (3♥ always on top), auto drew 8 times (5 → 13 moves), played nothing, and ended with the "bitte von Hand" toast.
- Each draw it makes is a separate undo step and counts toward the move total.
- Fix: run a dry simulation first, use draw-1 semantics for the finish, and record the whole run as one undo step.

**B10. Hint never reports a dead end [code + PW].** `findMove` (`:309`) returns `{draw:true}` whenever stock or waste has cards, even if cycling them can't help. So "Keine Züge mehr" only appears once stock and waste are empty, and the player is never told the game is lost.
- Hint also never suggests moving part of a stack. It always moves from the first face-up card, so it misses moves that free a card for the foundation.
- The toast "Stapel neu mischen" is wrong: the stock is turned over, not shuffled.

**B11. A single tap on a foundation card moves it back to the tableau [PW].** `tapMove` (`:246-253`) treats foundation cards like any other. Tapping 2♠ on the foundation moved it onto 3♥, so an accidental tap undoes progress.

**B12. Service worker: updates are delayed and can be stale [code].** `sw.js:17-44`.
- **Stale-while-revalidate plus `skipWaiting`:** every deploy is visible one launch late. An installed PWA that Android keeps in memory may never navigate again, so it stays on the old version. There is no `registration.update()` call and no "new version available, reload" prompt.
- **Install reads through the HTTP cache:** `c.addAll(FILES)` (`:18`) and `fetch(req)` (`:36`) use the browser cache. GitHub Pages serves `max-age=600`, so a VERSION bump within 10 minutes of a visit can store **old** HTML in the new cache, and the old cache is then deleted. Use `new Request(u,{cache:'reload'})` and `fetch(req,{cache:'no-cache'})`.
- **Manual `VERSION` and `FILES`:** this is error-prone once there are many files, and `addAll` fails completely if any one file returns 404.
- **Version skew later:** `skipWaiting` combined with SWR is harmless now because each game is a single inline file. With separate JS/CSS it can serve old HTML with new JS.
- **Smaller issues:**
  - `cache.put` on a 206 response (future audio range requests) rejects, and nothing handles it.
  - Cache entries are stored with the query string but matched with `ignoreSearch`, so the cache can grow.
  - There is no offline fallback page for uncached URLs (`catch(()=>hit)` gives `undefined`, which is a network error).

**B13. Back button and history in the installed app [code].** "Alle Spiele" uses `location.href='../'` (`:379`), so history grows launcher → game → launcher → game, and Android Back from the launcher returns to the game instead of closing the app. Back with the menu sheet open leaves the page instead of closing the sheet. The launcher can show a stale "Weiterspielen" text from the back/forward cache (`index.html:71-72`, no `pageshow` handler).

### Low

**B14. Timer, stats and stored data.**
- **Stats:** they are not split by draw-1/draw-3, and best time can be set by replaying the same deal with "Partie neu starten" (`:348`). `streak`/`bestStreak` are stored but never shown (`:366`). If the first move is undone and a new game started, it still counts as played and lost.
- **Save size and cost:** `save()` runs on every move and serialises 150 double-encoded snapshots, about 80 KB after 160 draws [PW], roughly 0.4 ms on desktop and more on low-end phones.
- **Undo depth:** undo keeps 300 steps in memory but only 150 are saved.
- **Storage persistence:** `navigator.storage.persist()` is not requested, so Chrome can evict stats under storage pressure. On iOS, the home-screen app and Safari have separate storage, and a non-installed site loses its storage after 7 days without use.

**B15. Stock tap and input edge cases [code].**
- Pressing the stock and lifting the finger anywhere still draws (`:294`).
- Hit-testing uses the DOM target (`:259`), so a card still animating can be grabbed. Example: tapping the stock quickly, right at the edge, may hit the card that is still flying to the waste.
- `pointercancel` (`:297`) doesn't check `pointerId`, so a second finger's cancel aborts the first finger's drag.

**B16. Small issues [code].**
- The keyboard shortcuts (`:384`) also fire while the menu or win sheet is open.
- The dialogs have no Escape handling and no focus trap.
- `user-scalable=no` (`:5`) blocks zoom for people who need it.
- `overscroll-behavior:none` is set on `body`, but it only works on `html`, so pull-to-refresh may still trigger from the header in browser mode. Check this on the device.
- The manifest has no `id`, `screenshots` or `display_override`, so Android's richer install dialog isn't used.

## 2. UX gaps compared with a polished mobile solitaire app

**Input:**
- There is no "tap to select, then tap the target" mode. Tap always picks the first legal target by column index (`:247-252`), so choosing between two black 8s requires dragging.
- No optional double-tap to the foundation, and no setting to switch off single-tap auto-moves.
- While dragging, the card stays under the finger. It isn't lifted or offset above the touch point, so the target is hidden.
- Drop detection is overlap-only (`:280-289`), with no snapping to the nearest legal target.

**Hit targets:**
- At 360 px width (common on Samsung A models), cards are about 46×64 px. Buried face-up cards have only an 18 px strip to touch, and face-down cards 7 px.
- There is no option for larger cards, and there is no landscape layout (see B8).

**Feedback:**
- No haptics; `navigator.vibrate` works in Samsung Internet and Chrome on Android.
- No sound.
- Turning a card over is an instant class swap with no 3D flip, including the automatic flip in the tableau.
- No deal animation: on a new game all 52 cards fly straight from their old positions.
- The win effect is a basic circle.
- No visual cue for illegal moves except a shake.
- No "no more moves" dialog.

**Game features commercial apps have that are missing:**
- A "winnable deals only" option (needs a solver).
- A daily challenge, and a deal number to replay or share a game.
- Scoring (standard and Vegas, Vegas with cumulative score).
- Limited passes through the stock (e.g. 3 in draw-3).
- Optional undo penalty.
- Statistics per mode with history, streaks and averages.
- Achievements.

**Settings:**
- Left-handed mode (stock on the right).
- Four-colour suits.
- Card back, felt colour and card size.
- Animation speed.
- Sound and vibration switches.
- Auto-play to the foundation (off, safe only, always).
- Optional wake lock to keep the screen on.

**Shell:**
- Pause and resume.
- Confirmation for new game.
- Android back gesture closes sheets.
- An update notice.
- Export/import of stats as a backup.
- Light or dark theme follows the system.
- Accessibility labels: cards are plain `div`s with no role or label, and there is no keyboard play.

## 3. Structural problems for a multi-game collection

1. **Everything is in one inline script** (`:125-391`). Rules, rendering, input, persistence, stats and UI shell share global mutable state (`S`, `hist`, `pos`, `drag`, `busy`, `G`). Nothing can be imported or unit-tested.
2. **Card model fixed at one 52-card deck.** `rankOf=c%13`, `suitOf=c/13`, `up=Array(52)` and the 52 DOM nodes (`:129,140,151`) rule out two-deck games such as Spider and Forty Thieves. Use card objects `{id,suit,rank,deck}` and a deck factory.
3. **Pile kinds and layout are Klondike-specific.** `pile()`/`where()` switch on `'s'|'w'|'f'|'t'` (`:160-166`). `geo()`/`render()` hard-code 7 columns and `col(3+i)`. `drop`, `tapMove`, `findMove` and `autoRun` all know the Klondike layout. A generic design needs:
   - pile definitions (type, position, fan direction and spacing, `canPickUp`, `canAccept`);
   - a game definition interface (`deal`, `rules`, `isWon`, `hints`, `autoMoves`, `layout(w,h)`) that Klondike, FreeCell, Spider, Pyramid, Golf and TriPeaks implement. Pyramid, Golf and TriPeaks need non-stacked layouts and "pair or remove" moves rather than "move a stack".
4. **Undo and history.** Whole-state JSON snapshots are simple, but they can't animate undo, they bloat storage, and they include stats-relevant fields. Use move commands (`{from,to,count,flipped}`) applied by a shared engine, with grouped undo for auto-runs.
5. **Each game would duplicate the whole shell.** Header, nav, menu sheet, toast, stats, timer, saving, SW registration and CSS variables would be copied per game. CSS tokens and the suit SVGs are already duplicated between `index.html` and `klondike/index.html`.
6. **The launcher depends on Klondike's internal save format** (`index.html:71-72` reads `g.S.counted`/`g.S.moves`). Instead, add a small per-game "summary" key or a shared storage API with versioned schemas and migrations.
7. **Service worker list and version are hand-maintained** (`sw.js:3-15`). With more games and asset files this will break offline mode. Generate the precache list with content hashes (a small Node script or a GitHub Actions build), or switch to network-first with a versioned shell.
8. **No tests or tooling.** Rules, solver, deal generation and save migrations need unit tests (`node:test`), plus Playwright end-to-end tests on a phone viewport.

**Low-friction direction:**
- Native ES modules (`/js/core/{deck,engine,layout,input,storage,sw-update}.js`, `/js/games/klondike.js`) work on GitHub Pages with no build step.
- If hashed precaching or TypeScript is wanted, a GitHub Actions workflow running Vite that deploys to Pages is the clean option; avoid committing build output to the repo.
- Hit-testing should use model geometry rather than `e.target`, which fixes B15.
- One input state machine handling select, drag and cancel should cancel automatically on any state change, which fixes B1, B2 and B6.
