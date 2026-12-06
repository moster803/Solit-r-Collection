/**
 * Launcher data shaping (DOM-free, unit-tested in tests/unit/launcher.test.ts): which game the
 * "Weiterspielen" card shows, and the numbers on a game tile.
 */

import type { GameEntry } from '../../games/registry';
import type { GameShelf } from '../../games/types';
import type { SaveSummary } from '../../persist/savegame';
import { totals, type StatsData } from '../../stats/stats';
import { formatDealNumber } from '../../engine/rng';
import { t } from '../i18n';

export interface TileStats {
  /** Finished games (won or not); the game still running is not one of them. */
  played: number;
  won: number;
  /** Whole percent of finished games won; null before the first finished game. */
  ratePct: number | null;
  bestTimeMs: number | null;
  /** Current winning streak (the best of the variants). */
  streak: number;
}

/**
 * Totals over all variants of a game (incl. games taken over from the old app). The
 * statistics count a game from its first move, so a running game is already in `played`
 * as "not won": without `running` the very first game would show "0 % gewonnen" while it
 * is still being played.
 */
export function tileStats(data: StatsData, gameId: string, running = false): TileStats {
  const t = totals(data, gameId);
  const played = Math.max(0, t.played - (running ? 1 : 0));
  const won = Math.min(t.won, played);
  return { played, won, ratePct: played ? Math.round((100 * won) / played) : null, bestTimeMs: t.bestTimeMs, streak: t.streak };
}

/**
 * A saved board the preview may draw: exactly `nCards` face flags, and every card id
 * 0…nCards−1 in exactly one pile. Anything else (a damaged or foreign save) gets no picture,
 * so a broken save can never make the launcher slow or show absurd numbers.
 */
export function boardFits(board: { piles: Record<string, readonly number[]>; faceUp: string }, nCards: number): boolean {
  if (board.faceUp.length !== nCards) return false;
  const seen = new Uint8Array(nCards);
  let n = 0;
  for (const pile of Object.values(board.piles)) {
    if (n + pile.length > nCards) return false;
    for (const c of pile) {
      if (!Number.isInteger(c) || c < 0 || c >= nCards || seen[c]) return false;
      seen[c] = 1;
      n++;
    }
  }
  return n === nCards;
}

/** A game that can be continued: at least one move made and not won yet. */
export const isResumable = (s: SaveSummary | null): s is SaveSummary => !!s && s.started && !s.won;

export interface ContinueInfo {
  entry: GameEntry;
  save: SaveSummary;
  /**
   * Variant label of the SAVED game ("1 Karte", "3 Karten" …), not of the current settings; for
   * numbered deals the deal like the HUD tag ("Nr. 617", "Nr. 617 · 3 Zellen").
   */
  variant: string;
}

/** The game for the "Weiterspielen" card: the most recently saved resumable game. */
export function pickContinue(entries: readonly GameEntry[], peek: (id: string) => SaveSummary | null): ContinueInfo | null {
  let best: ContinueInfo | null = null;
  for (const entry of entries) {
    const save = peek(entry.id);
    if (!isResumable(save)) continue;
    if (best && best.save.savedAt >= save.savedAt) continue;
    let variant = '';
    try {
      variant = entry.shelf.variantLabel(save.opts);
      const n = entry.shelf.numbered;
      if (n) {
        const tag = t.hud.dealTag(formatDealNumber(save.seed));
        variant = n.isDefaultVariant(save.opts) ? tag : `${tag} · ${variant}`;
      }
    } catch {
      /* broken options: no label */
    }
    best = { entry, save, variant };
  }
  return best;
}

export interface HeroProgress {
  /** Whole percent for the meter. */
  pct: number;
  /** "26 von 52 Karten abgelegt" / "3 von 8 Folgen fertig". */
  text: string;
}

/**
 * Progress line of the "Weiterspielen" card from the preview's counts: cards on the foundations
 * of all cards on the board (default), or finished 13-card runs of nCards / 13
 * (`GameShelf.progressUnit` 'run', Spider). Null when the board is empty.
 */
export function heroProgress(shelf: Pick<GameShelf, 'nCards' | 'progressUnit'>, m: { foundationCards: number; totalCards: number }): HeroProgress | null {
  if (m.totalCards <= 0) return null;
  const L = t.launcher;
  if (shelf.progressUnit === 'run') {
    const total = Math.floor(shelf.nCards / 13);
    const done = Math.min(total, Math.floor(m.foundationCards / 13));
    return { pct: total ? Math.round((100 * done) / total) : 0, text: L.progressRuns(done, total) };
  }
  return { pct: Math.round((100 * m.foundationCards) / m.totalCards), text: L.progress(m.foundationCards, m.totalCards) };
}
