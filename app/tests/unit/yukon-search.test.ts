/**
 * Yukon's guided search (games/yukon/search.ts): its answers against an own exhaustive search
 * written from the rules alone, ways that breadth-first does not reach, the win with cards taken
 * back from the foundations.
 */

import { describe, expect, it } from 'vitest';
import { applyMove, type Move } from '../../src/engine/moves';
import { GameSession } from '../../src/engine/session';
import { cloneState, type GameState } from '../../src/engine/state';
import { hintScore, isStuck, legalMoves } from '../../src/games/yukon/analysis';
import { deal } from '../../src/games/yukon/deal';
import type { YukonOptions } from '../../src/games/yukon/options';
import { FOUNDATIONS, PILE_IDS, TABLEAU, hiddenCount, isLegal } from '../../src/games/yukon/rules';
import { LOOKAHEAD_MAX_NODES, WIDE_NODES, guided, lookahead, openSolve, openWin, progress, solve, turned } from '../../src/games/yukon/search';
import { createState } from '../../src/engine/state';
import { testRng } from './helpers';
import { appHint, classic, fnd, game, russian, yb } from './yukon-helpers';

/* ---- the exhaustive search: columns {face-down count, face-up cards}, foundation heights per suit */

interface Board {
  cols: { down: number; up: number[] }[];
  h: number[];
}
const rank = (c: number): number => (c % 13) + 1;
const suit = (c: number): number => Math.floor(c / 13);
const isRedCard = (c: number): boolean => suit(c) === 1 || suit(c) === 2;

function visible(s: GameState): Board {
  const h = [0, 0, 0, 0];
  for (const f of FOUNDATIONS) for (const c of s.piles[f] as number[]) h[suit(c)] = (h[suit(c)] as number) + 1;
  return {
    cols: TABLEAU.map((t) => {
      const p = s.piles[t] as number[];
      const down = p.filter((c) => s.faceUp[c] !== 1).length;
      return { down, up: p.slice(down) };
    }),
    h,
  };
}

/**
 * Can a face-down card outside `tried` be turned over (or, with none on the board, the game be won)?
 * Every legal move, any number of cards back from the foundations; a turned card of `tried` stays
 * unknown. Null: more than `cap` boards.
 */
function reachable(b0: Board, o: YukonOptions, tried: ReadonlySet<string>, cap: number): boolean | null {
  const toWin = b0.cols.every((x) => x.down === 0);
  const key = (b: Board): string => b.cols.map((x) => `${x.down}:${x.up.join('.')}`).join('|') + b.h.join('.');
  const takes = (b: Board, to: number, c: number): boolean => {
    const { down, up } = b.cols[to] as Board['cols'][number];
    const top = up[up.length - 1];
    if (top === undefined) return down === 0 && rank(c) === 13;
    return rank(top) === rank(c) + 1 && (o.variant === 'russian' ? suit(top) === suit(c) : isRedCard(top) !== isRedCard(c));
  };
  const seen = new Set([key(b0)]);
  const queue = [b0];
  for (let i = 0; i < queue.length; i++) {
    if (queue.length > cap) return null;
    const b = queue[i] as Board;
    const next = (change: (n: Board) => void): Board => {
      const n: Board = { cols: b.cols.map((x) => ({ down: x.down, up: x.up.slice() })), h: b.h.slice() };
      change(n);
      const k = key(n);
      if (!seen.has(k)) {
        seen.add(k);
        queue.push(n);
      }
      return n;
    };
    for (let from = 0; from < 7; from++) {
      const { down, up } = b.cols[from] as Board['cols'][number];
      for (let j = 0; j < up.length; j++) {
        const c = up[j] as number;
        const news = j === 0 && down > 0 && !tried.has(turned(`t${from}`, down - 1));
        if (j === up.length - 1 && b.h[suit(c)] === rank(c) - 1) {
          if (news) return true;
          const n = next((x) => {
            (x.cols[from] as { up: number[] }).up.pop();
            x.h[suit(c)] = rank(c);
          });
          if (toWin && n.h.every((x) => x === 13)) return true;
        }
        for (let to = 0; to < 7; to++) {
          if (to === from || !takes(b, to, c)) continue;
          if (news) return true;
          next((x) => void (x.cols[to] as { up: number[] }).up.push(...(x.cols[from] as { up: number[] }).up.splice(j)));
        }
      }
    }
    for (let q = 0; q < 4; q++) {
      if (!b.h[q]) continue;
      const c = q * 13 + (b.h[q] as number) - 1;
      for (let to = 0; to < 7; to++) {
        if (!takes(b, to, c)) continue;
        next((x) => {
          (x.cols[to] as { up: number[] }).up.push(c);
          x.h[q] = (x.h[q] as number) - 1;
        });
      }
    }
  }
  return false;
}

