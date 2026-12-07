/**
 * Sound and vibration spec (design.md §3 "Haptics" / "Sound"), DOM-free.
 *
 * Everything that is a decision lives here and is unit-tested: which sound and which
 * vibration an event gets in which context, the foundation pitches, the vibration
 * patterns and their strength levels, the voice limit and the coalescing of events
 * that arrive together. `sound.ts` (Web Audio) and `haptics.ts` (navigator.vibrate)
 * only execute these decisions.
 */

import { rankOf, suitOf, type CardId } from '../engine/card';

/** Same names as the feedback hook (src/app/feedback.ts). */
export type FxName = 'pick' | 'place' | 'nope' | 'flip' | 'draw' | 'recycle' | 'foundation' | 'suitComplete' | 'chain' | 'deal' | 'win' | 'achievement';
/** Who caused it: the player, the deal, auto-complete / autoplay, or undo. */
export type FxCause = 'player' | 'deal' | 'auto' | 'undo';

export type VibrationLevel = 'off' | 'light' | 'normal' | 'strong';
export const VIBRATION_LEVELS: readonly VibrationLevel[] = ['off', 'light', 'normal', 'strong'];

/* ------------------------------------------------------------------ policy */

export interface SoundCue {
  /** Recipe name (synth.ts). */
  recipe: 'pick' | 'place' | 'nope' | 'flip' | 'draw' | 'recycle' | 'foundation' | 'suitComplete' | 'deal' | 'win' | 'achievement';
  /** Extra gain on top of the recipe (undo plays a soft "place"). */
  gain: number;
}

/**
 * Which sound an event plays. Undo is silent except a soft "place"; the deal only plays
 * its riffle (single cards of the deal are silent); auto-complete keeps its sounds (the
 * rising foundation notes are the point of it).
 */
export function soundFor(e: FxName, cause: FxCause = 'player'): SoundCue | null {
  if (cause === 'deal') return e === 'deal' ? { recipe: 'deal', gain: 1 } : null;
  if (e === 'deal') return null; // only the deal itself riffles
  if (cause === 'undo') return e === 'place' || e === 'draw' || e === 'recycle' ? { recipe: 'place', gain: 0.6 } : null;
  // a new Erfolg is the player's own: never from the deal, undo or an automatic run
  if (e === 'achievement') return cause === 'player' ? { recipe: 'achievement', gain: 1 } : null;
  if (cause === 'auto') {
    if (e === 'pick' || e === 'nope') return null;
    // auto-complete plays up to 52 notes in a row: a little softer than a single landing
    if (e === 'foundation' || e === 'suitComplete') return { recipe: e, gain: 0.75 };
    if (e === 'chain') return { recipe: 'foundation', gain: 0.75 };
  }
  // a chain link sings the foundation note of its place in the chain (chainHz)
  if (e === 'chain') return { recipe: 'foundation', gain: 1 };
  return { recipe: e, gain: 1 };
}

/** Vibration pattern per event at strength "Normal" (ms; odd entries are pauses). */
export const VIBRATION: Readonly<Partial<Record<FxName, readonly number[]>>> = {
  pick: [8],
  place: [12],
  draw: [12],
  recycle: [12],
  foundation: [18],
  chain: [14],
  nope: [10, 40, 10],
  suitComplete: [15, 30, 15, 30, 25],
  win: [30, 60, 30, 60, 80],
  /** A new Erfolg (in the win / over sheet): a light double buzz, well below the win. */
  achievement: [12, 50, 18],
};

/** Factor on the vibration pulses per level (pauses stay as they are). */
export const VIBRATION_SCALE: Readonly<Record<VibrationLevel, number>> = { off: 0, light: 0.6, normal: 1, strong: 1.5 };

/**
 * Shortest pulse ever sent: many phone motors (also Samsung's) hardly react below ≈ 10 ms,
 * so "Leicht" would feel broken. Leicht is weaker on the longer pulses instead.
 */
export const MIN_PULSE_MS = 10;

/** Settings preview of a level: the foundation pulse twice (one short pulse is easy to miss). */
export const VIBRATION_PREVIEW: readonly number[] = [18, 80, 18];

/** A pattern scaled to a level: pulses (even indices) scaled and rounded, pauses kept. Empty = no vibration. */
export function scalePattern(pattern: readonly number[], level: VibrationLevel): number[] {
  const k = VIBRATION_SCALE[level];
  if (k <= 0 || !pattern.length) return [];
  return pattern.map((ms, i) => (i % 2 === 0 ? Math.max(MIN_PULSE_MS, Math.round(ms * k)) : ms));
}

/**
 * The vibration for an event, or null. Never during the deal, auto-complete or undo
 * (no buzz spam), never for flips (design.md §3). The win buzz comes after the cards
 * have landed, so it is allowed after an auto-complete too.
 */
export function vibrationFor(e: FxName, cause: FxCause = 'player', level: VibrationLevel = 'normal'): number[] | null {
  if (e !== 'win' && cause !== 'player') return null;
  const base = VIBRATION[e];
  if (!base) return null;
  const out = scalePattern(base, level);
  return out.length ? out : null;
}

/* ------------------------------------------------------------------ pitches */

