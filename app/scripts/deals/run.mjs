/**
 * The level generator in node: `npm run deals:levels -- <game> <step> [options]` (steps and options: frame.ts).
 * Bundles frame.ts with games/<game>.ts alone (with Vite, as klondike-deals/run.mjs does), so
 * half-finished work on one game never stops another one's run.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const game = resolve(import.meta.dirname, 'games', `${process.argv[2]}.ts`);
if (!existsSync(game)) throw new Error('usage: npm run deals:levels -- <game> <step> [options]; <game> = a file in scripts/deals/games');
const outDir = mkdtempSync(join(tmpdir(), 'deals-'));
process.on('exit', () => rmSync(outDir, { recursive: true, force: true }));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(1));
const entry = join(outDir, 'entry.ts');
writeFileSync(entry, `import { run } from ${JSON.stringify(resolve(import.meta.dirname, 'frame.ts'))};\nimport game from ${JSON.stringify(game)};\nawait run(game);\n`);
await build({
  configFile: false,
  logLevel: 'warn',
  build: { ssr: entry, outDir, emptyOutDir: false, copyPublicDir: false, target: 'node22', minify: false, rolldownOptions: { output: { entryFileNames: 'main.mjs' } } },
});
await import(pathToFileURL(join(outDir, 'main.mjs')).href);
