/**
 * The deals of the "Tagesaufgabe" in Mittel and Schwer (Leicht is deals/daily-list.ts, made by generate.ts):
 *
 *   npm run deals:daily-levels -- measure --work=<file> [--workers=4] [--minutes=<n>]
 *   npm run deals:daily-levels -- write --work=<file>
 *
 * `measure` looks at the deals from FIRST on until there is one per day for both levels; the rows go to
 * the work file, a run that was stopped goes on there. `write` makes
 * src/games/klondike/deals/daily-levels-list.ts, ONCE: a day's deal must never change after that.
 *
 * A deal is Mittel (Schwer) when the blind player says so with 1 card AND with 3 cards per draw (CUTS),
 * and when it can be won both ways with unlimited passes, each proved by a solution replayed through
 * the real rules.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { isMainThread, parentPort } from 'node:worker_threads';
import { packGaps } from '../../src/engine/deal-list';
import { mulberry32 } from '../../src/engine/rng';
import { DAILY_DAYS } from '../../src/games/klondike/deals/daily';
import { DAILY_LEVELS } from '../../src/games/klondike/deals/daily-levels-list';
import { normalizeOptions } from '../../src/games/klondike/options';
import { playBlind } from './playout';
import { winningLine } from './prove';
import { dealOf } from './replay';
import { runAll } from './threads';

type Level = 'medium' | 'hard';
const LEVELS: readonly Level[] = ['medium', 'hard'];

/** Numbers apart from all other lists. */
const FIRST = 300_001;
/** Deals per task and line of the work file. */
const SIZE = 100;

/** With 3 cards first: that rules out more deals, faster. */
const DRAWS = [normalizeOptions({ draw: 3 }), normalizeOptions({ draw: 1 })] as const;

/**
 * How easy a deal is (share of blind games won minus share of cards left, as in scripts/deals/frame.ts),
 * with 1 and with 3 cards. Mittel: the bounds of the level Mittel, from `npm run deals:levels -- klondike
 * write`. Schwer: 70 to 90 % of the ranking instead of the hardest fifth. Hard in both draw modes at once
 * is harder than either level, and of the deals after 90 % most end with hardly a card home: everybody
 * has the same one deal a day, so it must be worth trying.
 */
const CUTS: Record<Level, Record<1 | 3, readonly [number, number]>> = {
  medium: { 1: [-0.418, 0.638], 3: [-0.689, -0.385] },
  hard: { 1: [-0.826, -0.602], 3: [-0.935, -0.862] },
};
/** Blind games per draw mode: most deals are clearly of no level after a few, the others get them all. */
const ROUNDS = [40, 120, 400];

interface Row {
  n: number;
  level: Level;
  status: 'solved' | 'unsolvable' | 'unknown';
  /** Per draw mode (3 cards, 1 card): share of games won, cards left. */
  blind: [number, number][];
}
interface Task {
  from: number;
  levels: readonly Level[];
}
interface Done {
  from: number;
  rows: Row[];
}

function lookAt(n: number, wanted: readonly Level[]): Row[] {
  const deal = dealOf(n, DRAWS[0]);
  const random = mulberry32(n);
  let levels = wanted.slice();
  const sums = DRAWS.map(() => ({ games: 0, won: 0, left: 0, ease: 0, square: 0 }));
  for (const games of ROUNDS)
    for (const [i, o] of DRAWS.entries()) {
      const s = sums[i] as (typeof sums)[number];
      for (; s.games < games; s.games++) {
        const left = playBlind(deal, o, random);
        const ease = Number(!left) - left / 52;
        s.won += Number(!left);
        s.left += left;
        s.ease += ease;
        s.square += ease * ease;
      }
      const mean = s.ease / games;
      // the last round decides, before that a deal goes only when it is clearly outside (3 standard errors)
      const doubt = games === ROUNDS.at(-1) ? 0 : 3 * Math.sqrt(Math.max(0, s.square / games - mean * mean) / games);
      levels = levels.filter((level) => {
        const [low, high] = CUTS[level][o.draw];
        return mean + doubt >= low && mean - doubt <= high;
      });
      if (!levels.length) return [];
    }
  let status: Row['status'] = 'solved';
  for (const o of DRAWS) if (status === 'solved') status = winningLine(n, o).status;
  return [{ n, level: levels[0] as Level, status, blind: sums.map((s) => [s.won / s.games, Number((s.left / s.games).toFixed(2))]) }];
}

