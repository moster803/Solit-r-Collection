/**
 * Game registry. Each entry lazy-loads its module so every game is its own chunk
 * (still precached by the service worker, so all games work offline).
 */

import type { AnyGameModule } from './types';

export interface GameEntry {
  id: string;
  /** German title for the launcher (duplicated here so the launcher needs no chunk). */
  title: string;
  load: () => Promise<AnyGameModule>;
}

export const GAMES: readonly GameEntry[] = [
  { id: 'klondike', title: 'Klondike', load: () => import('./klondike').then((m) => m.klondike) },
];

export function findGame(id: string): GameEntry | undefined {
  return GAMES.find((g) => g.id === id);
}

export async function loadGame(id: string): Promise<AnyGameModule> {
  const e = findGame(id);
  if (!e) throw new Error(`Unknown game '${id}'`);
  return e.load();
}
