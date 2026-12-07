/**
 * The one-time takeover of the legacy app by the new service worker (src/pwa/takeover.ts,
 * wired up in src/sw.ts; the whole path runs in tests/e2e/upgrade.spec.ts).
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGACY_CACHE_PREFIX, isLegacyCache, legacyCaches, offlineNavigationTarget, shouldTakeOver, takeoverTarget, type CacheStorageLike } from '../../src/pwa/takeover';

const scope = 'https://moster803.github.io/solit-r-collection/';
// workbox cacheNames.precache with setCacheNameDetails({ prefix: 'solitaire', suffix: 'v1' })
const own = 'solitaire-precache-v2-v1';

/** shouldTakeOver input where every 'solitaer-*' cache is this app's legacy cache. */
const input = (hasActive: boolean, cacheNames: string[]) => ({ hasActive, cacheNames, legacyCacheNames: cacheNames.filter(isLegacyCache), ownPrecache: own });

/** A CacheStorage stand-in: cache name → the URLs it holds. */
function storage(content: Record<string, string[]>): CacheStorageLike {
  return {
    keys: () => Promise.resolve(Object.keys(content)),
    open: (name) => Promise.resolve({ match: (url: string) => Promise.resolve(content[name]?.includes(url) ? { url } : undefined) }),
  };
}

describe('shouldTakeOver: skipWaiting + claim only when the active worker is not ours', () => {
  it('the legacy worker is active (its cache exists): take over', () => {
    expect(shouldTakeOver(input(true, ['solitaer-v3']))).toBe(true);
    // also when a new-app page was already loaded through the legacy worker and something of ours is cached
    expect(shouldTakeOver(input(true, ['solitaer-v3', own]))).toBe(true);
  });

  it('a worker of this app is active (later releases): normal prompt flow', () => {
    expect(shouldTakeOver(input(true, [own]))).toBe(false);
    expect(shouldTakeOver(input(true, [own, 'solitaire-runtime-v1']))).toBe(false);
  });

  it('first install (nothing active): no takeover needed', () => {
    expect(shouldTakeOver(input(false, []))).toBe(false);
    expect(shouldTakeOver(input(false, ['solitaer-v3']))).toBe(false);
  });

  it('an active worker without our precache is not ours (e.g. legacy caches evicted): take over', () => {
    expect(shouldTakeOver(input(true, []))).toBe(true);
  });

  it('the /next/ beta caches and other scopes do not count as ours or as legacy', () => {
    const beta = 'solitaire-next-precache-v2-v1';
    expect(isLegacyCache(beta)).toBe(false);
    expect(shouldTakeOver(input(true, [beta]))).toBe(true);
    expect(shouldTakeOver(input(true, [beta, own]))).toBe(false);
  });

  it('the legacy cache prefix is the one legacy/sw.js really uses', () => {
    const sw = readFileSync(new URL('../../../legacy/sw.js', import.meta.url), 'utf8');
    const m = /const CACHE = '([^']+)' \+ VERSION/.exec(sw);
    expect(m?.[1]).toBe(LEGACY_CACHE_PREFIX);
    expect(isLegacyCache('solitaer-' + (/const VERSION = '([^']+)'/.exec(sw)?.[1] ?? ''))).toBe(true);
  });
});

describe('legacyCaches: only the legacy caches of THIS app (the origin is shared by all Pages sites)', () => {
  it('a solitaer-* cache counts only if it holds the legacy start page of this scope', async () => {
    const st = storage({
      'solitaer-v3': [scope, `${scope}index.html`, `${scope}klondike/`],
      'solitaer-v1': ['https://moster803.github.io/other-game/'], // another repo on moster803.github.io
      [own]: [`${scope}index.html?__WB_REVISION__=1`],
    });
    expect(await legacyCaches(st, scope)).toEqual(['solitaer-v3']);
    expect(await legacyCaches(st, scope, ['solitaer-v1', own])).toEqual([]);
    expect(await legacyCaches(st, `${scope}index.html`)).toEqual(['solitaer-v3']);
  });

  it("another site's solitaer-* cache forces no takeover of a later release (and so is never deleted)", async () => {
    const names = ['solitaer-v1', own];
    const st = storage({ 'solitaer-v1': ['https://moster803.github.io/other-game/'], [own]: [] });
    const legacy = await legacyCaches(st, scope, names);
    expect(shouldTakeOver({ hasActive: true, cacheNames: names, legacyCacheNames: legacy, ownPrecache: own })).toBe(false);
    // the real legacy app at this scope still forces it
    const st2 = storage({ 'solitaer-v3': [scope], [own]: [] });
    const names2 = ['solitaer-v3', own];
    expect(shouldTakeOver({ hasActive: true, cacheNames: names2, legacyCacheNames: await legacyCaches(st2, scope, names2), ownPrecache: own })).toBe(true);
  });

  it('a failing cache storage counts as no legacy cache', async () => {
    const broken: CacheStorageLike = { keys: () => Promise.reject(new Error('x')), open: () => Promise.reject(new Error('x')) };
    expect(await legacyCaches(broken, scope)).toEqual([]);
    expect(await legacyCaches(broken, scope, ['solitaer-v3'])).toEqual([]);
  });
});

describe('offlineNavigationTarget: offline navigations the precache does not answer', () => {
  it('the old deep link without slash → Klondike (query kept)', () => {
    expect(offlineNavigationTarget(`${scope}klondike`, scope)).toBe(`${scope}#/play/klondike`);
    expect(offlineNavigationTarget(`${scope}klondike?x=1`, scope)).toBe(`${scope}?x=1#/play/klondike`);
    expect(offlineNavigationTarget(`${scope}klondike/index.html`, scope)).toBe(`${scope}#/play/klondike`);
  });

  it('anything else in the scope → the start page; outside the scope → null', () => {
    for (const p of ['next/', 'next', 'foo/bar.html', 'klondikex']) expect(offlineNavigationTarget(scope + p, scope), p).toBe(scope);
    for (const u of ['https://moster803.github.io/other/', 'https://example.com/solit-r-collection/klondike', 'nope']) expect(offlineNavigationTarget(u, scope), u).toBeNull();
  });
});

describe('takeoverTarget: where an open legacy page goes', () => {
  it('the legacy Klondike page → the Klondike route of the new app', () => {
    for (const p of ['klondike/', 'klondike/index.html', 'klondike', 'klondike/?x=1', 'klondike/#a']) {
      expect(takeoverTarget(scope + p, scope), p).toBe(`${scope}#/play/klondike`);
    }
  });

  it('the legacy start page → the new app at the same address (query and hash kept)', () => {
    for (const p of ['', 'index.html']) expect(takeoverTarget(scope + p, scope), p).toBe(scope);
    expect(takeoverTarget(`${scope}?utm=1`, scope)).toBe(`${scope}?utm=1`);
    expect(takeoverTarget(`${scope}index.html#/play/klondike`, scope)).toBe(`${scope}#/play/klondike`);
  });

  it('anything else is left alone', () => {
    for (const u of [`${scope}next/`, `${scope}next/index.html`, `${scope}icons/icon-192.png`, 'https://moster803.github.io/other/', 'https://example.com/solit-r-collection/', 'not a url']) {
      expect(takeoverTarget(u, scope), u).toBeNull();
    }
  });
});
