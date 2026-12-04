import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EASE,
  MOTION,
  PARTICLE_GRAVITY,
  RING_FRACTIONS,
  T,
  approach,
  dealSchedule,
  effectRandom,
  liftScaleAt,
  makeParticles,
  motionScale,
  particleAt,
  resolveMotion,
  ringSlot,
  rosette,
  sheetShouldClose,
  tapTravelMs,
  tiltDecay,
  tiltFor,
  toPolar,
  unwrapAngle,
  type DealCard,
} from '../../src/render/motion';
import { computeLayout, landingRect, magnetTarget } from '../../src/render/layout-engine';
import { klondike } from '../../src/games/klondike';
import { TABLEAU } from '../../src/games/klondike/rules';
import { newDeck, type CardId } from '../../src/engine/card';
import { shuffledDeckV1 } from '../../src/engine/rng';
import { board, here } from './helpers';

const opts = klondike.defaultOptions;
const vp = (width: number, height: number) => ({ width, height, padX: 8, padTop: 6, padBottom: 6 });

describe('motion tokens', () => {
  it('JS tokens match the CSS custom properties in tokens.css', () => {
    const css = readFileSync(resolve(here, '../../src/styles/tokens.css'), 'utf8');
    const v = (name: string): string => (new RegExp(`${name}:\\s*([^;]+);`).exec(css)?.[1] ?? '').trim();
    for (const [k, ms] of Object.entries(T)) expect(v(`--t-${k}`)).toBe(`${ms}ms`);
    const norm = (s: string): string => s.replace(/\s+/g, '').replace(/(^|[(,])0\./g, '$1.');
    for (const [k, curve] of Object.entries(EASE)) expect(norm(v(`--ease-${k}`))).toBe(norm(curve));
    expect(css).toMatch(/:root\[data-motion='reduced'\],\s*:root\[data-motion='off'\]\s*\{\s*--motion-scale:\s*0;/);
  });

  it('motion level: Aus wins, then the system wish or Reduziert', () => {
    expect(resolveMotion('normal', false)).toBe('normal');
    expect(resolveMotion('normal', true)).toBe('reduced');
    expect(resolveMotion('reduced', false)).toBe('reduced');
    expect(resolveMotion('off', true)).toBe('off');
    expect(resolveMotion('off', false)).toBe('off');
    expect(motionScale('normal')).toBe(1);
    expect(motionScale('reduced')).toBe(0);
    expect(motionScale('off')).toBe(0);
  });
});

describe('travel and drag numbers', () => {
  it('tap travel: clamp(150 + dist·0.25, 160, 320)', () => {
    expect(tapTravelMs(0)).toBe(160);
    expect(tapTravelMs(100)).toBe(175);
    expect(tapTravelMs(400)).toBe(250);
    expect(tapTravelMs(2000)).toBe(320);
  });

  it('tilt = clamp(vx · 0.02 per px/s, ±5°) and springs back within 160 ms', () => {
    expect(tiltFor(0)).toBe(0);
    expect(tiltFor(0.1)).toBeCloseTo(2, 5); // 100 px/s
    expect(tiltFor(3)).toBe(5);
    expect(tiltFor(-3)).toBe(-5);
    // spring-back: after 160 ms of 16.7 ms frames less than 3 % of the tilt is left
    let a = 5;
    for (let t = 0; t < 160; t += 1000 / 60) a -= a * tiltDecay(1000 / 60);
    expect(Math.abs(a)).toBeLessThan(0.15);
  });

  it('lift scale ramps to 1.04 over --t-xs; per-frame lerp is frame-rate independent', () => {
    expect(liftScaleAt(0)).toBe(1);
    expect(liftScaleAt(45)).toBeGreaterThan(1.02);
    expect(liftScaleAt(90)).toBeCloseTo(1.04, 6);
    expect(liftScaleAt(500)).toBeCloseTo(1.04, 6);
    expect(approach(0.6, 1000 / 60)).toBeCloseTo(0.6, 6);
    // two half frames = one frame
    const half = approach(0.6, 1000 / 120);
    expect(1 - (1 - half) * (1 - half)).toBeCloseTo(0.6, 6);
  });

  it('sheet swipe closes above 0.5 px/ms or beyond 30 % of the height', () => {
    expect(sheetShouldClose(20, 0.6, 500)).toBe(true);
    expect(sheetShouldClose(20, 0.3, 500)).toBe(false);
    expect(sheetShouldClose(151, 0.1, 500)).toBe(true);
    expect(sheetShouldClose(149, 0.1, 500)).toBe(false);
    expect(sheetShouldClose(-40, 2, 500)).toBe(false);
  });
});

describe('deal schedule', () => {
  function klondikeDealCards(seed: number): DealCard[] {
    const s = klondike.deal(seed, opts);
    const out: DealCard[] = [];
    TABLEAU.forEach((pile, column) => (s.piles[pile] ?? []).forEach((card, index) => out.push({ card, pile, index, column, faceUp: s.faceUp[card] === 1 })));
    return out;
  }

  it('follows the real dealing order of deal(): row by row, left to right', () => {
    for (const seed of [1, 1234, 987654]) {
      const plan = dealSchedule(klondikeDealCards(seed));
      // deal() pops from the end of the shuffled deck: that is the order the cards are dealt in
      const deck = shuffledDeckV1(seed, newDeck(1));
      const popped: CardId[] = [];
      for (let i = 0; i < 28; i++) popped.push(deck.pop() as CardId);
      expect(plan.steps.map((s) => s.card)).toEqual(popped);
    }
  });

  it('staggers 24 ms, flies 260 ms, flips the last card of each column on arrival, ≈1 s total', () => {
    const plan = dealSchedule(klondikeDealCards(42));
    expect(plan.steps).toHaveLength(28);
    plan.steps.forEach((s, i) => {
      expect(s.order).toBe(i);
      expect(s.delay).toBe(i * MOTION.dealStagger);
      expect(s.landsAt).toBe(s.delay + MOTION.dealTravel);
    });
    const flips = plan.steps.filter((s) => s.flipAt !== null);
    expect(flips).toHaveLength(7); // one face-up card per column
    for (const f of flips) expect(f.flipAt).toBe(f.landsAt);
    // total ≈ 27·24 + 260 + flip (160) ≈ 1.07 s, the spec's "≈ 1 s"
    expect(plan.total).toBe(27 * 24 + 260 + MOTION.flipOut + MOTION.flipIn);
    expect(plan.total).toBeGreaterThan(900);
    expect(plan.total).toBeLessThan(1150);
  });
});

describe('magnet target choice', () => {
  // t0: K♠ · t1: (2♣) Q♥ · t2: (3♣ 4♣) J♣ · t3: 10♥ · t4: empty
  const s = board({ t0: ['Ks'], t1: ['#2c', 'Qh'], t2: ['#3c', '#4c', 'Jc'], t3: ['10h'] }, { fill: true });
  const L = computeLayout(klondike.layout(opts, 'portrait'), s, vp(412, 780));
  const at = (pile: string, ox = 0, oy = 0) => {
    const r = landingRect(L, pile)!;
    return { x: r.x + ox, y: r.y + oy, w: L.cw, h: L.ch };
  };

  it('landing spot: next fan step on a column, the slot on an empty pile', () => {
    const t1 = L.piles.get('t1')!;
    const r = landingRect(L, 't1')!;
    expect(r.x).toBeCloseTo(t1.cards[1]!.x, 5);
    expect(r.y).toBeGreaterThan(t1.cards[1]!.y + 0.1 * L.ch);
    expect(landingRect(L, 't4')).toEqual(L.piles.get('t4')!.slot);
    expect(landingRect(L, 'f0')).toEqual(L.piles.get('f0')!.slot);
  });

  it('snaps to a valid target within 0.45·cw although the cards barely overlap', () => {
    // J♣ dragged near Q♥'s landing spot, offset 0.4·cw sideways and up
    const near = at('t1', 0.3 * L.cw, -0.25 * L.cw);
    const m = magnetTarget(L, ['t1'], near);
    expect(m).toEqual({ pile: 't1', locked: true });
  });

  it('outside the radius only the overlap rule decides', () => {
    const far = at('t1', 0.9 * L.cw, 0);
    const m = magnetTarget(L, ['t1'], far);
    expect(m.locked).toBe(false);
    expect(m.pile).toBe('t1'); // still overlaps the column's area
    const nowhere = { x: L.width - L.cw - 2, y: 2, w: L.cw, h: L.ch };
    expect(magnetTarget(L, ['t1'], nowhere)).toEqual({ pile: null, locked: false });
  });

  it('never picks an invalid pile, however close', () => {
    expect(magnetTarget(L, ['t1'], at('t0')).pile).not.toBe('t0');
  });

  it('chooses the nearest of two valid targets and keeps a lock (hysteresis)', () => {
    const a = landingRect(L, 't4')!;
    const b = landingRect(L, 't5')!;
    const mid = (a.x + b.x) / 2;
    const left = { x: mid - 0.2 * L.cw, y: a.y, w: L.cw, h: L.ch };
    expect(magnetTarget(L, ['t4', 't5'], left).pile).toBe('t4');
    // slightly past the middle towards t5: still t4 while within 1.25 × radius of it
    const right = { x: a.x + 0.5 * L.cw, y: a.y, w: L.cw, h: L.ch };
    expect(magnetTarget(L, ['t4', 't5'], right, 't4').pile).toBe('t4');
    expect(magnetTarget(L, ['t4', 't5'], right, null).pile).toBe('t4');
    const far = { x: b.x - 0.1 * L.cw, y: b.y, w: L.cw, h: L.ch };
    expect(magnetTarget(L, ['t4', 't5'], far, 't4').pile).toBe('t5');
  });
});

describe('win celebration geometry', () => {
  it('four suit rings at R·(0.55, 0.7, 0.85, 1.0), neighbours counter-rotating', () => {
    const R = 100;
    for (let s = 0; s < 4; s++) {
      const slots = Array.from({ length: 13 }, (_, i) => ringSlot(R, s, i + 1));
      for (const sl of slots) expect(sl.radius).toBeCloseTo(R * (RING_FRACTIONS[s] as number), 6);
      expect(new Set(slots.map((x) => x.dir)).size).toBe(1);
      // evenly around the ring
      const step = slots[1]!.angle - slots[0]!.angle;
      expect(step).toBeCloseTo(360 / 13, 6);
    }
    expect(ringSlot(R, 0, 1).dir).toBe(-ringSlot(R, 1, 1).dir);
    expect(ringSlot(R, 1, 1).dir).toBe(-ringSlot(R, 2, 1).dir);
  });

  it('the rosette fits the board (portrait: in the upper part, above the win sheet)', () => {
    for (const [w, h] of [
      [360, 640],
      [412, 780],
      [740, 330],
      [1000, 700],
    ] as const) {
      const g = { width: w, height: h, cw: 50, ch: 70 };
      const r = rosette(g);
      const half = (g.ch * r.scale) / 2;
      expect(r.cx + r.R + half).toBeLessThanOrEqual(w + 0.01);
      expect(r.cx - r.R - half).toBeGreaterThanOrEqual(-0.01);
      expect(r.cy - r.R - half).toBeGreaterThanOrEqual(-0.01);
      if (h > w) expect(r.cy + r.R + half).toBeLessThanOrEqual(h * 0.7);
      else expect(r.cy + r.R + half).toBeLessThanOrEqual(h + 0.01);
    }
  });

  it('polar helpers: unwrap moves in the ring direction by less than a turn', () => {
    expect(toPolar(0, 0, 10, 0)).toEqual({ angle: 0, radius: 10 });
    expect(unwrapAngle(10, 5, 1)).toBe(365);
    expect(unwrapAngle(10, 5, -1)).toBe(5);
    expect(unwrapAngle(10, 20, -1)).toBe(-340);
    for (const [f, t, d] of [
      [-170, 400, 1],
      [300, -500, -1],
    ] as const) {
      const a = unwrapAngle(f, t, d);
      expect(d * (a - f)).toBeGreaterThanOrEqual(0);
      expect(d * (a - f)).toBeLessThan(360);
      expect((((a - t) % 360) + 360) % 360).toBeCloseTo(0, 6);
    }
  });

  it('particles: one burst of 40–60, drift upwards, fade out over 1.8 s, never flash', () => {
    for (const seed of [1, 2, 3, 99]) {
      const ps = makeParticles(effectRandom(seed));
      expect(ps.length).toBeGreaterThanOrEqual(40);
      expect(ps.length).toBeLessThanOrEqual(60);
      for (const p of ps) {
        let prev = -1;
        let peaked = false;
        for (let t = 0; t <= MOTION.winParticleLife + 200; t += 16) {
          const st = particleAt(p, t);
          if (!st.alive) {
            expect(t - p.delay).toBeGreaterThanOrEqual(MOTION.winParticleLife);
            break;
          }
          // alpha rises once (fade-in), then only falls: no flashing
          if (st.alpha < prev - 1e-9) peaked = true;
          if (peaked) expect(st.alpha).toBeLessThanOrEqual(prev + 1e-9);
          prev = st.alpha;
        }
        expect(particleAt(p, p.delay + MOTION.winParticleLife).alive).toBe(false);
      }
    }
    expect(PARTICLE_GRAVITY).toBeLessThan(0); // upwards
    // late in its life every particle has moved up relative to a gravity-free path
    const p = makeParticles(effectRandom(7))[0]!;
    const t = 1500;
    const st = particleAt(p, p.delay + t);
    expect(st.y).toBeLessThan(p.y0 + p.vy * t);
  });

  it('effectRandom is deterministic and in [0, 1)', () => {
    const a = effectRandom(5);
    const b = effectRandom(5);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
