#!/usr/bin/env node
/**
 * Puts the GitHub Pages artifact together (used by .github/workflows/deploy.yml and by the
 * upgrade test tests/e2e/upgrade.spec.ts, so the test checks exactly what gets deployed).
 *
 *   node app/scripts/assemble-site.mjs <out> [--app <dist>]   new app at the root (default)
 *   node app/scripts/assemble-site.mjs <out> --legacy          rollback: the legacy app (legacy/)
 *                                                              at the root, /next/ still retired
 *
 * New layout:
 *   /                 the app built with APP_CHANNEL=stable (<dist>, default app/dist):
 *                     index.html, sw.js, manifest.webmanifest, icons/, assets/,
 *                     klondike/index.html (redirect stub for the old deep link, precached)
 *   /next/            retired beta: app/deploy/next (index.html sends to ../, sw.js removes
 *                     the beta's service worker and caches)
 * Source maps are dropped. The output directory is replaced.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(appDir, '..');

function fail(msg) {
  console.error(`assemble-site: ${msg}`);
  process.exit(1);
}

function removeMaps(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) removeMaps(p);
    else if (name.endsWith('.map')) rmSync(p);
  }
}

function need(out, files) {
  for (const f of files) if (!existsSync(join(out, f))) fail(`missing ${f}`);
}

export function assemble(out, { legacy = false, dist = join(appDir, 'dist') } = {}) {
  out = resolve(out);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  if (legacy) {
    const src = join(repoDir, 'legacy');
    for (const name of ['index.html', 'sw.js', 'manifest.webmanifest', 'klondike', 'icons']) cpSync(join(src, name), join(out, name), { recursive: true });
    // /next/ stays retired in a rollback too: without it /next/ would answer 404, and Chromium
    // keeps a worker whose update answers 404, so old beta browsers would keep the cached beta.
    cpSync(join(appDir, 'deploy', 'next'), join(out, 'next'), { recursive: true });
    need(out, ['index.html', 'sw.js', 'manifest.webmanifest', 'klondike/index.html', 'icons/icon-192.png', 'next/index.html', 'next/sw.js']);
  } else {
    if (!existsSync(join(dist, 'index.html'))) fail(`no build in ${dist} (run APP_CHANNEL=stable npm run build first)`);
    cpSync(dist, out, { recursive: true });
    cpSync(join(appDir, 'deploy', 'next'), join(out, 'next'), { recursive: true });
    need(out, ['index.html', 'sw.js', 'manifest.webmanifest', 'klondike/index.html', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'next/index.html', 'next/sw.js']);
    // Only the stable build may go to the root: its manifest must keep the installed app's
    // identity (no "id", so the id is start_url "./" like the legacy manifest) and its title.
    const manifest = JSON.parse(readFileSync(join(out, 'manifest.webmanifest'), 'utf8'));
    if (manifest.id !== undefined || manifest.start_url !== './' || manifest.scope !== './' || manifest.name !== 'Solitär Kollektion') {
      fail('manifest.webmanifest is not the stable channel (APP_CHANNEL=stable) or changes the app identity');
    }
  }
  writeFileSync(join(out, '.nojekyll'), '');
  removeMaps(out);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const out = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--app');
  if (!out) fail('usage: assemble-site.mjs <out> [--app <dist>] [--legacy]');
  const appIdx = args.indexOf('--app');
  const dist = appIdx >= 0 ? resolve(args[appIdx + 1] ?? fail('--app needs a directory')) : undefined;
  const dir = assemble(out, { legacy: args.includes('--legacy'), ...(dist ? { dist } : {}) });
  console.log(`assemble-site: ${args.includes('--legacy') ? 'legacy app' : 'new app'} → ${dir}`);
}
