/**
 * Solver worker (module worker, vite `worker.format: 'es'`): runs a game's pure `solve()`
 * off the main thread, so hints never block input or animations. Created lazily by
 * client.ts; one request is answered per message, in order.
 */

import { loadGame } from '../games/registry';
import type { AnyGameModule } from '../games/types';
import { runSolveRequest, type SolveRequest, type SolveResponse } from './protocol';

/** The part of the worker global this file uses (the app's tsconfig has DOM libs, not WebWorker). */
interface SolverScope {
  postMessage(data: unknown): void;
  onmessage: ((e: MessageEvent<unknown>) => void) | null;
}

const scope = self as unknown as SolverScope;
const modules = new Map<string, Promise<AnyGameModule>>();

function load(id: string): Promise<AnyGameModule> {
  let p = modules.get(id);
  if (!p) {
    p = loadGame(id);
    modules.set(id, p);
    p.catch(() => modules.delete(id));
  }
  return p;
}

scope.onmessage = (e) => {
  const req = e.data as SolveRequest;
  void runSolveRequest(req, load).then((result) => {
    const res: SolveResponse = { id: req.id, result };
    scope.postMessage(res);
  });
};
