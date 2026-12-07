/**
 * Win celebration (own design, design.md §3; deliberately NOT the well-known bouncing
 * card cascade):
 *
 *   0.0 s  gather: the finished foundations give a short staggered pulse
 *   0.4 s  the 52 cards spiral out into a rosette: one ring per suit at radii
 *          R·(0.55, 0.7, 0.85, 1.0), neighbouring rings turning in opposite directions
 *          (1.6 s, --ease-io), then keep turning slowly. Two-deck games: only the first
 *          deck (ids < 52) forms the rosette, the other cards fade out in place.
 *   0.6 s  one <canvas> overlay releases a single burst of 40–60 suit pips that drift
 *          upwards and fade out over 1.8 s (no flashing)
 *   1.4 s  `done` resolves: the win sheet rises
 *
 * Cards move with compositor-only WAAPI transforms written in polar form (see
 * `polarTransform`), so the spiral and the slow spin need no per-frame JS. Only the
 * particles use requestAnimationFrame, and they stop when the page is hidden.
 * Reduced motion / off, or a hidden page: nothing runs, `done` resolves at once.
 * The board's count badges, slot outlines and captions and the chain pill fade out meanwhile (`.celebrating`).
 * `stop()` removes every trace (animations, timers, rAF, canvas, listeners, classes).
 */

import { CARDS_PER_DECK, SUITS, rankOf, suitOf, type Suit } from '../../engine/card';
import type { BoardView } from '../board-view';
import {
  EASE,
  MOTION,
  RING_SPIN_EASE,
  RING_SPIN_TURN,
  ringSpinMs,
  effectRandom,
  makeParticles,
  particleAt,
  polarTransform,
  ringSlot,
  rosette,
  toPolar,
  unwrapAngle,
  type Particle,
} from '../motion';

export interface Celebration {
  /** Resolves when the win sheet may open (≈1.4 s; at once without motion). */
  done: Promise<void>;
  /** Stops everything immediately and cleans up (new game, resize, Back). */
  stop(): void;
}

let active: Celebration | null = null;

/** Suit shapes for the particles, from the <symbol id="s0…s3"> drawings in index.html (viewBox 100). */
function suitPaths(): Path2D[] {
  return [0, 1, 2, 3].map((s) => {
    const p = new Path2D();
    const sym = typeof document !== 'undefined' ? document.getElementById(`s${s}`) : null;
    let drawn = false;
    for (const el of sym?.children ?? []) {
      if (el.tagName === 'path') {
        p.addPath(new Path2D(el.getAttribute('d') ?? ''));
        drawn = true;
      } else if (el.tagName === 'circle') {
        const cx = Number(el.getAttribute('cx'));
        const cy = Number(el.getAttribute('cy'));
        const r = Number(el.getAttribute('r'));
        p.moveTo(cx + r, cy);
        p.arc(cx, cy, r, 0, Math.PI * 2);
        drawn = true;
      }
    }
    if (!drawn) p.arc(50, 50, 40, 0, Math.PI * 2);
    return p;
  });
}

export interface CelebrateOptions {
  /** Suits in play (faces of the game; 1-suit Spider: [0]). Particles use only these. Default: all four. */
  suits?: readonly Suit[];
}

