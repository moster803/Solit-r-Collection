/**
 * Launcher (#/), design.md §4 "Home":
 *   header      name (+ Test badge on /next/), quick links Statistik · Einstellungen · Über
 *   hero        "Weiterspielen": mini picture of the saved board (one SVG, render/mini-board.ts),
 *               game, variant, time, moves, foundation progress; one tap continues
 *   ask         once: "Töne einschalten?" (design.md §3, sound is off by default); or once, for
 *               existing players, "Neu: Erfolge" (what earlier games already reached); never both
 *               at a time (the sound question comes first, the card waits for the next start page)
 *   Aufgabe     "Tagesaufgabe": today's challenge in one slim card (app/daily/card.ts): state, a tap
 *               starts or continues it, a button opens the calendar
 *   Spiele      one tile per registry entry: real card art, description, win rate of the
 *               finished games, games played, best time, streak (result games: best result,
 *               best round). Two sections by `GameEntry.group` once there are quick games:
 *               "Klassiker" and "Schnelle Spiele". One clear action per state:
 *               nothing running → "Spielen"; running (shown in the hero) → only "Neues Spiel",
 *               a tap on the tile continues; running but not in the hero → "Weiterspielen" + "Neues Spiel"
 *   Erfolge     one slim row "Erfolge · 2 von 25" (the achievements view, lazy chunk)
 *   footer      offline note, beta note, version
 *
 * Built synchronously from data that is already in memory or one localStorage read per game
 * (no game module is loaded), so it is on screen in the same frame. Every box has a fixed
 * size or aspect ratio: nothing moves once it is painted.
 */

import { GAMES, type GameEntry } from '../../games/registry';
import { rankLabels } from '../../engine/card';
import { createCardElement, slotGlyph } from '../../render/board-view';
import { cropMiniBoard, miniBoard, miniBoardSvg } from '../../render/mini-board';
import { peekSavedGame } from '../../persist/savegame';
import { ICONS, h, svg } from '../dom';
import { t } from '../i18n';
import { APP_VERSION, BUILD_ID, IS_BETA, SHOW_ACHIEVEMENTS, gameRefs } from '../context';
import { achievementCount } from '../../achievements';
import { boardFits, heroProgress, isResumable, launcherSections, pickContinue, tileExtras, tileLead, tileStats, type ContinueInfo } from './launcher-model';
import { toast } from './toast';
import { dailyCard } from '../daily/card';
import { today } from '../daily/today';
import { runningDaily } from '../../daily/store';
import type { App } from '../app';

/** Virtual size of the mini board (SVG units ≈ CSS px on a phone); the box keeps this aspect ratio. */
export const PREVIEW_W = 320;
export const PREVIEW_H = 212;

function iconButton(action: string, label: string, icon: string, onclick: () => void): HTMLElement {
  return h('button', { type: 'button', class: 'qbtn', 'data-action': action, 'aria-label': label, title: label, onclick }, svg(icon));
}

function header(app: App, focusGame: string): HTMLElement {
  const L = t.launcher;
  const cut = L.title.lastIndexOf(' ') + 1;
  return h(
    'header',
    { class: 'lhead' },
    // the last word and the TEST badge stay together when the name wraps
    h(
      'h1',
      {},
      L.title.slice(0, cut),
      h('span', { class: 'nowrap' }, L.title.slice(cut), IS_BETA ? h('span', { class: 'badge', title: t.appNameBeta }, L.testBadge) : null),
    ),
    h(
      'nav',
      { class: 'quick', 'aria-label': L.quickLinks },
      iconButton('stats', L.stats, ICONS.stats, () => void app.openStats(focusGame)),
      iconButton('settings', L.settings, ICONS.settings, () => void app.openSettings(focusGame)),
      iconButton('about', L.about, ICONS.info, () => void app.openAbout()),
    ),
    h('p', { class: 'sub' }, L.subtitle),
  );
}

/**
 * The last built "Weiterspielen" picture and progress line: the launcher renders again on
 * every visit, and a 104-card board costs real time on a slow phone. Keyed by the save
 * (game, time stamp, moves) and everything the picture depends on.
 */
let heroCache: { key: string; pv: HTMLElement; progress: HTMLElement | null } | null = null;

