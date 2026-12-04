/**
 * The Kiefer colours that must exist outside the theme CSS (before any CSS or JS runs:
 * manifest splash/bar colours, <meta name="theme-color">, the early scheme script, the JS
 * fallback) are copies. This test keeps every copy equal to the token in kiefer.css.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BETA_PREFIX, DEFAULT_PREFIX } from '../../src/persist/kv';

const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/styles/themes/kiefer.css');
const html = read('../../index.html');
const vite = read('../../vite.config.ts');
const themeTs = read('../../src/app/theme.ts');

function token(scheme: 'dark' | 'light', name: string): string {
  const body = new RegExp(`:root\\[data-theme='kiefer'\\]\\[data-scheme='${scheme}'\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  const v = new RegExp(`${name}\\s*:\\s*(#[0-9a-f]{6})\\s*;`, 'i').exec(body)?.[1];
  if (!v) throw new Error(`no ${name} in ${scheme}`);
  return v.toLowerCase();
}
const one = (re: RegExp, src: string): string => {
  const m = re.exec(src);
  if (!m?.[1]) throw new Error(`not found: ${re}`);
  return m[1].toLowerCase();
};

describe('theme colour copies match kiefer.css', () => {
  it('index.html: theme-color meta = dark --chrome, early script light colour = light --chrome', () => {
    expect(one(/<meta name="theme-color" content="(#[0-9a-f]{6})"/i, html)).toBe(token('dark', '--chrome'));
    expect(one(/meta\[name=theme-color\]'\)\.content = '(#[0-9a-f]{6})'/i, html)).toBe(token('light', '--chrome'));
    expect(html).toContain('data-scheme="dark"');
  });
  it('manifest: theme_color = dark --chrome, background_color = dark --table-e', () => {
    expect(one(/theme_color:\s*'(#[0-9a-f]{6})'/, vite)).toBe(token('dark', '--chrome'));
    expect(one(/background_color:\s*'(#[0-9a-f]{6})'/, vite)).toBe(token('dark', '--table-e'));
  });
  it('theme.ts fallbacks', () => {
    expect(one(/tok\('--chrome', '(#[0-9a-f]{6})'\)/, themeTs)).toBe(token('dark', '--chrome'));
    expect(one(/tok\('--back-1', '(#[0-9a-f]{6})'\)/, themeTs)).toBe(token('dark', '--back-1'));
    expect(one(/tok\('--back-2', '(#[0-9a-f]{6})'\)/, themeTs)).toBe(token('dark', '--back-2'));
    expect(one(/tok\('--face', '(#[0-9a-f]{6})'\)/, themeTs)).toBe(token('dark', '--face'));
  });
  it('the early scheme script reads the same storage key as the app', () => {
    expect(vite).toContain(`const storagePrefix = isNext ? '${BETA_PREFIX}' : '${DEFAULT_PREFIX}';`);
    expect(html).toContain("localStorage.getItem('%STORAGE_PREFIX%settings')");
  });
});
