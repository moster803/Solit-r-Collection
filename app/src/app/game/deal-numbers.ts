/**
 * Numbered deals and new seeds, generic over the game module (DOM-free, unit-tested).
 * A game with `dealRange` gets the deal number in the HUD tag, Menu → "Spiel wählen …" and
 * the range check of `?deal=`; `randomSeed` lets it choose its own random deals.
 */

import { formatDealNumber, randomSeed } from '../../engine/rng';
import { wantedLevel } from '../../games/level';
import type { AnyGameModule } from '../../games/types';
import { t } from '../i18n';

/**
 * Seed for "Neues Spiel": from the deals of the chosen level, or the solvable ones when that choice is
 * on (`dealPool`; not one of the `recent` ones), else the game's own `randomSeed` (e.g. skipping
 * unsolvable deals) or the engine's.
 */
export function newSeedFor(game: AnyGameModule, opts: object, random: () => number = Math.random, recent: readonly number[] = []): number {
  const pool = game.dealPool?.(opts);
  if (pool) {
    let n = pool.pick(random);
    for (let i = 0; i < 100 && recent.includes(n); i++) n = pool.pick(random);
    return n;
  }
  return game.randomSeed ? game.randomSeed(opts, random) : randomSeed(random);
}

/** "Nur lösbare Spiele" is on (Klondike). Whether there is a list for it says `dealPool`. */
export const wantsSolvable = (opts: object): boolean => (opts as { solvable?: unknown }).solvable === true;

/** The options ask for listed deals only: a level, or "Nur lösbare Spiele". */
const wantsListed = (opts: object): boolean => wantedLevel(opts) !== null || wantsSolvable(opts);

/** Is the deal one of those the options ask for (a level's deals are all solvable too)? A number chosen by hand may not be. */
export const isSolvableDeal = (game: AnyGameModule, opts: object, seed: number): boolean => game.dealPool?.(opts)?.has(seed) === true;

/**
 * The options ask for listed deals, but there is no list for them (it could not be loaded, or this
 * build has none for these rules): 'level' or 'solvable', else null. A new game is then random, and the
 * screen has to say so (never pass a random game off as a hard or a solvable one).
 */
export function missingList(game: AnyGameModule, opts: object): 'level' | 'solvable' | null {
  if (!wantsListed(opts) || game.dealPool?.(opts)) return null;
  return wantedLevel(opts) ? 'level' : 'solvable';
}

/**
 * What the HUD tag and the menu add to a deal, or null: with a level chosen the level this deal is
 * really listed under ("Schwer"; for a number typed by hand that can be another one, or none), with
 * "Nur lösbare Spiele" "lösbar". Nothing with "Zufällig".
 */
export function dealNote(game: AnyGameModule, opts: object, seed: number): string | null {
  if (wantedLevel(opts)) {
    const level = game.dealLevel?.(seed, opts);
    return level ? t.level.names[level] : null;
  }
  return isSolvableDeal(game, opts, seed) ? t.hud.solvable : null;
}

/** True if `n` is a deal the game can play (any seed, or within its `dealRange`). */
export function dealInRange(game: AnyGameModule, n: number): boolean {
  const r = game.dealRange;
  return !r || (Number.isInteger(n) && n >= r.min && n <= r.max);
}

/**
 * HUD tag: the variant label; for games with numbered deals the number ("Nr. 11.982"), plus
 * " · <variant>" only for a non-default variant. In a round (Golf, `hole`) the hole instead of
 * the number: "Loch 3/9", "Loch 3/9 · Klassisch" (the deal number of a hole is on the sheets and in Menü → "Spiel wählen …"; a long
 * number beside the hole squeezed the HUD's words out on a 360 px phone, review D5).
 * With a level or "Nur lösbare Spiele" the deal says so (`dealNote`): "Nr. 617 · Schwer",
 * "Loch 3/9 · Schwer", "1 Karte · lösbar".
 */
export function hudTag(game: AnyGameModule, opts: object, seed: number, hole?: { n: number; of: number }): string {
  const label = game.variantLabel(opts);
  const about = dealNote(game, opts, seed);
  const note = about ? ` · ${about}` : '';
  if (hole) return t.hud.hole(hole.n, hole.of) + (isDefaultVariant(game, opts) ? '' : ` · ${label}`) + note;
  if (!game.dealRange) return label + note;
  const tag = t.hud.dealTag(formatDealNumber(seed));
  return (isDefaultVariant(game, opts) ? tag : `${tag} · ${label}`) + note;
}