function heroPicture(app: App, info: ContinueInfo): { pv: HTMLElement; progress: HTMLElement | null } {
  const { entry, save } = info;
  const g = app.ctx.settings.global;
  const key = [entry.id, save.savedAt, save.moves, save.seed, JSON.stringify(save.opts ?? null), g.cardLabels, g.leftHanded].join('|');
  if (heroCache?.key === key) return { pv: heroCache.pv.cloneNode(true) as HTMLElement, progress: (heroCache.progress?.cloneNode(true) as HTMLElement | undefined) ?? null };
  const pv = h('span', { class: 'hero-pv' });
  let progress: HTMLElement | null = null;
  if (save.board && boardFits(save.board, entry.shelf.nCards)) {
    try {
      const spec = entry.shelf.layout(save.opts, 'portrait');
      const full = miniBoard(spec, save.board, PREVIEW_W, PREVIEW_H, g.leftHanded, entry.shelf.faces?.(save.opts));
      const m = entry.shelf.previewCrop ? cropMiniBoard(full) : full;
      // a cropped picture keeps its own aspect ratio (known before the first paint: no shift)
      if (m.height !== PREVIEW_H) pv.style.aspectRatio = `${PREVIEW_W} / ${m.height}`;
      pv.innerHTML = miniBoardSvg(m, rankLabels(g.cardLabels), 'pv');
      const pr = heroProgress(entry.shelf, m);
      if (pr) {
        progress = h('span', { class: 'hero-prog' }, h('span', { class: 'meter', style: `--p:${pr.pct}%` }), h('span', { class: 'prog-text' }, pr.text));
      }
    } catch {
      /* no picture: the empty table stays */
    }
  }
  heroCache = { key, pv: pv.cloneNode(true) as HTMLElement, progress: (progress?.cloneNode(true) as HTMLElement | undefined) ?? null };
  return { pv, progress };
}

function hero(app: App, info: ContinueInfo): HTMLElement {
  const L = t.launcher;
  const { entry, save, variant, day, level } = info;
  const { pv, progress } = heroPicture(app, info);
  const date = day && t.daily.fmtDay(day, today());
  const body = h(
    'span',
    { class: 'hero-body' },
    h('span', { class: 'eyebrow' }, date ? `${t.daily.title} · ${date}` : L.running),
    h('span', { class: 'hero-title' }, h('span', { class: 'hero-name' }, entry.title), variant ? h('span', { class: 'chip', 'data-variant': '' }, variant) : null),
    h(
      'span',
      { class: 'hero-meta resume-info' },
      h('span', { 'data-stat': 'time' }, L.time, ' ', h('b', {}, t.fmtTime(save.timeMs))),
      h('span', { 'data-stat': 'moves' }, L.moves, ' ', h('b', {}, t.fmtInt(save.moves))),
    ),
    progress,
    h('span', { class: 'cta' }, svg(ICONS.play), h('span', {}, L.resume)),
  );
  return h(
    'button',
    {
      type: 'button',
      class: 'hero',
      'data-action': 'resume',
      'data-game': entry.id,
      'data-day': day,
      'aria-label': L.resumeLabel(day ? `${t.daily.of(day, today())}, ${entry.title}` : entry.title, variant, save.timeMs, save.moves),
      onclick: () => (day ? app.playDaily(day, level) : app.playGame(entry.id)),
    },
    h('span', { class: 'hero-in' }, pv, body),
  );
}

/**
 * Built tile art per (game, rank labels): the art never changes otherwise (colours are CSS
 * variables), so later launcher renders clone it instead of building every card again.
 */
const artCache = new Map<string, HTMLElement>();

function art(entry: GameEntry, labels: readonly string[]): HTMLElement {
  const key = `${entry.id}|${labels.join(',')}`;
  let built = artCache.get(key);
  if (!built) {
    built = buildArt(entry, labels);
    artCache.set(key, built);
  }
  return built.cloneNode(true) as HTMLElement;
}

