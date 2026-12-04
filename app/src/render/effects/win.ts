/**
 * Win celebration (own design): the 52 cards gather into a four-petal "rosette" — one
 * fanned petal per suit — in the middle of the table while small suit symbols drift
 * outwards on gentle spirals and fade. No bouncing cascade.
 *
 * Skipped entirely with reduced motion.
 */

import { rankOf, suitOf } from '../../engine/card';
import type { BoardView } from '../board-view';

export interface Celebration {
  /** Resolves when the main part is over (the dialog may open then). */
  done: Promise<void>;
  /** Stops particles immediately (new game). */
  stop(): void;
}

const GLYPHS = ['♠', '♥', '♦', '♣'];

export function celebrate(board: BoardView): Celebration {
  const L = board.layout;
  if (!L || board.motion === 'off') return { done: Promise.resolve(), stop: () => undefined };
  const W = L.width;
  const H = L.height;
  const cx = W / 2;
  // Portrait: the win sheet then covers the lower part of the board, so the rosette sits
  // in the upper part (centre at 36 % of the height, radius at most 30 % of it).
  const portrait = H > W;
  const cy = portrait ? H * 0.36 : H / 2;
  const scale = Math.min(1, (Math.min(W, H) * 0.46) / L.ch, portrait ? (H * 0.3) / L.ch : Infinity);
  const anims: Animation[] = [];

  board.cardElements.forEach((el, c) => {
    const p = L.cards[c];
    if (!p) return;
    const s = suitOf(c);
    const r = rankOf(c);
    const angle = s * 90 + 45 + (r - 7) * 6.5;
    const to = `translate3d(${cx - L.cw / 2}px,${cy - L.ch}px,0) rotate(${angle}deg) scale(${scale})`;
    const from = el.style.transform;
    el.classList.add('win');
    el.style.zIndex = String(4000 + r * 4 + s);
    el.style.transform = to;
    anims.push(el.animate([{ transform: from }, { transform: to }], { duration: 700, delay: (r - 1) * 55 + s * 14, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' }));
  });

  // particles
  const canvas = document.createElement('canvas');
  canvas.className = 'celebrate';
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  board.el.append(canvas);
  const ctx = canvas.getContext('2d');
  const styles = getComputedStyle(board.el);
  const colors = [styles.getPropertyValue('--gold').trim() || '#ffd36b', styles.getPropertyValue('--card').trim() || '#fbf8ef', styles.getPropertyValue('--red').trim() || '#c4122f'];
  const N = 46;
  const parts = Array.from({ length: N }, (_, i) => ({
    a: (i / N) * Math.PI * 2 + Math.random() * 0.3,
    v: 0.06 + Math.random() * 0.1,
    spin: (Math.random() < 0.5 ? -1 : 1) * (0.0006 + Math.random() * 0.0008),
    size: 10 + Math.random() * 12,
    g: GLYPHS[i % 4] as string,
    col: colors[i % colors.length] as string,
    delay: 500 + Math.random() * 900,
  }));
  let raf = 0;
  let stopped = false;
  const t0 = performance.now();
  const LIFE = 2600;
  const frame = (now: number): void => {
    if (stopped || !ctx) return;
    const t = now - t0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    let alive = false;
    for (const q of parts) {
      const tt = t - q.delay;
      if (tt < 0) {
        alive = true;
        continue;
      }
      if (tt > LIFE) continue;
      alive = true;
      const k = tt / LIFE;
      const rad = 20 + q.v * tt;
      const ang = q.a + q.spin * tt;
      ctx.globalAlpha = Math.max(0, 1 - k) * 0.9;
      ctx.fillStyle = q.col;
      ctx.font = `${q.size}px Georgia, serif`;
      ctx.fillText(q.g, cx + Math.cos(ang) * rad, cy - L.ch * scale * 0.4 + Math.sin(ang) * rad);
    }
    if (alive) raf = requestAnimationFrame(frame);
    else canvas.remove();
  };
  raf = requestAnimationFrame(frame);

  const stop = (): void => {
    stopped = true;
    cancelAnimationFrame(raf);
    canvas.remove();
  };
  const done = Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(() => new Promise<void>((r) => setTimeout(r, 450)));
  return { done, stop };
}

/** Removes the rosette styling (before the next deal is rendered). */
export function clearCelebration(board: BoardView): void {
  for (const el of board.cardElements) {
    if (!el.classList.contains('win')) continue;
    for (const a of el.getAnimations()) a.cancel();
    el.classList.remove('win');
  }
  for (const cv of board.el.querySelectorAll('canvas.celebrate')) cv.remove();
}