/**
 * The HUD tag's parts as shown (split at " · "). The landscape rail (about 60 px wide) stacks them,
 * one per line without the dot (`.hud .tag .sep`); within a part a number keeps its word
 * ("3 Durchgänge", "Nr. 4.711": never "3" / "Durchgänge") and "Durchgänge", wider than the rail,
 * may break with a hyphen ("Durch-gänge"). Portrait HUDs show one line: "3 Karten · 3 Durchgänge".
 */
export function tagParts(label: string): string[] {
  return label.split(' · ').map((x) =>
    x
      .replace(/(\d) (?=\p{L})/gu, '$1\u00a0')
      .replace(/^(Nr\.|Loch|\d+\.) /, '$1\u00a0')
      .replace(/Durchg(?=äng|ang)/g, 'Durch\u00adg'),
  );
}

/** True when `opts` give the game's default variant (the HUD tag and sheets then omit the variant). */
export function isDefaultVariant(game: AnyGameModule, opts: object): boolean {
  return game.variantKey(opts) === game.variantKey(game.normalizeOptions(undefined));
}

/**
 * What to do with a saved, unfinished game when the screen opens:
 * - `'new'`: its seed is not a deal the game has (corrupted or hand-edited save, e.g. "Nr. 0");
 * - `'redeal'`: not started yet (no move counted) but the rules changed since (e.g. Settings on
 *   the start page): the same number with the new options, as `settingsChanged()` does in game;
 * - `'resume'`: play on.
 */
export function resumeChoice(game: AnyGameModule, saved: { seed: number; opts: object; counted: boolean }, next: object): 'resume' | 'redeal' | 'new' {
  if (!dealInRange(game, saved.seed)) return 'new';
  if (!saved.counted && optionsKey(game, next) !== optionsKey(game, saved.opts)) return 'redeal';
  return 'resume';
}

/**
 * The options of a game that has not started changed (`before` → `opts`): the same number is dealt with
 * the new ones, unless a level or only solvable deals are wanted now and this one is not in that list
 * for the new rules (`next` picks another). Back to "Zufällig" a deal of the level goes, too: it is no
 * random one. Two deals stay in any case, because the player wants this very one: after "Partie neu
 * starten" (`restarted`), and a number chosen by hand (not in the list it was dealt under; games with
 * `dealRange`) as long as no other level is chosen.
 */
export function redealSeed(game: AnyGameModule, seed: number, opts: object, next: () => number, restarted = false, before?: object): number {
  if (restarted) return seed;
  if (before && wantedLevel(before) && !wantedLevel(opts) && isSolvableDeal(game, before, seed)) return next();
  if (!wantsListed(opts) || isSolvableDeal(game, opts, seed)) return seed;
  const sameWish = !!before && wantedLevel(before) === wantedLevel(opts) && wantsSolvable(before) === wantsSolvable(opts);
  return sameWish && game.dealRange && game.dealPool?.(before)?.has(seed) === false ? seed : next();
}

/**
 * Behind a deal's number on the sheets of a finished game, like the HUD tag: the variant when it is not
 * the default one, and the level of a deal played with one ("Russisch · Schwer"), else ''.
 */
export function dealAbout(game: AnyGameModule, opts: object, seed: number): string {
  return [isDefaultVariant(game, opts) ? null : game.variantLabel(opts), wantedLevel(opts) && dealNote(game, opts, seed)].filter(Boolean).join(' · ');
}

/** Compares two option sets of a game (variant key plus the normalized options). */
export function optionsKey(game: AnyGameModule, opts: object): string {
  return game.variantKey(opts) + JSON.stringify(opts);
}

/**
 * The deal after `seed` for "Nächstes Spiel (Nr. …)" on the win sheet: seed + 1, wrapping to
 * the range's start, skipping deals the game knows to be unsolvable. With a level: the next number of
 * that level, not one of the `recent` deals (null when there is no list for it: `missingList`, and for
 * a deal of no level when none comes after it: from Nr. 223.326 back to Nr. 7 is no "next").
 * Null without `dealRange`.
 */
export function nextDeal(game: AnyGameModule, seed: number, opts: object, recent: readonly number[] = []): number | null {
  const r = game.dealRange;
  if (!r) return null;
  if (wantedLevel(opts)) {
    const pool = game.dealPool?.(opts);
    if (!pool?.after) return null;
    let next = pool.after(seed);
    for (let i = 0; i < recent.length && recent.includes(next); i++) next = pool.after(next);
    return next > seed || pool.has(seed) ? next : null;
  }
  let n = seed;
  for (let i = 0; i < 64; i++) {
    n = n >= r.max || n < r.min ? r.min : n + 1;
    if (!game.knownUnsolvable?.(n, opts)) return n;
  }
  return n;
}
