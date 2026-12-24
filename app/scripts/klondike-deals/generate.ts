/**
 * Generates the shipped Klondike deal lists (npm run deals:generate, about 1½ hours on 4 cores):
 *
 *   src/games/klondike/deals/solvable-list.ts   "Nur lösbare Spiele": one bitmap per variant
 *   src/games/klondike/deals/daily-list.ts      "Tagesaufgabe": one deal per day from 1 January 2026
 *   tests/fixtures/klondike-solutions.json      a sample with solutions for the unit tests
 *
 * `npm run deals:verify` reads the shipped lists with the app's own code, solves EVERY listed deal
 * again and replays the solution through the real rules (needs no list of solutions).
 *
 * The result depends only on this folder and the app's rules (budgets count boards, not time), so a
 * second run writes the same files. NEVER generate the daily list anew once it is live: a day's deal
 * must not change (tests/unit/klondike-daily.test.ts guards it); `--only=solvable` leaves it alone.
 *
 * A deal is listed only if `replaySteps` won it move by move with the real module under exactly the
 * rules of that list. A solution for stricter rules is tried for the looser ones too, but it is
 * replayed there as well, never assumed. "unknown" (budget used up) counts as not solvable.
 */

import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { packBits, packSteps } from '../../src/engine/deal-list';
import type { Move } from '../../src/engine/moves';
import { mulberry32 } from '../../src/engine/rng';
import { normalizeOptions, variantKey } from '../../src/games/klondike/options';
import type { KlondikeOptions } from '../../src/games/klondike/rules';
import { DAILY_DAYS, DAILY_START, dailyDeal, dayAt } from '../../src/games/klondike/deals/daily';
import { solvableDeals } from '../../src/games/klondike/deals/solvable';
import { blindWinRate } from './playout';
import { dealOf, encodeMoves, replaySteps } from './replay';
import { KlondikeSolver, PORTFOLIO, type SolverStatus, type Step } from './solver';

/* ------------------------------------------------------------------ what is generated */

/** Deals 1 … COMMON are tested for every variant. */
const COMMON = 18_000;
/** Few deals can be won with 3 cards and a single pass, so that list looks at more numbers. */
const RARE = 60_000;
const RARE_KEY = 'draw3-p1';

/** Stricter rules first: their solutions usually also win the looser variants. */
const VARIANTS: readonly KlondikeOptions[] = [
  { draw: 3, passes: 1 },
  { draw: 3, passes: 3 },
  { draw: 1, passes: 1 },
  { draw: 3, passes: 'unlimited' },
  { draw: 1, passes: 3 },
  { draw: 1, passes: 'unlimited' },
].map(normalizeOptions);

/** Boards per try; a deal gets one try per set of weights. */
const BUDGET = 150_000;

/** The daily deals: 20 years, numbers apart from the solvable lists. */
const DAILY_FIRST = 100_001;
const DAILY_COUNT = 7_305;
/** A daily deal: a blind player (playout.ts) wins at least this share of its games with 1 and with 3 cards. */
const BLIND_GAMES = 100;
const BLIND_MIN = { 1: 0.2, 3: 0.1 } as const;

const ONE = normalizeOptions({ draw: 1 });
const THREE = normalizeOptions({ draw: 3 });

/* ------------------------------------------------------------------ one deal */

type Task =
  | { t: 'solvable'; from: number; to: number; only?: string }
  | { t: 'daily'; from: number; to: number }
  | { t: 'verify'; seeds: number[]; key: string };
interface Done {
  /** per deal of the task: per variant its status ('solvable'), or listed yes/no */
  rows: { seed: number; status: Record<string, SolverStatus>; ok: boolean; blind?: [number, number] }[];
}

let solver: KlondikeSolver | null = null;

