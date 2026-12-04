/**
 * Sound player: ONE lazy AudioContext, created on the first user gesture while sound is
 * on (never while it is off), master gain → DynamicsCompressor → speakers, one shared
 * noise buffer, at most MAX_VOICES sounds at once (the oldest is faded out). Suspended
 * while the page is hidden, and after IDLE_SUSPEND_MS without a sound (a running context
 * keeps the phone's audio output awake and costs battery); the next tap resumes it.
 */

import { MAX_VOICES, VoiceLimiter, volumeToGain, type SoundCue } from './spec';
import { makeNoise, playRecipe, stopVoice, type SynthParams, type Voice } from './synth';

/**
 * Overall level of the recipes (their balance: LEVEL in synth.ts). Measured offline at 70 %
 * volume (peak dBFS): pick ≈ −20, place ≈ −12, nope ≈ −19, foundation A ≈ −18 … K ≈ −25,
 * win ≈ −10; a full auto-complete plus the win peaks at ≈ −10 (−4.4 at 100 %, no clipping).
 */
export const MAKEUP_GAIN = 4.4;

/** The context is suspended after this long without a sound (battery); a tap resumes it. */
export const IDLE_SUSPEND_MS = 30_000;
/** A sound asked for while the context wakes up from idle still plays if it is this fresh. */
const WAKE_GRACE_MS = 250;

type Ctor = typeof AudioContext;

function audioCtor(): Ctor | null {
  const w = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export class SoundPlayer {
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices = new VoiceLimiter<Voice>(MAX_VOICES);
  private enabled = false;
  private volume = 0.7;
  /** How many AudioContexts this player made (tests: must stay 0 while sound is off). */
  created = 0;
  /** Last error while scheduling a sound (test hook). */
  lastError = '';
  /** Idle time before the context is suspended (tests shorten it). */
  idleMs = IDLE_SUSPEND_MS;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof document === 'undefined') return;
    // The context may only start from a user gesture. Touch: pointerdown is not yet an
    // activation, pointerup/touchend/click are, so all of them try (cheap when running).
    const unlock = (): void => this.unlock();
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(type, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ac) return;
      if (document.hidden) {
        this.disarmIdle();
        void this.ac.suspend().catch(() => undefined);
      } else if (this.enabled) {
        void this.ac.resume().catch(() => undefined);
        this.armIdle();
      }
    });
  }

  get supported(): boolean {
    return audioCtor() !== null;
  }

  get contextState(): string {
    return this.ac?.state ?? 'none';
  }

  configure(enabled: boolean, volume: number): void {
    // volume 0 is "off" too: no context is created or kept running for silence
    this.enabled = enabled && this.supported && volume > 0;
    this.volume = volume;
    if (this.master && this.ac) this.master.gain.setTargetAtTime(volumeToGain(volume) * MAKEUP_GAIN, this.ac.currentTime, 0.02);
    if (!this.enabled && this.ac) {
      for (const v of this.voices.clear()) stopVoice(v, this.ac.currentTime);
      this.disarmIdle();
      void this.ac.suspend().catch(() => undefined);
    }
  }

  private disarmIdle(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** (Re)starts the idle countdown: suspends the context once it has been silent for `idleMs`. */
  private armIdle(): void {
    this.disarmIdle();
    if (!this.ac) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      const ac = this.ac;
      if (!ac || ac.state !== 'running') return;
      // a long sound (the win pad) still ringing: look again when it has ended
      const left = this.voices.lastEnd - ac.currentTime;
      if (left > 0) {
        this.idleTimer = setTimeout(() => this.armIdle(), left * 1000 + 50);
        return;
      }
      void ac.suspend().catch(() => undefined);
    }, this.idleMs);
  }

  /** From a user gesture: create the context (only while sound is on) or resume it. */
  unlock(): void {
    if (!this.enabled || (typeof document !== 'undefined' && document.hidden)) return;
    if (!this.ac) {
      const C = audioCtor();
      if (!C) return;
      try {
        this.ac = new C({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this.created++;
      const comp = this.ac.createDynamicsCompressor();
      // a safety net against clipping (win + a full auto-complete), not a sound shaper:
      // single sounds stay below the knee
      comp.threshold.value = -10;
      comp.knee.value = 8;
      comp.ratio.value = 8;
      comp.attack.value = 0.005;
      comp.release.value = 0.15;
      comp.connect(this.ac.destination);
      this.master = this.ac.createGain();
      this.master.gain.value = volumeToGain(this.volume) * MAKEUP_GAIN;
      this.master.connect(comp);
      this.noise = makeNoise(this.ac);
    }
    if (this.ac.state !== 'running') void this.ac.resume().catch(() => undefined);
    this.armIdle();
  }

  play(cue: SoundCue, p: SynthParams = {}): boolean {
    const ac = this.ac;
    if (!this.enabled || !ac || !this.master || !this.noise) return false;
    if (ac.state !== 'running') {
      // waking up from the idle suspend (the tap's resume() may still be on its way): play
      // when it runs, unless that takes so long that the sound would come late
      if (ac.state !== 'suspended' || (typeof document !== 'undefined' && document.hidden)) return false;
      const asked = performance.now();
      void ac.resume().then(
        () => void (performance.now() - asked < WAKE_GRACE_MS && this.play(cue, p)),
        () => undefined,
      );
      return false;
    }
    const t = ac.currentTime + 0.005;
    let v: Voice;
    try {
      v = playRecipe(ac, this.master, this.noise, cue, t, p);
    } catch (err) {
      this.lastError = String(err); // a sound must never break the game (an automation error, a closed context)
      return false;
    }
    for (const old of this.voices.add(v, t, v.end)) stopVoice(old, t);
    this.armIdle();
    return true;
  }

  /** Settings preview (called from the tap on the control): waits for the context to run. */
  preview(cue: SoundCue, p: SynthParams = {}): void {
    this.unlock();
    const ac = this.ac;
    if (!ac) return;
    if (ac.state === 'running') this.play(cue, p);
    else void ac.resume().then(() => this.play(cue, p), () => undefined);
  }
}