/** The rows of all tasks before the first one that is still missing. */
function read(file: string): { blocks: Map<number, Row[]>; rows: Row[]; next: number } {
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : [];
  const blocks = new Map(lines.map((l) => JSON.parse(l) as Done).map((d) => [d.from, d.rows]));
  const rows: Row[] = [];
  let next = FIRST;
  for (; blocks.has(next); next += SIZE) rows.push(...(blocks.get(next) as Row[]));
  return { blocks, rows, next };
}
const daysOf = (rows: readonly Row[], level: Level): Row[] => rows.filter((r) => r.level === level && r.status === 'solved').slice(0, DAILY_DAYS);

async function measure(file: string, workers: number, until: number): Promise<void> {
  // what follows the last line end was cut off
  if (existsSync(file)) writeFileSync(file, readFileSync(file, 'utf8').replace(/[^\n]*$/, ''));
  const have = read(file).blocks;
  let from = FIRST;
  let missing = LEVELS.slice();
  let said = 0;
  const count = (): void => {
    const { rows, next } = read(file);
    const days = LEVELS.map((level) => daysOf(rows, level).length);
    missing = LEVELS.filter((_, i) => (days[i] as number) < DAILY_DAYS);
    if (performance.now() - said < 60_000 && missing.length) return;
    said = performance.now();
    console.log(`${next - FIRST} deals looked at: ${days[0]} medium, ${days[1]} hard; ${(said / 60_000).toFixed(1)} min`);
  };
  count();
  await runAll<Task, Done>(
    () => {
      if (!missing.length || performance.now() > until) return null;
      while (have.has(from)) from += SIZE;
      const task = { from, levels: missing };
      from += SIZE;
      return task;
    },
    (d) => {
      appendFileSync(file, `${JSON.stringify(d)}\n`);
      if (((d.from - FIRST) / SIZE) % 20 === 0) count();
    },
    workers,
  );
  count();
  console.log(missing.length ? 'stopped, start it again' : 'all days have a deal: now write');
}

function write(file: string): void {
  if (Object.values(DAILY_LEVELS).some(Boolean)) throw new Error("these lists are live: a day's deal must never change");
  const { rows } = read(file);
  const text = LEVELS.map((level) => {
    const days = daysOf(rows, level);
    if (days.length < DAILY_DAYS) throw new Error(`${level}: only ${days.length} deals, go on with measure`);
    const last = (days.at(-1) as Row).n;
    const looked = rows.filter((r) => r.level === level && r.n <= last);
    const mean = (i: 0 | 1, k: 0 | 1): number => days.reduce((a, r) => a + (r.blind[i] as [number, number])[k], 0) / days.length;
    const blind = ([1, 0] as const).map((i) => `${(100 * mean(i, 0)).toFixed(1)} % / ${mean(i, 1).toFixed(1)}`);
    console.log(
      `${level}: ${days.length} of the deals ${FIRST} … ${last}; ${looked.length} are ${level} for the blind player, ${looked.filter((r) => r.status === 'unsolvable').length} of them unsolvable, ${looked.filter((r) => r.status === 'unknown').length} unknown; won / left with 1 card ${blind[0]}, with 3 ${blind[1]}`,
    );
    return `  ${level}:\n    '${packGaps(days.map((r) => r.n - FIRST + 1))}',`;
  });
  writeFileSync(
    resolve(process.cwd(), 'src/games/klondike/deals/daily-levels-list.ts'),
    `/**
 * GENERATED by scripts/klondike-deals/daily-levels.ts, do not edit and NEVER generate it anew: a day's
 * deal must stay the same in every later version (deals/daily.ts).
 *
 * "Tagesaufgabe" in Mittel and Schwer: per level one deal per day from DAILY_START on, as gaps
 * (engine/deal-list.ts) from DAILY_LEVELS_BEFORE. Every deal was won through the real rules with 1 card
 * and with 3 cards (unlimited passes).
 */
export const DAILY_LEVELS_BEFORE = ${FIRST - 1};

export const DAILY_LEVELS = {
${text.join('\n')}
};
`,
  );
  console.log('daily-levels-list.ts written. Now: npm run deals:fixture && npm run deals:verify');
}

if (isMainThread) {
  const [step, ...args] = process.argv.slice(3);
  const flag = (name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const file = flag('work');
  if (!file || (step !== 'measure' && step !== 'write')) throw new Error('usage: npm run deals:daily-levels -- measure|write --work=<file> [--workers=<n>] [--minutes=<n>]');
  if (step === 'write') write(file);
  else await measure(file, Number(flag('workers') ?? availableParallelism()), 60_000 * Number(flag('minutes') ?? Infinity));
} else parentPort?.on('message', ({ from, levels }: Task) => parentPort?.postMessage({ from, rows: Array.from({ length: SIZE }, (_, i) => lookAt(from + i, levels)).flat() } satisfies Done));