function buildArt(entry: GameEntry, labels: readonly string[]): HTMLElement {
  const box = h('div', { class: 'tile-art', 'aria-hidden': 'true' });
  const fan = h('div', { class: 'fan' });
  let w = 0;
  let hgt = 0;
  // empty slots (e.g. a free cell) under the cards: fixed card-sized outlines, part of the fan's box
  for (const sl of entry.shelf.artSlots ?? []) {
    const el = h('span', { class: `art-slot art-${sl.kind}` });
    el.innerHTML = slotGlyph(sl.kind === 'cell' ? 'cell' : 'suit', sl.suit);
    el.style.transform = `translate(calc(var(--cw) * ${sl.x}), calc(var(--cw) * ${sl.y}))`;
    fan.append(el);
    w = Math.max(w, sl.x + 1);
    hgt = Math.max(hgt, sl.y + 1.4);
  }
  for (const a of entry.shelf.art) {
    const { el } = createCardElement(a.card, labels);
    el.removeAttribute('title');
    el.removeAttribute('data-card');
    if (a.up) el.classList.remove('down');
    // a face-down card never shows its front: no markup to clone
    else el.querySelector('.front')?.replaceChildren();
    // A card fanned under another one in the same column shows only its index band: its
    // centre picture (court art = many <use> clones) is never visible, so skip it entirely
    // (also for cards the shelf marks `bare`: covered diagonally, e.g. a pyramid's upper rows).
    const covered = !!a.bare || entry.shelf.art.some((b) => b !== a && Math.abs(b.x - a.x) < 0.01 && b.y > a.y && !b.rot && !a.rot);
    if (covered) el.querySelector('.ctr')?.remove();
    // Tile art cards are small (never `.lg`), so only the `c1` picture is ever shown: drop the
    // hidden big-card group, whose <use> clones cost layout time on every launcher render.
    else el.querySelector('.ctr .cn')?.remove();
    el.style.transform = `translate(calc(var(--cw) * ${a.x}), calc(var(--cw) * ${a.y})) rotate(${a.rot ?? 0}deg)`;
    fan.append(el);
    w = Math.max(w, a.x + 1);
    hgt = Math.max(hgt, a.y + 1.4);
  }
  // the fan's box in card widths: CSS centres it
  fan.style.setProperty('--fw', String(w));
  fan.style.setProperty('--fh', String(hgt));
  box.append(fan);
  return box;
}

/** Win-rate ring (0–100) drawn with a dash of a circle whose circumference is 100. */
function ring(v: number): SVGElement {
  const tpl = document.createElement('template');
  tpl.innerHTML =
    `<svg class="ring" viewBox="0 0 36 36" aria-hidden="true" focusable="false">` +
    `<circle class="track" cx="18" cy="18" r="15.9155"/>` +
    (v > 0 ? `<circle class="val" cx="18" cy="18" r="15.9155" stroke-dasharray="${v} ${100 - v}" stroke-dashoffset="25"/>` : '') +
    `</svg>`;
  return tpl.content.firstElementChild as SVGElement;
}

function tileStatsEl(entry: GameEntry, st: ReturnType<typeof tileStats>, running: boolean): HTMLElement {
  const L = t.launcher;
  if (st.ratePct === null) {
    return h('div', { class: 'tile-stats empty', 'data-played': '0' }, h('span', { class: 'none' }, running ? L.firstRunning : L.notPlayed));
  }
  const lead = tileLead(st, entry.shelf.result);
  if (lead) {
    // no game won yet, but a result: the result first, games and the rate second (an empty
    // "0 %" ring would only say nothing; it is left out). A narrow tile breaks only at the dot.
    const nb = (x: string): string => x.replace(/ /g, '\u00a0');
    return h(
      'div',
      { class: 'tile-stats lead', 'data-played': String(st.played), 'data-rate': String(st.ratePct), 'aria-label': L.statsLabelLead(entry.title, lead.join(''), st.ratePct, st.played), role: 'img' },
      // the number keeps its unit ("1.150 Punkte": "Punkte" never stands alone); a break before
      // the dot moves "· 0 % gewonnen" down whole
      h('span', { class: 'lead-line' }, lead[0], h('b', {}, lead[1]), lead[2].replace(/^ /, '\u00a0')),
      h('span', { class: 'played' }, `${nb(L.played(st.played))} ·\u00a0${nb(L.rateText(st.ratePct))}`),
    );
  }
  const extra = tileExtras(st, entry.shelf.result);
  return h(
    'div',
    { class: 'tile-stats', 'data-played': String(st.played), 'data-rate': String(st.ratePct), 'aria-label': L.statsLabel(entry.title, st.ratePct, st.played, extra), role: 'img' },
    ring(st.ratePct),
    h('span', { class: 'rate' }, h('b', {}, `${st.ratePct} %`), ' ', L.winRate),
    h('span', { class: 'played' }, [L.played(st.played), ...extra].join(' · ')),
  );
}

