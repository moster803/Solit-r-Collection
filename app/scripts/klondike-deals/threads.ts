/** Worker threads for the scripts of this folder. The bundle (run.mjs) is one file, so the worker runs the script that calls this. */

import { once } from 'node:events';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

/** Runs tasks on all cores (or `workers` of them); `more` is asked for the next one until it has none. */
export async function runAll<Task, Done>(more: () => Task | null, done: (d: Done) => void, workers = availableParallelism()): Promise<void> {
  const threads = Array.from({ length: workers }, async () => {
    const w = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2) });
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
