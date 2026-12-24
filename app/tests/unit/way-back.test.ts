/** "Zurück, bis es weitergeht" (engine/way-back.ts, games/klondike/way-back.ts). */

import { describe, expect, it } from 'vitest';
import type { AutoPlayPolicy } from '../../src/engine/autoplay';
import type { Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, statesEqual, type GameState } from '../../src/engine/state';
import { addDeadEnd, seenCards, triedFrom, MAX_DEAD_ENDS, type WayBack } from '../../src/engine/way-back';
import { freecell } from '../../src/games/freecell';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { wayBack } from '../../src/games/klondike/way-back';
import { decodeSession, encodeSession } from '../../src/persist/savegame';
import { board, c, testRng } from './helpers';

const o1: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };
const o3: KlondikeOptions = { draw: 3, passes: 'unlimited', scoring: 'none' };
const mv = (from: string, index: number, to: string): Move => ({ t: 'move', from, index, to });
type S = GameSession<KlondikeOptions>;

const start = (s: GameState, o = o1): S => new GameSession(klondike, o, 1, s);
function search(s: S): WayBack | null {
  const g = s.searchBack();
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
/** What the button does: search, take back, follow the other way with the next hints. */
function goBack(s: S): WayBack | null {
  const w = search(s);
  if (!w) return null;
  expect(s.goBack(w)).toHaveLength(w.back);
  expect(s.planHint()).toEqual(w.moves[0]);
  return w;
}

/** Kings that keep the other columns busy (no empty column, no queen to put on them). */
const KINGS = { t3: ['#9s', 'Kd'], t4: ['Ks'], t5: ['Kc'], t6: ['Kh'] };
/** One red 6, two black 5s on face-down cards: each 5 on the 6 is a dead end for the other. */
const fork = (extra: Partial<Record<string, string[]>> = {}): GameState => board({ t0: ['#2c', '5s'], t1: ['#2d', '5c'], t2: ['#9c', '6h'], ...KINGS, ...extra });

describe('way back from a dead end (constructed boards)', () => {
  it('goes back to the fork and leads to the other branch, then says that nothing is left', () => {
    const s = start(fork());
    s.play(mv('t0', 1, 't2'));
    expect(s.isStuck()).toBe(true);
    expect(s.canGoBack).toBe(true);
    expect(goBack(s)).toMatchObject({ back: 1, moves: [mv('t1', 1, 't2')], event: 't1:0' });
    // the hint is the other branch, not the one just taken back
    expect(s.hint()).toEqual(mv('t1', 1, 't2'));
    s.play(mv('t1', 1, 't2'));
    expect(s.isStuck()).toBe(true);
    const before = cloneState(s.state);
    expect(search(s)).toBeNull();
    expect(statesEqual(s.state, before)).toBe(true);
    // the first branch once more: no circle, both are known
    s.undo();
    s.play(mv('t0', 1, 't2'));
    expect(search(s)).toBeNull();
  });

  it('skips moves that change nothing: the latest board with another way on wins', () => {
    // two draws (♠J, ♣J, no red Q in sight), the wrong 5, two more draws
    const s = start(fork({ stock: ['Js', 'Jc', '10s', '10c'] }));
    for (const m of [{ t: 'draw' }, { t: 'draw' }, mv('t0', 1, 't2'), { t: 'draw' }, { t: 'draw' }] as Move[]) expect(s.play(m)).not.toBeNull();
    expect(s.isStuck()).toBe(true);
    expect(goBack(s)).toMatchObject({ back: 3, moves: [mv('t1', 1, 't2')] });
    expect(s.state.moves).toBe(2);
  });

  it('hints keep leading to the other branch when the plan was left on the way (autoplay, an own move)', () => {
    const s = start(fork({ stock: ['Js', 'Jc'] }));
    expect(s.hint()).toEqual(mv('t0', 1, 't2')); // the ordinary hint: the branch that ends dead
    s.play(mv('t0', 1, 't2'));
    goBack(s);
    s.play({ t: 'draw' });
    expect(s.hint()).toEqual(mv('t1', 1, 't2'));
    // the player takes the old branch all the same: back to the ordinary hints (none here)
    s.play(mv('t0', 1, 't2'));
    expect(s.hint()).toBeNull();
    // undone past the board of the offer: the goal is over
    const u = start(fork({ stock: ['Js', 'Jc'] }));
    u.play({ t: 'draw' });
    u.play(mv('t0', 1, 't2'));
    goBack(u);
    u.undo();
    expect(u.hint()).toEqual(mv('t0', 1, 't2'));
  });

  it('bookkeeping is that of ordinary undo: moves, score, assisted, and "Vor" replays every step', () => {
    const s = start(fork({ stock: ['Js', 'Jc'] }), { ...o1, scoring: 'standard' });
    s.play({ t: 'draw' });
    const atFork = cloneState(s.state);
    s.play(mv('t0', 1, 't2'), 'safe');
    s.play({ t: 'draw' });
    const dead = cloneState(s.state);
    expect(dead.counters.score).toBe(5);
    expect(s.flags.assisted).toBe(false);
    expect(goBack(s)?.back).toBe(2);
    expect(statesEqual(s.state, atFork)).toBe(true); // moves and score counters included
    expect(s.flags.assisted).toBe(true);
    s.redo();
    s.redo();
    expect(s.canRedo).toBe(false);
    expect(statesEqual(s.state, dead)).toBe(true);
  });

  it('a stock card counts only when the player has seen it', () => {
    // ♠10 (stock) fits only on ♥J (t4); ♣10 (t5, on a face-down card) too, and it covers ♥J
    const mk = (): GameState => board({ t0: ['Kh'], t1: ['Ks'], t2: ['Kc'], t3: ['#9s', 'Kd'], t4: ['#8s', 'Jh'], t5: ['#2h', '10c'], t6: ['#3h', '4h'], stock: ['10s', '9h', '8c'] });
    const s = start(mk());
    for (const m of [{ t: 'draw' }, { t: 'draw' }, { t: 'draw' }, mv('t5', 1, 't4')] as Move[]) expect(s.play(m)).not.toBeNull();
    const seen = seenCards(s.state, s.history.undoEntries());
    expect([c('10s'), c('9h'), c('8c')].every((x) => seen.has(x))).toBe(true);
    const tried = new Set(['t5:0', `w:${c('9h')}`, `w:${c('8c')}`]);
    expect(wayBack.search(o1, seen)(mk(), tried)).toEqual({ moves: [{ t: 'draw' }, { t: 'draw' }, { t: 'draw' }, mv('waste', 2, 't4')], event: `w:${c('10s')}` });
    // never drawn: no answer (it would tell what lies in the stock)
    expect(wayBack.search(o1, new Set([...seen].filter((x) => x !== c('10s'))))(mk(), tried)).toBeNull();
  });

  it('a card played from the stock into the next dead end is no way on', () => {
    // instead of ♠5 the seen ♣5 of the stock could go onto ♥6, but after it nothing moves either
    const s = start(board({ t0: ['#2c', '5s'], t1: ['Jc'], t2: ['#9c', '6h'], ...KINGS, stock: ['5c'] }));
    s.play({ t: 'draw' });
    s.play(mv('t0', 1, 't2'));
    expect(s.isStuck()).toBe(true);
    expect(search(s)).toBeNull();
  });

  it('nothing to take back, or a game without the hook: no way back', () => {
    const s = start(fork());
    expect(s.canGoBack).toBe(false);
    expect(search(s)).toBeNull();
  });
});

describe('dead ends', () => {
  it('the branches tried from a stage are those of the dead ends that went through it (in any order)', () => {
    const d = [['a', 'b', 'c'], ['b', 'a', 'd'], ['x', 'y']];
    expect([...triedFrom([], d)].sort()).toEqual(['a', 'b', 'c', 'd', 'x', 'y']);
    expect([...triedFrom(['a', 'b'], d)].sort()).toEqual(['c', 'd']);
    expect([...triedFrom(['a'], d)].sort()).toEqual(['b', 'c']);
    expect(triedFrom(['z'], d).size).toBe(0);
  });

  it('are kept once, newest last, and at most MAX_DEAD_ENDS of them', () => {
    let l: readonly (readonly string[])[] = [];
    for (let i = 0; i < MAX_DEAD_ENDS + 5; i++) l = addDeadEnd(l, [`e${i}`]);
    expect(l).toHaveLength(MAX_DEAD_ENDS);
    l = addDeadEnd(l, ['e10']);
    expect(l).toHaveLength(MAX_DEAD_ENDS);
    expect(l.at(-1)).toEqual(['e10']);
  });

  it('are saved with the game; saves without them (older builds) or with damaged ones load as before', () => {
    const s = GameSession.deal(klondike, 5, o1);
    expect('deadEnds' in encodeSession(s)).toBe(false);
    s.play({ t: 'draw' });
    s.deadEnds = [['t0:0', 'w:7'], ['t1:0']];
    const raw = JSON.parse(JSON.stringify(encodeSession(s))) as Record<string, unknown>;
    expect(decodeSession(klondike, raw)?.session.deadEnds).toEqual(s.deadEnds);
    for (const [bad, want] of [[undefined, []], ['x', []], [[['ok'], 3, [4]], [['ok']]]] as const) {
      const l = decodeSession(klondike, { ...raw, deadEnds: bad });
      expect(l?.outcome).toBe('replayed');
      expect(l?.session.deadEnds).toEqual(want);
    }
  });
});

/** The fork with all 52 cards: everything not named lies face down at the bottom of a column. */
function fullFork(): GameState {
  const named: Record<string, string[]> = { t0: ['#2c', '5s'], t1: ['#2s', '5c'], t2: ['6h'], t3: ['Kd'], t4: ['Ks'], t5: ['Kc'], t6: ['Kh'], stock: ['Js', 'Jc'] };
  const used = new Set(Object.values(named).flat().map((x) => c(x.replace('#', ''))));
  const s = board(named);
  Array.from({ length: 52 }, (_, i) => i)
    .filter((x) => !used.has(x))
    .forEach((x, i) => (s.piles[`t${i % 7}`] as number[]).unshift(x));
  return s;
}

describe('the way just offered', () => {
  it('survives a reload: the hint still points at it', () => {
    const s = start(fullFork());
    const [a, b] = ['t0', 't1'].map((t) => (s.state.piles[t] as number[]).length - 1) as [number, number];
    s.play({ t: 'draw' });
    expect(s.play(mv('t0', a, 't2'))).not.toBeNull();
    goBack(s);
    const raw = JSON.parse(JSON.stringify(encodeSession(s))) as Record<string, unknown>;
    const l = decodeSession(klondike, raw);
    expect(l?.outcome).toBe('replayed');
    expect(l?.session.goal).toEqual(s.goal);
    expect(l?.session.hint()).toEqual(mv('t1', b, 't2'));
    for (const goal of [null, 3, 'x', { at: 'a', tried: [] }, { at: 1, tried: [4] }]) expect(decodeSession(klondike, { ...raw, goal })?.session.goal).toBeNull();
  });
});

describe('the way just offered, through the stock', () => {
  /** Follows the hints and returns the first new event (null: a dead end or no hint came first). */
  function leadsTo(s: S, tried: ReadonlySet<string>): string | null {
    for (let k = 0; k < 150 && !s.isStuck(); k++) {
      const m = s.hint();
      const before = cloneState(s.state);
      if (!m || !s.play(m, 'off')) return null;
      const news = wayBack.events(before, s.state).filter((e) => !tried.has(e));
      if (news.length) return news[0] as string;
    }
    return null;
  }

  it('survives a reload: cards seen only on the moves taken back stay known', () => {
    const s = GameSession.deal(klondike, 5002, o3);
    expect(followHints(s, 'safe')).toBe('stuck');
    const w = goBack(s) as WayBack;
    expect(w.event).toBe('w:15');
    // stock cards of the moves taken back show on no board of the history any more
    const line = seenCards(s.state, s.history.undoEntries());
    expect([...s.seen].filter((x) => !line.has(x)).length).toBeGreaterThan(0);
    const raw = JSON.parse(JSON.stringify(encodeSession(s))) as Record<string, unknown> & { goal: Record<string, unknown> };
    const { plan, ...goal } = raw.goal;
    expect(plan).toEqual(w.moves);
    // as saved; without the plan (searched again); without the cards (the plan alone)
    for (const save of [raw, { ...raw, goal }, { ...raw, seen: undefined }]) {
      const l = decodeSession(klondike, save)?.session as S;
      expect(leadsTo(l, w.tried)).toBe('w:15');
    }
    // damaged fields: dropped, never a crash or an illegal hint
    for (const seen of ['x', [99, -1, 1.5, 'a', null]]) expect(decodeSession(klondike, { ...raw, seen })?.session.seen.size).toBe(0);
    for (const bad of ['x', [{ t: 'nope' }], [mv('t0', 40, 't1')], [{ t: 'dealRow' }]]) {
      const l = decodeSession(klondike, { ...raw, goal: { ...goal, plan: bad } })?.session as S;
      expect(l.planAhead()).toEqual([]);
      expect(leadsTo(l, w.tried)).toBe('w:15');
    }
  });

  it('leads there after every reload in real games', () => {
    let trips = 0;
    let stock = 0;
    for (const o of [o1, o3, { ...o1, passes: 1 } as KlondikeOptions]) {
      for (let seed = 5001; seed <= 5004; seed++) {
        const s = GameSession.deal(klondike, seed, o);
        for (let k = 0; k < 4 && followHints(s, 'safe') === 'stuck'; k++) {
          const w = goBack(s);
          if (!w) break;
          trips++;
          if (w.event.startsWith('w:')) stock++;
          expect(leadsTo(decodeSession(klondike, JSON.parse(JSON.stringify(encodeSession(s))))?.session as S, w.tried), `deal ${seed}, trip ${k}`).toBe(w.event);
        }
      }
    }
    expect(trips).toBeGreaterThan(20);
    expect(stock).toBeGreaterThan(12);
  });

  it('is only remembered where there is a way back', () => {
    const f = GameSession.deal(freecell, 1, freecell.defaultOptions);
    f.play(f.legalMoves()[0] as Move);
    f.undo();
    expect('seen' in encodeSession(f)).toBe(false);
  });
});

/** Follows the hints until the game is won or stuck. */
function followHints(s: S, policy: AutoPlayPolicy): 'won' | 'stuck' | 'other' {
  for (let k = 0; k < 500; k++) {
    if (s.state.won) return 'won';
    if (s.isStuck()) return 'stuck';
    const m = s.hint();
    if (!m || !s.play(m, policy)) return 'other';
  }
  return 'other';
}

describe('way back in real games (hint follower)', () => {
  it('leads out of dead ends, never into a circle, and wins games that were stuck', () => {
    let stuck = 0;
    let found = 0;
    let won = 0;
    let straight = 0;
    let trips = 0;
    for (const o of [o1, o3]) {
      for (let seed = 1; seed <= 14; seed++) {
        const s = GameSession.deal(klondike, seed, o);
        let end = followHints(s, 'safe');
        if (end === 'won') straight++;
        if (end !== 'stuck') continue;
        stuck++;
        const offers = new Set<string>();
        for (let k = 0; k < 12 && end === 'stuck'; k++) {
          const w = goBack(s);
          if (!w) break;
          if (!k) found++;
          trips++;
          // the same board is never left the same way twice
          const offer = s.boardKey() + JSON.stringify(w.moves);
          expect(offers.has(offer)).toBe(false);
          offers.add(offer);
          end = followHints(s, 'safe');
        }
        if (end === 'won') won++;
      }
    }
    console.log(`[way back] 28 deals: ${straight} won straight, ${stuck} stuck; a way back for ${found}, ${won} of them won in the end (${trips} times back)`);
    expect(found).toBeGreaterThanOrEqual(stuck - 3);
    expect(won).toBeGreaterThanOrEqual(5);
  });

  it('never offers the same way twice in a very long game (deal 15, 3 cards, 3 passes)', () => {
    const s = GameSession.deal(klondike, 15, { ...o3, passes: 3 });
    const offers = new Set<string>();
    let trips = 0;
    while (trips < 60 && followHints(s, 'safe') === 'stuck') {
      const w = goBack(s);
      if (!w) break;
      const offer = s.boardKey() + JSON.stringify(w.moves);
      expect(offers.has(offer), `trip ${trips}`).toBe(false);
      offers.add(offer);
      trips++;
    }
    expect(trips).toBeGreaterThan(45);
  });

  it('no step of the search blocks the screen (deal 770006: 6 s for one earlier board without AHEAD_BOARDS)', () => {
    const s = GameSession.deal(klondike, 770_006, { ...o3, passes: 3 });
    for (let k = 0; k < 2; k++) {
      expect(followHints(s, 'safe')).toBe('stuck');
      let worst = 0;
      let w: WayBack | null = null;
      for (const it = s.searchBack(); ; ) {
        const t0 = performance.now();
        const r = it.next();
        worst = Math.max(worst, performance.now() - t0);
        if (r.done) {
          w = r.value;
          break;
        }
      }
      // (about 40 ms; the bound leaves room for a busy machine)
      expect(worst).toBeLessThan(1000);
      expect(w?.back).toBeGreaterThan(0);
      s.goBack(w as WayBack);
    }
  });

  it('never depends on cards the player has not seen: permuting them gives the same answer', () => {
    let checked = 0;
    for (const o of [o1, o3]) {
      for (let seed = 1; seed <= 10; seed++) {
        const s = GameSession.deal(klondike, seed, o);
        if (followHints(s, 'off') !== 'stuck') continue;
        const seen = seenCards(s.state, s.history.undoEntries());
        const hidden = Array.from({ length: 52 }, (_, i) => i).filter((x) => !seen.has(x));
        const a = search(s);
        const rng = testRng(seed);
        for (let k = 0; k < 3; k++) {
          const to = hidden.slice().sort(() => rng.next() - 0.5);
          const map = (x: number): number => (hidden.includes(x) ? (to[hidden.indexOf(x)] as number) : x);
          const deal = klondike.deal(seed, o);
          for (const id of Object.keys(deal.piles)) deal.piles[id] = (deal.piles[id] as number[]).map(map);
          const twin = new GameSession(klondike, o, seed, deal);
          for (const e of s.history.undoEntries()) expect(twin.play((e.steps[0] as { move: Move }).move)).not.toBeNull();
          expect(search(twin)).toEqual(a);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});
