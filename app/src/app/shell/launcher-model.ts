/**
 * Launcher data shaping (DOM-free, unit-tested in tests/unit/launcher.test.ts): which game the
 * "Weiterspielen" card shows, and the numbers on a game tile.
 */

import type { GameEntry } from '../../games/registry';
import type { DealLevel } from '../../games/level';
import type { GameShelf } from '../../games/types';
import type { DailySave } from '../../daily/store';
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
  /** Result games only (GameShelf.result): the best result over all variants, or null. */
  bestResult?: number | null;
  /** Result games only: the lowest round total (Golf), or null. */
  bestRound?: number | null;
}

/**
 * Totals over all variants of a game (incl. games taken over from the old app). The
 * statistics count a game from its first move, so a running game is already in `played`
 * as "not won": without `running` the very first game would show "0 % gewonnen" while it
 * is still being played. `running` may be a number: Klondike can have a game of its own and a
 * "Tagesaufgabe" running.
 */
export function tileStats(data: StatsData, gameId: string, running: boolean | number = false, result?: GameShelf['result']): TileStats {
  const t = totals(data, gameId, result === 'left');
  const played = Math.max(0, t.played - Number(running));
  const won = Math.min(t.won, played);
  return {
    played,
    won,
    ratePct: played ? Math.round((100 * won) / played) : null,
    bestTimeMs: t.bestTimeMs,
    streak: t.streak,
    ...(result ? { bestResult: t.bestResult, bestRound: t.bestRound } : {}),
  };
}

/**
 * The small lines under a tile's win rate. Other games: the best time and a streak of 2 or more
 * (at most two). Result games (GameShelf.result) are played for their result, and their tiles are
 * narrow (two per row on a phone): exactly one line, the first of "Rekord 1.240 Punkte" /
 * "Bestes Ergebnis −2", "Beste Runde 21", a streak of 2 or more; never a best time (review D1).
 */
export function tileExtras(st: TileStats, result?: GameShelf['result']): string[] {
  const L = t.launcher;
  const out: string[] = [];
  if (result) {
    if (st.bestResult != null) out.push(result === 'left' ? L.bestLeft(st.bestResult) : L.bestPoints(st.bestResult));
    else if (st.bestRound != null) out.push(L.bestRound(st.bestRound));
    else if (st.streak >= 2) out.push(L.streak(st.streak));
    return out;
  }
  if (st.bestTimeMs !== null) out.push(L.bestTime(st.bestTimeMs));
  if (st.streak >= 2) out.push(L.streak(st.streak));
  return out.slice(0, 2);
}

/**
 * A result game without a win yet but with a result ("Rekord 810 Punkte", "Bestes Ergebnis 7",
 * "Beste Runde 21"): that result leads the tile, the win rate takes second place (a big "0 %"
 * first says nothing about how the player is doing). [text before, number, text after], or null
 * (normal tile: the win rate leads). The same one extra as `tileExtras`, never a second one.
 */
export function tileLead(st: TileStats, result?: GameShelf['result']): readonly [string, string, string] | null {
  if (!result || st.won > 0 || st.played <= 0) return null;
  const L = t.launcher;
  if (st.bestResult != null) return result === 'left' ? L.bestLeftParts(st.bestResult) : L.bestPointsParts(st.bestResult);
  if (st.bestRound != null) return L.bestRoundParts(st.bestRound);
  return null;
}

/** Launcher sections (GameEntry.group, absent = 'classic'), in registry order; empty groups are left out. */
export function launcherSections(entries: readonly GameEntry[]): { group: 'classic' | 'quick'; entries: GameEntry[] }[] {
  const classic = entries.filter((e) => (e.group ?? 'classic') === 'classic');
  const quick = entries.filter((e) => e.group === 'quick');
  return [
    ...(classic.length ? [{ group: 'classic' as const, entries: classic }] : []),
    ...(quick.length ? [{ group: 'quick' as const, entries: quick }] : []),
  ];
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
   * numbered deals the deal like the HUD tag ("Nr. 617", "Nr. 617 · 3 Zellen"); a "Tagesaufgabe" with
   * its level ("1 Karte · Mittel", in the HUD tag's order). A normal game's level stays out: only its lists know it for sure.
   */
  variant: string;
  /** The game is the "Tagesaufgabe" of this day (then `entry` is its game, whose own game may run too). */
  day?: string;
  level?: DealLevel;
}

function savedVariant(entry: GameEntry, save: SaveSummary): string {
  try {
    const variant = entry.shelf.variantLabel(save.opts);
    const n = entry.shelf.numbered;
    if (!n) return variant;
    const tag = t.hud.dealTag(formatDealNumber(save.seed));
    return n.isDefaultVariant(save.opts) ? tag : `${tag} · ${variant}`;
  } catch {
    return ''; // broken options: no label
  }
}

/**
 * The game for the "Weiterspielen" card: the most recently saved resumable game, be it a game's own
 * or the running "Tagesaufgabe" (`daily`, src/daily/store.ts runningDaily).
 */
export function pickContinue(entries: readonly GameEntry[], peek: (id: string) => SaveSummary | null, daily: DailySave | null = null): ContinueInfo | null {
  let best: ContinueInfo | null = null;
  for (const entry of entries) {
    const save = peek(entry.id);
    if (!isResumable(save)) continue;
    if (best && best.save.savedAt >= save.savedAt) continue;
    best = { entry, save, variant: savedVariant(entry, save) };
  }
  const entry = daily && entries.find((e) => e.id === daily.game);
  if (entry && !(best && best.save.savedAt >= daily.savedAt)) best = { entry, save: daily, variant: `${savedVariant(entry, daily)} · ${t.level.names[daily.level]}`, day: daily.day, level: daily.level };
  return best;
}

export interface HeroProgress {
  /** Whole percent for the meter. */
  pct: number;
  /** "26 von 52 Karten abgelegt" / "3 von 8 Folgen fertig" / "12 von 28 Karten abgeräumt". */
  text: string;
}

/**
 * Progress line of the "Weiterspielen" card from the preview's counts: cards on the foundations
 * of all cards on the board (default), finished 13-card runs of nCards / 13
 * (`GameShelf.progressUnit` 'run', Spider), or cards cleared from the tableau of the
 * `tableauCards` dealt there ('cleared': TriPeaks, Golf, Pyramide). Null when the board is empty.
 */
export function heroProgress(
  shelf: Pick<GameShelf, 'nCards' | 'progressUnit' | 'tableauCards'>,
  m: { foundationCards: number; totalCards: number; tableauCards?: number },
): HeroProgress | null {
  if (m.totalCards <= 0) return null;
  const L = t.launcher;
  if (shelf.progressUnit === 'cleared' && shelf.tableauCards && m.tableauCards !== undefined) {
    const total = shelf.tableauCards;
    const done = Math.max(0, Math.min(total, total - m.tableauCards));
    return { pct: Math.round((100 * done) / total), text: L.progressCleared(done, total) };
  }
  if (shelf.progressUnit === 'run') {
    const total = Math.floor(shelf.nCards / 13);
    const done = Math.min(total, Math.floor(m.foundationCards / 13));
    return { pct: total ? Math.round((100 * done) / total) : 0, text: L.progressRuns(done, total) };
  }
  return { pct: Math.round((100 * m.foundationCards) / m.totalCards), text: L.progress(m.foundationCards, m.totalCards) };
}
