/**
 * Migration 002: take over what was played in the former /next/ beta, once.
 *
 * Until the Umstieg the new app ran as a beta under /next/ with its own namespace
 * 'solitaire-beta/' in the SAME origin's localStorage (an installed app and the browser share
 * it). The beta is retired; the real app ('solitaire/') imports its data once, under rules
 * that never overwrite or double-count anything:
 *
 * - Only the real app imports (prefix 'solitaire/'); a Kv with the beta prefix does nothing.
 * - Nothing is imported from beta data of a NEWER schema than this build understands.
 * - Per game (FreeCell, Spider, TriPeaks, Golf, Pyramide, …) all or nothing: its stats, its
 *   saved game (`game/<id>`) and its Golf round (`round/<id>`) are copied only if the real app
 *   has none of the three yet. A saved game's "already counted" flag refers to the beta's
 *   stats, so the save never comes without them.
 * - Klondike: the legacy app wins (migration 001 imported it: its game, its 'legacy' stats
 *   bucket). The beta's Klondike stats contain the legacy totals too (the beta ran migration
 *   001 itself), in its 'legacy' bucket, so that bucket is never taken. What was really played
 *   in the beta Klondike comes over per draw-mode bucket: a beta bucket other than 'legacy'
 *   that was played in (lastPlayedAt set; migration 001 never sets it) and that the real app
 *   does not have. Such a bucket can still hold the one running legacy game the beta's
 *   migration 001 moved there, if the real app's migration 001 put its running game into
 *   another draw mode: at most one game counted twice, instead of losing every beta game.
 *   The beta's Klondike save is not taken (the legacy game wins). Without any legacy
 *   Klondike data, the beta Klondike data is taken like every other game's.
 * - Settings (design, sounds, card options, options of each game): the beta's are used if the
 *   real app's are still untouched (absent, or only what migration 001 wrote: defaults plus
 *   the legacy draw preference). The legacy draw preference wins over the beta's.
 * - The beta keys are only read, never changed or deleted (rollback, and a second look).
 *
 * Idempotent like every migration: a target that exists is never written again.
 */

import { BETA_PREFIX, DEFAULT_PREFIX, readForeignJSON, type KeyValueStorage } from '../kv';
import type { Migration, MigrationContext } from '../schema';
import { gameKey } from '../savegame';
import { LEGACY_VARIANT, STATS_KEY, validateStats } from '../../stats/stats';
import { roundKey, validateRound } from '../../stats/round';
import { DEFAULT_GLOBAL, SETTINGS_KEY, validateSettings, type Settings } from '../../settings/settings';
import { LEGACY_GAME_KEY, LEGACY_PREF_KEY, LEGACY_STATS_KEY } from './001-legacy-klondike';

/** Highest beta schema this import understands (the beta ran schema 1). */
export const BETA_MAX_SCHEMA = 2;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const GAME_ID = /^[a-z0-9-]+$/;

const beta = (storage: KeyValueStorage | null, key: string): unknown => readForeignJSON(storage, BETA_PREFIX + key);

/** Game ids that have beta data (stats bucket, save or round). */
function betaGameIds(storage: KeyValueStorage, statsGames: readonly string[]): string[] {
  const ids = new Set(statsGames);
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      const m = k && /^solitaire-beta\/(?:game|round)\/([a-z0-9-]+)$/.exec(k);
      if (m?.[1]) ids.add(m[1]);
    }
  } catch {
    /* ignore */
  }
  return [...ids].filter((id) => GAME_ID.test(id)).sort();
}

/** True when the real app's settings are still what a fresh start plus migration 001 gives. */
function untouched(s: Settings): boolean {
  const g = s.global as unknown as Record<string, unknown>;
  const d = DEFAULT_GLOBAL as unknown as Record<string, unknown>;
  if (Object.keys(d).some((k) => g[k] !== d[k])) return false;
  for (const [id, o] of Object.entries(s.games)) {
    if (id !== 'klondike') return false;
    if (Object.keys(o).some((k) => k !== 'draw')) return false;
  }
  return true;
}

