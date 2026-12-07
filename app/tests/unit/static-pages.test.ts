/**
 * Static pages outside the app bundle: the old deep link klondike/ (public/klondike/index.html,
 * precached) and the retired beta (deploy/next/). Their texts are de.staticPages.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { de } from '../../src/app/i18n/de';

const read = (p: string): string => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('static pages', () => {
  it('klondike/ redirects to the Klondike route, keeps the query, and has the German fallback link', () => {
    const html = read('public/klondike/index.html');
    expect(html).toContain("location.replace('../' + location.search + '#/play/klondike')");
    expect(html).toContain(de.staticPages.klondikeMoved);
    expect(html).toContain(`<a href="../#/play/klondike">${de.staticPages.klondikeLink}</a>`);
    expect(html).toContain('<html lang="de">');
  });

  it('next/ unregisters only the /next/ worker, clears only solitaire-next caches, then goes to ../', () => {
    const html = read('deploy/next/index.html');
    expect(html).toContain(de.staticPages.nextRetired);
    expect(html).toContain(`<a href="../">${de.staticPages.nextLink}</a>`);
    // only its own registration: the origin moster803.github.io is shared by all Pages sites
    expect(html).toContain("var own = new URL('./', location.href).href;");
    expect(html).toContain('return r.scope === own;');
    expect(html).not.toMatch(/\\\/next\\\/\$/);
    expect(html).toContain("indexOf('solitaire-next') === 0");
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    expect(script).toContain('location.replace');
    expect(script).not.toMatch(/localStorage/); // the beta data stays for the one-time import
    const sw = read('deploy/next/sw.js');
    expect(sw).toContain('skipWaiting');
    expect(sw).toContain('registration.unregister');
    expect(sw).toContain("indexOf('solitaire-next') === 0");
    expect(sw).not.toMatch(/addEventListener\('fetch'/);
  });

  it('index.html: boot fallback (never a white page) with the German message and a reload button', () => {
    const html = read('index.html');
    expect(html).toContain(`<p>${de.staticPages.bootFailed}</p>`);
    expect(html).toContain(`<button type="button" onclick="location.reload()">${de.staticPages.bootReload}</button>`);
    expect(html).toContain('<div id="boot-fail" role="alert">');
    // after #app, hidden as soon as the app has rendered anything
    expect(html.indexOf('<div id="boot-fail"')).toBeGreaterThan(html.indexOf('<div id="app"></div>'));
    expect(html).toContain('#app:not(:empty) ~ #boot-fail { display: none; }');
    // fallback colours = Kiefer's table edge and text (dark and light)
    const kiefer = read('src/styles/themes/kiefer.css');
    const edges = [...kiefer.matchAll(/--table-e: (#[0-9a-f]{6});/g)].map((m) => m[1]);
    const texts = [...kiefer.matchAll(/--table-text: (#[0-9a-f]{6});/g)].map((m) => m[1]);
    expect(html).toContain(`:where(html) { background: ${edges[0]}; color: ${texts[0]}; }`);
    expect(html).toContain(`:where(html[data-scheme='light']) { background: ${edges[1]}; color: ${texts[1]}; }`);
    // only the legacy worker's caches, only an old page, at most once per session
    expect(html).toContain("k.indexOf('solitaer-') === 0");
    expect(html).toContain("t.indexOf('boot-fail') < 0");
    expect(html).toContain("sessionStorage.setItem(KEY, '1')");
    // answers the takeover's question like src/app/update-prompt.ts
    expect(html).toContain("d.type === 'SOLITAIRE_PING'");
    expect(html).toContain("postMessage('SOLITAIRE_PONG')");
  });

  it('the rollback artifact (--legacy) keeps /next/ retired', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'assemble-')), 'site');
    try {
      const script = fileURLToPath(new URL('../../scripts/assemble-site.mjs', import.meta.url));
      const r = spawnSync(process.execPath, [script, out, '--legacy'], { encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
      for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'klondike/index.html', 'icons/icon-192.png', 'next/index.html', 'next/sw.js', '.nojekyll']) {
        expect(existsSync(join(out, f)), f).toBe(true);
      }
      expect(readFileSync(join(out, 'index.html'), 'utf8')).toBe(read('../legacy/index.html'));
      expect(readFileSync(join(out, 'next/sw.js'), 'utf8')).toBe(read('deploy/next/sw.js'));
      expect(existsSync(join(out, 'assets'))).toBe(false);
    } finally {
      rmSync(join(out, '..'), { recursive: true, force: true });
    }
  });
});
