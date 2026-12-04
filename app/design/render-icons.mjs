// Renders the app icons from icon.svg / icon-maskable.svg into ../public/icons/.
// Run from app/: node design/render-icons.mjs   (needs the Playwright Chromium; locally
// PW_CHROMIUM or /opt/pw-browsers/chromium). `playwright` comes with the @playwright/test dev dependency.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dir = new URL('.', import.meta.url);
const out = new URL('../public/icons/', import.meta.url);
const jobs = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
  // iOS adds its own rounded mask: use the full-bleed artwork
  ['icon-maskable.svg', 'apple-touch-icon.png', 180],
];
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium' });
for (const [src, name, size] of jobs) {
  const svg = readFileSync(new URL(src, dir), 'utf8').replace(/<svg /, `<svg style="display:block;width:${size}px;height:${size}px" `);
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path: fileURLToPath(new URL(name, out)), omitBackground: true });
  await page.close();
  console.log(name);
}
await browser.close();
