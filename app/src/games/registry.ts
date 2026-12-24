/**
 * Game registry. Each entry lazy-loads its module so every game is its own chunk
 * (still precached by the service worker, so all games work offline).
 */

import type { AnyGameModule, GameShelf } from './types';
import { freecellShelf } from './freecell/shelf';
import { golfShelf } from './golf/shelf';
import { klondikeShelf } from './klondike/shelf';
import { pyramidShelf } from './pyramid/shelf';
import { spiderShelf } from './spider/shelf';
import { tripeaksShelf } from './tripeaks/shelf';
import { yukonShelf } from './yukon/shelf';

/**
 * A new game appears on the launcher with one entry here: its tile (art, description, win
 * rate from the stats) and, while a game of it runs, the "Weiterspielen" card with a preview.
 */
export interface GameEntry {
  id: string;
  /** German title for the launcher (duplicated here so the launcher needs no chunk). */
  title: string;
  /** Launcher data that must not need the module (sync; see GameShelf). */
  shelf: GameShelf;
  /** Launcher section: 'classic' ("Klassiker") or 'quick' ("Schnelle Spiele"); absent = 'classic'. */
  group?: 'classic' | 'quick';
  load: () => Promise<AnyGameModule>;
}

export const GAMES: readonly GameEntry[] = [
  { id: 'klondike', title: 'Klondike', shelf: klondikeShelf, load: () => import('./klondike').then((m) => m.klondike) },
  { id: 'freecell', title: 'FreeCell', shelf: freecellShelf, load: () => import('./freecell').then((m) => m.freecell) },
  { id: 'spider', title: 'Spider', shelf: spiderShelf, load: () => import('./spider').then((m) => m.spider) },
  { id: 'yukon', title: 'Yukon', shelf: yukonShelf, load: () => import('./yukon').then((m) => m.yukon) },
  { id: 'tripeaks', title: 'TriPeaks', shelf: tripeaksShelf, group: 'quick', load: () => import('./tripeaks').then((m) => m.tripeaks) },
  { id: 'golf', title: 'Golf', shelf: golfShelf, group: 'quick', load: () => import('./golf').then((m) => m.golf) },
  { id: 'pyramid', title: 'Pyramide', shelf: pyramidShelf, group: 'quick', load: () => import('./pyramid').then((m) => m.pyramid) },
];

export function findGame(id: string): GameEntry | undefined {
  return GAMES.find((g) => g.id === id);
}

export async function loadGame(id: string): Promise<AnyGameModule> {
  const e = findGame(id);
  if (!e) throw new Error(`Unknown game '${id}'`);
  return e.load();
}
