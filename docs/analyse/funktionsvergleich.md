# Feature benchmark: solitaire collection apps (2025/2026) vs. our offline PWA

**How I got this.** I ran a few web searches: App Store listings, F-Droid and review aggregators. Everything else comes from what I already know about these apps, so treat the details as roughly right, not exact.
**Abbreviations:** MW = Solitaire by MobilityWare, BR = Brainium Solitaire, MSC = Microsoft Solitaire Collection, SSC = Simple Solitaire Collection (F-Droid, GPLv3), PySol = PySolFC, KP = KPatience (KDE), AR = Aisleriot (GNOME).
**Internet column:** whether the commercial apps need a connection for the feature. Y = yes, N = no, P = partly (ads, sync or rewards need it, the core works without).
**Rating:** how much the feature is worth for our offline PWA. M = must-have, S = should, N = nice.

---

## 1. Gameplay and rules options

| Feature | What the commercial and other apps do | Internet | Our rating | How to do it offline |
|---|---|---|---|---|
| Draw 1 / Draw 3 | All apps have it. MW and BR let you switch at a new game. | N | **M** | Choose per game; remember the last choice. |
| Scoring: Standard (Windows-style) | MW, BR, MSC, PySol, AR | N | **M** | +10 to foundation, +5 waste to tableau, -15 card back from foundation, time bonus can be switched off |
| Scoring: Vegas (-$52 per deal, +$5 per card) | MW, BR, PySol, SSC (Vegas as its own game) | N | **S** | Vegas draw 1 = 1 pass, draw 3 = 3 passes |
| Vegas cumulative (bank carries over between deals) | MW, BR, PySol | N | **S** | Bank stored in localStorage, with a reset button |
| Scoring off / "relaxed" | BR (no-timer option), SSC | N | **S** | Hide score and timer entirely |
| Unlimited vs. limited stock passes (1/3/unlimited) | PySol and KP have many variants. MW and BR are tied to the scoring mode. | N | **M** | Separate setting, independent of scoring |
| Winnable deals only | MW ("Winning Deals" + "Show Me How To Win"), MSC partly, BR said for a long time it does not have this | N for MW; often P | **M** (this sets us apart) | Use our own solver in a Web Worker, or ship a list of pre-solved seeds (e.g. 10,000 seeds as compact JSON, about 60 KB) |
| Random (truly random) deals | All apps | N | **M** | Default, labelled clearly as "may be unwinnable" |
| Deal number / seeded replay ("Game #12345") | PySol, KP, AR, MSC (FreeCell numbers). MW only through daily challenges. | N | **M** | Seeded PRNG (e.g. mulberry32 or sfc32); share the seed as a URL hash `#k-d3-12345` |
| Restart the same deal | MW, BR, PySol, KP | N | **M** | Rebuild from the seed |
| Undo (unlimited) | All apps; MSC sometimes limits it in events | N | **M** | Command stack; undo is also possible after auto-moves |
| Redo | PySol, KP, AR; rare in commercial apps | N | **S** | Second stack |
| Undo penalty in scoring | MW, MSC | N | N | Option |
| Hint | All apps. MSC limits it per event; MW's "Show me how" uses the solver | P (MSC: hints as currency) | **M** | Heuristic hint that cycles through moves; "no useful moves" when there are none |
| Solver hint ("is this still winnable?") | PySol has a solver; the commercial apps do not | N | **N** (great USP) | Reuse the same Worker solver |
| Auto-complete when the board is solved (all cards face up, stock empty) | All apps | N | **M** | Animated, cancellable |
| Auto-move to foundation (safe cards) | BR, MW, SSC, KP; can be switched off | N | **M** | Setting: off / safe only / always |
| Tap to move (one-tap smart move) | BR (best known), MW, MSC | N | **M** | Priority: foundation, then the best tableau spot, then cycle on a second tap |
| Drag and drop | All apps | N | **M** | Pointer Events, with a 6-8 px threshold separating tap from drag |
| Tap-tap (pick a card, then pick a target) | PySol, AR, SSC | N | **S** | Accessibility alternative to dragging |
| Timer on/off | All apps | N | **S** | Pauses when the page is hidden (`visibilitychange`) |
| Move counter | All apps | N | **M** | |
| Change rules mid-game blocked or confirmed | BR, MW | N | **S** | "Applies from the next game" |
| Other game variants (Spider 1/2/4 suits, FreeCell, Pyramid, TriPeaks, Golf, Yukon, Canfield/Demon, Forty Thieves, Scorpion, Klondike Vegas, Accordion…) | MSC 5 games; SSC about 17; PySol 1000+; KP about 15; AR about 80 | N | **S** (architecture now, games later) | Engine/rules plugin per game; order: Spider, FreeCell, Pyramid, TriPeaks, Golf, Yukon |