function importSettings(ctx: MigrationContext, storage: KeyValueStorage): void {
  const fromBeta = validateSettings(beta(storage, SETTINGS_KEY));
  if (!fromBeta) return;
  let ours: Settings | null = null;
  if (ctx.kv.has(SETTINGS_KEY)) {
    ours = ctx.kv.get(SETTINGS_KEY, validateSettings, { version: 1 });
    if (!ours || !untouched(ours)) {
      ctx.log.push('beta settings: real settings exist, skipped');
      return;
    }
  }
  const merged: Settings = { ...fromBeta, global: { ...fromBeta.global }, games: { ...fromBeta.games } };
  const legacyDraw = ours?.games.klondike?.draw;
  if (legacyDraw !== undefined) merged.games.klondike = { ...(merged.games.klondike ?? {}), draw: legacyDraw };
  ctx.kv.set(SETTINGS_KEY, merged);
  ctx.log.push('beta settings: imported');
}

function hasLegacyKlondike(storage: KeyValueStorage): boolean {
  return [LEGACY_GAME_KEY, LEGACY_STATS_KEY, LEGACY_PREF_KEY].some((k) => {
    try {
      return storage.getItem(k) !== null;
    } catch {
      return false;
    }
  });
}

function importGames(ctx: MigrationContext, storage: KeyValueStorage): void {
  const betaStats = validateStats(beta(storage, STATS_KEY));
  const ids = betaGameIds(storage, Object.keys(betaStats?.games ?? {}));
  if (!ids.length) return;
  const stats = ctx.kv.get(STATS_KEY, validateStats, { version: 1 });
  if (stats === null && ctx.kv.has(STATS_KEY)) return; // unreadable (newer) real stats: touch nothing
  const data = stats ?? { v: 1 as const, games: {} };
  let statsChanged = false;
  const legacyKlondike = hasLegacyKlondike(storage);
  for (const id of ids) {
    if (id === 'klondike' && legacyKlondike) {
      const taken: string[] = [];
      for (const [variant, st] of Object.entries(betaStats?.games.klondike ?? {})) {
        if (variant === LEGACY_VARIANT || st.lastPlayedAt === null || data.games.klondike?.[variant]) continue;
        (data.games.klondike ??= {})[variant] = st;
        taken.push(variant);
        statsChanged = true;
      }
      ctx.log.push(`beta klondike: legacy data wins${taken.length ? `, beta buckets ${taken.join(',')} imported` : ', skipped'}`);
      continue;
    }
    if (data.games[id] || ctx.kv.has(gameKey(id)) || ctx.kv.has(roundKey(id))) {
      ctx.log.push(`beta ${id}: real data exists, skipped`);
      continue;
    }
    const st = betaStats?.games[id];
    if (st) {
      data.games[id] = st;
      statsChanged = true;
    }
    const save = beta(storage, gameKey(id));
    if (isObj(save) && save.v === 1 && save.game === id) ctx.kv.set(gameKey(id), save);
    const round = validateRound(beta(storage, roundKey(id)));
    if (round) ctx.kv.set(roundKey(id), round);
    ctx.log.push(`beta ${id}: imported`);
  }
  if (statsChanged) ctx.kv.set(STATS_KEY, data);
}

export const migration002BetaImport: Migration = {
  id: '002-beta-import',
  to: 2,
  run(ctx) {
    const storage = ctx.legacy;
    if (!storage || ctx.kv.prefix !== DEFAULT_PREFIX) return;
    const meta = beta(storage, 'meta');
    if (isObj(meta) && typeof meta.schema === 'number' && meta.schema > BETA_MAX_SCHEMA) {
      ctx.log.push('beta: data of a newer schema, skipped');
      return;
    }
    importSettings(ctx, storage);
    importGames(ctx, storage);
  },
};
