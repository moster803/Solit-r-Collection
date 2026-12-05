/**
 * Solver client: asks the solver worker (worker.ts) for a solution, with a budget.
 *
 * - One worker, created lazily on the first request and kept for the next ones.
 * - `cancel()` terminates the worker (a running search cannot be interrupted otherwise) and
 *   settles every pending request as `unknown`; the next request creates a new worker.
 * - No Worker (old browser, node tests) or a worker that fails to load: the request runs on
 *   the main thread after a `setTimeout(0)`, with a small budget (≤ 20 000 nodes, 250 ms)
 *   so it never freezes the page.
 */

import { cloneState, serializeState, type GameState } from '../engine/state';
import type { AnyGameModule, SolveBudget, SolveResult } from '../games/types';
import { UNKNOWN, type SolveRequest, type SolveResponse } from './protocol';

export interface SolverClient {
  solve(game: AnyGameModule, opts: object, state: GameState, budget: SolveBudget): Promise<SolveResult>;
  /** Drops every pending request (they resolve as `unknown`) and stops the running search. */
  cancel(): void;
  /** cancel() and never create a worker again. */
  dispose(): void;
}

/** Budget of the main-thread fallback (a blocking search must stay short). */
export const FALLBACK_BUDGET: Required<SolveBudget> = { maxNodes: 20_000, maxMs: 250 };

export type WorkerFactory = () => Worker;

/** The real worker (Vite bundles it as its own module chunk; the service worker precaches it). */
const defaultFactory = (): WorkerFactory | null =>
  typeof Worker === 'function' ? () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) : null;

interface Pending {
  resolve: (r: SolveResult) => void;
  /** Runs the request on the main thread (worker failed). */
  fallback: () => void;
}

/** Main-thread solve with the fallback budget. Never throws. */
function solveHere(game: AnyGameModule, opts: object, state: GameState, budget: SolveBudget): SolveResult {
  if (!game.solve) return UNKNOWN;
  try {
    const b: SolveBudget = { maxNodes: Math.min(budget.maxNodes, FALLBACK_BUDGET.maxNodes), maxMs: Math.min(budget.maxMs ?? Infinity, FALLBACK_BUDGET.maxMs) };
    return game.solve(state, opts, b);
  } catch {
    return UNKNOWN;
  }
}

export function createSolverClient(factory: WorkerFactory | null = defaultFactory()): SolverClient {
  let worker: Worker | null = null;
  /** The worker could not be created or failed to load: main thread from now on. */
  let broken = factory === null;
  let disposed = false;
  let nextId = 1;
  const pending = new Map<number, Pending>();
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  const kill = (): void => {
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    worker = null;
  };

  const getWorker = (): Worker | null => {
    if (worker || broken || disposed || !factory) return worker;
    try {
      const w = factory();
      w.onmessage = (e: MessageEvent<unknown>) => {
        const d = e.data as SolveResponse;
        const p = pending.get(d.id);
        if (!p) return;
        pending.delete(d.id);
        p.resolve(d.result);
      };
      // e.g. a browser without module workers: finish the waiting requests on the main thread
      w.onerror = (e: ErrorEvent) => {
        e.preventDefault();
        broken = true;
        kill();
        const waiting = [...pending.values()];
        pending.clear();
        for (const p of waiting) p.fallback();
      };
      worker = w;
    } catch {
      broken = true;
    }
    return worker;
  };

  const runFallback = (id: number, game: AnyGameModule, opts: object, state: GameState, budget: SolveBudget, resolve: (r: SolveResult) => void): void => {
    const timer = setTimeout(() => {
      timers.delete(id);
      resolve(solveHere(game, opts, state, budget));
    }, 0);
    timers.set(id, timer);
    pending.set(id, { resolve, fallback: () => undefined });
  };

  const cancel = (): void => {
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    if (pending.size) kill();
    const waiting = [...pending.values()];
    pending.clear();
    for (const p of waiting) p.resolve(UNKNOWN);
  };

  return {
    solve(game, opts, state, budget) {
      if (disposed || !game.solve) return Promise.resolve(UNKNOWN);
      const id = nextId++;
      return new Promise<SolveResult>((resolve) => {
        const done = (r: SolveResult): void => {
          pending.delete(id);
          resolve(r);
        };
        const w = getWorker();
        if (!w) {
          runFallback(id, game, opts, cloneState(state), budget, done);
          return;
        }
        const snapshot = cloneState(state);
        pending.set(id, { resolve: done, fallback: () => runFallback(id, game, opts, snapshot, budget, done) });
        const req: SolveRequest = { id, game: game.id, opts, state: serializeState(state), budget };
        try {
          w.postMessage(req);
        } catch {
          // e.g. options that cannot be cloned: answer on the main thread
          pending.get(id)?.fallback();
        }
      });
    },
    cancel,
    dispose() {
      cancel();
      disposed = true;
      kill();
    },
  };
}
