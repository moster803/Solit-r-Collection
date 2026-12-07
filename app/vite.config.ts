/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, runnerImport, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Release channel: 'stable' = the real app, deployed at the site root since the Umstieg
// (Phase 2; storage prefix solitaire/, caches solitaire-*, legacy identity). 'next' (default)
// = the former /next/ beta identity (storage prefix solitaire-beta/, own manifest id, caches
// solitaire-next-*): no longer deployed, used for local development and the E2E tests, so
// they never touch the real app's data.
const channel = process.env.APP_CHANNEL === 'stable' ? 'stable' : 'next';
const isNext = channel === 'next';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

function buildId(): string {
  const date = new Date().toISOString().slice(0, 10);
  try {
    const sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return `${sha} · ${date}`;
  } catch {
    return date;
  }
}

const cachePrefix = isNext ? 'solitaire-next' : 'solitaire';
const appTitle = isNext ? 'Solitär Kollektion (Test)' : 'Solitär Kollektion';
// = BETA_PREFIX / DEFAULT_PREFIX in src/persist/kv.ts (tests/unit/theme-sync.test.ts checks it)
const storagePrefix = isNext ? 'solitaire-beta/' : 'solitaire/';

/** Fills %APP_TITLE% and %STORAGE_PREFIX% (early scheme script) in index.html for the channel. */
const htmlTitle = (): Plugin => ({
  name: 'app-title',
  transformIndexHtml: (html) => html.replaceAll('%APP_TITLE%', appTitle).replaceAll('%STORAGE_PREFIX%', storagePrefix),
});

/**
 * Writes the court figures (design/courts/) into the sprite in index.html. The generator is
 * loaded through Vite itself (not imported by this config), so it can import app modules with
 * extensionless imports: a direct import here works too, but makes Vite warn that the config
 * would break under `configLoader: 'native'`. `runnerImport` is marked experimental (Vite 8.4,
 * pinned); if a later Vite drops it, commit the generated sprite into index.html instead and keep
 * the equality test in tests/unit/card-art.test.ts. The result is checked here, and the E2E tests
 * check that the built page really has the figures (look.spec.ts).
 */
const courtSprite = (): Plugin => ({
  name: 'court-sprite',
  async transformIndexHtml(html) {
    const file = fileURLToPath(new URL('./design/courts/sprite.ts', import.meta.url));
    const { module } = await runnerImport<{ withCourtSprite(html: string): string }>(file, { configFile: false, logLevel: 'error' });
    const out = module.withCourtSprite(html);
    for (const id of ['symbol id="fk"', 'symbol id="fq"', 'symbol id="fj"', 'clipPath id="cc1"', 'clipPath id="ccn"']) {
      if (!out.includes(`<${id}`)) throw new Error(`court-sprite: index.html has no <${id}>`);
    }
    return out;
  },
});

// base './' keeps every asset URL relative, so the same build works at any path
// (/solit-r-collection/ on GitHub Pages, / locally).
export default defineConfig({
  base: './',
  define: {
    __APP_CHANNEL__: JSON.stringify(channel),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(process.env.VITEST ? 'test' : buildId()),
    __CACHE_PREFIX__: JSON.stringify(cachePrefix),
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  // The solver worker (src/solver/worker.ts) is a module worker that lazy-loads game modules
  // (dynamic import): that needs the 'es' format. Its chunks are .js, so the service worker
  // precaches them like every other chunk (globPatterns below).
  worker: { format: 'es' },
  plugins: process.env.VITEST
    ? []
    : [
        htmlTitle(),
        courtSprite(),
        VitePWA({
          strategies: 'injectManifest',
          srcDir: 'src',
          filename: 'sw.ts',
          registerType: 'prompt',
          injectRegister: false,
          manifestFilename: 'manifest.webmanifest',
          injectManifest: {
            // png covers every icon; the plugin adds manifest.webmanifest itself
            globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
          },
          // the icons are already matched by globPatterns (else they are listed twice)
          includeManifestIcons: false,
          devOptions: { enabled: false },
          manifest: {
            // Stable: NO id, exactly like the legacy manifest. The installed app's identity is then
            // start_url resolved against the manifest URL (…/solit-r-collection/), the same as
            // before, so the installed icon updates instead of becoming a second app. (An explicit
            // id is resolved against the ORIGIN: './' would mean https://moster803.github.io/ and
            // change the identity.) The beta keeps its own id so it never replaced the real app.
            ...(isNext ? { id: 'solitaire-next' } : {}),
            name: appTitle,
            short_name: isNext ? 'Solitär Test' : 'Solitär',
            description: 'Kartenspiele ohne Werbung, ohne Konto, offline spielbar.',
            lang: 'de',
            start_url: './',
            scope: './',
            display: 'standalone',
            orientation: 'any',
            // Kiefer (dark): splash = table edge, bar = --chrome.
            background_color: '#0b2a22',
            theme_color: '#0e3328',
            icons: [
              { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
              { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
              { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          },
        }),
      ],
  test: {
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
    // Search- and playout-heavy tests take 1–3 s here but several times longer on slower CI
    // runners; the default 5 s limit made the deploy flaky (Spider hint bot).
    testTimeout: 30_000,
  },
});
