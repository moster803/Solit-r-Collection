/**
 * App shell: routes between the launcher and game screens, owns dialogs and services.
 *
 * History model (Android Back button / Back swipe):
 *   launcher entry  →  game entry (pushed)  →  one entry per open dialog
 * Back closes the top dialog first, then leaves the game for the launcher, then leaves
 * the app. A game opened directly (start URL / bookmark) gets a launcher entry inserted
 * below it at boot.
 */

import { GAMES, loadGame } from '../games/registry';
import { loadDaily, loadForPlay, type DailyPlay } from './game/load';
import type { DealLevel } from '../games/level';
import type { AnyGameModule } from '../games/types';
import { AppContext, IS_BETA } from './context';
import { h } from './dom';
import { t } from './i18n';
import { GameScreen, type StartOptions } from './game/game-screen';
import { parseRoute, routeHash, sameRoute, type Route } from './router';
import { Dialogs, type DialogHandle } from './shell/dialogs';
import { renderLauncher } from './shell/launcher';
import { launcherSections } from './shell/launcher-model';
import { noticeToast, toast } from './shell/toast';
import { levelQuestion } from './shell/level-control';
import { buildSettingsBody } from './shell/settings-view';
import { buildStatsBody } from './shell/stats-view';
import { applyAppearance } from './theme';
import { motionLevel, setAnimationSetting } from './motion';
import { installFeedback, type FeedbackPlayer } from './feedback-player';
import { EASE, MOTION } from '../render/motion';
import { dailySaveKey, runningDailies, runningDaily, type DailySave } from '../daily/store';
import { dayInfo } from '../daily/model';
import { onNewDay, today } from './daily/today';
import { refreshDailyCard } from './daily/card';

interface RouteState {
  route?: true;
  fromLauncher?: boolean;
  dlg?: number;
}

export class App {
  readonly ctx = new AppContext();
  readonly dialogs = new Dialogs();
  /** Sound and vibration (Settings → Ton und Vibration). */
  readonly fx: FeedbackPlayer = installFeedback(this.ctx.settings.global);
  game: GameScreen | null = null;
  private screen: HTMLElement | null = null;
  private current: Route | null = null;
  private showToken = 0;
  private pendingStart: StartOptions = {};
  /** Resolves once the first screen is on the page (tests, boot). */
  ready: Promise<void>;
  private markReady!: () => void;

  constructor(private readonly root: HTMLElement) {
    this.ready = new Promise((r) => (this.markReady = r));
    // Before the first screen is built: theme, scheme and card options from the settings.
    applyAppearance(this.ctx.settings.global);
    setAnimationSetting(this.ctx.settings.global.animation);
  }

  start(): void {
    addEventListener('popstate', () => this.onPop());
    addEventListener('hashchange', () => this.onPop());
    // back/forward cache: refresh "Weiterspielen" when the page is shown again
    addEventListener('pageshow', (e) => {
      if ((e as PageTransitionEvent).persisted && this.current?.name === 'launcher') void this.show({ name: 'launcher' });
    });
    // midnight, or a changed clock, while the start page is open: its card shows the new day
    onNewDay(() => refreshDailyCard(this));
    const initial = parseRoute(location.hash);
    if (initial.name !== 'launcher') {
      history.replaceState({ route: true }, '', routeHash({ name: 'launcher' }));
      history.pushState({ route: true, fromLauncher: true } satisfies RouteState, '', routeHash(initial));
      if (initial.name === 'play') this.pendingStart = { deal: initial.deal };
    } else {
      history.replaceState({ route: true }, '', routeHash(initial));
    }
    void this.show(initial);
    if (this.ctx.migration.newer) noticeToast(t.toast.newerData, 8000);
  }

  private onPop(): void {
    if (this.dialogs.handlePop()) return;
    const r = parseRoute(location.hash);
    if (sameRoute(this.current, r)) return;
    if (r.name === 'play') this.pendingStart = { deal: r.deal };
    void this.show(r);
  }

