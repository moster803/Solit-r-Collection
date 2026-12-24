/**
 * A game as its screen needs it: with its lists of deals (levels, Klondike also the solvable ones), a
 * chunk per game (`games/<id>/play.ts`). Not through the registry, because the start page would pay
 * for them and the solver worker bundles the registry a second time.
 */

import type { DealLevel } from '../../games/level';
import { loadGame } from '../../games/registry';
import type { AnyGameModule } from '../../games/types';

const PLAY: Readonly<Record<string, () => Promise<AnyGameModule>>> = {
  klondike: () => import('../../games/klondike/play').then((m) => m.klondike),
  freecell: () => import('../../games/freecell/play').then((m) => m.freecell),
  spider: () => import('../../games/spider/play').then((m) => m.spider),
  yukon: () => import('../../games/yukon/play').then((m) => m.yukon),
  tripeaks: () => import('../../games/tripeaks/play').then((m) => m.tripeaks),
  golf: () => import('../../games/golf/play').then((m) => m.golf),
  pyramid: () => import('../../games/pyramid/play').then((m) => m.pyramid),
};

export function loadForPlay(id: string): Promise<AnyGameModule> {
  const play = PLAY[id];
  // without the lists (they could not be loaded) the game still plays, as with "Zufällig"
  return play ? play().catch(() => loadGame(id)) : loadGame(id);
}

/** The challenge of a calendar day ("Tagesaufgabe") as the game screen plays it. */
export interface DailyPlay {
  day: string;
  level: DealLevel;
  seed: number;
  /** The options of a challenge from the player's settings of the game. */
  options(raw: unknown): object;
}

/** The game and deal of a day ('YYYY-MM-DD') in a level, or null when there is none for it. Rejects when the chunk cannot load. */
export async function loadDaily(day: string, level: DealLevel): Promise<{ game: AnyGameModule; daily: DailyPlay } | null> {
  const { dailyKlondike } = await import('../../games/klondike/daily');
  const seed = dailyKlondike.deal(day, level);
  return seed === null ? null : { game: dailyKlondike.game as AnyGameModule, daily: { day, level, seed, options: dailyKlondike.options } };
}
