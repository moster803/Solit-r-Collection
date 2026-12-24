/**
 * Motion spec (design.md §3) as DOM-free numbers and functions, so every timing and
 * every choice the animations make can be unit-tested in node.
 *
 * - Tokens: the same values as the CSS custom properties in src/styles/tokens.css
 *   (tests/unit/motion.test.ts checks that they match).
 * - Motion level: 'normal' | 'reduced' | 'off'. 'reduced' comes from the system's
 *   prefers-reduced-motion or Settings → Animationen "Reduziert": no travel, no tilt,
 *   no shake, no ripple, no particles; only short opacity fades. 'off' = nothing at all.
 * - Pure helpers: tap travel duration, deal schedule (real dealing order), drag tilt,
 *   rosette geometry and particles for the win celebration, sheet swipe decision.
 */

import type { CardId } from '../engine/card';
import type { PileId } from '../engine/state';

/* ------------------------------------------------------------------ tokens */

/** Durations in ms (--t-xs … --t-xl). */
export const T = { xs: 90, s: 140, m: 200, l: 280, xl: 420 } as const;

/** Easing curves (--ease-out, --ease-in, --ease-spring, --ease-io). */
export const EASE = {
  /** default travel */
  out: 'cubic-bezier(.2,.8,.2,1)',
  /** first half of a flip */
  in: 'cubic-bezier(.4,0,1,1)',
  /** foundation landing, invalid return (small overshoot) */
  spring: 'cubic-bezier(.34,1.45,.64,1)',
  /** sheets, page transitions */
  io: 'cubic-bezier(.65,0,.35,1)',
} as const;

/** Every number the animations use, in one place (design.md §3). */
export const MOTION = {
  /** Drag: lift scale and its ramp. */
  liftScale: 1.04,
  liftMs: T.xs,
  /** Drag tilt: degrees per (px/s) of horizontal velocity, clamp, spring-back time. */
  tiltPerPxPerS: 0.02,
  tiltMax: 5,
  tiltBackMs: 160,
  /** Stack drag: per-frame lerp of child cards toward their place. */
  stackLerp: 0.6,
  /** Stack drag: the trail deepens for this many cards; the ones above all follow like the last of them (20-card Yukon groups stay together). */
  stackTrailCap: 4,
  /** Magnet radius in card widths. */
  magnet: 0.45,
  /** Valid drop travel. */
  dropMs: T.m,
  /** Invalid drop spring-return. */
  returnMs: T.l,
  /** Deal: stagger between cards; a long deal is squeezed so its starts spread over at most dealMaxSpread ms. */
  dealStagger: 24,
  dealMaxSpread: 900,
  dealTravel: 260,
  dealTilt: 1.5,
  /** Reduced motion: deal fade, flip crossfade, sheet fade, win fade. */
  reducedDealFade: 150,
  reducedFlip: 120,
  reducedSheet: 150,
  /** Flip: scaleX 1→0 (ease-in), swap face, 0→1 (ease-out); start this long after a landing. */
  flipOut: 70,
  flipIn: 90,
  flipAfterLanding: 60,
  /** Foundation landing pulse and ring ripple, suit-complete sweep. */
  pulseMs: 180,
  pulseScale: 1.06,
  rippleMs: 320,
  rippleScale: 1.25,
  sweepMs: 500,
  /** Deal a row (Spider): column i starts i × dealRowStagger ms after column 0 (travel: dealTravel). */
  dealRowStagger: 40,
  /**
   * Collect a finished run onto a foundation (RenderOptions.collect): card k of the target pile
   * starts k × collectStagger ms after the first, flies collectTravel ms; the whole collect starts
   * collectPause ms after the move that finished the run has landed.
   */
  collectStagger: 28,
  collectTravel: 320,
  collectPause: 140,
  /**
   * Quick games (docs/analyse/schnelle-spiele.md §11.2): the second card of a Pyramide pair
   * starts pairStagger ms later; the "Kette n" pill pops over chainPop ms; the "+n" score pop
   * rises and fades over scorePop ms; the "Keine Züge mehr" sheet opens overDelay ms after the
   * last flight landed (long enough to see the card that ended the game before the sheet covers
   * the talon; review D9).
   */
  pairStagger: 50,
  chainPop: 160,
  scorePop: 650,
  overDelay: 800,
  /** Auto-complete. */
  autoStagger: 70,
  autoTravel: 220,
  /** Undo travel. */
  undoMs: T.s,
  /**
   * Hint: after hintWait the dashed outline leaves the card that moves (fading in over hintAppear),
   * glides once to its place (hintTravel) and stays there with the other outlines; they fade out
   * (hintFade) at the end of hintOutline. Where nothing stays (a Pyramide King) it fades at once.
   */
  hintWait: 160,
  hintAppear: 120,
  hintTravel: 640,
  hintFade: 200,
  hintOutline: 3000,
  /** Invalid tap: 3 shake cycles over 260 ms at ±4 px; reduced: 300 ms red outline. */
  shakeMs: 260,
  shakePx: 4,
  shakeCycles: 3,
  nopeFlash: 300,
  /** Win: gather, rosette, particles, sheet. */
  winGather: 400,
  winRosette: 1600,
  winSheetAt: 1400,
  winParticleLife: 1800,
  /** Sheets and screens. */
  sheetIn: T.l,
  sheetOut: T.m,
  sheetCloseVelocity: 0.5,
  sheetCloseFraction: 0.3,
  screenMs: T.m,
  screenSlide: 12,
} as const;