## 2. Progression and motivation

| Feature | What the apps do | Internet | Rating | Offline approach |
|---|---|---|---|---|
| Daily challenge | MW (crowns, monthly trophies, "streak freezes", past days only with subscription), MSC (badges, coins, events), BR (daily game) | **Y** for MSC; MW P | **S** | Seed = hash(date + game), computed locally. The whole archive is free and needs no network. That beats both. |
| Daily calendar / archive | MW (limited), MSC (premium) | Y/P | **S** | Month view with crowns, all days playable |
| Streaks (days won in a row, wins in a row) | MW, MSC, BR | P | **S** | Local, with a gentle, non-punishing reset (no "lose your streak" pressure UI) |
| Achievements | MSC (Xbox achievements), MW | Y (MSC) | **S** | 20-40 local badges: first win, win without undo, win in under 2 minutes, Vegas profit, 100 wins, all 7 weekdays… |
| Statistics per game and mode | All apps; BR is very detailed | N | **M** | Played, won, win %, best time, fewest moves, best score, current/longest streak, average time, history of the last N games |
| Personal best / local leaderboard (top 10 per mode) | SSC, PySol, KP | N | **S** | Top 10 in IndexedDB/localStorage |
| XP / levels / coins | MSC (XP, coins), MW events | Y | **N** (optional, possibly skip) | If at all, just "levels" from wins, no currency |
| Events / seasons / tournaments | MSC events, MW social challenges | Y | skip | Not compatible with offline; pushes toward ads and spending |
| Win animation | All apps (each has its own; do not copy any of them) | N | **M** | Our own, original effect (e.g. cards fly onto a light "fan" or confetti from card symbols), can be switched off |
| Game replay / share result | MW social | Y | **N** | Share the deal link plus a text summary via the Web Share API |

## 3. Customization

| Feature | Apps | Internet | Rating | Notes |
|---|---|---|---|---|
| Themes (overall look) | MW and MSC have many, some paid or only by subscription; SSC 8 card sets | P (download/shop) | **M** | 4-6 built-in themes as CSS variables (e.g. felt green, dark/OLED, light paper, deep blue, high contrast) |
| Card backs | All; many paid in commercial apps | P | **S** | 6-10 backs as SVG/CSS patterns, all free |
| Card faces (simple / classic / large-index) | BR (very clear faces), MW, SSC | N | **M** | Draw everything with SVG/CSS. Our own original faces: no copied court-card art, a modern minimal look with large indexes |
| Background colour / image, own photo | MW, BR (own photo), SSC (6 colours) | N | **S** | Colour picker plus upload into IndexedDB |
| Left-handed mode (stock/foundations mirrored) | BR, MW, MSC | N | **M** | Mirror the layout with a CSS class |
| Large print / extra-large index | BR (classic and large), MW | N | **M** | Matters for older users, many of whom play these games |
| 4-colour deck (spades black, hearts red, diamonds blue, clubs green) | BR, PySol, some others | N | **S** | Simple palette swap; helps against misreads |
| Animation speed (off/fast/normal/slow) | BR, MW | N | **S** | Also respect `prefers-reduced-motion` |
| Sounds on/off, volume | All | N | **S** | Our own short sounds (WebAudio-generated or our own recordings), no foreign samples |
| Haptics / vibration | MW, BR | N | **S** | `navigator.vibrate(10)` on Android (no effect on iOS Safari; harmless) |
| Orientation lock (portrait/landscape) | BR, MW, MSC | N | **S** | `screen.orientation.lock()` only works in an installed PWA / fullscreen; otherwise a responsive layout |
| Time / score display on/off | BR | N | **S** | |
| Language (DE/EN) | All | N | **M** | German as default, English as a second language; tiny i18n object |

## 4. Accessibility

