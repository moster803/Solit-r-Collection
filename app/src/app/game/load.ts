/**
 * A game as its screen needs it. Klondike comes with its lists of solvable deals, a chunk of its
 * own: not through the registry, because the solver worker bundles the registry a second time.
 */

import { loadGame } from '../../games/registry';
import type { AnyGameModule } from '../../games/types';

export function loadForPlay(id: string): Promise<AnyGameModule> {
  if (id !== 'klondike') return loadGame(id);
  // without the lists (they could not be loaded) Klondike still plays, as with the choice off
  return import('../../games/klondike/play').then((m) => m.klondike as AnyGameModule).catch(() => loadGame(id));
}

/** The challenge of a calendar day ("Tagesaufgabe") as the game screen plays it. */
export interface DailyPlay {
  day: string;
  seed: number;
  /** The options of a challenge from the player's settings of the game. */
  options(raw: unknown): object;
}

/** The game and deal of a day ('YYYY-MM-DD'), or null when there is none for it. Rejects when the chunk cannot load. */
export async function loadDaily(day: string): Promise<{ game: AnyGameModule; daily: DailyPlay } | null> {
  const { dailyKlondike } = await import('../../games/klondike/daily');
  const seed = dailyKlondike.deal(day);
  return seed === null ? null : { game: dailyKlondike.game as AnyGameModule, daily: { day, seed, options: dailyKlondike.options } };
}
