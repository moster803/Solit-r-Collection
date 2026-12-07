/**
 * Storage schema version + migration runner. Runs at boot, before any UI.
 *
 * - `meta` = { schema, migrated: string[], updatedAt }.
 * - Each migration is idempotent (it only fills keys that do not exist yet), so a crash
 *   or exception half-way simply re-runs it next time. `meta` is written last.
 * - If the stored schema is NEWER than this build (rollback to an older app), nothing
 *   is migrated or overwritten: the app context then makes the Kv read-only, and values
 *   with a newer `v` are never quarantined. A build that changes a stored format in an
 *   incompatible way must therefore also raise the schema number.
 */

import type { KeyValueStorage, Kv } from './kv';
import { migration001LegacyKlondike } from './migrations/001-legacy-klondike';
import { migration002BetaImport } from './migrations/002-beta-import';

export const META_KEY = 'meta';
export const CURRENT_SCHEMA = 2;

export interface Meta {
  schema: number;
  migrated: string[];
  updatedAt: number;
}

export interface MigrationContext {
  /** Our namespaced storage. */
  kv: Kv;
  /** Raw storage for READING foreign/legacy keys. Never write through it. */
  legacy: KeyValueStorage | null;
  now: number;
  /** Human-readable notes (for tests / debugging). */
  log: string[];
}

export interface Migration {
  id: string;
  /** Schema version reached after this migration. */
  to: number;
  run(ctx: MigrationContext): void;
}

export const MIGRATIONS: readonly Migration[] = [migration001LegacyKlondike, migration002BetaImport];

export function validateMeta(raw: unknown): Meta | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.schema !== 'number' || !Number.isInteger(r.schema) || r.schema < 0) return null;
  const migrated = Array.isArray(r.migrated) ? r.migrated.filter((x): x is string => typeof x === 'string') : [];
  return { schema: r.schema, migrated, updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : 0 };
}

export interface MigrationReport {
  from: number;
  to: number;
  ran: string[];
  failed: string[];
  /** Stored schema is newer than this build: nothing was touched. */
  newer: boolean;
  log: string[];
}

export function runMigrations(
  kv: Kv,
  legacy: KeyValueStorage | null,
  migrations: readonly Migration[] = MIGRATIONS,
  now = Date.now(),
): MigrationReport {
  const meta = kv.get(META_KEY, validateMeta) ?? { schema: 0, migrated: [], updatedAt: 0 };
  const target = migrations.reduce((m, x) => Math.max(m, x.to), CURRENT_SCHEMA);
  const report: MigrationReport = { from: meta.schema, to: meta.schema, ran: [], failed: [], newer: meta.schema > target, log: [] };
  if (report.newer) return report;
  const ctx: MigrationContext = { kv, legacy, now, log: report.log };
  for (const m of [...migrations].sort((a, b) => a.to - b.to)) {
    if (m.to <= meta.schema) continue;
    try {
      m.run(ctx);
      report.ran.push(m.id);
      meta.migrated.push(m.id);
      meta.schema = m.to;
    } catch (e) {
      // Never block the app: record it, stop here, keep the old schema number so the
      // (idempotent) migration is retried on the next start, e.g. after a bug-fix update.
      report.failed.push(m.id);
      report.log.push(`${m.id} failed: ${e instanceof Error ? e.message : String(e)}`);
      break;
    }
  }
  report.to = meta.schema;
  if (report.to !== report.from || !kv.has(META_KEY)) {
    meta.updatedAt = now;
    kv.set(META_KEY, meta); // written last
  }
  return report;
}