  private async show(r: Route): Promise<void> {
    const token = ++this.showToken;
    this.current = r;
    if (r.name !== 'launcher') {
      const opts = this.pendingStart;
      this.pendingStart = {};
      let game: AnyGameModule;
      let daily: DailyPlay | null = null;
      try {
        if (r.name === 'daily') {
          this.flushSave(); // a first move is saved with a delay
          const running = this.runningBut(opts.leave);
          const here = running.find((x) => x.day === r.day && x.level === r.level) ?? null;
          // an address from the history or a bookmark: a day without a challenge (yet) …
          const found = dayInfo(r.day, today(), here, this.ctx.daily).state === 'future' ? null : await loadDaily(r.day, r.level);
          // … or not the one that is running: never replaced without asking
          const ask = found && running.length > 0 && !here;
          if (!found || ask) {
            if (token !== this.showToken) return;
            await this.showLauncherInstead();
            if (ask) this.playDaily(r.day, r.level);
            else toast(t.daily.none, 4000);
            return;
          }
          ({ game, daily } = found);
        } else game = await loadForPlay(r.game);
      } catch {
        if (r.name === 'daily') toast(t.toast.viewFailed, 4000);
        return this.showLauncherInstead();
      }
      if (token !== this.showToken) return;
      this.teardown();
      // the start page's one-time summary card ends with it
      this.ctx.endAchievementsSummary();
      const screen = new GameScreen(this, game, daily);
      this.game = screen;
      this.mount(screen.root);
      screen.start(opts);
      // one tap on the start page begins the next day in the same level
      if (r.name === 'daily') this.ctx.setDailyLevel(r.level);
      if (r.name === 'play' && r.deal !== null) {
        // don't re-deal on reload
        history.replaceState(history.state, '', routeHash({ name: 'play', game: r.game, deal: null }));
        this.current = { name: 'play', game: r.game, deal: null };
      }
    } else {
      this.teardown();
      this.mount(renderLauncher(this));
    }
    const appTitle = IS_BETA ? t.appNameBeta : t.appName;
    document.title = r.name === 'play' ? `${this.game?.game.meta.title ?? ''} · ${appTitle}` : r.name === 'daily' ? `${t.daily.title} · ${appTitle}` : appTitle;
    this.markReady();
  }

  /** The address cannot be shown: the start page takes its place. */
  private showLauncherInstead(): Promise<void> {
    history.replaceState({ route: true }, '', routeHash({ name: 'launcher' }));
    return this.show({ name: 'launcher' });
  }

  /**
   * Shows a screen. Screen changes fade in over the shared table with a 12 px slide
   * (200 ms, --ease-io); reduced motion: fade only; off: at once.
   */
  private mount(el: HTMLElement): void {
    const first = !this.screen && !this.root.firstElementChild;
    this.screen = el;
    this.root.replaceChildren(el);
    const level = motionLevel();
    if (first || level === 'off' || typeof el.animate !== 'function') return;
    const frames: Keyframe[] =
      level === 'normal'
        ? [{ opacity: 0, transform: `translateY(${MOTION.screenSlide}px)` }, { opacity: 1, transform: 'translateY(0px)' }]
        : [{ opacity: 0 }, { opacity: 1 }];
    el.animate(frames, { duration: level === 'normal' ? MOTION.screenMs : MOTION.reducedSheet, easing: EASE.io });
  }

  /** Rebuilds the launcher in place (no transition), e.g. after a settings change. */
  refreshLauncher(): void {
    const el = renderLauncher(this);
    const top = this.screen?.scrollTop ?? 0;
    this.screen?.replaceWith(el);
    this.screen = el;
    el.scrollTop = top;
  }

  private teardown(): void {
    this.game?.destroy();
    this.game = null;
    this.screen?.remove();
    this.screen = null;
  }

  /* ------------------------------------------------------------ navigation */

  playGame(id: string, o: StartOptions = {}): void {
    this.go({ name: 'play', game: id, deal: null }, o);
  }

  /** Opens a game screen. From another game it takes that one's place, so Back always leads to the start page. */
  private go(r: Route, o: StartOptions): void {
    this.pendingStart = o;
    if (this.current?.name === 'launcher') history.pushState({ route: true, fromLauncher: true } satisfies RouteState, '', routeHash(r));
    else history.replaceState(history.state, '', routeHash(r));
    void this.show(r);
  }

  /** The running challenges except those the player agreed to end (`leave`: their save slots). */
  private runningBut(leave: readonly string[] = []): DailySave[] {
    return runningDailies(this.ctx.kv).filter((x) => !leave.includes(dailySaveKey(x.level)));
  }

