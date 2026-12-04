/**
 * Namespaced, corruption-safe key/value storage on top of localStorage.
 *
 * The origin moster803.github.io is shared by ALL of the user's GitHub Pages repos, so
 * every key gets a prefix: 'solitaire/' for the real app, 'solitaire-beta/' for the
 * /next/ test build. Never write un-prefixed keys (legacy keys are read-only, see
 * migrations/001-legacy-klondike.ts).
 *
 * - Reads never throw: unavailable storage, invalid JSON or values rejected by the
 *   validator return null. Corrupt values are copied before they are removed (so data is
 *   not silently lost): the first one ever to '<key>.corrupt', later ones to
 *   '<key>.corrupt.last' (overwritten each time).
 * - A value written by a NEWER app version (`{ v: n }` with n above the version the
 *   caller understands) is never quarantined: the caller gets null and the value stays.
 * - Writes never throw: they return false on quota errors or missing storage.
 * - `readOnly` (set when the stored data comes from a newer app version, i.e. after a
 *   rollback) turns every write and removal into a no-op, so nothing is overwritten.
 */

/** The subset of the Web Storage API we use (makes node tests easy). */
export interface KeyValueStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const DEFAULT_PREFIX = 'solitaire/';
export const BETA_PREFIX = 'solitaire-beta/';

/** localStorage if usable (it can throw in private modes / disabled storage), else null. */
export function browserStorage(): KeyValueStorage | null {
  try {
    const ls = (globalThis as { localStorage?: KeyValueStorage }).localStorage;
    if (!ls) return null;
    const probe = '__solitaire_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}

/** In-memory Storage (fallback when localStorage is unavailable, and for tests). */
export class MemoryStorage implements KeyValueStorage {
  private map = new Map<string, string>();
  /** Optional byte budget to simulate quota errors in tests. */
  constructor(private readonly quota = Infinity) {}
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    let size = 0;
    for (const [kk, vv] of this.map) if (kk !== k) size += kk.length + vv.length;
    if (size + k.length + v.length > this.quota) {
      const e = new Error('QuotaExceededError');
      e.name = 'QuotaExceededError';
      throw e;
    }
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
}

export type Validator<T> = (raw: unknown) => T | null;

export interface GetOptions {
  /**
   * Highest value version (`v` field) this build understands. A stored object with a
   * higher `v` is from a newer app: null is returned and the value is left in place.
   */
  version?: number;
}

/** True when `parsed` carries a version number above `version`. */
export function isNewerValue(parsed: unknown, version: number | undefined): boolean {
  if (version === undefined || typeof parsed !== 'object' || parsed === null) return false;
  const v = (parsed as { v?: unknown }).v;
  return typeof v === 'number' && v > version;
}

export class Kv {
  /** No writes or removals at all (stored data is from a newer app version). */
  readOnly = false;

  constructor(
    readonly storage: KeyValueStorage | null,
    readonly prefix: string = DEFAULT_PREFIX,
  ) {}

  fullKey(key: string): string {
    return this.prefix + key;
  }

  /** Raw string (null if missing or storage unavailable). */
  getRaw(key: string): string | null {
    try {
      return this.storage?.getItem(this.fullKey(key)) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Parses and validates a JSON value. Invalid JSON or a rejected value is quarantined
   * (copied to '<key>.corrupt', original removed) and null is returned.
   */
  get<T>(key: string, validate: Validator<T>, opts: GetOptions = {}): T | null {
    const raw = this.getRaw(key);
    if (raw === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.quarantine(key, raw);
      return null;
    }
    if (isNewerValue(parsed, opts.version)) return null;
    let value: T | null = null;
    try {
      value = validate(parsed);
    } catch {
      value = null;
    }
    if (value === null) this.quarantine(key, raw);
    return value;
  }

  /** JSON-encodes and stores. Returns false if storage is unavailable or full. */
  set(key: string, value: unknown): boolean {
    if (!this.storage || this.readOnly) return false;
    try {
      this.storage.setItem(this.fullKey(key), JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  remove(key: string): void {
    if (this.readOnly) return;
    try {
      this.storage?.removeItem(this.fullKey(key));
    } catch {
      /* ignore */
    }
  }

  has(key: string): boolean {
    return this.getRaw(key) !== null;
  }

  /** Keys (without prefix) in this namespace. */
  keys(): string[] {
    const out: string[] = [];
    if (!this.storage) return out;
    try {
      for (let i = 0; i < this.storage.length; i++) {
        const k = this.storage.key(i);
        if (k && k.startsWith(this.prefix)) out.push(k.slice(this.prefix.length));
      }
    } catch {
      /* ignore */
    }
    return out;
  }

  private quarantine(key: string, raw: string): void {
    if (/\.corrupt(\.last)?$/.test(key) || !this.storage || this.readOnly) return;
    try {
      // Keep the first corrupt copy (the oldest is usually the most valuable one) and the
      // most recent one, so a later bad value is never removed without a copy.
      const first = this.fullKey(key + '.corrupt');
      if (this.storage.getItem(first) === null) this.storage.setItem(first, raw);
      else this.storage.setItem(this.fullKey(key + '.corrupt.last'), raw);
      this.storage.removeItem(this.fullKey(key));
    } catch {
      // Copy failed (quota): leave the original in place; the next save overwrites it.
    }
  }
}

/** Reads a key OUTSIDE our namespace (legacy data). Never writes. */
export function readForeignJSON(storage: KeyValueStorage | null, fullKey: string): unknown {
  try {
    const raw = storage?.getItem(fullKey);
    if (raw === null || raw === undefined) return undefined;
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
