/**
 * "Tagesaufgabe": Klondike with the deal of a calendar day. A chunk of its own (it brings the list of
 * daily deals), loaded when a challenge is opened, never by the start page.
 */

import { dailyDeal } from './deals/daily';
import { klondike, normalizeOptions, type KlondikeOptions } from './index';

export const dailyKlondike = {
  game: klondike,
  deal: dailyDeal,
  /**
   * The player's draw mode and scoring; the stock may always be turned over as often as needed, the
   * only rule the deals are proved solvable for. "Nur lösbare Spiele" has no say: the deal is fixed.
   */
  options: (raw: unknown): KlondikeOptions => {
    const { draw, scoring } = normalizeOptions(raw);
    return { draw, passes: 'unlimited', scoring };
  },
};
