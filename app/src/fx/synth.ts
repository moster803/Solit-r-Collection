/**
 * Synthesised sounds (design.md §3 "Sound"): no audio files, only oscillators, one shared
 * noise buffer, filters and gain envelopes. Works on any BaseAudioContext, so the same
 * recipes render offline (OfflineAudioContext) for level checks.
 *
 * Softness rules: every envelope starts at 0 and rises along a sin²-like curve (≥ 2 ms, no click), ends far
 * below audibility before its source stops, and noise is always band-limited (no hiss
 * above ≈ 5 kHz). Levels are measured, not guessed (offline renders, see app/design/README.md "Sounds").
 */

import { ACHIEVEMENT_NOTES, ACHIEVEMENT_STEP_S, SUIT_ROLL_NOTES, SUIT_ROLL_STEP_S, WIN_NOTES, WIN_STEP_S, dealTicks, midiToHz, pitchGain, type SoundCue } from './spec';

export interface Voice {
  /** The voice's own output (faded out when the voice limit drops it). */
  out: GainNode;
  sources: AudioScheduledSourceNode[];
  start: number;
  end: number;
}

export interface SynthParams {
  /** Foundation note in Hz. */
  hz?: number;
  /** Deal: number of cards dealt (the riffle has one tick per 2 cards; default 28, Klondike). */
  count?: number;
}

/** 1 s of white noise, created once and reused by every noise burst. */
export function makeNoise(ac: BaseAudioContext): AudioBuffer {
  const len = Math.round(ac.sampleRate);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  // a small LCG: the same noise every time (no Math.random needed, deterministic renders)
  let s = 0x2f6b1d3;
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    d[i] = s / 2147483648 - 1;
  }
  return buf;
}

class Builder {
  readonly sources: AudioScheduledSourceNode[] = [];
  end: number;
  constructor(
    readonly ac: BaseAudioContext,
    readonly out: GainNode,
    readonly noise: AudioBuffer,
    readonly t: number,
  ) {
    this.end = t;
  }

  /** Gain node with a smooth (sin²-like) attack and an exponential tail (time constant `tau`), silent by `t + attack + 9·tau`. */
  env(at: number, peak: number, attack: number, tau: number, to: AudioNode = this.out): GainNode {
    const g = this.ac.createGain();
    const p = g.gain;
    rise(p, at, peak, attack);
    p.setTargetAtTime(0, at + attack, tau);
    g.connect(to);
    this.end = Math.max(this.end, at + attack + tau * 9);
    return g;
  }

  filter(type: BiquadFilterType, freq: number, q: number, to: AudioNode): BiquadFilterNode {
    const f = this.ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    return f;
  }

  /** A burst of the shared noise from a random-ish offset (so two ticks never sound identical). */
  noiseBurst(at: number, dur: number, to: AudioNode, seed: number): void {
    const src = this.ac.createBufferSource();
    src.buffer = this.noise;
    src.connect(to);
    const offset = ((seed * 0.6180339887) % 1) * (this.noise.duration - dur - 0.05);
    src.start(at, Math.max(0, offset), dur + 0.05);
    this.sources.push(src);
  }

  osc(type: OscillatorType, hz: number, at: number, stop: number, to: AudioNode, detuneCents = 0): OscillatorNode {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(hz, at);
    o.detune.value = detuneCents;
    o.connect(to);
    o.start(at);
    o.stop(stop);
    this.sources.push(o);
    return o;
  }

  /** Mallet-like tone: sine + 20 % triangle, 5 ms attack, ≈ 220 ms decay. */
  tone(at: number, hz: number, peak: number, tau = 0.075): void {
    const lp = this.filter('lowpass', 5200, 0.5, this.env(at, peak * pitchGain(hz), 0.005, tau));
    const stop = at + 0.005 + tau * 9;
    this.osc('sine', hz, at, stop, lp);
    const tri = this.ac.createGain();
    tri.gain.value = 0.2;
    tri.connect(lp);
    this.osc('triangle', hz, at, stop, tri);
  }

