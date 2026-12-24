/**
 * The levels Leicht / Mittel / Schwer for any game (app/README.md, "Levels"): which deals are they?
 *
 *   npm run deals:levels -- <game> <step> [--workers=4] [--variant=<key>] [--level=easy|medium|hard]
 *                                         [--work=<folder>] [--minutes=<n>] [--sample=<n>]
 *
 *   measure   looks at the deals 1 … `deals` of every variant: is there a winning line (solved AND
 *             replayed through the app's real module), and how does a blind player do? Resumable: the rows
 *             go to <work>/<game>-<variant>.jsonl; `--minutes` ends the run after that time, the next one
 *             goes on. The result does not depend on workers or interruptions.
 *   write     ranks the deals that can be won, cuts the levels and writes src/games/<game>/deals/levels-list.ts
 *   fixture   writes tests/fixtures/levels-<game>.json from the shipped lists: a sample with winning lines
 *   verify    solves EVERY shipped deal again and replays the line through the real rules
 *   report    plays the shipped deals again with fresh dice (blind player) and as the app's own hints would
 *             play them: two measures that had no say in the choice. `--sample=<n>`: only so many deals per level
 *
 * A game plugs in with one file, games/<game>.ts, whose default export is a `LevelGame`.
 */

import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { packGaps, unpackGaps } from '../../src/engine/deal-list';
import type { Move } from '../../src/engine/moves';
import { mulberry32 } from '../../src/engine/rng';
import { GameSession } from '../../src/engine/session';
import type { GameState } from '../../src/engine/state';
import { DEAL_LEVELS, type DealLevel, type LevelOption } from '../../src/games/level';
import type { LevelLists } from '../../src/games/level-lists';
import type { GameModule } from '../../src/games/types';
import { encodeLine, wins } from './line';

/* ------------------------------------------------------------------ the choice */

/** Deals per level and variant; fewer than MIN are not shipped (the last 200 deals are never repeated). */
const SIZE = 1000;
const MIN = 300;
/** The levels as parts of all winnable deals, ranked from easy (0) to hard (1). */
type Bands = Readonly<Record<DealLevel, readonly [number, number]>>;
/**
 * Leicht = the easiest fifth, Schwer = the hardest fifth, Mittel = a fifth around the average deal, which
 * is at `average` in the ranking. The deals between them belong to no level, so that a level is felt.
 * Where most winnable deals are next to hopeless for a person the average deal is far up in the ranking
 * (Pyramide with one pass: 0.21); Leicht and Mittel then share the few that are not, with the same gap.
 */
function bandsAround(average: number): Bands {
  const easy = Math.min(0.2, average / 2);
  const hard = Math.min(0.2, (1 - average) / 2);
  const half = Math.min(easy, hard) / 2;
  return { easy: [0, easy], medium: [average - half, average + half], hard: [1 - hard, 1] };
}

/** Blind games per deal: when measuring, and in the report. */
const GAMES = 400;
const REPORT_GAMES = 100;
/** Boards the solver behind the hints may look at (report; the app's pre-solve budget, without its clock). */
const HINT_NODES = 50_000;

/* ------------------------------------------------------------------ what a game brings along */

/** Answer of a game's solver: a winning line as real moves, a proof that there is none, or budget used up. */
export type Line = { status: 'solved'; moves: Move[] } | { status: 'unsolvable' | 'unknown' };

/** One game of the blind player: won, and how many cards were left (in the game's own sense; Golf: its result). */
export interface BlindGame {
  won: boolean;
  left: number;
}
/** Means over many blind games of one deal. */
export interface Blind {
  won: number;
  left: number;
}

export interface LevelVariant<O> {
  options: O;
  /** The deals 1 … `deals` are looked at (about 5 × `size` of them should be winnable, see `bandsAround`). */
  deals: number;
  /** Deals per level (default SIZE); fewer are shipped when a level has fewer, but never under MIN. */
  size?: number;
  /** Other cuts than `bandsAround` makes. */
  bands?: Bands;
  /** Blind games per deal when measuring (default GAMES), e.g. fewer when a game takes long. */
  games?: number;
  /** Leaves deals out unseen, e.g. those a list already knows to be unwinnable. */
  candidate?(seed: number): boolean;
}

