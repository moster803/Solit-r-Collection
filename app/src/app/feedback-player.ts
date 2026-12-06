/**
 * Sound and vibration player behind the feedback hook (feedback.ts). Decisions come from
 * src/fx/spec.ts (which event sounds / vibrates in which context), execution from
 * src/fx/sound.ts (Web Audio) and src/fx/haptics.ts (navigator.vibrate).
 *
 * Every motion level fires the events (reduced motion only changes the visuals). Sounds follow
 * what is seen, each when its card arrives: with reduced motion or "Aus" an auto-complete lands
 * all cards in one render, so it plays one foundation note and one roll (then the win), not
 * the 52-note run of the animated version. Intended: no sounds after the picture has settled.
 */

import { setFeedbackHandler, type FeedbackDetail, type FeedbackEvent } from './feedback';
import { Coalescer, VIBRATION_PREVIEW, chainHz, foundationHz, scalePattern, soundFor, vibrationFor, type SoundCue, type VibrationLevel } from '../fx/spec';
import { SoundPlayer } from '../fx/sound';
import type { SynthParams } from '../fx/synth';
import { canVibrate, vibrate } from '../fx/haptics';
import type { GlobalSettings } from '../settings/settings';
import type { CardId } from '../engine/card';

export interface FxLogEntry {
  e: FeedbackEvent;
  cause: string;
  card: CardId | null;
  /** Chain length of a 'chain' event (its pitch); absent for other events. */
  count?: number;
  sound: string | null;
  /** Whether the sound was actually started (false: off, no context yet, suspended). */
  played: boolean;
  vibrate: number[] | null;
  /** AudioContext state at that moment ('none' = not created). */
  audio: string;
}

export class FeedbackPlayer {
  readonly sound = new SoundPlayer();
  private readonly co = new Coalescer();
  private level: VibrationLevel = 'normal';
  /** Last events (test hook only). */
  readonly log: FxLogEntry[] = [];
  logging = false;

  apply(g: GlobalSettings): void {
    this.sound.configure(g.sound, g.volume);
    this.level = g.vibration;
  }

  get canVibrate(): boolean {
    return canVibrate();
  }

  handle(e: FeedbackEvent, d: FeedbackDetail): void {
    const cause = d.context ?? 'player';
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // the same sound twice in one moment (a run of cards landing together): once. Foundation
    // notes differ per card, so they never merge (a janky auto-complete keeps its melody).
    if (!this.co.accept(`${e}/${cause}/${e === 'foundation' ? (d.card ?? '') : e === 'chain' ? (d.count ?? '') : ''}`, now)) return;
    const cue = soundFor(e, cause);
    const played = cue ? this.sound.play(cue, feedbackParams(e, d)) : false;
    const pattern = this.level === 'off' ? null : vibrationFor(e, cause, this.level);
    if (pattern) vibrate(pattern);
    if (this.logging) {
      this.log.push({ e, cause, card: d.card ?? null, ...(e === 'chain' && d.count !== undefined ? { count: d.count } : {}), sound: cue?.recipe ?? null, played, vibrate: pattern, audio: this.sound.contextState });
      if (this.log.length > 80) this.log.splice(0, this.log.length - 80);
    }
  }

  /** Settings: short sample after a change (the tap that changed it unlocks audio). */
  previewSound(): void {
    const cue: SoundCue = { recipe: 'foundation', gain: 1 };
    this.sound.preview(cue, { hz: foundationHz(4) });
  }

  previewVibration(level: VibrationLevel): void {
    const p = scalePattern(VIBRATION_PREVIEW, level);
    if (p.length) vibrate(p);
  }
}

/** Synth parameters of an event: the foundation note of the card, the deal's card count. */
export function feedbackParams(e: FeedbackEvent, d: FeedbackDetail): SynthParams {
  if (e === 'foundation' && d.card !== undefined) return { hz: foundationHz(d.card) };
  if (e === 'chain') return { hz: chainHz(d.count ?? 1) };
  if (e === 'deal' && d.count !== undefined && d.count > 0) return { count: d.count };
  return {};
}

let player: FeedbackPlayer | null = null;

/** Installs the player as the feedback handler (once) and applies the settings. */
export function installFeedback(g: GlobalSettings): FeedbackPlayer {
  if (!player) {
    const p = new FeedbackPlayer();
    player = p;
    setFeedbackHandler((e, d) => p.handle(e, d));
  }
  player.apply(g);
  return player;
}