  /** Card on cloth: band-passed noise + (optionally) a low sine thump with a pitch drop. */
  cardTap(at: number, peak: number, centre: number, dur: number, thump: number, seed: number): void {
    const bp = this.filter('bandpass', centre, 0.9, this.filter('lowpass', 4200, 0.5, this.env(at, peak, 0.003, dur / 3.2)));
    this.noiseBurst(at, dur + 0.04, bp, seed);
    if (thump > 0) {
      const g = this.env(at, thump, 0.004, 0.012);
      const o = this.osc('sine', 150, at, at + 0.11, g);
      o.frequency.exponentialRampToValueAtTime(90, at + 0.03);
    }
  }
}

/**
 * sin²-like rise from 0 to `peak` in three linear segments (0 → ¼ → ¾ → 1): starts flat, so
 * no click even at 2 ms. No setValueCurveAtTime: when the audio clock jumps past `at` (a busy
 * phone), Chrome clamps the curve and the next event to the same time and throws "overlaps";
 * ramps never throw.
 */
function rise(p: AudioParam, at: number, peak: number, attack: number): void {
  p.setValueAtTime(0, at);
  p.linearRampToValueAtTime(peak * 0.25, at + attack / 3);
  p.linearRampToValueAtTime(peak * 0.75, at + (attack * 2) / 3);
  p.linearRampToValueAtTime(peak, at + attack);
}

/**
 * Peak level of each recipe (before the master volume). Balanced by measuring, not by ear:
 * loudest 50 ms RMS, A-weighted, after a 400 Hz highpass (a phone speaker loses the bass).
 * The routine sounds (pick, flip, place, draw, nope) sit within ≈ 6 dB of each other, the
 * foundation notes ≈ 6 dB above a placed card, the win ≈ 10 dB above it; an error ("nope")
 * is never louder than a successful move. Table: app/design/README.md, "Sounds".
 */
export const LEVEL = {
  pick: 0.22,
  flip: 0.17,
  place: 0.32,
  placeThump: 0.1,
  draw: 0.2,
  drawThump: 0.07,
  recycle: 0.09,
  deal: 1.4,
  nope: 0.055,
  foundation: 0.07,
  suitComplete: 0.045,
  win: 0.05,
  winPad: 0.016,
  /** Two bell tones with a soft octave partial: about a foundation note each, well below 'win'. */
  achievement: 0.055,
  achievementPartial: 0.12,
} as const;

let seedCounter = 1;

/**
 * Schedules one sound at `t` into `dest` and returns it as a voice. `cue.gain` scales the
 * whole voice (undo's soft place).
 */
