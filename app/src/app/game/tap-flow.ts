/**
 * Tap decision of games with `ownTap` (TriPeaks, Golf, Pyramide; docs/analyse/schnelle-spiele.md
 * §7.2), DOM-free so it is unit-tested (tests/unit/shared-quick-hooks.test.ts). GameScreen does
 * what it says. The stock is handled before (its own path, both settings), so `pile` is never it.
 *
 * In this order:
 * 1. a selection exists (only Pyramide makes one): a tap on the selected card clears it; a tap on a
 *    pile that `canDrop` accepts plays `{ from: sel, to: pile }`; any other tap clears it and goes
 *    on as a fresh tap;
 * 2. an empty pile (`index < 0`) or a foundation ("Abgeräumt"): nothing;
 * 3. a card the game does not let you pick up: refuse if it is face up (shake + `whyNot`, e.g.
 *    'covered'), nothing for a face-down card or a waste card (TriPeaks/Golf: cards go there);
 * 4. the hint just shown: a tap on its card, or on the top card of its target pile (the partner
 *    of a Pyramide pair), plays it;
 * 5. `tapAction`: a move plays, 'select' marks the card and its partners, null refuses.
 */

import { movesFrom } from '../../engine/hints';
import type { Move } from '../../engine/moves';
import type { PileKind } from '../../engine/pile';
import type { GameState, PileId } from '../../engine/state';
import type { GameModule } from '../../games/types';

export interface OwnTapInput<O extends object> {
  game: GameModule<O>;
  s: GameState;
  o: O;
  selection: { pile: PileId; index: number } | null;
  pile: PileId;
  index: number;
  /** Kind of the tapped pile (layout). */
  kind: PileKind | undefined;
  /** The hint shown on this board version (any later change drops it), or null. */
  hint: Move | null;
}

export type OwnTapAction =
  | { do: 'nothing' }
  | { do: 'play'; move: Move; /** came from the shown hint */ hinted: boolean }
  | { do: 'select'; targets: PileId[] }
  | { do: 'refuse' };

/** What a tap does; `clear`: the existing selection must be cleared first. */
export function ownTapDecision<O extends object>(i: OwnTapInput<O>): OwnTapAction & { clear: boolean } {
  const { game, s, o, pile, index } = i;
  const sel = i.selection;
  const clear = !!sel;
  if (sel) {
    if (sel.pile === pile && (index === sel.index || index < 0)) return { do: 'nothing', clear };
    if (pile !== sel.pile && game.canDrop(s, sel.pile, sel.index, pile, o)) return { do: 'play', move: { t: 'move', from: sel.pile, index: sel.index, to: pile }, hinted: false, clear };
  }
  if (index < 0 || i.kind === 'foundation') return { do: 'nothing', clear };
  if (!game.canPickUp(s, pile, index, o)) {
    const c = (s.piles[pile] ?? [])[index];
    // the TriPeaks/Golf waste is where cards go, never a card to play: a curious tap on it is no
    // mistake (no shake, no "nope"; review D6). Pyramide's waste top can be picked up.
    if (i.kind === 'waste') return { do: 'nothing', clear };
    return { do: c !== undefined && s.faceUp[c] === 1 ? 'refuse' : 'nothing', clear };
  }
  const h = hintFor(i);
  if (h) return { do: 'play', move: h, hinted: true, clear };
  const r = game.tapAction?.(s, pile, index, o) ?? null;
  if (r === 'select') return { do: 'select', targets: movesFrom(game, s, o, pile, index).flatMap((m) => (m.t === 'move' ? [m.to] : [])), clear };
  return r ? { do: 'play', move: r, hinted: false, clear } : { do: 'refuse', clear };
}

/** The shown hint if this tap is on its card or on the top card of its target pile, and it is still legal. */
function hintFor<O extends object>(i: OwnTapInput<O>): Move | null {
  const m = i.hint;
  if (!m || m.t !== 'move') return null;
  const onRun = m.from === i.pile && m.index === i.index;
  const onTarget = m.to === i.pile && i.index >= 0 && i.index === (i.s.piles[i.pile] ?? []).length - 1;
  if (!onRun && !onTarget) return null;
  return i.game.isLegal(i.s, m, i.o) ? m : null;
}