export interface LevelGame<O extends LevelOption> {
  /** Raise it when the solver or the blind player changes: rows measured before are then not reused. (More `deals` need no raise.) */
  version: number;
  /** The app's real module (rules without lists). */
  game: GameModule<O>;
  /** The shipped lists (src/games/<game>/deals/levels-list.ts). */
  lists: LevelLists;
  variants: readonly LevelVariant<O>[];
  /** A winning line for exactly these rules. Budgets count boards, never time: every run must give the same answer. */
  solve(seed: number, o: O): Line;
  /**
   * The blind player on this deal: a person who sees only what the player sees, plays the obvious,
   * makes mistakes and takes nothing back (model: klondike-deals/playout.ts). Prepares the deal once;
   * the returned function plays one game.
   */
  blind(seed: number, o: O): (random: () => number) => BlindGame;
  /**
   * How easy a deal is, from many blind games (higher = easier). Default: share of games won, minus the
   * cards left as a share of all cards. The second part keeps the ranking meaningful where hardly a
   * game is won and orders deals that are won equally often.
   */
  ease?(b: Blind): number;
  /** Cards left on a board where the hints ended, in the same sense as `BlindGame.left`. */
  left(s: GameState, o: O): number;
  /** The next move as the app would hint it. Default: `hintMove`. */
  hint?(ses: GameSession<O>): Move | null;
}

/* ------------------------------------------------------------------ one deal */

type Row = { n: number; s: Line['status'] | 'skipped' } & Partial<Blind>;

const round = (x: number, digits = 4): number => Number(x.toFixed(digits));

/** Every deal has its own dice, whoever plays it and when. */
function dice(...parts: (string | number)[]): () => number {
  let h = 0x811c9dc5;
  for (const ch of parts.join('/')) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return mulberry32(h >>> 0);
}

function blindMean<O extends LevelOption>(g: LevelGame<O>, seed: number, o: O, games: number, stream: string): Blind {
  const play = g.blind(seed, o);
  const random = dice(g.game.id, g.game.variantKey(o), seed, stream);
  let won = 0;
  let left = 0;
  for (let i = 0; i < games; i++) {
    const r = play(random);
    if (r.won) won++;
    left += r.left;
  }
  return { won: round(won / games), left: round(left / games) };
}

/** Solves the deal; a line counts only when the real module agrees. */
function proved<O extends LevelOption>(g: LevelGame<O>, seed: number, o: O): Line {
  const r = g.solve(seed, o);
  if (r.status === 'solved' && !wins(g.game, seed, o, r.moves)) throw new Error(`${g.game.id} ${g.game.variantKey(o)} deal ${seed}: the line does not win`);
  return r;
}

const ease = <O extends LevelOption>(g: LevelGame<O>, b: Blind): number => g.ease?.(b) ?? b.won - b.left / g.game.nCards;

/** The next hint as the game screen finds it: the plan it is on, the solver's plan, else the game's own hints. */
export function hintMove<O extends object>(ses: GameSession<O>): Move | null {
  const planned = ses.planHint() ?? ses.goalHint();
  if (planned) return planned;
  const r = ses.game.solve?.(ses.state, ses.opts, { maxNodes: HINT_NODES });
  return (r?.status === 'solved' ? ses.adoptPlan(r.moves) : null) ?? ses.hint();
}

/** Plays a deal by always taking the hint, with the app's default autoplay, until it is won or goes round in circles. */
function followHints<O extends LevelOption>(g: LevelGame<O>, seed: number, o: O): BlindGame {
  const ses = GameSession.deal(g.game, seed, o);
  const seen = new Set<string>();
  while (!ses.state.won && !g.game.isOver?.(ses.state, o)) {
    const key = ses.boardKey();
    if (seen.has(key)) break;
    seen.add(key);
    if (ses.canAutoComplete() && ses.autoComplete()) break;
    const m = (g.hint ?? hintMove)(ses);
    if (!m || !ses.play(m, 'safe')) break;
  }
  return { won: ses.state.won, left: g.left(ses.state, o) };
}