  /**
   * "Tagesaufgabe": starts or continues the challenge of `day` in `level` (else the one played last),
   * from the start page, the calendar or a sheet (all of them close). There is one running challenge at
   * a time: another day or level is only begun after asking. `leave`: what was agreed to end so far.
   */
  playDaily(day: string, level: DealLevel = this.ctx.settings.global.dailyLevel, leave: readonly string[] = []): void {
    const start = async (): Promise<void> => {
      await this.dialogs.closeAll();
      // it is on the table already
      const c = this.current;
      if (c?.name === 'daily' && c.day === day && c.level === level && this.game && !this.game.session.state.won) return;
      this.go({ name: 'daily', day, level }, { leave });
    };
    this.flushSave();
    const running = this.runningBut(leave);
    const other = running[0];
    if (!other || running.some((x) => x.day === day && x.level === level)) {
      void start();
      return;
    }
    const D = t.daily;
    // what tells the two apart: the day, the level or both
    const name = (x: { day: string; level: DealLevel }): string => {
      const [date, lv] = [D.fmtDay(x.day, today()), t.level.names[x.level]];
      return other.level === level ? date : other.day === day ? lv : D.withLevel(date, lv);
    };
    const date = D.fmtDay(other.day, today());
    const full = other.level === level ? date : D.withLevel(date, t.level.names[other.level]);
    this.dialogs.open({
      name: 'confirm-daily',
      title: D.otherTitle,
      body: [h('p', {}, D.otherText(full, this.ctx.daily.solvedLevels(other.day).length > 0))],
      role: 'alertdialog',
      kind: 'center',
      actions: [
        [{ label: D.otherKeep(name(other)), id: 'daily-keep', onClick: () => this.playDaily(other.day, other.level) }],
        [{ label: D.otherStart(name({ day, level })), primary: true, id: 'confirm-yes', onClick: () => this.playDaily(day, level, [...leave, dailySaveKey(other.level)]) }],
      ],
    });
  }

  async goLauncher(): Promise<void> {
    await this.dialogs.closeAll();
    this.game?.flushSave();
    if ((history.state as RouteState | null)?.fromLauncher) {
      history.back(); // popstate shows the launcher
    } else {
      history.replaceState({ route: true }, '', routeHash({ name: 'launcher' }));
      void this.show({ name: 'launcher' });
    }
  }

  confirmNewFromLauncher(id: string): void {
    const level = levelQuestion(this.ctx, id);
    this.dialogs.open({
      name: 'confirm-new',
      title: t.confirm.newTitle,
      body: [h('p', {}, t.confirm.newText), level.el],
      role: 'alertdialog',
      kind: 'center',
      actions: [[{ label: t.confirm.keepPlaying, onClick: () => this.playGame(id) }, { label: t.confirm.newYes, primary: true, id: 'confirm-yes', onClick: () => (level.store(), this.playGame(id, { fresh: true })) }]],
    });
  }

  /* ------------------------------------------------------------ sheets */

  async openSettings(gameId: string | null, replace?: DialogHandle): Promise<void> {
    const game = gameId ? await loadGame(gameId).catch(() => null) : null;
    const running = this.game && game && this.game.game.id === game.id ? this.game : null;
    // from the start page every game's rules are reachable (in a game: only its own)
    const moreGames = this.current?.name === 'launcher' ? await this.otherGames(gameId) : [];
    let changed = false;
    const body = buildSettingsBody({
      ctx: this.ctx,
      game,
      moreGames,
      gameInProgress: !!running?.inProgress,
      daily: !!running?.daily,
      onChange: () => {
        changed = true;
        applyAppearance(this.ctx.settings.global);
        setAnimationSetting(this.ctx.settings.global.animation);
        this.fx.apply(this.ctx.settings.global);
        if (running) running.refresh();
      },
      openAbout: () => void this.openAbout(),
      fx: this.fx,
    });
    const opts = {
      name: 'settings',
      title: t.settings.title,
      body,
      actions: [[{ label: t.settings.close, primary: true, id: 'settings-close' }]],
      onClose: () => {
        if (changed && running && this.game === running) running.settingsChanged();
        // the launcher's card art and preview use the card labels / left-hand setting
        if (changed && this.current?.name === 'launcher' && this.screen?.dataset.screen === 'launcher') this.refreshLauncher();
      },
    };
    if (replace && !replace.closed) this.dialogs.replace(replace, opts);
    else this.dialogs.open(opts);
  }

  /** "Über & Lizenzen" (lazy chunk with the license texts). */
  async openAbout(replace?: DialogHandle): Promise<void> {
    const { buildAboutBody } = await import('./shell/about-view');
    const opts = {
      name: 'about',
      title: t.about.title,
      body: buildAboutBody(),
      className: 'about',
      actions: [[{ label: t.about.close, primary: true, id: 'about-close' }]],
    };
    if (replace && !replace.closed) this.dialogs.replace(replace, opts);
    else this.dialogs.open(opts);
  }

  /** The registered games other than `id`, loaded (lazy chunks, precached). */
  private async otherGames(id: string | null): Promise<AnyGameModule[]> {
    const mods = await Promise.all(GAMES.filter((g) => g.id !== id).map((g) => g.load().catch(() => null)));
    return mods.filter((m): m is AnyGameModule => !!m);
  }