function solveDeal(seed: number, o: KlondikeOptions): { status: SolverStatus; steps: Step[] } {
  solver ??= new KlondikeSolver(BUDGET);
  const deal = dealOf(seed, o);
  for (const w of PORTFOLIO) {
    const r = solver.solve(deal, o, w, BUDGET);
    if (r.status === 'solved' && !replaySteps(seed, o, r.steps)) throw new Error(`deal ${seed} ${variantKey(o)}: the solution does not replay`);
    if (r.status !== 'unknown') return r;
  }
  return { status: 'unknown', steps: [] };
}

/** A solution of a listed deal as real moves: solved directly, or with a solution for stricter rules. */
function realSolution(seed: number, o: KlondikeOptions): Move[] | null {
  for (const x of [o, ...VARIANTS.slice(0, VARIANTS.findIndex((v) => variantKey(v) === variantKey(o)))]) {
    const r = solveDeal(seed, x);
    const moves = r.status === 'solved' ? replaySteps(seed, o, r.steps) : null;
    if (moves) return moves;
  }
  return null;
}

function allVariants(seed: number, only?: string): Record<string, SolverStatus> {
  const status: Record<string, SolverStatus> = {};
  const found: Step[][] = [];
  for (const o of VARIANTS) {
    const key = variantKey(o);
    if (only && key !== only) continue;
    if (found.some((steps) => replaySteps(seed, o, steps))) {
      status[key] = 'solved';
      continue;
    }
    const r = solveDeal(seed, o);
    status[key] = r.status;
    if (r.status === 'solved') found.push(r.steps);
  }
  return status;
}

/** Winnable with 3 cards AND with 1 card (each replayed), and not extremely hard for a blind player. */
function dailyRow(seed: number): Done['rows'][number] {
  const random = mulberry32(seed);
  const deal = dealOf(seed, ONE);
  const three = blindWinRate(deal, 3, BLIND_GAMES, random);
  if (three < BLIND_MIN[3]) return { seed, status: {}, ok: false };
  const one = blindWinRate(deal, 1, BLIND_GAMES, random);
  if (one < BLIND_MIN[1]) return { seed, status: {}, ok: false };
  const r = solveDeal(seed, THREE);
  const ok = r.status === 'solved' && (!!replaySteps(seed, ONE, r.steps) || solveDeal(seed, ONE).status === 'solved');
  return { seed, status: {}, ok, blind: [one, three] };
}

function work(task: Task): Done {
  const rows: Done['rows'] = [];
  if (task.t === 'verify') {
    const o = VARIANTS.find((x) => variantKey(x) === task.key) as KlondikeOptions;
    for (const seed of task.seeds) rows.push({ seed, status: {}, ok: realSolution(seed, o) !== null });
    return { rows };
  }
  for (let seed = task.from; seed <= task.to; seed++) {
    if (task.t === 'daily') rows.push(dailyRow(seed));
    else rows.push({ seed, status: allVariants(seed, task.only), ok: true });
  }
  return { rows };
}

/* ------------------------------------------------------------------ threads */

/** Runs the tasks on all cores; `more` is asked for the next one until it has none. */
async function runAll(more: () => Task | null, done: (d: Done) => void): Promise<void> {
  const threads = Array.from({ length: availableParallelism() }, async () => {
    const w = new Worker(new URL(import.meta.url));
    try {
      for (let task = more(); task; task = more()) {
        const answer = once(w, 'message') as Promise<[Done]>; // rejects when the worker throws
        w.postMessage(task);
        done((await answer)[0]);
      }
    } finally {
      await w.terminate();
    }
  });
  await Promise.all(threads);
}

const range = function* (from: number, to: number, size: number): Generator<{ from: number; to: number }> {
  for (let a = from; a <= to; a += size) yield { from: a, to: Math.min(to, a + size - 1) };
};

const minutes = (since: number): string => `${((performance.now() - since) / 60_000).toFixed(1)} min`;
const out = (file: string): string => resolve(process.cwd(), file);

/* ------------------------------------------------------------------ generate */