/** C-major pentatonic for A..K: C5 D5 E5 G5 A5 C6 D6 E6 G6 A6 C7 D7 E7 (MIDI note numbers). */
export const FOUNDATION_NOTES: readonly number[] = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100];
/** Slight detune per suit ♠ ♥ ♦ ♣ in cents (within ±5), so the four foundations sound alike but not identical. */
export const SUIT_DETUNE_CENTS: readonly number[] = [-5, 3, -3, 5];
/** Win arpeggio C5 E5 G5 C6 E6, 90 ms apart. */
export const WIN_NOTES: readonly number[] = [72, 76, 79, 84, 88];
export const WIN_STEP_S = 0.09;
/** Suit complete: a 3-note pentatonic roll above the king's note. */
export const SUIT_ROLL_NOTES: readonly number[] = [91, 96, 100];
export const SUIT_ROLL_STEP_S = 0.065;
/** A new Erfolg: two soft bell tones a fourth apart (A5 → D6), 90 ms apart. */
export const ACHIEVEMENT_NOTES: readonly number[] = [81, 86];
export const ACHIEVEMENT_STEP_S = 0.09;

export function midiToHz(midi: number, cents = 0): number {
  return 440 * Math.pow(2, (midi - 69 + cents / 100) / 12);
}

/** Pitch of the foundation "ding" for a card: rises with the rank, detuned per suit. */
export function foundationHz(card: CardId): number {
  const note = FOUNDATION_NOTES[rankOf(card) - 1] ?? FOUNDATION_NOTES[0] ?? 72;
  return midiToHz(note, SUIT_DETUNE_CENTS[suitOf(card)] ?? 0);
}

/**
 * Pitch of the n-th card of a chain (TriPeaks, Golf, Pyramide): the n-th note of the foundation
 * scale (C5 … E7), the 13th and later stay on the top note; no suit detune.
 */
export function chainHz(n: number): number {
  const i = Math.min(Math.max(Number.isFinite(n) ? Math.floor(n) : 1, 1), 13) - 1;
  return midiToHz(FOUNDATION_NOTES[i] ?? 72);
}

/**
 * Loudness compensation for high notes: the ear (and a phone speaker) hears 2–3 kHz much
 * louder than 500 Hz, so the top of the scale is played softer. 1 at C5, ≈ 0.46 (−6.7 dB) at E7.
 */
export function pitchGain(hz: number): number {
  const octavesAboveC5 = Math.max(0, Math.log2(hz / midiToHz(72)));
  return 1 / (1 + 0.25 * octavesAboveC5 * octavesAboveC5);
}

/* ------------------------------------------------------------------ voices */

/** At most this many sounds at once; the oldest is faded out beyond that. */
export const MAX_VOICES = 6;

/**
 * Keeps track of sounding voices (by end time). `add` returns the voices that must be
 * stopped to stay within the limit (oldest first). Ended voices are forgotten.
 */
export class VoiceLimiter<V> {
  private voices: { v: V; start: number; end: number }[] = [];
  constructor(readonly max = MAX_VOICES) {}

  get size(): number {
    return this.voices.length;
  }

  /** When the last remembered voice ends (0: none). */
  get lastEnd(): number {
    return this.voices.reduce((m, x) => Math.max(m, x.end), 0);
  }

  add(v: V, start: number, end: number): V[] {
    this.voices = this.voices.filter((x) => x.end > start);
    this.voices.push({ v, start, end });
    const drop: V[] = [];
    while (this.voices.length > this.max) {
      let oldest = 0;
      for (let i = 1; i < this.voices.length; i++) if ((this.voices[i] as { start: number }).start < (this.voices[oldest] as { start: number }).start) oldest = i;
      drop.push((this.voices.splice(oldest, 1)[0] as { v: V }).v);
    }
    return drop;
  }

  clear(): V[] {
    const all = this.voices.map((x) => x.v);
    this.voices = [];
    return all;
  }
}

/** The same event twice within this time is played once (a run of cards landing together). */
export const COALESCE_MS = 40;

/** Remembers when each event last played; `accept` says whether to play it now. */
export class Coalescer {
  private last = new Map<string, number>();
  constructor(readonly windowMs = COALESCE_MS) {}

  accept(key: string, now: number): boolean {
    const t = this.last.get(key);
    if (t !== undefined && now - t >= 0 && now - t < this.windowMs) return false;
    this.last.set(key, now);
    return true;
  }
}

/* ------------------------------------------------------------------ volume */

export const DEFAULT_VOLUME = 0.7;

/**
 * Slider value (0..1) → master gain. A squared curve, because loudness is perceived
 * logarithmically: the lower half of the slider stays usable for quiet rooms.
 */
export function volumeToGain(v: number): number {
  const x = Math.min(1, Math.max(0, Number.isFinite(v) ? v : DEFAULT_VOLUME));
  return x * x;
}

/** Deal riffle: one tick per 2 cards, random spacing 30–60 ms, random gain 0.05–0.1 (seeded by `rand`). */
export function dealTicks(cards: number, rand: () => number = Math.random): { at: number; gain: number }[] {
  const n = Math.max(1, Math.round(cards / 2));
  const out: { at: number; gain: number }[] = [];
  let at = 0;
  for (let i = 0; i < n; i++) {
    out.push({ at, gain: 0.05 + rand() * 0.05 });
    at += 0.03 + rand() * 0.03;
  }
  return out;
}