/** The moves are legal one after another; returns the board after them and before the last one. */
function replay(s: GameState, o: YukonOptions, moves: readonly Move[]): { end: GameState; before: GameState } {
  const end = cloneState(s);
  let before = end;
  for (const m of moves) {
    expect(isLegal(end, m, o), JSON.stringify(m)).toBe(true);
    before = cloneState(end);
    applyMove(game, end, m, o);
  }
  return { end, before };
}

describe('Yukon guided search', () => {
  it('says the same as the exhaustive search wherever that one comes to an end (dead boards, ways on, tried columns)', () => {
    const n = { dead: 0, deadTried: 0, on: 0, unknown: 0 };
    for (const [o, deals] of [
      [classic, 70],
      [russian, 70],
    ] as const) {
      const r = testRng(o.variant === 'classic' ? 31 : 32);
      for (let g = 0; g < deals; g++) {
        const s = deal(1 + r.int(1_000_000), o);
        for (let k = 0; k < 60; k++) {
          const all = legalMoves(s, o);
          if (!all.length || game.isWon(s)) break;
          const good = all.filter((m) => hintScore(s, m, o) > 0);
          applyMove(game, s, r.pick(good.length && r.next() < 0.85 ? good : all), o);
          if (k % 5 || !hiddenCount(s)) continue;
          const share = r.next();
          const tried = new Set<string>();
          if (k % 2) for (const t of TABLEAU) if (r.next() < share) for (let i = 0; i < 6; i++) tried.add(turned(t, i));
          const want = reachable(visible(s), o, tried, 800);
          const got = guided(s, o, 2000, undefined, { tried });
          if (want === null || got.status === 'budget') {
            n.unknown++;
            continue;
          }
          expect(got.status, `${o.variant} deal ${g}, move ${k}`).toBe(want ? 'found' : 'none');
          // `vain` collects only boards without a way on: a search cut short or one that found a way adds none
          const vain = new Set<number>();
          for (const nodes of [1, 3, 2000, 2000]) {
            const size = vain.size;
            const again = guided(s, o, nodes, undefined, { tried, vain });
            if (again.status !== 'budget') expect(again.status).toBe(got.status);
            if (again.status !== 'none') expect(vain.size).toBe(size);
          }
          if (!tried.size) {
            // the module's answers follow: a stuck board has no way on, and a hint is there when there is one
            if (isStuck(s, o)) expect(want).toBe(false);
            expect(progress(s, o, LOOKAHEAD_MAX_NODES).status).toBe(got.status);
          }
          if (got.status === 'found') {
            const { end, before } = replay(s, o, got.moves);
            expect(hiddenCount(end)).toBe(hiddenCount(before) - 1);
            const last = got.moves[got.moves.length - 1] as Extract<Move, { t: 'move' }>;
            expect(tried.has(turned(last.from, last.index - 1))).toBe(false);
            n.on++;
          } else if (tried.size) n.deadTried++;
          else n.dead++;
        }
      }
    }
    console.log(`[yukon] guided against exhaustive: ${JSON.stringify(n)}`);
    expect(n.dead).toBeGreaterThan(60);
    expect(n.deadTried).toBeGreaterThan(60);
    expect(n.on).toBeGreaterThan(150);
  });

  it('finds ways that breadth-first does not reach in 20 000 boards (deals 1 and 17)', () => {
    let long = 0;
    for (const seed of [1, 17]) {
      const ses = GameSession.deal(game, seed, classic);
      for (let k = 0; k < 400 && !ses.state.won; k++) {
        const s = ses.state;
        if (!ses.planHint() && hiddenCount(s) && lookahead(s, classic, WIDE_NODES).status === 'budget' && lookahead(s, classic, 20_000).status === 'budget') {
          const r = progress(s, classic, LOOKAHEAD_MAX_NODES);
          if (r.status === 'found') {
            expect(hiddenCount(replay(s, classic, r.moves).end)).toBe(hiddenCount(s) - 1);
            expect(r.nodes).toBeLessThan(WIDE_NODES + 200);
            long++;
          }
        }
        const m = appHint(ses);
        if (!m) break;
        ses.play(m, 'safe');
      }
    }
    expect(long).toBeGreaterThanOrEqual(2);
  });

  it('a way on over long built runs is no dead end (Russisch deals 136387 and 415464)', () => {
    // Reached by legal moves with autoplay "Wenn sicher". The columns hold built runs of 6 to 18 cards; costs that
    // depend on each other doubled with every card and passed the mark that means "out of reach".
    const path = 't3:7>f0 t3:5>t6 t0:0>t3 t4:4>t0 t4:3>t5 t3:3>t4 t4:2>t5 t5:8>t3 t6:6>t5 t3:2>t6 t2:4>t1 t6:5>t2 t6:4>t0 t4:1>t0 t2:11>t4 t5:5>t2 t5:4>t0 t5:3>t2 t6:3>t5 t6:2>t5 t3:1>t2 t4:0>t3 t0:2>t6 t5:2>t0 t3:0>t5 t2:3>t1 t5:1>t2 t2:2>t5 t0:1>t6 t6:1>t0 t1:22>t0 t1:4>t2 t1:2>t2 t2:4>t5';
    const won = GameSession.deal(game, 136387, russian);
    for (const x of path.split(' ')) {
      const [from, index, to] = x.split(/[:>]/) as [string, string, string];
      expect(won.play({ t: 'move', from, index: Number(index), to }, 'safe'), x).not.toBeNull();
      expect(won.isStuck(), x).toBe(false);
    }
    expect(won.isStuck(true)).toBe(false);
    expect(hiddenCount(won.state)).toBe(0);
    const r = solve(won.state, russian, { maxNodes: 60_000 });
    expect(r.status).toBe('solved');
    if (r.status === 'solved') expect(game.isWon(replay(won.state, russian, r.moves).end)).toBe(true);

    const s = createState(52, PILE_IDS);
    Object.assign(s.piles, {
      f0: [26, 27, 28],
      f1: [0],
      f2: [39, 40, 41, 42, 43, 44, 45, 46],
      f3: [13, 14, 15],
      t0: [25, 24],
      t5: [12],
      t6: [23, 11, 29, 51, 50, 49, 48, 47, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 22, 21, 20, 19, 18, 17, 16, 31, 30, 38, 37, 36, 35, 34, 33, 32],
    });
    s.faceUp.fill(1);
    for (const c of [11, 23, 29]) s.faceUp[c] = 0;
    expect(game.validateState?.(s, russian)).toBe(true);
    expect(isStuck(s, russian)).toBe(false);
    expect(isStuck(s, russian, true)).toBe(false);
    const p = progress(s, russian, LOOKAHEAD_MAX_NODES);
    expect(p.status).toBe('found');
    if (p.status === 'found') expect(hiddenCount(replay(s, russian, p.moves).end)).toBe(2);
  });

  it('a card stays down while a lower one of its twin suit may still need it (no false dead end)', () => {
    // ♦3 lies on a face-down card and ♦2 under it all. ♥5 could go home, and both black 4s are: but only with ♥5 on
    // its column can a black 4 come back for ♦3. (♥5 has no way back once it is home: no black 6 is open.)
    const s = yb({ t0: ['3d'], t1: ['Kd', '5h'], t2: ['Ks'], t3: ['Kh'], t4: ['Kc'], t5: ['Js'], t6: ['Jc'], ...fnd({ s: 4, h: 4, d: 1, c: 4 }) }, { rest: 't0' });
    const r = guided(s, classic, 1000);
    expect(r.status).toBe('found');
    if (r.status === 'found') expect(r.moves).toHaveLength(2);
    expect(isStuck(s, classic)).toBe(false);
  });

  it('an open board that is won only with a card taken back from a foundation (from deal 39)', () => {
    const s = createState(52, PILE_IDS);
    const upTo = (first: number, n: number): number[] => Array.from({ length: n }, (_, i) => first + i);
    Object.assign(s.piles, {
      f0: upTo(39, 12),
      f1: upTo(13, 1),
      f2: upTo(0, 2),
      f3: upTo(26, 12),
      t0: [25, 11, 17, 3, 15],
      t1: [38],
      t5: [51, 24, 10, 22, 8, 20, 6, 18, 4, 16, 2, 14, 7, 19, 5, 23, 9, 21],
      t6: [12],
    });
    s.faceUp.fill(1);
    expect(openSolve(s, classic, 20_000).status).toBe('none');
    const r = openWin(s, classic, 3000);
    expect(r.status).toBe('solved');
    if (r.status !== 'solved') return;
    expect(r.moves.some((m) => m.t === 'move' && m.from.startsWith('f'))).toBe(true);
    expect(game.isWon(replay(s, classic, r.moves).end)).toBe(true);
    // so it is no dead end, and the hint shows the way
    expect(isStuck(s, classic, true)).toBe(false);
    const ses = new GameSession(game, classic, 39, s);
    for (let k = 0; k < 200 && !ses.state.won; k++) expect(ses.play(appHint(ses) as Move, 'off')).not.toBeNull();
    expect(ses.state.won).toBe(true);
  });
});
