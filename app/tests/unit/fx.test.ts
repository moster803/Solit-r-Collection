import { describe, expect, it } from 'vitest';
import { cardId, type Rank, type Suit } from '../../src/engine/card';
import {
  Coalescer,
  FOUNDATION_NOTES,
  MAX_VOICES,
  MIN_PULSE_MS,
  SUIT_DETUNE_CENTS,
  VIBRATION,
  VoiceLimiter,
  dealTicks,
  foundationHz,
  midiToHz,
  pitchGain,
  scalePattern,
  VIBRATION_PREVIEW,
  soundFor,
  vibrationFor,
  volumeToGain,
  type FxCause,
  type FxName,
} from '../../src/fx/spec';

const ALL: FxName[] = ['pick', 'place', 'nope', 'flip', 'draw', 'recycle', 'foundation', 'suitComplete', 'deal', 'win'];
const cents = (a: number, b: number): number => 1200 * Math.log2(a / b);

describe('foundation pitches (design.md §3)', () => {
  it('A..K follow the C-major pentatonic C5 … E7', () => {
    expect(FOUNDATION_NOTES).toHaveLength(13);
    expect(midiToHz(69)).toBeCloseTo(440, 6);
    expect(midiToHz(72)).toBeCloseTo(523.25, 1); // C5
    expect(midiToHz(100)).toBeCloseTo(2637.02, 1); // E7
    const pc = FOUNDATION_NOTES.map((n) => n % 12);
    for (const p of pc) expect([0, 2, 4, 7, 9]).toContain(p);
  });

  it('rises strictly with the rank in every suit (auto-complete becomes a melody)', () => {
    for (const s of [0, 1, 2, 3] as Suit[]) {
      for (let r = 2; r <= 13; r++) expect(foundationHz(cardId(s, r as Rank))).toBeGreaterThan(foundationHz(cardId(s, (r - 1) as Rank)));
    }
  });

  it('detunes each suit slightly (within ±5 cents), all four different', () => {
    for (const d of SUIT_DETUNE_CENTS) expect(Math.abs(d)).toBeLessThanOrEqual(5);
    expect(new Set(SUIT_DETUNE_CENTS).size).toBe(4);
    for (let r = 1; r <= 13; r++) {
      const exact = midiToHz(FOUNDATION_NOTES[r - 1] as number);
      for (const s of [0, 1, 2, 3] as Suit[]) {
        const c = cents(foundationHz(cardId(s, r as Rank)), exact);
        expect(c).toBeCloseTo(SUIT_DETUNE_CENTS[s] as number, 6);
      }
    }
    // the second deck sounds like the first
    expect(foundationHz(52 + 5)).toBe(foundationHz(5));
  });

  it('plays high notes softer (loudness compensation), never louder than 1', () => {
    expect(pitchGain(midiToHz(72))).toBe(1);
    expect(pitchGain(midiToHz(60))).toBe(1);
    const top = pitchGain(midiToHz(100));
    expect(top).toBeGreaterThan(0.4);
    expect(top).toBeLessThan(0.55);
    let prev = 1;
    for (const n of FOUNDATION_NOTES) {
      const g = pitchGain(midiToHz(n));
      expect(g).toBeLessThanOrEqual(prev);
      prev = g;
    }
  });
});

describe('vibration patterns', () => {
  it('match the design table at "Normal" (pick: 8 ms raised to the 10 ms motor floor)', () => {
    expect(MIN_PULSE_MS).toBe(10);
    expect(vibrationFor('pick')).toEqual([10]);
    expect(vibrationFor('place')).toEqual([12]);
    expect(vibrationFor('draw')).toEqual([12]);
    expect(vibrationFor('foundation')).toEqual([18]);
    expect(vibrationFor('nope')).toEqual([10, 40, 10]);
    expect(vibrationFor('suitComplete')).toEqual([15, 30, 15, 30, 25]);
    expect(vibrationFor('win')).toEqual([30, 60, 30, 60, 80]);
    expect(vibrationFor('flip')).toBeNull();
    expect(vibrationFor('deal', 'deal')).toBeNull();
  });

  it('scales pulses (not pauses) per level: Leicht ×0.6, Stark ×1.5, Aus = nothing', () => {
    expect(scalePattern([20, 40, 20], 'light')).toEqual([12, 40, 12]);
    expect(scalePattern([10, 40, 10], 'light')).toEqual([10, 40, 10]);
    expect(scalePattern([10, 40, 10], 'strong')).toEqual([15, 40, 15]);
    expect(scalePattern([30, 60, 30, 60, 80], 'strong')).toEqual([45, 60, 45, 60, 120]);
    expect(scalePattern([12], 'normal')).toEqual([12]);
    expect(scalePattern([12], 'off')).toEqual([]);
    expect(vibrationFor('win', 'player', 'off')).toBeNull();
    // the shortest pulse a motor still feels
    expect(scalePattern([8], 'light')).toEqual([MIN_PULSE_MS]);
    expect(scalePattern([12], 'light')).toEqual([MIN_PULSE_MS]);
    // the settings preview is felt at every level: two foundation pulses
    expect(scalePattern(VIBRATION_PREVIEW, 'light')).toEqual([11, 80, 11]);
    expect(scalePattern(VIBRATION_PREVIEW, 'strong')).toEqual([27, 80, 27]);
    for (const level of ['light', 'normal', 'strong'] as const) {
      for (const p of Object.values(VIBRATION)) for (const ms of scalePattern(p, level)) expect(Number.isInteger(ms) && ms >= MIN_PULSE_MS).toBe(true);
    }
  });
});

