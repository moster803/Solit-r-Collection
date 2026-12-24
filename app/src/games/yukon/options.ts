/**
 * Yukon options (docs/analyse/yukon-erfolge.md §4): one choice, "Spielart" Klassisch (classic,
 * opposite colours) or Russisch (same suit), the variant key / label and the option spec. Kept
 * apart from the rules so the launcher (games/yukon/shelf.ts) can use them without loading the
 * game: this file imports no rules code.
 */

import { levelOption, type LevelOption } from '../level';
import type { OptionSpec } from '../types';

export interface YukonOptions extends LevelOption {
  /** 'classic': build down in alternating colours; 'russian' (Russisch): build down in suit. */
  variant: 'classic' | 'russian';
}

export const DEFAULT_OPTIONS: YukonOptions = { variant: 'classic' };

/** Anything but 'russian' is the classic game. */
export function normalizeOptions(raw: unknown): YukonOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return { variant: r.variant === 'russian' ? 'russian' : 'classic', ...levelOption(r) };
}

/** Stats bucket: 'classic' / 'russian'. */
export const variantKey = (o: YukonOptions): string => o.variant;

/** "Klassisch" / "Russisch". */
export const variantLabel = (o: YukonOptions): string => (o.variant === 'russian' ? 'Russisch' : 'Klassisch');

/** One-line launcher description (= meta.description). */
export const YUKON_DESCRIPTION = 'Wie Klondike ohne Stapel: Jede offene Karte nimmt mit, was auf ihr liegt.';

export const OPTIONS: OptionSpec[] = [
  {
    key: 'variant',
    label: 'Spielart',
    choices: [
      { value: 'classic', label: 'Klassisch' },
      { value: 'russian', label: 'Russisch' },
    ],
    note: 'Russisch: Eine Karte passt nur auf die nächsthöhere Karte derselben Farbe, zum Beispiel Herz 9 auf Herz 10. Deutlich schwerer: Mit Zufällig sind nur etwa 7 von 100 Spielen lösbar. Leicht, Mittel und Schwer sind immer lösbar, darum ist hier selbst Schwer oft leichter als Zufällig.',
  },
];
