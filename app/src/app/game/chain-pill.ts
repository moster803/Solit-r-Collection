/**
 * Quick-game decorations on the board (docs/analyse/schnelle-spiele.md §11.2):
 * - the chain pill "Kette 5" at `BoardLayout.chainAt` (TriPeaks, Golf): shown from a chain of 2,
 *   pops (scale 1 → 1.15 → 1 over MOTION.chainPop) on every increase, fades out (200 ms) when the
 *   chain resets; a chain of 3 or more that a draw ended stays readable 600 ms first (with a small
 *   emphasis); reduced motion / off: plain text, no pop, no fade (a long chain still stays 600 ms);
 * - the score pop "+50" (points games, normal motion only): rises 0.4 card heights from where the
 *   card landed and fades over MOTION.scorePop.
 *
 * Both are decorations outside the card layer: aria-hidden (the HUD has the score), no pointer
 * events, never tracked as board animations (`BoardView.animating`, `audit()` stay as they are).
 */

import { EASE, MOTION, type MotionLevel } from '../../render/motion';
import type { BoardLayout } from '../../render/layout-engine';
import { t } from '../i18n';

/** Above resting cards (< 3800), below flights (FLY_Z 4000 in board-view.ts). */
const PILL_Z = '3900';
const POP_Z = '3950';
const FADE_MS = 200;
/** A chain of this length or more stays in view HOLD_MS after it ended (review P6). */
const HOLD_FROM = 3;
const HOLD_MS = 600;

export class ChainPill {
  private el: HTMLElement | null = null;
  private inner: HTMLElement | null = null;
  private shown = 0;
  private fade: Animation | null = null;
  private holdTimer = 0;

  constructor(private readonly board: HTMLElement) {}

  /**
   * Shows chain length `n` at the layout's `chainAt` (nothing without it). `pop`: the chain just
   * grew by a played card (normal motion: the pill pops; a reset fades out).
   */
  sync(L: BoardLayout | null, n: number, motion: MotionLevel, pop: boolean): void {
    const at = L?.chainAt ?? null;
    if (!at) {
      this.hide('now');
      return;
    }
    const want = n >= 2 ? n : 0;
    if (!want) {
      // a chain of HOLD_FROM or more that a move just ended keeps its number in view for a moment
      // (the moment it deserves credit); a shorter one fades; undo, a new deal: gone at once
      const mode = !pop || this.shown === 0 ? 'now' : this.shown >= HOLD_FROM ? 'hold' : motion === 'normal' ? 'fade' : 'now';
      this.hide(mode, motion);
      return;
    }
    const { el, inner } = this.ensure();
    this.stopFade();
    el.hidden = false;
    const tr = `translate3d(${Math.round(at.x * 10) / 10}px,${Math.round(at.y * 10) / 10}px,0) translate(-50%,-50%)`;
    if (el.style.transform !== tr) el.style.transform = tr;
    const text = t.board.chain(want);
    if (inner.textContent !== text) inner.textContent = text;
    el.dataset.chain = String(want);
    if (pop && motion === 'normal' && want > this.shown) {
      inner.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.15)', offset: 0.45 }, { transform: 'scale(1)' }], { duration: MOTION.chainPop, easing: EASE.spring });
    }
    this.shown = want;
  }

  private ensure(): { el: HTMLElement; inner: HTMLElement } {
    if (this.el && this.inner) return { el: this.el, inner: this.inner };
    const el = document.createElement('div');
    el.className = 'chain-pill';
    el.setAttribute('aria-hidden', 'true');
    el.style.zIndex = PILL_Z;
    const inner = document.createElement('span');
    el.append(inner);
    this.board.append(el);
    this.el = el;
    this.inner = inner;
    return { el, inner };
  }

  private stopFade(): void {
    this.fade?.cancel();
    this.fade = null;
    clearTimeout(this.holdTimer);
    this.holdTimer = 0;
  }

  /**
   * 'now': hidden at once; 'fade': fades out over FADE_MS; 'hold' (a chain of HOLD_FROM or more
   * just ended): normal motion gives the number a small emphasis, holds it HOLD_MS and then fades;
   * reduced motion / off shows it HOLD_MS unchanged, then hides it.
   */
  private hide(mode: 'now' | 'fade' | 'hold', motion: MotionLevel = 'normal'): void {
    const el = this.el;
    this.shown = 0;
    if (!el || el.hidden) return;
    const gone = (): void => {
      el.hidden = true;
      if (el.dataset.chain) delete el.dataset.chain;
    };
    if (mode === 'now') {
      this.stopFade();
      gone();
      return;
    }
    if (this.fade || this.holdTimer) return;
    if (mode === 'hold' && motion !== 'normal') {
      this.holdTimer = window.setTimeout(() => {
        this.holdTimer = 0;
        gone();
      }, HOLD_MS);
      return;
    }
    const total = mode === 'hold' ? HOLD_MS + FADE_MS : FADE_MS;
    const keep = mode === 'hold' ? HOLD_MS / total : 0;
    const a = el.animate([{ opacity: 1 }, { opacity: 1, offset: keep }, { opacity: 0 }], { duration: total, easing: 'linear' });
    if (mode === 'hold' && this.inner) {
      this.inner.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.18 }, { transform: 'scale(1)', offset: 0.4 }], { duration: total, easing: EASE.out });
    }
    this.fade = a;
    a.finished.then(
      () => {
        if (this.fade !== a) return;
        this.fade = null;
        gone();
      },
      () => undefined,
    );
  }

  /** "+n" rising from (x, y) = the top-left of the card that scored (normal motion only). */
  scorePop(L: BoardLayout | null, x: number, y: number, delta: number, motion: MotionLevel): void {
    if (!L || motion !== 'normal' || !(delta > 0)) return;
    const el = document.createElement('div');
    el.className = 'score-pop';
    el.setAttribute('aria-hidden', 'true');
    el.style.zIndex = POP_Z;
    el.textContent = `+${t.fmtInt(delta)}`;
    const cx = Math.round((x + L.cw / 2) * 10) / 10;
    const cy = Math.round(y * 10) / 10;
    el.style.transform = `translate3d(${cx}px,${cy}px,0) translate(-50%,-50%)`;
    this.board.append(el);
    const rise = Math.round(L.ch * 0.4);
    const a = el.animate(
      [
        { transform: `translate3d(${cx}px,${cy}px,0) translate(-50%,-50%)`, opacity: 0 },
        { transform: `translate3d(${cx}px,${cy - rise * 0.35}px,0) translate(-50%,-50%)`, opacity: 1, offset: 0.2 },
        { transform: `translate3d(${cx}px,${cy - rise}px,0) translate(-50%,-50%)`, opacity: 0 },
      ],
      { duration: MOTION.scorePop, easing: EASE.out, fill: 'forwards' },
    );
    a.finished.then(
      () => el.remove(),
      () => el.remove(),
    );
  }

  /** Removes every score pop at once (new deal, settle). */
  clearPops(): void {
    for (const el of this.board.querySelectorAll('.score-pop')) {
      for (const a of el.getAnimations()) a.cancel();
      el.remove();
    }
  }
}