/* ------------------------------------------------------------------ level */

export type MotionLevel = 'normal' | 'reduced' | 'off';
/** Settings → Animationen. */
export type AnimationSetting = 'normal' | 'reduced' | 'off';

/**
 * Effective motion level: "Aus" always wins, then the system's reduced-motion wish or
 * "Reduziert", else normal.
 */
export function resolveMotion(setting: AnimationSetting, prefersReduced: boolean): MotionLevel {
  if (setting === 'off') return 'off';
  if (setting === 'reduced' || prefersReduced) return 'reduced';
  return 'normal';
}

/** Multiplier for travel and decorative motion: 1 normally, 0 for reduced and off. */
export function motionScale(level: MotionLevel): number {
  return level === 'normal' ? 1 : 0;
}

/* ------------------------------------------------------------------ travel */

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Tap-to-move travel: clamp(150 + dist·0.25, 160, 320) ms. */
export function tapTravelMs(dist: number): number {
  return clamp(150 + Math.max(0, dist) * 0.25, 160, 320);
}

/* ------------------------------------------------------------------ deal */

export interface DealCard {
  card: CardId;
  pile: PileId;
  /** Index in the pile (row of the deal). */
  index: number;
  /** Position of the pile among the dealt piles, left to right. */
  column: number;
  faceUp: boolean;
}

export interface DealStep {
  card: CardId;
  /** Order in which the card is dealt (0 = first). */
  order: number;
  /** Start delay of its flight in ms. */
  delay: number;
  /** When it lands (delay + travel). */
  landsAt: number;
  /** Face-up cards turn over on arrival. */
  flipAt: number | null;
}

export interface DealSchedule {
  steps: DealStep[];
  /** Time until the last card has landed and turned (ms). */
  total: number;
}

/**
 * Stagger for a deal of `n` cards: `MOTION.dealStagger`, but at most `dealMaxSpread / n`
 * (rounded), so big deals do not drag on (Klondike's 28 cards: 24 ms, FreeCell's 52: 17 ms).
 */
export function dealStaggerFor(n: number): number {
  if (!(n > 0)) return MOTION.dealStagger;
  return Math.min(MOTION.dealStagger, Math.round(MOTION.dealMaxSpread / n));
}

/**
 * Real dealing order: row by row, and left to right within a row, exactly as Klondike's
 * `deal()` pops the cards (row i fills columns i…6) and as FreeCell deals card i to column
 * i mod 8. Every card starts `stagger` ms after the previous one, flies `travel` ms, and a
 * face-up card flips on arrival.
 */
export function dealSchedule(cards: readonly DealCard[], stagger: number = MOTION.dealStagger, travel: number = MOTION.dealTravel): DealSchedule {
  const sorted = cards.slice().sort((a, b) => a.index - b.index || a.column - b.column);
  const flip = MOTION.flipOut + MOTION.flipIn;
  let total = 0;
  const steps = sorted.map((d, order) => {
    const delay = order * stagger;
    const landsAt = delay + travel;
    const flipAt = d.faceUp ? landsAt : null;
    total = Math.max(total, flipAt === null ? landsAt : flipAt + flip);
    return { card: d.card, order, delay, landsAt, flipAt };
  });
  return { steps, total };
}

