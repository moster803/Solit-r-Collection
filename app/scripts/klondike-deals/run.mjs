/**
 * Runs a TypeScript script of this folder in node: `node scripts/klondike-deals/run.mjs <script> [args]`.
 * The script is bundled with Vite first (the app's modules use extensionless imports and TypeScript
 * syntax that node alone does not take); the bundle goes to a temp folder and is removed at the end.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const script = process.argv[2];
if (!script) throw new Error('usage: node scripts/klondike-deals/run.mjs <script.ts> [args]');
const outDir = mkdtempSync(join(tmpdir(), 'klondike-deals-'));
process.on('exit', () => rmSync(outDir, { recursive: true, force: true }));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(1));
await build({
  configFile: false,
  logLevel: 'warn',
  build: { ssr: resolve(script), outDir, emptyOutDir: false, copyPublicDir: false, target: 'node22', minify: false, rolldownOptions: { output: { entryFileNames: 'main.mjs' } } },
});
await import(pathToFileURL(join(outDir, 'main.mjs')).href);