/* ------------------------------------------------------------------ threads */

type Task = { variant: number } & { t: 'measure' | 'verify' | 'report'; seeds: number[] };
type Answer = { rows: Row[] } | { bad: number[] } | { reports: { blind: Blind; hints: BlindGame }[] };

function work<O extends LevelOption>(g: LevelGame<O>, task: Task): Answer {
  const v = g.variants[task.variant] as LevelVariant<O>;
  const o = v.options;
  if (task.t === 'verify') return { bad: task.seeds.filter((n) => proved(g, n, o).status !== 'solved') };
  if (task.t === 'report') return { reports: task.seeds.map((n) => ({ blind: blindMean(g, n, o, REPORT_GAMES, 'report'), hints: followHints(g, n, o) })) };
  return {
    rows: task.seeds.map((n): Row => {
      if (v.candidate && !v.candidate(n)) return { n, s: 'skipped' };
      const s = proved(g, n, o).status;
      return s === 'solved' ? { n, s, ...blindMean(g, n, o, v.games ?? GAMES, 'measure') } : { n, s };
    }),
  };
}

/** Deals per task: few, so that an interrupted run loses little. */
const CHUNK = 10;

async function runAll<A extends Answer>(workers: number, task: Omit<Task, 'seeds'>, seeds: readonly number[], done: (answer: A) => void, until = Infinity): Promise<void> {
  const queue = Array.from({ length: Math.ceil(seeds.length / CHUNK) }, (_, i): Task => ({ ...task, seeds: seeds.slice(i * CHUNK, (i + 1) * CHUNK) }));
  await Promise.all(
    Array.from({ length: Math.min(workers, queue.length) }, async () => {
      const w = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2) });
      try {
        for (let next = queue.shift(); next && performance.now() < until; next = queue.shift()) {
          const answer = once(w, 'message') as Promise<[A]>; // rejects when the worker throws
          w.postMessage(next);
          done((await answer)[0]);
        }
      } finally {
        await w.terminate();
      }
    }),
  );
}

/* ------------------------------------------------------------------ steps */

const minutes = (since: number): string => `${((performance.now() - since) / 60_000).toFixed(1)} min`;
const percent = (x: number): string => `${(100 * x).toFixed(1)} %`;
const mean = (xs: readonly number[]): number => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
/** `n` entries spread evenly over `xs` (all of them when there are fewer). */
const spread = <T>(xs: readonly T[], n: number): T[] => (n >= xs.length ? xs.slice() : Array.from({ length: n }, (_, i) => xs[Math.floor(((i + 0.5) * xs.length) / n)] as T));