export function celebrate(board: BoardView, opts: CelebrateOptions = {}): Celebration {
  active?.stop();
  const L = board.layout;
  if (!L || board.motion !== 'normal' || (typeof document !== 'undefined' && document.hidden)) {
    return { done: Promise.resolve(), stop: () => undefined };
  }
  const anims: Animation[] = [];
  const spins: Animation[] = [];
  const timers: number[] = [];
  let raf = 0;
  let stopped = false;
  let canvas: HTMLCanvasElement | null = null;
  const { cx, cy, R, scale } = rosette({ width: L.width, height: L.height, cw: L.cw, ch: L.ch });
  // the board's small labels (count badges, slot outlines and captions, the chain pill) step aside while the
  // rosette turns: they belong to piles that are gone now (styles/board.css `.celebrating`)
  board.el.classList.add('celebrating');
  const t0 = MOTION.winGather;

  // 1. gather: the foundations' top cards pulse one after another
  let k = 0;
  for (const [id, g] of L.piles) {
    if (g.spec.kind !== 'foundation') continue;
    const top = board.cardElements.find((_, c) => L.cards[c]?.pile === id && L.cards[c]?.index === g.cards.length - 1);
    const inner = top?.firstElementChild as HTMLElement | null;
    if (!inner) continue; // an empty foundation (two-deck games end with all full, but be safe)
    anims.push(inner.animate([{ transform: 'scale(1)' }, { transform: `scale(${MOTION.pulseScale})`, offset: 0.4 }, { transform: 'scale(1)' }], { duration: MOTION.pulseMs + 60, delay: 60 + k * 70, easing: EASE.spring }));
    k++;
  }

  // 2. rosette. Two-deck games: the rosette has one place per card of a deck, so the second
  // deck leaves in place. Cheaply: only its card that shows on each spot fades (at most one per
  // foundation); the ones lying exactly under it are hidden in the same style pass. They do not
  // get `.win` either (that would bring back the resting shadows of the buried cards).
  const shown = new Map<string, number>();
  board.cardElements.forEach((_, c) => {
    const p = L.cards[c];
    if (!p || c < CARDS_PER_DECK) return;
    const spot = `${p.pile}|${Math.round(p.x)}|${Math.round(p.y)}`;
    const prev = shown.get(spot);
    if (prev === undefined || (L.cards[prev]?.index ?? -1) < p.index) shown.set(spot, c);
  });
  const fading = new Set(shown.values());
  board.cardElements.forEach((el, c) => {
    const p = L.cards[c];
    if (!p) return;
    if (c >= CARDS_PER_DECK) {
      if (fading.has(c)) {
        el.classList.add('win-out');
        anims.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOTION.winRosette / 2, delay: t0, easing: EASE.io, fill: 'both' }));
      } else el.classList.add('win-gone');
      return;
    }
    const s = suitOf(c);
    const r = rankOf(c);
    const start = toPolar(cx, cy, p.x + L.cw / 2, p.y + L.ch / 2);
    const slot = ringSlot(R, s, r);
    const end = unwrapAngle(start.angle, slot.angle, slot.dir);
    const delay = t0 + (r - 1) * 18 + s * 12;
    const duration = MOTION.winRosette - (r - 1) * 18 - s * 12;
    const from = polarTransform(cx, cy, start.angle, start.radius, -start.angle, 1, L.cw, L.ch);
    const to = polarTransform(cx, cy, end, slot.radius, 90, scale, L.cw, L.ch);
    el.classList.add('win');
    el.style.zIndex = String(4000 + (3 - s) * 20 + r);
    el.style.transform = to;
    anims.push(el.animate([{ transform: from }, { transform: to }], { duration, delay, easing: EASE.io, fill: 'backwards' }));
    // then a slow turn of the ring that comes to rest (compositor only; paused while hidden)
    const spinTo = polarTransform(cx, cy, end + slot.dir * RING_SPIN_TURN, slot.radius, 90, scale, L.cw, L.ch);
    const spin = el.animate([{ transform: to }, { transform: spinTo }], { duration: ringSpinMs(), delay: delay + duration, easing: RING_SPIN_EASE, fill: 'forwards' });
    spin.finished.then(
      () => {
        if (stopped) return;
        // at rest: keep the place without a filling animation
        el.style.transform = spinTo;
        spin.cancel();
      },
      () => undefined,
    );
    spins.push(spin);
  });

  // 3. particles: one canvas, one burst
  const stopParticles = (): void => {
    cancelAnimationFrame(raf);
    raf = 0;
    canvas?.remove();
    canvas = null;
  };
  const startParticles = (): void => {
    if (stopped || document.hidden) return;
    const W = L.width;
    const H = L.height;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cv = document.createElement('canvas');
    cv.className = 'celebrate';
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = `${W}px`;
    cv.style.height = `${H}px`;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    canvas = cv;
    board.el.append(cv);
    const st = getComputedStyle(board.el);
    const colours = ['--accent', '--face', '--ink-red'].map((n, i) => st.getPropertyValue(n).trim() || ['#e8b65a', '#f7f4ec', '#c21e32'][i] as string);
    const shapes = suitPaths();
    const inPlay = opts.suits?.length ? opts.suits : SUITS;
    const parts: Particle[] = makeParticles(effectRandom((Math.random() * 2 ** 31) | 0));
    const begin = performance.now();
    const frame = (now: number): void => {
      raf = 0;
      if (stopped || !canvas) return;
      const t = now - begin;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      let alive = false;
      for (const q of parts) {
        const st2 = particleAt(q, t);
        if (!st2.alive) continue;
        alive = true;
        if (st2.alpha <= 0) continue;
        const cos = Math.cos(st2.rot) * dpr;
        const sin = Math.sin(st2.rot) * dpr;
        const sz = q.size / 100;
        ctx.globalAlpha = st2.alpha * 0.9;
        ctx.fillStyle = colours[q.colour % colours.length] as string;
        ctx.setTransform(cos * sz, sin * sz, -sin * sz, cos * sz, (cx + st2.x) * dpr, (cy + st2.y) * dpr);
        ctx.translate(-50, -50);
        ctx.fill(shapes[inPlay[q.suit % inPlay.length] as Suit] as Path2D);
      }
      if (alive) raf = requestAnimationFrame(frame);
      else stopParticles();
    };
    raf = requestAnimationFrame(frame);
  };

  const onVisibility = (): void => {
    if (document.hidden) {
      stopParticles(); // a single burst: it is not resumed
      for (const a of spins) a.pause();
    } else {
      for (const a of spins) a.play();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  let resolveDone: () => void = () => undefined;
  const done = new Promise<void>((r) => (resolveDone = r));
  timers.push(window.setTimeout(startParticles, t0 + 200));
  timers.push(window.setTimeout(() => resolveDone(), MOTION.winSheetAt));

  const c: Celebration = {
    done,
    stop: () => {
      if (stopped) return;
      stopped = true;
      for (const id of timers) clearTimeout(id);
      stopParticles();
      document.removeEventListener('visibilitychange', onVisibility);
      for (const a of [...anims, ...spins]) a.cancel();
      for (const el of board.cardElements) el.classList.remove('win');
      board.el.classList.remove('celebrating');
      board.invalidate();
      resolveDone();
      if (active === c) active = null;
    },
  };
  active = c;
  return c;
}

/** Removes every trace of a celebration (before the next deal is rendered). */
export function clearCelebration(board: BoardView): void {
  active?.stop();
  for (const el of board.cardElements) {
    if (!el.classList.contains('win') && !el.classList.contains('win-out') && !el.classList.contains('win-gone')) continue;
    for (const a of el.getAnimations()) a.cancel();
    el.classList.remove('win', 'win-out', 'win-gone');
  }
  for (const cv of board.el.querySelectorAll('canvas.celebrate')) cv.remove();
  board.el.classList.remove('celebrating');
  board.invalidate();
}
