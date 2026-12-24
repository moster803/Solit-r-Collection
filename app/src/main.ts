/**
 * Boot: storage migration (inside AppContext) → settings → router → service worker.
 */
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/board.css';
import './styles/launcher.css';
import './styles/daily.css';
import { App } from './app/app';
import { TEST_MODE } from './app/context';
import { setupUpdates } from './app/update-prompt';
import { actionToast } from './app/shell/toast';

const root = document.getElementById('app');
if (root) {
  const app = new App(root);
  app.start();
  setupUpdates(app);
  if (TEST_MODE) {
    // E2E hook (only with ?test=1): read and inject game states.
    app.fx.logging = true;
    (window as unknown as { __solitaire: unknown }).__solitaire = {
      app,
      ready: () => app.ready,
      state: () => app.game?.debugState() ?? null,
      load: (s: unknown, opts?: object) => app.game?.debugLoadState(s as never, opts) ?? false,
      version: () => app.game?.version() ?? -1,
      idle: () => app.game?.isIdle() ?? true,
      /** Sound/vibration: AudioContexts created, context state, last feedback events (and what they did). */
      fx: () => ({ created: app.fx.sound.created, state: app.fx.sound.contextState, error: app.fx.sound.lastError, log: app.fx.log.slice() }),
      clearFx: () => void app.fx.log.splice(0),
      /** DOM vs model consistency problems of the running game (empty = consistent). */
      audit: () => app.game?.debugAudit() ?? [],
      /** "Erfolge": the achievement store in memory, and the last game-end event evaluated. */
      achievements: () => JSON.parse(JSON.stringify(app.ctx.achievements)) as unknown,
      lastEnd: () => app.ctx.lastEnd,
      /** Shows an action toast like the update prompt; resolves true when its button is tapped. */
      actionToast: (): Promise<boolean> =>
        new Promise((resolve) => {
          const t = actionToast('Test', [{ label: 'OK', id: 'toast-test', onClick: () => (t.close(), resolve(true)) }], 'test');
        }),
      /** Rebuilds the launcher in place and returns the time (ms) incl. style and layout. */
      launcherRenderMs: (): number => {
        const t0 = performance.now();
        app.refreshLauncher();
        void document.body.offsetHeight;
        return performance.now() - t0;
      },
      layout: () => {
        const L = app.game?.board.layout;
        if (!L) return null;
        const piles: Record<string, { slot: unknown; hit: unknown; cards: unknown }> = {};
        for (const [id, g] of L.piles) piles[id] = { slot: g.slot, hit: g.hit, cards: g.cards };
        return { cw: L.cw, ch: L.ch, orientation: L.orientation, piles };
      },
    };
  }
}