export async function run<O extends LevelOption>(g: LevelGame<O>): Promise<void> {
  if (!isMainThread) {
    parentPort?.on('message', (task: Task) => parentPort?.postMessage(work(g, task)));
    return;
  }
  const [step, ...args] = process.argv.slice(3);
  const flag = (name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const id = g.game.id;
  const workers = Number(flag('workers') ?? availableParallelism());
  const folder = flag('work') ?? join(tmpdir(), 'solitaire-levels');
  const t0 = performance.now();
  const until = t0 + 60_000 * Number(flag('minutes') ?? Infinity);
  const key = (v: LevelVariant<O>): string => g.game.variantKey(v.options);
  const only = flag('variant');
  if (only && !g.variants.some((v) => key(v) === only)) throw new Error(`variants: ${g.variants.map(key).join(', ')}`);
  const levels = DEAL_LEVELS.filter((level) => (flag('level') ?? level) === level);
  const chosen = g.variants.map((v, index) => ({ v, index, key: key(v) })).filter((x) => !only || x.key === only);
  const shipped = (variant: string, level: DealLevel): number[] => unpackGaps(g.lists[variant]?.[level] ?? '');

  /** The rows measured so far. The first line of a file names what they were measured with. */
  const head = (v: LevelVariant<O>): string => JSON.stringify({ game: id, version: g.version, games: v.games ?? GAMES });
  const file = (variant: string): string => join(folder, `${id}-${variant}.jsonl`);
  const measured = (v: LevelVariant<O>): Map<number, Row> => {
    const f = file(key(v));
    if (!existsSync(f)) return new Map();
    const lines = readFileSync(f, 'utf8').split('\n').slice(0, -1); // what follows the last line end was cut off
    if (lines[0] !== head(v)) throw new Error(`${f} was measured with ${lines[0]}, not ${head(v)}: remove it or use another --work folder`);
    return new Map(lines.slice(1).flatMap((l) => (JSON.parse(l) as Row[]).map((r) => [r.n, r] as const)));
  };

  if (step === 'measure') {
    mkdirSync(folder, { recursive: true });
    for (const { v, index, key } of chosen) {
      const have = measured(v);
      const todo = Array.from({ length: v.deals }, (_, i) => i + 1).filter((n) => !have.has(n));
      const f = file(key);
      if (!existsSync(f)) appendFileSync(f, `${head(v)}\n`);
      // a line that was cut off ends here, so it is not glued to the next one
      else writeFileSync(f, `${readFileSync(f, 'utf8').split('\n').slice(0, -1).join('\n')}\n`);
      let left = todo.length;
      let said = performance.now();
      await runAll<{ rows: Row[] }>(
        workers,
        { t: 'measure', variant: index },
        todo,
        ({ rows }) => {
          appendFileSync(f, `${JSON.stringify(rows)}\n`);
          left -= rows.length;
          if (performance.now() - said < 60_000) return;
          said = performance.now();
          console.log(`${id} ${key}: ${v.deals - left} of ${v.deals} deals, ${minutes(t0)}`);
        },
        until,
      );
      console.log(`${id} ${key}: ${left ? `stopped at ${v.deals - left} of ${v.deals}, start it again` : `all ${v.deals} deals measured`} (${minutes(t0)})`);
    }
    return;
  }

  if (step === 'write') {
    const lines: string[] = [];
    // a variant that is not measured (here) keeps its shipped lists
    for (const { v, key } of g.variants.map((v) => ({ v, key: g.game.variantKey(v.options) }))) {
      const rows = [...measured(v).values()].filter((r) => r.n <= v.deals).sort((a, b) => a.n - b.n);
      let lists = g.lists[key];
      if (rows.length) {
        if (rows.length < v.deals) throw new Error(`${key}: only ${rows.length} of ${v.deals} deals are measured`);
        const count = (s: Row['s']): number => rows.filter((r) => r.s === s).length;
        const seen = rows.length - count('skipped');
        console.log(`\n${id} ${key}: ${seen} deals looked at: ${(['solved', 'unsolvable', 'unknown'] as const).map((s) => `${s} ${count(s)} (${percent(count(s) / seen)})`).join(', ')}`);
        const ranked = rows.filter((r): r is Row & Blind => r.s === 'solved').sort((a, b) => ease(g, b) - ease(g, a) || a.n - b.n);
        console.log(`  all winnable: blind player wins ${percent(mean(ranked.map((r) => r.won)))}, ${mean(ranked.map((r) => r.left)).toFixed(1)} left`);
        const average = mean(ranked.map((r) => ease(g, r)));
        const bands = v.bands ?? bandsAround(ranked.filter((r) => ease(g, r) > average).length / ranked.length);
        const cut = DEAL_LEVELS.map((level) => {
          const [a, b] = bands[level].map((x) => Math.round(x * ranked.length)) as [number, number];
          const deals = ranked
            .slice(a, b)
            .sort((x, y) => x.n - y.n)
            .slice(0, v.size ?? SIZE);
          if (deals.length < MIN) throw new Error(`${key} ${level}: only ${deals.length} deals`);
          const es = deals.map((r) => ease(g, r));
          console.log(`  ${level} (${bands[level].map(percent).join(' … ')} of the ranking): ${deals.length} deals up to ${deals.at(-1)?.n}; blind ${percent(mean(deals.map((r) => r.won)))}, ${mean(deals.map((r) => r.left)).toFixed(1)} left; ease ${Math.max(...es).toFixed(3)} … ${Math.min(...es).toFixed(3)}`);
          return [level, packGaps(deals.map((r) => r.n))] as const;
        });
        lists = Object.fromEntries(cut) as LevelLists[string];
      }
      if (!lists) continue;
      lines.push(`  // ${g.game.variantLabel(v.options)}: ${DEAL_LEVELS.map((level) => unpackGaps((lists as LevelLists[string])![level]).length.toLocaleString('en')).join(' / ')} deals`);
      lines.push(`  ${/^\w+$/.test(key) ? key : `'${key}'`}: {`, ...DEAL_LEVELS.map((level) => `    ${level}: '${(lists as LevelLists[string])![level]}',`), '  },');
    }
    writeFileSync(
      resolve(process.cwd(), `src/games/${id}/deals/levels-list.ts`),
      `/**
 * GENERATED by scripts/deals/ (npm run deals:levels -- ${id} write), do not edit. Deal numbers per
 * variant (variantKey) and level, as gaps (engine/deal-list.ts). Every deal was won through the real
 * rules of exactly that variant; the level says how a simple blind player does with it.
 */

import type { LevelLists } from '../../level-lists';

export const LEVELS: LevelLists = {
${lines.join('\n')}
};
`,
    );
    console.log(`\nsrc/games/${id}/deals/levels-list.ts written. Now: fixture, verify, report`);
    return;
  }

  if (step === 'fixture') {
    const sample = Object.fromEntries(
      g.variants.map(({ options: o }) => {
        const variant = g.game.variantKey(o);
        const lines = (level: DealLevel): Record<number, string> =>
          Object.fromEntries(
            spread(shipped(variant, level), 5).map((n) => {
              const r = proved(g, n, o);
              if (r.status !== 'solved') throw new Error(`no line for ${n} ${variant}`);
              return [n, encodeLine(g.game, n, o, r.moves)];
            }),
          );
        return [variant, Object.fromEntries(DEAL_LEVELS.map((level) => [level, lines(level)]))];
      }),
    );
    writeFileSync(resolve(process.cwd(), `tests/fixtures/levels-${id}.json`), `${JSON.stringify(sample, null, 1)}\n`);
    console.log(`tests/fixtures/levels-${id}.json written`);
    return;
  }

  if (step === 'verify') {
    for (const { index, key } of chosen)
      for (const level of levels) {
        const seeds = shipped(key, level);
        const bad: number[] = [];
        await runAll<{ bad: number[] }>(workers, { t: 'verify', variant: index }, seeds, (a) => bad.push(...a.bad));
        console.log(`${id} ${key} ${level}: ${seeds.length - bad.length} of ${seeds.length} solved again and replayed${bad.length ? `, NOT: ${bad.join(' ')}` : ''} (${minutes(t0)})`);
        if (bad.length || !seeds.length) process.exitCode = 1;
      }
    return;
  }

  if (step === 'report') {
    const size = Number(flag('sample') ?? Infinity);
    console.log(`${id}: blind player (${REPORT_GAMES} new games per deal) and hint follower (1 game per deal)`);
    for (const { index, key } of chosen)
      for (const level of levels) {
        const seeds = spread(shipped(key, level), size);
        const all: { blind: Blind; hints: BlindGame }[] = [];
        await runAll<{ reports: typeof all }>(workers, { t: 'report', variant: index }, seeds, (a) => all.push(...a.reports));
        const blind = `blind ${percent(mean(all.map((r) => r.blind.won)))} won, ${mean(all.map((r) => r.blind.left)).toFixed(1)} left`;
        const hints = `hints ${percent(mean(all.map((r) => Number(r.hints.won))))} won, ${mean(all.map((r) => r.hints.left)).toFixed(1)} left`;
        console.log(`${key} ${level}: ${seeds.length} deals; ${blind}; ${hints} (${minutes(t0)})`);
      }
    return;
  }
  throw new Error('steps: measure, write, fixture, verify, report (scripts/deals/frame.ts)');
}