describe('recycle (the waste turned over)', () => {
  it('has its own short riffle and the "draw" buzz; undone it is a soft place', () => {
    expect(soundFor('recycle')).toEqual({ recipe: 'recycle', gain: 1 });
    expect(vibrationFor('recycle')).toEqual([12]);
    expect(soundFor('recycle', 'undo')).toEqual({ recipe: 'place', gain: 0.6 });
    expect(vibrationFor('recycle', 'undo')).toBeNull();
  });
});

describe('context suppression', () => {
  it('never vibrates during deal, auto-complete or undo (only the win buzz after it)', () => {
    for (const cause of ['deal', 'auto', 'undo'] as FxCause[]) {
      for (const e of ALL) {
        if (e === 'win') continue;
        expect(vibrationFor(e, cause)).toBeNull();
      }
    }
    expect(vibrationFor('win', 'auto')).toEqual([30, 60, 30, 60, 80]);
  });

  it('undo only plays a soft "place"; the deal only its riffle', () => {
    for (const e of ALL) {
      const u = soundFor(e, 'undo');
      if (e === 'place' || e === 'draw' || e === 'recycle') expect(u).toEqual({ recipe: 'place', gain: 0.6 });
      else expect(u).toBeNull();
      const d = soundFor(e, 'deal');
      if (e === 'deal') expect(d).toEqual({ recipe: 'deal', gain: 1 });
      else expect(d).toBeNull();
    }
    expect(soundFor('deal', 'player')).toBeNull();
  });

  it('auto-complete keeps its (slightly softer) melody; the player hears everything', () => {
    expect(soundFor('foundation', 'auto')).toEqual({ recipe: 'foundation', gain: 0.75 });
    expect(soundFor('suitComplete', 'auto')?.recipe).toBe('suitComplete');
    expect(soundFor('flip', 'auto')?.recipe).toBe('flip');
    expect(soundFor('pick', 'auto')).toBeNull();
    for (const e of ALL) if (e !== 'deal') expect(soundFor(e, 'player')).toEqual({ recipe: e, gain: 1 });
  });
});

describe('voices and coalescing', () => {
  it('keeps at most MAX_VOICES; drops the oldest first', () => {
    const lim = new VoiceLimiter<number>();
    expect(MAX_VOICES).toBe(6);
    const dropped: number[] = [];
    for (let i = 0; i < 9; i++) dropped.push(...lim.add(i, i * 0.01, 5));
    expect(dropped).toEqual([0, 1, 2]);
    expect(lim.size).toBe(6);
  });

  it('forgets voices that have ended', () => {
    const lim = new VoiceLimiter<string>(2);
    expect(lim.add('a', 0, 0.1)).toEqual([]);
    expect(lim.add('b', 0.05, 0.2)).toEqual([]);
    expect(lim.add('c', 0.15, 0.3)).toEqual([]); // a ended at 0.1
    expect(lim.add('d', 0.16, 0.3)).toEqual(['b']);
    expect(lim.clear().sort()).toEqual(['c', 'd']);
    expect(lim.size).toBe(0);
  });

  it('plays the same event once when it repeats within 40 ms', () => {
    const co = new Coalescer();
    expect(co.accept('place', 1000)).toBe(true);
    expect(co.accept('place', 1010)).toBe(false);
    expect(co.accept('foundation', 1010)).toBe(true);
    expect(co.accept('place', 1045)).toBe(true);
    expect(co.accept('place', 1080)).toBe(false);
  });
});

describe('volume and deal riffle', () => {
  it('volume curve: 0 → silent, 1 → full, squared in between, garbage → default', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(1)).toBe(1);
    expect(volumeToGain(0.5)).toBeCloseTo(0.25, 9);
    expect(volumeToGain(3)).toBe(1);
    expect(volumeToGain(Number.NaN)).toBeCloseTo(0.49, 9);
  });

  it('deal: one tick per 2 cards, 30–60 ms apart, gain 0.05–0.1', () => {
    let seed = 1;
    const rand = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const ticks = dealTicks(28, rand);
    expect(ticks).toHaveLength(14);
    for (let i = 1; i < ticks.length; i++) {
      const gap = (ticks[i] as { at: number }).at - (ticks[i - 1] as { at: number }).at;
      expect(gap).toBeGreaterThanOrEqual(0.03);
      expect(gap).toBeLessThanOrEqual(0.06);
    }
    for (const t of ticks) expect(t.gain >= 0.05 && t.gain <= 0.1).toBe(true);
  });
});
