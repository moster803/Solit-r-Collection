/** Which outlines a hint draws and where (render/hint-frames.ts): the landing place is where the cards will really lie. */
import { describe, expect, it } from 'vitest';
import { afterHint, hintFrames, type HintFrames, type HintView } from '../../src/render/hint-frames';
import { computeLayout, type BoardLayout } from '../../src/render/layout-engine';
import { klondike } from '../../src/games/klondike';
import { pyramid } from '../../src/games/pyramid';
import type { GameState } from '../../src/engine/state';
import { board, c } from './helpers';
import { asGame, build, golden } from './tripeaks-golf-pyramid-helpers';

const opts = klondike.defaultOptions;
const vp = { width: 360, height: 560, padX: 8, padTop: 6, padBottom: 6 };
const lay = (s: GameState, view = vp): BoardLayout => computeLayout(klondike.layout(opts, 'portrait'), s, view);

function frames(s: GameState, v: HintView, l: (s: GameState) => BoardLayout = lay): { L: BoardLayout; after: BoardLayout | null; f: HintFrames } {
  const L = l(s);
  const a = afterHint(s, v);
  const after = a && l(a);
  const f = hintFrames(L, after, v);
  if (!f) throw new Error('no frames');
  return { L, after, f };
}

describe('hint outlines', () => {
  const RUN = board({ t0: ['#As', '#2h', 'Kh'], t1: ['#3h', '#4h', 'Qs', 'Jh', '10s'], t2: ['Kc'], t4: ['#9s'] }, { fill: true });
  const run = [c('Qs'), c('Jh'), c('10s')];

  it('a run gets one frame around all its cards; it lands where the cards will lie, the card below shows its strip', () => {
    const { L, after, f } = frames(RUN, { cards: run, to: 't0' });
    const [q, ten, k] = [L.cards[run[0]!]!, L.cards[run[2]!]!, L.cards[c('Kh')]!];
    expect(f.from).toEqual({ x: q.x, y: q.y, w: L.cw, h: ten.y + L.ch - q.y });
    const landed = after!.cards[run[0]!]!;
    expect([f.to!.x, f.to!.y]).toEqual([landed.x, landed.y]);
    expect(f.to!.h).toBeCloseTo(after!.cards[run[2]!]!.y + L.ch - landed.y, 6);
    // the strip of the King ends where the landing outline begins, so its index stays readable
    expect([f.base!.x, f.base!.y, f.base!.w]).toEqual([k.x, k.y, L.cw]);
    expect(f.base!.y + f.base!.h).toBeCloseTo(f.to!.y, 6);
    expect(f.base!.h).toBeGreaterThan(0.2 * L.ch);
  });

  it('the state of the game is not touched', () => {
    const before = JSON.stringify(RUN);
    afterHint(RUN, { cards: run, to: 't0' });
    expect(JSON.stringify(RUN)).toBe(before);
  });

  it('a squeezed column: the outline keeps clear of the index below and stays on the board', () => {
    const s = board({ t0: ['#As', '#2s', '#3s', '#4s', '#5s', '#6s', 'Kh', 'Qc', 'Jh', '10c', '9h', '8c', '7h'], t1: ['#Kd', '6c', '5h', '4c', '3h'] }, { fill: true });
    const { L, after, f } = frames(s, { cards: [c('6c'), c('5h'), c('4c'), c('3h')], to: 't0' }, (x) => lay(x, { ...vp, height: 380 }));
    const top = L.cards[c('7h')]!;
    expect(after!.cw).toBe(L.cw);
    expect(after!.cards[c('7h')]!.y).toBeLessThan(top.y - 1); // the case is real: the cards above move closer together
    expect(f.to!.y - top.y).toBeGreaterThanOrEqual(0.26 * L.ch - 0.01);
    expect(f.to!.y + f.to!.h).toBeLessThanOrEqual(380);
  });

  it('a move that shrinks the cards of the whole board: the outline still fits the column as it lies now', () => {
    const long = board({ t0: ['#As', '#2s', '#3s', '#4s', '#5s', '#6s', 'Kh', 'Qc', 'Jh', '10c', '9h', '8c', '7h'], t1: ['6c', '5h', '4c', '3h'] }, { fill: true });
    const low = (s: GameState): BoardLayout => lay(s, { ...vp, height: 340 });
    const cards = [c('6c'), c('5h'), c('4c'), c('3h')];
    const { L, after, f } = frames(long, { cards, to: 't0' }, low);
    expect(after!.cw).toBeLessThan(L.cw - 1); // the case is real
    const top = L.cards[c('7h')]!;
    expect(f.to!.x).toBeCloseTo(top.x, 6);
    expect(f.to!.w).toBeCloseTo(L.cw, 6);
    expect(f.to!.y - top.y).toBeGreaterThan(0.2 * L.ch); // the index of the 7 stays readable
    expect(f.to!.y + f.to!.h).toBeLessThanOrEqual(340);
    expect(f.to!.h).toBeGreaterThan(0.5 * L.ch);
    // and back: a run leaves the long column, the cards grow; an empty column's outline is its slot as it is now
    const grow = board({ t0: ['#As', '#2s', '#3s', '#4s', '#5s', '#6s', 'Kh', 'Qc', 'Jh', '10c', '9h', '8c', '7h', '6c', '5h', '4c'], t1: [], t2: ['5d'] }, { fill: true });
    const g = frames(grow, { cards: [c('4c')], to: 't1' }, low);
    expect(g.after!.cw).toBeGreaterThan(g.L.cw + 0.1);
    const slot = g.L.piles.get('t1')!.slot;
    expect([g.f.to!.x, g.f.to!.y, g.f.to!.w]).toEqual([slot.x, slot.y, expect.closeTo(g.L.cw, 6)]);
  });

  it('an empty column and a foundation: the landing place is the slot or the top card, nothing below is lit', () => {
    const s = board({ t0: [], t1: ['#4h', 'Kc'], t2: ['2s'], f0: ['As'] }, { fill: true });
    const col = frames(s, { cards: [c('Kc')], to: 't0' });
    const slot = col.L.piles.get('t0')!.slot;
    expect(col.f.to).toMatchObject({ x: slot.x, y: slot.y });
    expect(col.f.base).toBeNull();
    const up = frames(s, { cards: [c('2s')], to: 'f0' });
    const ace = up.L.cards[c('As')]!;
    expect(up.f.to).toMatchObject({ x: ace.x, y: ace.y });
    expect(up.f.base).toBeNull();
  });

  it('the stock: its top card, or its empty slot; no target', () => {
    const s = board({ t0: ['Kh'] }, { fill: true });
    const top = s.piles.stock!.at(-1)!;
    const draw = frames(s, { cards: [top] });
    expect(draw.f).toMatchObject({ from: { x: draw.L.cards[top]!.x, y: draw.L.cards[top]!.y }, to: null, base: null });
    const empty = frames(board({ t0: ['Kh'] }), { cards: [], slot: 'stock' });
    expect(empty.f).toMatchObject({ from: empty.L.piles.get('stock')!.slot, to: null, base: null });
    expect(hintFrames(empty.L, null, { cards: [] })).toBeNull();
  });

  it('Pyramide: a pair is two equal outlines without a glide; a King alone leaves for "Abgeräumt"', () => {
    const P = asGame<object>(pyramid);
    const po = P.defaultOptions;
    const s = build(P.pileIds(po), { p21: ['QS'], p22: ['AH'], p23: ['KC'] }, { rest: 'out', counters: { pass: 1 } });
    const l = (x: GameState): BoardLayout => computeLayout(P.layout(po, 'portrait'), x, vp);
    const pair = frames(s, { cards: [golden('QS')], to: 'p22', end: 'pair' }, l);
    const ace = pair.L.cards[golden('AH')]!;
    expect(pair.f.to).toBeNull();
    expect(pair.f.base).toEqual({ x: ace.x, y: ace.y, w: pair.L.cw, h: pair.L.ch });
    const king = frames(s, { cards: [golden('KC')], to: 'out', end: 'leave' }, l);
    expect(king.f.base).toBeNull();
    expect(king.f.to).toMatchObject({ x: king.L.piles.get('out')!.slot.x, y: king.L.piles.get('out')!.slot.y });
  });
});
