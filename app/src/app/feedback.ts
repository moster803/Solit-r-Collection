/**
 * Hook point for sound and haptics (design.md §3 "Haptics" / "Sound").
 *
 * The board and the game screen report what happened here; the handler installed by
 * feedback-player.ts plays the synthesised sounds and vibration patterns. The `context`
 * tells it who caused the event: it never vibrates during deal, auto-complete and undo,
 * and undo only plays a soft "place".
 *
 * Who emits what (src/render/board-view.ts unless noted):
 *   pick          a press on a movable card becomes a drag (the lift itself is silent: a tap
 *                 sounds only where the card lands, so one tap = one buzz)
 *   place / draw  a card lands on a tableau pile / comes off the stock
 *   recycle       cards go back onto the stock (the waste turned over; a short riffle)
 *   foundation    a card lands on a foundation (suitComplete too, for a king)
 *   chain         a card lands on a `land: 'chain'` pile from a non-stock pile (TriPeaks/Golf waste,
 *                 Pyramide's "Abgeräumt"): a rising note, count = chain length (RenderOptions.chain)
 *   flip          a card turns over in place (a tableau card revealed, or turned back by undo)
 *   nope          invalid tap (shake) or a drag dropped away from its pile (board-input.ts)
 *   deal / win    game-screen.ts, when the deal starts / when the celebration starts
 *   achievement   game-screen.ts, once when the win / "Keine Züge mehr" sheet opens with new Erfolge
 */

import type { CardId } from '../engine/card';

export type FeedbackEvent = 'pick' | 'place' | 'nope' | 'flip' | 'draw' | 'recycle' | 'foundation' | 'suitComplete' | 'chain' | 'deal' | 'win' | 'achievement';
export type FeedbackContext = 'player' | 'deal' | 'auto' | 'undo';

export interface FeedbackDetail {
  card?: CardId;
  context?: FeedbackContext;
  /** 'deal': how many cards are dealt (length of the riffle); 'chain': the chain length after the move (pitch). */
  count?: number;
}

type Handler = (e: FeedbackEvent, d: FeedbackDetail) => void;

let handler: Handler | null = null;

/** Installs the sound/haptics player (feedback-player.ts). */
export function setFeedbackHandler(h: Handler | null): void {
  handler = h;
}

export function feedback(e: FeedbackEvent, d: FeedbackDetail = {}): void {
  // Sound and vibration are extras: whatever goes wrong there must never break a move
  // (the board calls this from its animation callbacks).
  try {
    handler?.(e, d);
  } catch (err) {
    if (typeof console !== 'undefined') console.warn('feedback', e, err);
  }
}
