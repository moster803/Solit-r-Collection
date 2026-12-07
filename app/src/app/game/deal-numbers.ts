/**
 * Numbered deals and new seeds, generic over the game module (DOM-free, unit-tested).
 * A game with `dealRange` gets the deal number in the HUD tag, Menu → "Spiel wählen …" and
 * the range check of `?deal=`; `randomSeed` lets it choose its own random deals.
 */

import { formatDealNumber, randomSeed } from '../../engine/rng';
import type { AnyGameModule } from '../../games/types';
import { t } from '../i18n';

/** Seed for "Neues Spiel": the game's own `randomSeed` (e.g. skipping unsolvable deals), else the engine's. */
export function newSeedFor(game: AnyGameModule, opts: object, random: () => number = Math.random): number {
  return game.randomSeed ? game.randomSeed(opts, random) : randomSeed(random);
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
 */
export function hudTag(game: AnyGameModule, opts: object, seed: number, hole?: { n: number; of: number }): string {
  const label = game.variantLabel(opts);
  if (hole) return t.hud.hole(hole.n, hole.of) + (isDefaultVariant(game, opts) ? '' : ` · ${label}`);
  if (!game.dealRange) return label;
  const tag = t.hud.dealTag(formatDealNumber(seed));
  return isDefaultVariant(game, opts) ? tag : `${tag} · ${label}`;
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
      .replace(/^(Nr\.|Loch) /, '$1\u00a0')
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

/** Compares two option sets of a game (variant key plus the normalized options). */
export function optionsKey(game: AnyGameModule, opts: object): string {
  return game.variantKey(opts) + JSON.stringify(opts);
}

/**
 * The deal after `seed` for "Nächstes Spiel (Nr. …)" on the win sheet: seed + 1, wrapping to
 * the range's start, skipping deals the game knows to be unsolvable. Null without `dealRange`.
 */
export function nextDeal(game: AnyGameModule, seed: number, opts: object): number | null {
  const r = game.dealRange;
  if (!r) return null;
  let n = seed;
  for (let i = 0; i < 64; i++) {
    n = n >= r.max || n < r.min ? r.min : n + 1;
    if (!game.knownUnsolvable?.(n, opts)) return n;
  }
  return n;
}
