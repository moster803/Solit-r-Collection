/**
 * Hook point for sound and haptics (Phase 2, design.md §3 "Haptics" / "Sound").
 *
 * The board and the game screen report what happened here; for now nothing listens, so
 * every call is a no-op. Phase 2 sets a handler that plays the synthesised sounds and
 * vibration patterns (and stays silent during deal, auto-complete and undo, which the
 * `context` tells it).
 */

import type { CardId } from '../engine/card';

export type FeedbackEvent = 'pick' | 'place' | 'nope' | 'flip' | 'draw' | 'foundation' | 'suitComplete' | 'deal' | 'win';
export type FeedbackContext = 'player' | 'deal' | 'auto' | 'undo';

export interface FeedbackDetail {
  card?: CardId;
  context?: FeedbackContext;
}

type Handler = (e: FeedbackEvent, d: FeedbackDetail) => void;

let handler: Handler | null = null;

/** Phase 2: install the sound/haptics player. */
export function setFeedbackHandler(h: Handler | null): void {
  handler = h;
}

export function feedback(e: FeedbackEvent, d: FeedbackDetail = {}): void {
  handler?.(e, d);
}