/* ------------------------------------------------------------------ drag */

/** Target tilt (degrees) for a horizontal velocity in px/ms: clamp(vx·0.02 per px/s, ±5°). */
export function tiltFor(vxPxPerMs: number): number {
  return clamp(vxPxPerMs * 1000 * MOTION.tiltPerPxPerS, -MOTION.tiltMax, MOTION.tiltMax);
}

/**
 * Frame-rate independent exponential approach: the share of the remaining distance
 * covered in `dt` ms if `perFrame` is covered per 60 Hz frame.
 */
export function approach(perFrame: number, dt: number): number {
  return 1 - Math.pow(1 - perFrame, Math.max(0, dt) / (1000 / 60));
}

/** Share of the remaining tilt removed in `dt` ms (back to ~0 within `tiltBackMs`). */
export function tiltDecay(dt: number): number {
  // time constant: 4 τ = 160 ms → 98 % gone
  const tau = MOTION.tiltBackMs / 4;
  return 1 - Math.exp(-Math.max(0, dt) / tau);
}

/** Lift scale `ms` after the press (ease-out ramp over --t-xs). */
export function liftScaleAt(ms: number): number {
  const k = clamp(ms / MOTION.liftMs, 0, 1);
  const e = 1 - (1 - k) * (1 - k);
  return 1 + (MOTION.liftScale - 1) * e;
}

/* ------------------------------------------------------------------ sheets */

/** Swipe-down on a bottom sheet closes it above 0.5 px/ms or beyond 30 % of its height. */
export function sheetShouldClose(dy: number, velocityPxPerMs: number, height: number): boolean {
  if (dy <= 0) return false;
  return velocityPxPerMs > MOTION.sheetCloseVelocity || dy > MOTION.sheetCloseFraction * height;
}

/* ------------------------------------------------------------------ win: rosette */

export interface RosetteGeom {
  /** Board size. */
  width: number;
  height: number;
  cw: number;
  ch: number;
}

export interface Rosette {
  cx: number;
  cy: number;
  /** Outer radius R. */
  R: number;
  /** Card scale in the rosette. */
  scale: number;
}

/** Ring radii as fractions of R, one ring per suit. */
export const RING_FRACTIONS = [0.55, 0.7, 0.85, 1.0] as const;

/**
 * Centre, radius and card scale of the rosette. Portrait: the win sheet covers the lower
 * part of the board, so the rosette sits in the upper part.
 */
export function rosette(g: RosetteGeom): Rosette {
  const portrait = g.height > g.width;
  const cx = g.width / 2;
  const cy = portrait ? g.height * 0.34 : g.height / 2;
  const scale = clamp((Math.min(g.width, g.height) * 0.16) / g.ch, 0.3, 1);
  const half = (g.ch * scale) / 2;
  const roomY = portrait ? g.height * 0.32 : g.height / 2;
  const R = Math.max(10, Math.min(g.width / 2, roomY) - half - 6);
  return { cx, cy, R, scale };
}

export interface RingSlot {
  /** Ring radius (px). */
  radius: number;
  /** Polar angle of the card centre at the end of the opening (deg, 0 = +x, clockwise). */
  angle: number;
  /** Rotation direction of this ring: +1 clockwise, −1 counter-clockwise. */
  dir: 1 | -1;
}

/** Degrees each ring turns during the 1.6 s opening. */
export const RING_OPEN_TURN = 50;
/** Slow spin afterwards: starts at RING_SPIN deg per second and comes to rest after RING_SPIN_TURN degrees
 * (~13 s), so nothing keeps the GPU busy while the win sheet just sits there. */
export const RING_SPIN = 9;
export const RING_SPIN_TURN = 120;
/** Starts at the average speed (slope 1 at t = 0, so no jerk after the opening) and eases to a stop. */
export const RING_SPIN_EASE = 'cubic-bezier(0.3, 0.3, 0.45, 1)';
/** Duration of the after-spin in ms. */
export const ringSpinMs = (): number => (RING_SPIN_TURN / RING_SPIN) * 1000;

/**
 * Where a card sits in the rosette: suit `s` on ring s, rank r (1…13) evenly around it;
 * neighbouring rings are offset by half a step and turn in opposite directions.
 */