async function generateSolvable(): Promise<void> {
  const t0 = performance.now();
  const status: Record<string, SolverStatus[]> = {};
  const tasks = (function* (): Generator<Task> {
    for (const r of range(1, COMMON, 40)) yield { t: 'solvable', ...r };
    for (const r of range(COMMON + 1, RARE, 400)) yield { t: 'solvable', ...r, only: RARE_KEY };
  })();
  let n = 0;
  await runAll(
    () => tasks.next().value ?? null,
    (d) => {
      for (const r of d.rows) for (const [k, s] of Object.entries(r.status)) (status[k] ??= [])[r.seed - 1] = s;
      if (++n % 25 === 0) console.log(`${n} tasks, ${minutes(t0)}`);
    },
  );
  const lines: string[] = [];
  for (const o of [...VARIANTS].reverse()) {
    const key = variantKey(o);
    const list = status[key] as SolverStatus[];
    const count = (s: SolverStatus): number => list.filter((x) => x === s).length;
    const pct = (s: SolverStatus): string => `${s} ${count(s)} (${((100 * count(s)) / list.length).toFixed(2)} %)`;
    console.log(`${key}: of ${list.length} deals ${pct('solved')}, ${pct('unsolvable')}, ${pct('unknown')}`);
    lines.push(`  // ${count('solved').toLocaleString('en')} of the deals 1 … ${list.length.toLocaleString('en')}`);
    lines.push(`  '${key}': '${packBits(list.map((s) => s === 'solved'))}',`);
  }
  writeFileSync(
    out('src/games/klondike/deals/solvable-list.ts'),
    `/**
 * GENERATED by scripts/klondike-deals/generate.ts, do not edit. One bit per deal number from
 * SOLVABLE_FIRST on: 1 = a solution was found and replayed through the real rules of that variant
 * (key = variantKey). 0 = proved unsolvable or not solved within the budget.
 */
export const SOLVABLE_FIRST = 1;

export const SOLVABLE: Readonly<Record<string, string>> = {
${lines.join('\n')}
};
`,
  );
  console.log(`solvable-list.ts written after ${minutes(t0)}`);
}

async function generateDaily(): Promise<void> {
  const t0 = performance.now();
  const size = 100;
  const blocks: Done['rows'][] = [];
  let next = 0;
  const enough = (): boolean => {
    let have = 0;
    for (const b of blocks) {
      if (!b) return false;
      have += b.filter((r) => r.ok).length;
      if (have >= DAILY_COUNT) return true;
    }
    return false;
  };
  await runAll(
    () => {
      if (enough()) return null;
      const from = DAILY_FIRST + size * next++;
      return { t: 'daily', from, to: from + size - 1 };
    },
    (d) => {
      blocks[((d.rows[0] as { seed: number }).seed - DAILY_FIRST) / size] = d.rows;
    },
  );
  const rows = blocks.flat();
  const days = rows.filter((r) => r.ok).slice(0, DAILY_COUNT);
  const last = (days.at(-1) as { seed: number }).seed;
  const looked = last - DAILY_FIRST + 1;
  const fair = rows.filter((r) => r.blind && r.seed <= last).length;
  const mean = (k: 0 | 1): string => ((100 * days.reduce((a, r) => a + (r.blind as [number, number])[k], 0)) / days.length).toFixed(1);
  console.log(`daily: ${days.length} of ${looked} deals (${fair} fair for a blind player, ${fair - days.length} of them not solved); it wins ${mean(0)} % with 1 card, ${mean(1)} % with 3`);
  writeFileSync(
    out('src/games/klondike/deals/daily-list.ts'),
    `/**
 * GENERATED by scripts/klondike-deals/generate.ts, do not edit and NEVER generate it anew: a day's
 * deal must stay the same in every later version. Later days may only be added at the end, and only
 * before the list has run out (deals/daily.ts says what happens then).
 *
 * One character per day from DAILY_START on: the step from the deal number of the day before
 * (engine/deal-list.ts). Every deal was won through the real rules with 1 card and with 3 cards
 * (unlimited passes).
 */
export const DAILY_BEFORE = ${DAILY_FIRST - 1};

export const DAILY =
  '${packSteps(DAILY_FIRST - 1, days.map((r) => r.seed))}';
`,
  );
  console.log(`daily-list.ts written after ${minutes(t0)}`);
}