/**
 * One game tile. `inHero`: this game's running deal is the "Weiterspielen" card above, so the
 * tile offers only "Neues Spiel" (a second yellow button for the same thing would compete).
 * `daily`: a "Tagesaufgabe" of this game runs too (its statistics count it as played already).
 */
function tile(app: App, entry: GameEntry, labels: readonly string[], inHero: boolean, daily: boolean): HTMLElement {
  const L = t.launcher;
  const running = isResumable(peekSavedGame(app.ctx.kv, entry.id));
  const st = tileStats(app.ctx.stats, entry.id, Number(running) + Number(daily), entry.shelf.result);
  const newBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn new' + (inHero ? ' wide' : ''),
      'data-action': 'new',
      'aria-label': L.newLabel(entry.title),
      onclick: () => app.confirmNewFromLauncher(entry.id),
    },
    svg(ICONS.plus),
    h('span', {}, L.newGame),
  );
  // stretched over the whole tile (CSS): tapping the art plays too
  const playBtn = (label: string): HTMLElement =>
    h('button', { type: 'button', class: 'btn pri play', 'data-action': 'play', onclick: () => app.playGame(entry.id) }, svg(ICONS.play), h('span', {}, label));
  const actions = !running ? [playBtn(L.play)] : inHero ? [newBtn] : [playBtn(L.resume), newBtn];
  const body = h('div', { class: 'tile-body' }, h('h3', {}, entry.title), h('p', { class: 'desc' }, entry.shelf.description), tileStatsEl(entry, st, running || daily), h('div', { class: 'tile-actions' }, ...actions));
  // the hero's game: a tap on the tile continues it, like the card above (pointer only: for
  // screen readers and keyboards the "Weiterspielen" card is that action, not a second copy)
  const hit = inHero ? h('span', { class: 'tile-hit', 'aria-hidden': 'true', onclick: () => app.playGame(entry.id) }) : null;
  return h('article', { class: 'tile' + (running ? ' running' : ''), 'data-game': entry.id }, hit, h('div', { class: 'tile-in' }, art(entry, labels), body));
}

/** Once: "Töne einschalten?" with [Töne an] [Nein danke]; the tap on "an" also unlocks audio. */
function soundAsk(app: App): HTMLElement | null {
  const L = t.launcher;
  const g = app.ctx.settings.global;
  if (g.sound || g.soundAsked || !app.fx.sound.supported) return null;
  const answer = (on: boolean): void => {
    g.soundAsked = true;
    if (on) g.sound = true;
    app.ctx.saveSettings();
    app.fx.apply(g);
    if (on) {
      app.fx.previewSound();
      toast(L.askDone, 4000);
    }
    const hadFocus = card.contains(document.activeElement);
    card.remove();
    if (hadFocus) document.querySelector<HTMLElement>('.launcher .hero, .launcher .tile button')?.focus({ preventScroll: true });
  };
  const card = h(
    'section',
    { class: 'ask', 'data-ask': 'sound', 'aria-labelledby': 'ask-h' },
    h('span', { class: 'ask-icon', 'aria-hidden': 'true' }, svg(ICONS.sound)),
    h(
      'div',
      { class: 'ask-body' },
      h('h2', { id: 'ask-h' }, L.askTitle),
      h('p', {}, L.askText),
      h(
        'div',
        { class: 'ask-actions' },
        h('button', { type: 'button', class: 'btn pri', 'data-action': 'sound-on', onclick: () => answer(true) }, L.askYes),
        h('button', { type: 'button', class: 'btn', 'data-action': 'sound-no', onclick: () => answer(false) }, L.askNo),
      ),
    ),
  );
  return card;
}

/** "Erfolge · 2 von 25": one slim row under the games (fixed height; reads the store in memory). */
function achievementsRow(app: App): HTMLElement {
  const A = t.achievements;
  const { have, total } = achievementCount(app.ctx.achievements, gameRefs());
  return h(
    'button',
    { type: 'button', class: 'ach-row', 'data-action': 'achievements', 'aria-label': A.launcherAria(have, total), onclick: () => void app.openAchievements() },
    svg(ICONS.medal),
    h('span', { class: 'ach-row-label' }, A.launcherLabel),
    h('span', { class: 'ach-row-count', 'data-count': `${have}/${total}` }, A.launcherCount(have, total)),
    svg(ICONS.chevron, 'icon chev'),
  );
}