export function ringSlot(R: number, s: number, r: number): RingSlot {
  const radius = R * (RING_FRACTIONS[s] ?? 1);
  const step = 360 / 13;
  const dir: 1 | -1 = s % 2 === 0 ? 1 : -1;
  const angle = -90 + (r - 1) * step + (s % 2) * (step / 2) + s * 7;
  return { radius, angle, dir };
}

/**
 * Transform of a card in polar form around the rosette centre. Keeping the same list of
 * functions in every keyframe makes the browser interpolate the angles, so cards travel
 * on spirals and circles (compositor-only, no per-frame JS).
 * Needs `transform-origin: 0 0` on the card.
 */
export function polarTransform(cx: number, cy: number, angle: number, radius: number, spin: number, scale: number, cw: number, ch: number): string {
  const f = (n: number): string => (Math.round(n * 100) / 100).toString();
  return `translate(${f(cx)}px,${f(cy)}px) rotate(${f(angle)}deg) translate(${f(radius)}px,0px) rotate(${f(spin)}deg) scale(${f(scale)}) translate(${f(-cw / 2)}px,${f(-ch / 2)}px)`;
}

/** Polar coordinates (deg) of a point relative to a centre. */
export function toPolar(cx: number, cy: number, x: number, y: number): { angle: number; radius: number } {
  return { angle: (Math.atan2(y - cy, x - cx) * 180) / Math.PI, radius: Math.hypot(x - cx, y - cy) };
}

/** `to` shifted by whole turns so that it is the nearest equivalent of `to` after `from` in direction `dir`. */
export function unwrapAngle(from: number, to: number, dir: 1 | -1): number {
  let a = to;
  if (dir > 0) {
    while (a < from) a += 360;
    while (a - from >= 360) a -= 360;
  } else {
    while (a > from) a -= 360;
    while (from - a >= 360) a += 360;
  }
  return a;
}

/* ------------------------------------------------------------------ win: particles */

export interface Particle {
  suit: number;
  colour: number;
  /** Start offset from the burst centre (px). */
  x0: number;
  y0: number;
  /** Initial velocity (px/ms). */
  vx: number;
  vy: number;
  size: number;
  spin: number;
  /** Start delay (ms). */
  delay: number;
}

/** Upward gravity: −0.02 px per frame² at 60 Hz, expressed per ms². */
export const PARTICLE_GRAVITY = -0.02 / ((1000 / 60) * (1000 / 60));

/** One single burst of 40–60 suit pips (deterministic for a given random source). */
export function makeParticles(rand: () => number, count?: number): Particle[] {
  const n = clamp(Math.round(count ?? 40 + rand() * 20), 40, 60);
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + rand() * 0.4;
    const v = 0.05 + rand() * 0.09;
    return {
      suit: i % 4,
      colour: i % 3,
      x0: Math.cos(a) * 8,
      y0: Math.sin(a) * 8,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.8 - 0.03,
      size: 9 + rand() * 9,
      spin: (rand() - 0.5) * 0.004,
      delay: rand() * 160,
    };
  });
}

/**
 * Particle state `t` ms after the burst: drifts with upward gravity and fades out over
 * the particle life. Alpha never rises again after the short fade-in (no flashing).
 */
export function particleAt(p: Particle, t: number, life: number = MOTION.winParticleLife): { x: number; y: number; alpha: number; rot: number; alive: boolean } {
  const tt = t - p.delay;
  if (tt < 0) return { x: p.x0, y: p.y0, alpha: 0, rot: 0, alive: true };
  if (tt >= life) return { x: 0, y: 0, alpha: 0, rot: 0, alive: false };
  const x = p.x0 + p.vx * tt;
  const y = p.y0 + p.vy * tt + 0.5 * PARTICLE_GRAVITY * tt * tt;
  const fadeIn = clamp(tt / 120, 0, 1);
  const fadeOut = 1 - tt / life;
  return { x, y, alpha: Math.min(fadeIn, fadeOut), rot: p.spin * tt, alive: true };
}

/**
 * Per-frame lerp of the j-th card above the grabbed one (j ≥ 1; `k` = the frame's `stackLerp`):
 * each card trails the one below it a little more, up to `stackTrailCap`.
 */
export function stackTrailK(k: number, j: number): number {
  return Math.pow(k, 1 + Math.min(j - 1, MOTION.stackTrailCap) * 0.35);
}

/** Small deterministic PRNG for effects (mulberry32). */
export function effectRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