export function playRecipe(ac: BaseAudioContext, dest: AudioNode, noise: AudioBuffer, cue: SoundCue, t: number, p: SynthParams = {}): Voice {
  const out = ac.createGain();
  out.gain.value = cue.gain;
  out.connect(dest);
  const b = new Builder(ac, out, noise, t);
  const seed = seedCounter++;
  switch (cue.recipe) {
    case 'pick': {
      // a light "tk" of the card leaving the cloth
      const bp = b.filter('bandpass', 2500, 1.2, b.filter('lowpass', 4000, 0.5, b.env(t, LEVEL.pick, 0.002, 0.008)));
      b.noiseBurst(t, 0.025, bp, seed);
      break;
    }
    case 'place':
      b.cardTap(t, LEVEL.place, 1200, 0.04, LEVEL.placeThump, seed);
      break;
    case 'draw':
      // the "place" recipe a little softer, brighter and longer (a card sliding off the stock)
      b.cardTap(t, LEVEL.draw, 1500, 0.055, LEVEL.drawThump, seed);
      break;
    case 'recycle': {
      // the waste turned over onto the stock: a short, quiet riffle (12 ticks in ≈ 0.25 s)
      let r = seed * 7919;
      const rnd = (): number => ((r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 4294967296);
      let at = 0;
      for (let i = 0; i < 12; i++) {
        b.cardTap(t + at, LEVEL.recycle * (0.75 + rnd() * 0.25) * (1 - i * 0.03), 1300 + (i % 3) * 180, 0.025, 0, seed + i);
        at += 0.016 + rnd() * 0.012;
      }
      break;
    }
    case 'flip': {
      // two soft ticks 18 ms apart, high but band-limited ("highpass 3 kHz" made a hiss)
      for (const [dt, k] of [[0, 1], [0.018, 0.75]] as const) {
        const hp = b.filter('bandpass', 2900, 0.8, b.filter('lowpass', 5000, 0.5, b.env(t + dt, LEVEL.flip * k, 0.002, 0.005)));
        b.noiseBurst(t + dt, 0.02, hp, seed + dt);
      }
      break;
    }
    case 'deal': {
      for (const [i, tick] of dealTicks(p.count ?? 28).entries()) {
        b.cardTap(t + tick.at, tick.gain * LEVEL.deal, 1100 + (i % 3) * 150, 0.03, 0, seed + i);
      }
      break;
    }
    case 'foundation':
      b.tone(t, p.hz ?? midiToHz(72), LEVEL.foundation);
      break;
    case 'suitComplete':
      SUIT_ROLL_NOTES.forEach((n, i) => b.tone(t + 0.07 + i * SUIT_ROLL_STEP_S, midiToHz(n), LEVEL.suitComplete, 0.09));
      break;
    case 'nope': {
      // a soft low "bwop" sliding down 220 → 180 Hz (with its octave, so phone speakers play it)
      const lp = b.filter('lowpass', 800, 0.6, b.env(t, LEVEL.nope, 0.008, 0.03));
      for (const [hz, k] of [[220, 1], [440, 0.45]] as const) {
        const g = ac.createGain();
        g.gain.value = k;
        g.connect(lp);
        const o = b.osc('sine', hz, t, t + 0.3, g);
        o.frequency.exponentialRampToValueAtTime(hz * (180 / 220), t + 0.09);
      }
      break;
    }
    case 'achievement': {
      // two soft bells a fourth apart (A5 → D6), ≈ 0.5 s decay each, a quiet octave partial for the shimmer
      ACHIEVEMENT_NOTES.forEach((n, i) => {
        const at = t + i * ACHIEVEMENT_STEP_S;
        const hz = midiToHz(n);
        b.tone(at, hz, LEVEL.achievement, 0.06);
        b.tone(at, hz * 2, LEVEL.achievement * LEVEL.achievementPartial, 0.04);
      });
      break;
    }
    case 'win': {
      WIN_NOTES.forEach((n, i) => b.tone(t + i * WIN_STEP_S, midiToHz(n), LEVEL.win, 0.12));
      // pad: two detuned saws (C4 + G4 each), low-passed, slow swell, 1.2 s release
      const padStart = t + 0.05;
      const g = ac.createGain();
      const gp = g.gain;
      rise(gp, padStart, LEVEL.winPad, 0.35);
      gp.setValueAtTime(LEVEL.winPad, padStart + 0.6);
      gp.setTargetAtTime(0, padStart + 0.6, 1.2 / 5);
      g.connect(out);
      const lp = b.filter('lowpass', 1200, 0.4, g);
      const stop = padStart + 0.6 + 1.2 * 1.6;
      for (const hz of [midiToHz(60), midiToHz(67)]) {
        b.osc('sawtooth', hz, padStart, stop, lp, -8);
        b.osc('sawtooth', hz, padStart, stop, lp, 8);
      }
      b.end = Math.max(b.end, stop);
      break;
    }
  }
  return { out, sources: b.sources, start: t, end: b.end };
}

/** Fades a voice out quickly (voice limit, sound switched off) and stops its sources. */
export function stopVoice(v: Voice, now: number): void {
  try {
    v.out.gain.cancelScheduledValues(now);
    v.out.gain.setValueAtTime(v.out.gain.value, now);
    v.out.gain.linearRampToValueAtTime(0, now + 0.02);
  } catch {
    /* ignore */
  }
  for (const s of v.sources) {
    try {
      s.stop(now + 0.03);
    } catch {
      /* already stopped */
    }
  }
}