| Feature | Apps | Rating | Notes |
|---|---|---|---|
| Large cards / zoom-friendly layout | BR, MW | **M** | Card width relative to the viewport, min. 44 px touch targets |
| High-contrast theme | rare (KP, AR via system) | **S** | Our own theme, WCAG AA contrast |
| Colour-blind safety (4-colour plus suit symbols always visible) | BR partly | **S** | |
| Screen reader (ARIA labels, live region for moves) | almost nobody | **N** (sets us apart) | `aria-label="Herz 7, offen"`, live region announces "Pik König auf Stapel 3" |
| Keyboard play (tablet with keyboard, desktop) | PySol, KP, AR | **N** | Arrow keys / numbers for piles, Space = draw, U = undo |
| Reduced motion | rare | **S** | `prefers-reduced-motion` |
| Tap instead of drag (motor accessibility) | BR | **M** | See tap-to-move / tap-tap |
| No time pressure | BR | **S** | Timer can be hidden |

## 5. Settings

Settings model: global settings plus per-game options. Everything goes in **one** settings sheet (bottom sheet on mobile), with live preview of theme and cards.
Must-have toggles: draw 1/3, passes, scoring mode, winnable deals, auto-move mode, tap-to-move, left-handed, card size, 4 colours, theme, card back, sound, vibration, animations, timer display, language.
Extras: reset statistics (with confirmation), **export/import save data as JSON** (replaces the commercial apps' cloud sync without an account), "Check for update"/version display (the SW `VERSION`).

## 6. Quality of life

| Feature | Apps | Internet | Rating | Notes |
|---|---|---|---|---|
| Auto-save and resume (even after killing the app) | All (BR is very reliable) | N | **M** | After every move, write state + seed + undo stack to localStorage; restore on `pagehide`/`visibilitychange` |
| Instant start (< 1 s) | Commercial apps often 5-15 s with splash, ad SDK and consent dialog | — | **M** | SW precache, no frameworks, inline critical CSS; aim for under 1 s on a mid-range Samsung |
| Landscape layout | BR, MW, MSC | N | **M** | Its own grid: piles wider, stock/foundations at the side |
| Tablet / foldable layout (Galaxy Z Fold/Flip) | BR, MW | N | **S** | Container queries; max card width, centred |
| Safe areas / notch / Android gesture bar | all | N | **M** | `env(safe-area-inset-*)`, `viewport-fit=cover` |
| Fullscreen / standalone without browser UI | native | — | **M** | `display: standalone` or `fullscreen` in the manifest |
| Wake lock (screen stays on) | some | N | **N** | Screen Wake Lock API, optional |
| No-moves detection ("no more moves, new game?") | MW, MSC, BR (partly) | N | **M** | Check after every move: no tableau/foundation move, stock+waste with no useful card for the remaining passes |
| Game-over / win dialog with stats and buttons (New game, Same deal, Change mode) | all | N | **M** | Do not interrupt it with an interstitial. This is where the commercial apps put their ads. |
| Confirmation before abandoning a running game (new game) | BR, MW | N | **S** | Counts as a loss in the stats; make that clear |
| Pause when switching away from the app | all | N | **S** | |
| Card moving highlight / valid targets while dragging | BR, MW | N | **S** | Gently highlight valid targets |
| Double tap = move to foundation | PySol, KP, AR, SSC | N | **S** | |
| Update notice from the SW ("new version, reload") | — | — | **S** | `controllerchange` plus a banner; avoids "stuck on the old version" |
| Back button handling (Android) | native | — | **S** | Use `history` so Back closes dialogs instead of leaving the app |
| Offline proof | MSC: "persistent internet connection required" | — | **M** | Every asset precached; works in airplane mode on first launch after installing |

## 7. Common complaints about the commercial apps, and how we beat each one

1. **Ads**: interstitials between every game, video ads, ads that freeze or will not close (app has to be restarted), and inappropriate ad content. MSC reportedly shows ads about every 15 minutes, plus after each game.
   **What we do:** zero ads, zero trackers, zero third-party SDKs. Say so in the launcher ("Keine Werbung. Kein Konto. Läuft offline.").
2. **Forced online / features locked offline**: MSC requires a connection (daily challenges throw you out if the connection drops), and ads keep loading even offline.
   **What we do:** 100 % offline, daily challenges included, computed locally from the date.
3. **Subscriptions / paywalls**: MSC Premium, MW+ subscription for ad-free play, past challenges and themes.
   **What we do:** everything free, every theme, the whole archive.
4. **Accounts, sign-in, sync problems**: Microsoft account / Xbox login, progress lost after a reinstall.
   **What we do:** no account. Local save plus JSON export/import (optionally share a file to yourself).
5. **Slow start / bloat**: splash screens, consent banners, downloads of 100-300+ MB, frequent updates.
   **What we do:** total size under 500 KB, start under 1 s, no consent banner needed because there is no tracking.
6. **Battery / heat / data use** from ad SDKs and video ads.
   **What we do:** no background work, animations only on events, no network traffic after install.
7. **Updates break things** (stats reset, changed layout, bugs after updates, daily-challenge stats wrong).
   **What we do:** versioned save format with migration, and tests for rules and save state.
8. **Unwinnable deals / suspicions of "rigged" deals.**
   **What we do:** a transparent "winnable deals" mode with solver proof plus seed numbers for checking.
9. **Pushy monetization** (coins, energy, event pressure, notification spam).
   **What we do:** no currency, no push notifications, no streak guilt.
10. **Privacy** (data collection, 12+/17+ ratings because of ad content).
    **What we do:** privacy statement "We collect nothing", a minimal CSP, no external requests.

## 8. Suggested priority for the next version

1. **Core (must):** Draw 1/3, passes, scoring Standard/Vegas/off, seeded deals plus deal number, restart, unlimited undo, hint, auto-move, tap-to-move, auto-complete, no-moves detection, auto-save/resume, statistics, win dialog, left-handed, large cards, landscape, safe areas, DE/EN.
2. **Sets us apart (should):** winnable-deals mode (Worker solver or seed list), local daily challenge with calendar and all past days, themes/card backs/4 colours, sound/haptics/animation speed, achievements, top-10 lists, JSON export/import, SW update banner.
3. **Later (nice):** screen reader/keyboard, solver "still winnable?", Web Share for deals, wake lock, more games (Spider, FreeCell, Pyramid, TriPeaks, Golf, Yukon). For that, split the engine now into `core` (cards, deck, seeded RNG, undo, persistence, stats, settings, UI shell) and `games/<name>` (rules, layout, scoring, solver).
4. **Originality:** our own name, logo, card faces (SVG), colours, sounds and win animation. Do not copy any app's "card waterfall" or similar signature effects, and do not use their wordings, such as product names or "Winning Deals" and "Crowns" as feature names. Use our own terms instead, e.g. "Lösbare Spiele", "Tagesrätsel", "Sterne".

## Sources
- [MobilityWare Solitaire – App Store](https://apps.apple.com/us/app/-/id284791396)
- [Solitaire (MobilityWare) – App Store, daily challenges / streak freezes](https://apps.apple.com/us/app/id359917414)
- [Brainium ⋆Solitaire – App Store](https://apps.apple.com/us/app/solitaire/id479280326)
- [Microsoft Solitaire Collection – App Store ("persistent internet connection required")](https://apps.apple.com/app/1103438575)
- [Microsoft Solitaire Collection – Wikipedia](https://en.wikipedia.org/wiki/Microsoft_Solitaire_Collection)
- [ghacks: MSC on Android (ad frequency, premium)](https://www.ghacks.net/2016/11/25/microsoft-solitaire-collection-android/)
- [Simple Solitaire Collection – F-Droid](https://f-droid.org/en/packages/de.tobiasbielefeld.solitaire/)
- [Trustpilot review: obnoxious ads](https://uk.trustpilot.com/reviews/6870cc1c231875f3d6558d51)
- [MobilityWare reviews – Trustpilot](https://uk.trustpilot.com/review/mobilityware.com)
- [Kimola: MobilityWare review analysis (aggregator, treat with caution)](https://kimola.com/reports/unveil-user-insights-solitaire-by-mobilityware-feedback-report-app-store-us-149754)
- [Kimola: MSC review analysis (aggregator, treat with caution)](https://kimola.com/reports/unlock-insights-microsoft-solitaire-collection-feedback-report-app-store-us-149751)
- [FreeCell app reviews (invasive ads)](https://justuseapp.com/en/app/301987699/freecell-solitaire-card-game/reviews)