/**
 * Migration 001: import the legacy single-file Klondike data.
 *
 * Legacy keys (un-prefixed, written by klondike/index.html):
 *   klondike.game  = { S: {seed,draw,stock,waste,f[4],t[7],up[52],moves,time(s),counted,won},
 *                      hist: [JSON string of {stock,waste,f,t,up,moves}, …] (≤150) , v? }
 *   klondike.stats = { played, won, best (seconds, 0 = none), streak, bestStreak }
 *   klondike.pref  = { draw: 1 | 3 }
 *
 * The legacy keys are only READ, never changed or deleted (rollback stays possible).
 * Card ids are identical, so the board converts 1:1; the seed and deal version 1 are
 * kept so "Partie neu starten" deals the same game. Legacy undo snapshots become
 * 'restore' undo entries (invalid ones are dropped). Legacy stats are not split by draw
 * mode, so they go into the 'legacy' bucket — except the current winning streak, which
 * continues in the draw mode the player keeps playing (running game, else preference).
 *
 * Idempotent: every target key is only written if it does not exist yet.
 */

import { isValidSeed } from '../../engine/rng';
import { deserializeState, serializeState, type GameState, type SerializedState } from '../../engine/state';
import { klondike, type KlondikeOptions } from '../../games/klondike';
import { FOUNDATIONS, PILE_IDS, RECYCLES, TABLEAU } from '../../games/klondike/rules';
import { LEGACY_VARIANT, STATS_KEY, bucket, emptyStats, normalizeVariant, validateStats } from '../../stats/stats';
import { SETTINGS_KEY, defaultSettings, validateSettings } from '../../settings/settings';
import { readForeignJSON } from '../kv';
import type { Migration, MigrationContext } from '../schema';
import { gameKey, type SavedGame } from '../savegame';

export const LEGACY_GAME_KEY = 'klondike.game';
export const LEGACY_STATS_KEY = 'klondike.stats';
export const LEGACY_PREF_KEY = 'klondike.pref';
/** Legacy saves kept at most this many undo snapshots. */
export const LEGACY_MAX_UNDO = 150;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const intArr = (x: unknown): number[] | null => (Array.isArray(x) && x.every((c) => Number.isInteger(c)) ? (x as number[]) : null);

/**
 * Converts a legacy board object ({stock,waste,f,t,up,moves[,time,counted,won]}) into a
 * validated GameState, or null.
 */
export function legacyBoardToState(b: unknown): GameState | null {
  if (!isObj(b)) return null;
  const stock = intArr(b.stock);
  const waste = intArr(b.waste);
  if (!stock || !waste || !Array.isArray(b.f) || b.f.length !== 4 || !Array.isArray(b.t) || b.t.length !== 7) return null;
  if (!Array.isArray(b.up) || b.up.length !== 52) return null;
  const piles: Record<string, number[]> = { stock, waste };
  for (let i = 0; i < 4; i++) {
    const p = intArr(b.f[i]);
    if (!p) return null;
    piles[FOUNDATIONS[i] as string] = p;
  }
  for (let i = 0; i < 7; i++) {
    const p = intArr(b.t[i]);
    if (!p) return null;
    piles[TABLEAU[i] as string] = p;
  }
  const ser: SerializedState = {
    piles,
    faceUp: b.up.map((u) => (u ? '1' : '0')).join(''),
    counters: { [RECYCLES]: 0 },
    moves: Number.isInteger(b.moves) && (b.moves as number) >= 0 ? (b.moves as number) : 0,
    timeMs: typeof b.time === 'number' && b.time >= 0 ? Math.round(b.time * 1000) : 0,
    started: b.counted === true,
    won: b.won === true,
  };
  const s = deserializeState(ser, { nCards: 52, pileIds: PILE_IDS });
  if (!s) return null;
  return klondike.validateState?.(s, klondike.defaultOptions) ? s : null;
}

export interface ConvertedLegacyGame {
  saved: SavedGame;
  /** Number of legacy undo snapshots that survived validation. */
  undoKept: number;
}

