/**
 * The HUD's fit ladder (GameScreen.fitHud): what a HUD with a deal number gives up, step by step,
 * when its tag does not fit. Each rung is a class on `.hud` (app.css) and keeps everything the
 * rungs before it took away.
 *
 * - `tight`: smaller gaps, no spacer;
 * - `lean`: the move counter goes (only visually: screen readers keep it). Only where the HUD shows
 *   points (or cards left): there the score says more than the moves, and the words "Zeit" /
 *   "Punkte" are worth more than a third number without a word;
 * - `clock`: the word "Zeit" goes ("4:05" reads as a time on its own; the other words stay);
 * - `bare`: the words "Züge", "Punkte" go too (again only visually).
 *
 * Only after the last rung is the tag shortened with "…".
 */
export type HudRung = 'tight' | 'lean' | 'clock' | 'bare';

export function hudFitRungs(showsPoints: boolean): readonly HudRung[] {
  return showsPoints ? ['tight', 'lean', 'clock', 'bare'] : ['tight', 'clock', 'bare'];
}
