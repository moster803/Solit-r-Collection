/**
 * Spider options (docs/analyse/spider.md §4): number of suits (1 / 2 / 4) and scoring, the
 * variant key / label, the option spec and the face tables. Kept apart from the rules so the
 * launcher (games/spider/shelf.ts) can use them without loading the game.
 */

import { suitFaces, type FaceTable, type Suit } from '../../engine/card';
import { levelOption, type LevelOption } from '../level';
import type { OptionSpec } from '../types';

export type SuitCount = 1 | 2 | 4;

export interface SpiderOptions extends LevelOption {
  /** Number of suits in play: 1 (all ♠), 2 (♠ ♥) or 4. */
  suits: SuitCount;
  /** 'standard': 500 − moves + 100 per finished run. */
  scoring: 'none' | 'standard';
}

export const DEFAULT_OPTIONS: SpiderOptions = { suits: 1, scoring: 'none' };

/** The engine suits in play per variant: ♠ / ♠ ♥ / ♠ ♥ ♦ ♣. */
export const SUIT_SETS: Readonly<Record<SuitCount, readonly Suit[]>> = { 1: [0], 2: [0, 1], 4: [0, 1, 2, 3] };

const SUIT_COUNTS: readonly SuitCount[] = [1, 2, 4];

export function normalizeOptions(raw: unknown): SpiderOptions {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const n = typeof r.suits === 'string' && /^[124]$/.test(r.suits) ? Number(r.suits) : r.suits;
  const suits = SUIT_COUNTS.find((k) => k === n) ?? DEFAULT_OPTIONS.suits;
  const scoring = r.scoring === 'standard' || r.scoring === 'none' ? r.scoring : DEFAULT_OPTIONS.scoring;
  return { suits, scoring, ...levelOption(r) };
}

/** Stats bucket: 'suits1', 'suits2', 'suits4' (scoring is not part of it). */
export const variantKey = (o: SpiderOptions): string => `suits${o.suits}`;

/** "1 Farbe", "2 Farben", "4 Farben" (no-break space). */
export const variantLabel = (o: SpiderOptions): string => (o.suits === 1 ? '1\u00a0Farbe' : `${o.suits}\u00a0Farben`);

const FACES = new Map<SuitCount, FaceTable>();

/** Displayed face of every card id for these options; the same (frozen) instance on every call. */
export function faces(o: SpiderOptions): FaceTable {
  let f = FACES.get(o.suits);
  if (!f) {
    f = Object.freeze(suitFaces(104, SUIT_SETS[o.suits]).slice());
    FACES.set(o.suits, f);
  }
  return f;
}

export const OPTIONS: OptionSpec[] = [
  {
    key: 'suits',
    label: 'Farben',
    choices: [
      { value: 1, label: '1 Farbe' },
      { value: 2, label: '2 Farben' },
      { value: 4, label: '4 Farben' },
    ],
    note: 'Farbe heißt hier Kartenfarbe (Pik, Herz, Karo, Kreuz). Mit 1 Farbe sind alle Karten Pik, mit 2 Farben Pik und Herz. Je mehr Farben, desto schwerer. Leicht, Mittel und Schwer gelten jeweils für die Zahl der Farben, die du hier wählst: Mit 4 Farben ist auch Leicht nicht einfach.',
  },
  {
    key: 'scoring',
    label: 'Punkte',
    choices: [
      { value: 'none', label: 'Aus' },
      { value: 'standard', label: 'Standard' },
    ],
    note: 'Standard: Start mit 500 Punkten. Jeder Zug und jedes Austeilen kostet 1 Punkt, jede fertige Folge bringt 100 Punkte.',
  },
];