/** Converts the parsed `klondike.game` value into a v1 save, or null if unusable/finished. */
export function convertLegacyGame(raw: unknown, now: number): ConvertedLegacyGame | null {
  if (!isObj(raw) || !isObj(raw.S)) return null;
  const S = raw.S;
  if (S.won === true || !isValidSeed(S.seed) || (S.draw !== 1 && S.draw !== 3)) return null;
  const state = legacyBoardToState(S);
  if (!state) return null;
  const opts: KlondikeOptions = { draw: S.draw, passes: 'unlimited', scoring: 'none' };

  // Undo snapshots: keep the newest contiguous run of valid ones.
  const hist = Array.isArray(raw.hist) ? raw.hist.slice(-LEGACY_MAX_UNDO) : [];
  const snaps: SerializedState[] = [];
  for (let i = hist.length - 1; i >= 0; i--) {
    let parsed: unknown;
    try {
      parsed = typeof hist[i] === 'string' ? JSON.parse(hist[i] as string) : hist[i];
    } catch {
      break;
    }
    const st = legacyBoardToState(parsed);
    if (!st) break;
    st.timeMs = 0;
    st.started = false;
    snaps.unshift(serializeState(st));
  }

  const snapshot = serializeState(state);
  const saved: SavedGame = {
    v: 1,
    game: 'klondike',
    rulesVersion: klondike.rulesVersion,
    dealVersion: 1,
    seed: S.seed,
    opts,
    base: snapshot,
    log: [],
    redo: [],
    snapshot,
    // Legacy `replay` = a restarted deal: it must not set best time / fewest moves.
    flags: { restarted: S.replay === true, counted: S.counted === true },
    savedAt: now,
  };
  if (snaps.length) saved.legacy = snaps;
  return { saved, undoKept: snaps.length };
}

/** Draw-mode bucket the player continues in: the running game's, else the legacy preference. */
function continuingVariant(ctx: MigrationContext, running: { variant: string } | null): string {
  if (running) return running.variant;
  const pref = readForeignJSON(ctx.legacy, LEGACY_PREF_KEY);
  const draw = isObj(pref) && pref.draw === 3 ? 3 : 1;
  return klondike.variantKey({ ...klondike.defaultOptions, draw });
}

function migrateStats(ctx: MigrationContext, gameCounted: { variant: string } | null, running: { variant: string } | null): void {
  const raw = readForeignJSON(ctx.legacy, LEGACY_STATS_KEY);
  if (!isObj(raw)) return;
  const data = ctx.kv.get(STATS_KEY, validateStats) ?? emptyStats();
  if (data.games.klondike?.[LEGACY_VARIANT]) {
    ctx.log.push('stats: legacy bucket exists, skipped');
    return;
  }
  const best = typeof raw.best === 'number' && raw.best > 0 ? Math.round(raw.best * 1000) : null;
  const v = normalizeVariant({ played: raw.played, won: raw.won, streak: raw.streak, bestStreak: raw.bestStreak, bestTimeMs: best });
  // The running legacy game is already included in `played`. It continues as a normal
  // game in its draw-mode bucket, so move that one count over (totals stay exact).
  if (gameCounted && v.played > v.won) {
    v.played--;
    bucket(data, 'klondike', gameCounted.variant).played++;
  }
  // The current winning streak continues in the draw mode the player keeps playing, so a
  // later abandoned or won game there ends or extends it. (Left in the legacy bucket it
  // would never change again, yet "Gesamt" shows the highest streak of any bucket.)
  if (v.streak > 0) {
    const target = bucket(data, 'klondike', continuingVariant(ctx, running));
    target.streak = Math.max(target.streak, v.streak);
    target.bestStreak = Math.max(target.bestStreak, target.streak);
    v.streak = 0;
  }
  (data.games.klondike ??= {})[LEGACY_VARIANT] = v;
  ctx.kv.set(STATS_KEY, data);
  ctx.log.push(`stats: imported played=${v.played} won=${v.won}`);
}

function migratePref(ctx: MigrationContext): void {
  const raw = readForeignJSON(ctx.legacy, LEGACY_PREF_KEY);
  if (!isObj(raw) || (raw.draw !== 1 && raw.draw !== 3)) return;
  const settings = ctx.kv.get(SETTINGS_KEY, validateSettings) ?? defaultSettings();
  const k = (settings.games.klondike ??= {});
  if (k.draw !== undefined) return;
  k.draw = raw.draw;
  ctx.kv.set(SETTINGS_KEY, settings);
  ctx.log.push(`pref: draw=${raw.draw}`);
}

export const migration001LegacyKlondike: Migration = {
  id: '001-legacy-klondike',
  to: 1,
  run(ctx) {
    let gameCounted: { variant: string } | null = null;
    let running: { variant: string } | null = null;
    const rawGame = readForeignJSON(ctx.legacy, LEGACY_GAME_KEY);
    if (rawGame !== undefined && !ctx.kv.has(gameKey('klondike'))) {
      const conv = convertLegacyGame(rawGame, ctx.now);
      if (conv) {
        ctx.kv.set(gameKey('klondike'), conv.saved);
        running = { variant: klondike.variantKey(conv.saved.opts as KlondikeOptions) };
        if (conv.saved.flags.counted) gameCounted = running;
        ctx.log.push(`game: imported (undo ${conv.undoKept})`);
      } else ctx.log.push('game: legacy save unusable or finished, skipped');
    }
    migrateStats(ctx, gameCounted, running);
    migratePref(ctx);
  },
};