/**
 * Once, for existing players: "Neu: Erfolge – Mit deinen bisherigen Spielen hast du schon 2 von 25
 * Erfolgen erreicht." [Ansehen] [Schließen]. On at most two app starts until answered
 * (AppContext.takeAchievementsSummary); within one it stays until answered or a game is opened.
 */
function achievementsAsk(app: App): HTMLElement | null {
  const A = t.achievements;
  const ctx = app.ctx;
  const { have, total } = achievementCount(ctx.achievements, gameRefs());
  const answer = (show: boolean): void => {
    ctx.answerAchievementsSummary();
    const hadFocus = card.contains(document.activeElement);
    card.remove();
    if (show) void app.openAchievements();
    else if (hadFocus) document.querySelector<HTMLElement>('.launcher .hero, .launcher .tile button')?.focus({ preventScroll: true });
  };
  const card = h(
    'section',
    { class: 'ask', 'data-ask': 'achievements', 'aria-labelledby': 'ask-ach-h' },
    h('span', { class: 'ask-icon', 'aria-hidden': 'true' }, svg(ICONS.medal)),
    h(
      'div',
      { class: 'ask-body' },
      h('h2', { id: 'ask-ach-h' }, A.summaryTitle),
      h('p', {}, A.summaryText(have, total)),
      h(
        'div',
        { class: 'ask-actions' },
        h('button', { type: 'button', class: 'btn pri', 'data-action': 'achievements-show', onclick: () => answer(true) }, A.summaryShow),
        h('button', { type: 'button', class: 'btn', 'data-action': 'achievements-close', onclick: () => answer(false) }, A.summaryClose),
      ),
    ),
  );
  return card;
}

export function renderLauncher(app: App): HTMLElement {
  const L = t.launcher;
  const labels = rankLabels(app.ctx.settings.global.cardLabels);
  const daily = runningDaily(app.ctx.kv);
  const cont = pickContinue(GAMES, (id) => peekSavedGame(app.ctx.kv, id), daily);
  const focusGame = cont?.entry.id ?? GAMES[0]?.id ?? 'klondike';
  const sections = launcherSections(GAMES);
  // one group only (no quick games installed): the plain "Spiele" section as before
  const grouped = sections.length > 1;
  const games = sections.map((sec, i) => {
    const tiles = h('div', { class: 'tiles' });
    for (const g of sec.entries) tiles.append(tile(app, g, labels, cont?.entry.id === g.id && !cont.day, daily?.game === g.id));
    // the first section keeps the id `games-h` (links, tests)
    const hid = i === 0 ? 'games-h' : `games-h-${sec.group}`;
    const title = !grouped ? L.games : sec.group === 'quick' ? L.groupQuick : L.groupClassic;
    const note = grouped && sec.group === 'quick' ? h('p', { class: 'group-note' }, L.groupQuickNote) : null;
    return h('section', { class: 'games', 'aria-labelledby': hid, ...(grouped ? { 'data-group': sec.group } : {}) }, h('h2', { id: hid, class: 'eyebrow' }, title), note, tiles);
  });
  // one question at a time: the sound question first, the achievements card waits for a later visit
  const sound = soundAsk(app);
  const ask = sound ?? (SHOW_ACHIEVEMENTS && app.ctx.takeAchievementsSummary() ? achievementsAsk(app) : null);
  const inner = h(
    'div',
    { class: 'inner' + (cont ? ' has-hero' : '') },
    header(app, focusGame),
    cont ? hero(app, cont) : null,
    ask,
    dailyCard(app, daily),
    ...games,
    achievementsRow(app),
    h(
      'footer',
      {},
      IS_BETA ? h('p', { class: 'beta-note' }, L.betaNote) : null,
      h('p', {}, L.footer),
      h('p', { class: 'ver' }, L.version(`${APP_VERSION} (${BUILD_ID})`)),
    ),
  );
  return h('section', { class: 'screen launcher', 'data-screen': 'launcher' }, inner);
}
