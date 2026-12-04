/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Release channel: 'next' = the beta deployed under /next/ (own storage prefix, own
// manifest id and cache names); 'stable' = the real app at the site root (Phase 2).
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

// base './' keeps every asset URL relative, so the same build works at the site root,
// under /Solit-r-Collection/ and under /Solit-r-Collection/next/.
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
  plugins: process.env.VITEST
    ? []
    : [
        htmlTitle(),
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
            // The beta gets its own name and id so installing it never replaces the real app.
            id: isNext ? 'solitaire-next' : './',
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
  },
});