/* ------------------------------------------------------------------ the shipped lists */

/** The deals of a shipped list, read with the app's own code. */
function shipped(key: string): number[] {
  const pool = solvableDeals(key);
  return pool ? Array.from({ length: RARE }, (_, i) => i + 1).filter((n) => pool.has(n)) : [];
}
const everyDay = (): string[] => Array.from({ length: DAILY_DAYS }, (_, i) => dayAt(i));

/** `n` entries spread evenly over `xs`. */
const spread = <T>(xs: readonly T[], n: number): T[] => Array.from({ length: n }, (_, i) => xs[Math.floor(((i + 0.5) * xs.length) / n)] as T);

function writeFixture(): void {
  const text = (seed: number, o: KlondikeOptions): string => {
    const moves = realSolution(seed, o);
    if (!moves) throw new Error(`no solution for ${seed} ${variantKey(o)}`);
    return encodeMoves(seed, o, moves);
  };
  const solvable = Object.fromEntries(
    [...VARIANTS].reverse().map((o) => [variantKey(o), Object.fromEntries(spread(shipped(variantKey(o)), 20).map((n) => [n, text(n, o)]))]),
  );
  const daily = spread(everyDay(), 25).map((day) => {
    const deal = dailyDeal(day) as number;
    return { day, deal, one: text(deal, ONE), three: text(deal, THREE) };
  });
  writeFileSync(out('tests/fixtures/klondike-solutions.json'), `${JSON.stringify({ solvable, daily }, null, 1)}\n`);
  console.log('klondike-solutions.json written');
}

async function verify(): Promise<void> {
  const t0 = performance.now();
  const lists: { key: string; seeds: number[]; name: string }[] = [
    ...VARIANTS.map((o) => ({ key: variantKey(o), seeds: shipped(variantKey(o)), name: `solvable ${variantKey(o)}` })),
    ...[ONE, THREE].map((o) => ({ key: variantKey(o), seeds: everyDay().map((d) => dailyDeal(d) as number), name: `daily ${variantKey(o)}` })),
  ];
  for (const l of lists) {
    const chunks = [...range(0, l.seeds.length - 1, 100)];
    const bad: number[] = [];
    let n = 0;
    await runAll(
      () => {
        const r = chunks.shift();
        return r ? { t: 'verify', key: l.key, seeds: l.seeds.slice(r.from, r.to + 1) } : null;
      },
      (d) => {
        n += d.rows.length;
        bad.push(...d.rows.filter((r) => !r.ok).map((r) => r.seed));
      },
    );
    console.log(`${l.name}: ${n - bad.length} of ${l.seeds.length} solved again and replayed${bad.length ? `, NOT: ${bad.join(' ')}` : ''} (${minutes(t0)})`);
    if (bad.length || n !== l.seeds.length) process.exitCode = 1;
  }
}

/* ------------------------------------------------------------------ main */

if (isMainThread) {
  const arg = process.argv.slice(3).join(' ');
  if (arg.includes('--verify')) await verify();
  else if (arg.includes('--fixture')) writeFixture();
  else {
    const only = /--only=(\w+)/.exec(arg)?.[1];
    if (only !== 'daily') await generateSolvable();
    if (only !== 'solvable') await generateDaily();
    // the shipped lists are part of this bundle: the sample needs a new run
    console.log(`Now: npm run deals:fixture && npm run deals:verify (${DAILY_START} on)`);
  }
} else parentPort?.on('message', (task: Task) => parentPort?.postMessage(work(task)));