  async openStats(gameId: string, replace?: DialogHandle): Promise<void> {
    const game = await loadGame(gameId).catch(() => null);
    if (!game) return;
    const variant = this.game && this.game.game.id === gameId ? this.game.session.variantKey() : game.variantKey(game.normalizeOptions(this.ctx.gameOptions(gameId)));
    let handle: DialogHandle | undefined;
    // with more than one game: a switch between the games' statistics on top, one block of rows per
    // launcher section (Klassiker, then Schnelle Spiele)
    const games =
      GAMES.length > 1
        ? [
            h(
              'div',
              { class: 'seg', role: 'group', 'aria-label': t.stats.game, 'data-setting': 'stats-game' },
              ...launcherSections(GAMES).flatMap((sec, i) => [
                ...(i > 0 ? [h('span', { class: 'seg-break', 'aria-hidden': 'true' })] : []),
                ...sec.entries.map((g) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      'data-value': g.id,
                      'aria-pressed': String(g.id === gameId),
                      onclick: () => {
                        if (g.id !== gameId) void this.openStats(g.id, handle);
                      },
                    },
                    g.title,
                  ),
                ),
              ]),
            ),
          ]
        : [];
    const opts = {
      name: 'stats',
      title: `${t.stats.title} · ${game.meta.title}`,
      body: [...games, ...buildStatsBody(this.ctx.stats, game, variant)],
      actions: [
        [
          // the achievements view takes the sheet's place (Back returns to the game / start page)
          { label: t.stats.achievements, id: 'stats-achievements', keepOpen: true, onClick: () => void this.openAchievements(handle) },
          { label: t.stats.close, primary: true, id: 'stats-close' },
        ],
      ],
    };
    handle = replace && !replace.closed ? this.dialogs.replace(replace, opts) : this.dialogs.open(opts);
  }

  /**
   * "Erfolge" (lazy chunk, precached): replaces `replace` (the Statistik sheet) or opens on top of
   * what is open (the win sheet's "Erfolge": closing returns to it). `fresh`: the ids unlocked just
   * now (marked "Neu", the first scrolled into view). If the chunk cannot load (an old page after a
   * deploy, offline before it was cached) a short message says so instead of nothing happening.
   */
  async openAchievements(replace?: DialogHandle, fresh: readonly string[] = []): Promise<DialogHandle | null> {
    let view: typeof import('./achievements/view');
    try {
      view = await import('./achievements/view');
    } catch {
      toast(t.toast.viewFailed, 4000);
      return null;
    }
    const opts = {
      name: 'achievements',
      title: t.achievements.title,
      className: 'ach-panel',
      body: view.buildAchievementsBody({
        store: this.ctx.achievements,
        stats: this.ctx.stats,
        games: GAMES.map((g) => ({ id: g.id, group: g.group ?? 'classic', title: g.title })),
        fresh,
      }),
      actions: [[{ label: t.achievements.close, primary: true, id: 'achievements-close' }]],
    };
    const handle = replace && !replace.closed ? this.dialogs.replace(replace, opts) : this.dialogs.open(opts);
    handle.el.querySelector('.ach-item.fresh')?.scrollIntoView({ block: 'center' });
    return handle;
  }

  /** The calendar of the "Tagesaufgabe" (lazy chunk, precached), on top of what is open; `day` is chosen first. */
  async openCalendar(day = today()): Promise<void> {
    let view: typeof import('./daily/calendar');
    try {
      view = await import('./daily/calendar');
    } catch {
      toast(t.toast.viewFailed, 4000);
      return;
    }
    // a second tap while the chunk was loading
    if (this.dialogs.top?.opts.name === 'calendar') return;
    this.flushSave();
    const cal = view.buildCalendar({ log: this.ctx.daily, running: runningDaily(this.ctx.kv), day, level: this.ctx.settings.global.dailyLevel, play: (d, l) => this.playDaily(d, l), close: () => void this.dialogs.close(handle) });
    const handle: DialogHandle = this.dialogs.open({
      name: 'calendar',
      title: t.daily.title,
      className: 'cal-panel',
      body: cal.body,
      onClose: cal.dispose,
    });
    cal.focus();
    handle.el.scrollTop = 0;
  }

  /* ------------------------------------------------------------ update support */

  flushSave(): void {
    this.game?.flushSave();
  }

  /** Resolves when no drag/animation is running (never reload mid-move). */
  async whenIdle(): Promise<void> {
    for (let i = 0; i < 600; i++) {
      if (!this.game || this.game.isIdle()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}
