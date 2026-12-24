/**
 * Golf options (docs/analyse/schnelle-spiele.md §4.2): what may go on a King ("Rundlauf" Queen or
 * Ace, only a Queen, or nothing) and single games vs. a round of 9 holes. Kept apart from the
 * rules so the launcher (shelf.ts) can use them without loading the game.
 */

import { levelOption, type LevelOption } from '../level';
import type { OptionSpec } from '../types';

export type KingRule = 'wrap' | 'queen' | 'stop';

export interface GolfOptions extends LevelOption {
  /** 'wrap': Q or A on K, K on A; 'queen': only a Q on a K; 'stop' (classic): nothing on a K. */
  kings: KingRule;
  /** A round of 9 holes (scorecard) instead of single games. Not part of the variant. */
  round: boolean;
}

export const DEFAULT_OPTIONS: GolfOptions = { kings: 'wrap', round: false };

/** Holes of a round. */
export const ROUND_HOLES = 9;

const KINGS: readonly KingRule[] = ['wrap', 'queen', 'stop'];

export function normalizeOptions(raw: unknown): GolfOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const kings = KINGS.find((k) => k === r.kings) ?? DEFAULT_OPTIONS.kings;
  const rd = r.round === 'true' ? true : r.round === 'false' ? false : r.round;
  return { kings, round: typeof rd === 'boolean' ? rd : DEFAULT_OPTIONS.round, ...levelOption(r) };
}

/** Stats bucket: 'wrap' / 'queen' / 'stop' (the round option is not part of it). */
export const variantKey = (o: GolfOptions): string => o.kings;

/** "Rundlauf" / "Ohne Rundlauf" / "Klassisch". */
export const variantLabel = (o: GolfOptions): string => (o.kings === 'wrap' ? 'Rundlauf' : o.kings === 'queen' ? 'Ohne Rundlauf' : 'Klassisch');

/** Holes of a round for these options (0 = single games). */
export const holes = (o: GolfOptions): number => (o.round ? ROUND_HOLES : 0);

export const OPTIONS: OptionSpec[] = [
  {
    key: 'kings',
    label: 'Auf einen König passt',
    choices: [
      { value: 'wrap', label: 'Dame oder Ass (Rundlauf)' },
      { value: 'queen', label: 'Nur eine Dame' },
      { value: 'stop', label: 'Nichts (klassisch)' },
    ],
    note: 'Mit Rundlauf passt auch ein Ass auf einen König und ein König auf ein Ass. Klassisch ist ein König auf dem Abwurfstapel eine Sackgasse: Erst die nächste Karte vom Stapel geht weiter.',
  },
  {
    key: 'round',
    label: 'Spielart',
    choices: [
      { value: false, label: 'Einzelspiel' },
      { value: true, label: 'Runde über 9 Löcher' },
    ],
    note: 'Jede Karte, die liegen bleibt, zählt als Schlag – wenig ist gut. Räumst du alles ab, zählt jede Karte, die noch im Stapel liegt, als Minuspunkt. Neun Spiele ergeben eine Runde.',
  },
];
