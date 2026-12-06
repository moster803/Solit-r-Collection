/**
 * Golf rules (docs/analyse/schnelle-spiele.md §4, §6, §7): golden deal, the three King rules,
 * plays and draws, the result (cards left / −stock), the winning move, the exact end, tap / whyNot
 * codes, options (incl. the round) and the module surface.
 */

import { describe, expect, it } from 'vitest';
import type { CardId } from '../../src/engine/card';
import { applyMove, type Move } from '../../src/engine/moves';
import type { GameState } from '../../src/engine/state';
import { golf, type GolfOptions } from '../../src/games/golf';
import { hintScore, tapAction, whyNot } from '../../src/games/golf/analysis';
import { DEFAULT_OPTIONS, OPTIONS, holes, normalizeOptions, variantKey, variantLabel } from '../../src/games/golf/options';
import { TABLEAU, canDrop, canPickUp, deal, fits, isLegal, isOver, isWon, legalMoves, pileIds, score, validateState } from '../../src/games/golf/rules';
import { golfShelf } from '../../src/games/golf/shelf';
import { asGame, build, golden, names } from './tripeaks-golf-pyramid-helpers';

const o = (kings: GolfOptions['kings'] = 'wrap', round = false): GolfOptions => ({ kings, round });
const g = asGame<GolfOptions>(golf);
const play = (t: string, index: number): Move => ({ t: 'move', from: t, index, to: 'waste' });
/** A Golf board: columns as given (face up), the waste, `stock` cards on the stock top; everything else under the waste. */
const gb = (spec: Partial<Record<string, string[]>>, stock: string[] = []): GameState => {
  const s = build(pileIds(), { ...spec, stock }, { rest: 'waste' });
  for (const c of s.piles.waste as CardId[]) s.faceUp[c] = 1;
  return s;
};

describe('Golf deal (§6 golden data)', () => {
  it('#1: columns bottom → top, waste, stock; all columns face up; the same for every option; valid', () => {
    for (const opt of [o('wrap'), o('queen'), o('stop', true)]) {
      const s = golf.deal(1, opt);
      const cols = TABLEAU.map((t) => names(s, t).join(' ')).join(' / ');
      expect(cols).toBe('QH 3C QS 2D KS / 6C 7S 4S 7C 2S / JH 4D JC KD JD / JS TD 8D 5D QD / 5C TH 9S 8S KH / 6D 2C 2H 9H 9C / QC 9D 5S 4H 3S');
      expect(names(s, 'waste')).toEqual(['5H']);
      const st = names(s, 'stock');
      expect(st).toHaveLength(16);
      expect([st[15], st[0]]).toEqual(['7D', 'AC']);
      for (const t of TABLEAU) for (const c of s.piles[t] as CardId[]) expect(s.faceUp[c]).toBe(1);
      expect(s.faceUp[golden('5H')]).toBe(1);
      for (const c of s.piles.stock as CardId[]) expect(s.faceUp[c]).toBe(0);
      expect(Object.keys(s.piles)).toEqual(pileIds());
      expect(validateState(s)).toBe(true);
      expect(score(s)).toBe(35);
      expect(golf.chain!(s, opt)).toBe(0);
    }
    expect(golf.dealRange).toEqual({ min: 1, max: 1_000_000 });
    expect(golf.randomSeed?.(o(), () => 0)).toBe(1);
  });
});

describe('Golf King rules (§4.1)', () => {
  it('fits(card, waste, kings) table', () => {
    // [card, waste, wrap, queen, stop]
    const table: [number, number, boolean, boolean, boolean][] = [
      [4, 5, true, true, true],
      [6, 5, true, true, true],
      [5, 5, false, false, false],
      [12, 13, true, true, false], // Q on K
      [1, 13, true, false, false], // A on K
      [13, 1, true, false, false], // K on A
      [13, 12, true, true, true], // K on Q
      [2, 1, true, true, true],
      [1, 2, true, true, true],
      [11, 13, false, false, false],
    ];
    for (const [c, w, wrap, queen, stop] of table) {
      expect(fits(c, w, 'wrap'), `${c} on ${w}`).toBe(wrap);
      expect(fits(c, w, 'queen'), `${c} on ${w}`).toBe(queen);
      expect(fits(c, w, 'stop'), `${c} on ${w}`).toBe(stop);
    }
  });

  it('the same through isLegal on boards; only the column top plays', () => {
    const s = gb({ t0: ['9S', 'QH'], t1: ['AD'], t2: ['KC'], waste: ['KS'] });
    expect(isLegal(s, play('t0', 1), o('wrap'))).toBe(true);
    expect(isLegal(s, play('t0', 1), o('queen'))).toBe(true);
    expect(isLegal(s, play('t0', 1), o('stop'))).toBe(false);
    expect(isLegal(s, play('t1', 0), o('wrap'))).toBe(true);
    expect(isLegal(s, play('t1', 0), o('queen'))).toBe(false);
    expect(isLegal(s, play('t0', 0), o('wrap'))).toBe(false); // below the top
    expect(isLegal(s, play('t2', 0), o('wrap'))).toBe(false);
    expect(canPickUp(s, 't0', 1)).toBe(true);
    expect(canPickUp(s, 't0', 0)).toBe(false);
    expect(canPickUp(s, 'waste', 0)).toBe(false);
    expect(canPickUp(s, 'stock', 0)).toBe(false);
    expect(canDrop(s, 't0', 1, 't1', o())).toBe(false);
    expect(canDrop(s, 't0', 1, 'waste', o())).toBe(true);
  });
});

describe('Golf plays, draws, result (§4.1)', () => {
  it('play: the top onto the waste, chain + 1; draw: stock top face up, chain 0; no recycle', () => {
    const s = golf.deal(1, o());
    // every listed play takes a column's top card; the draw comes last
    const plays = legalMoves(s, o()).filter((m) => m.t === 'move');
    for (const m of plays) expect(m.t === 'move' && m.index === (s.piles[m.from] as CardId[]).length - 1).toBe(true);
    expect(legalMoves(s, o()).at(-1)).toEqual({ t: 'draw' });
    const top = (s.piles.stock as CardId[]).at(-1) as CardId;
    applyMove(g, s, { t: 'draw' }, o());
    expect(names(s, 'waste')).toEqual(['5H', '7D']);
    expect(s.faceUp[top]).toBe(1);
    expect(golf.chain!(s, o())).toBe(0);
    const t = gb({ t0: ['8C', '6S'], t1: ['7H'], waste: ['5H'] }, ['2C']);
    applyMove(g, t, play('t0', 1), o());
    applyMove(g, t, play('t1', 0), o());
    applyMove(g, t, play('t0', 0), o());
    expect(golf.chain!(t, o())).toBe(3);
    expect(names(t, 'waste').slice(-3)).toEqual(['6S', '7H', '8C']);
    expect(isLegal(t, { t: 'recycle' }, o())).toBe(false);
  });

  it('the result: cards left, −stock when cleared; the winning move turns the stock face up', () => {
    const s = gb({ t3: ['6S'], waste: ['5H'] }, ['2C', '3C', 'JD']);
    expect(score(s)).toBe(1);
    expect(golf.score?.(s, o())).toBe(1);
    const { effects } = applyMove(g, s, play('t3', 0), o());
    expect(isWon(s)).toBe(true);
    expect(score(s)).toBe(-3);
    expect(effects.filter((e) => e.t === 'flip')).toHaveLength(3);
    for (const c of s.piles.stock as CardId[]) expect(s.faceUp[c]).toBe(1);
    expect(validateState(s)).toBe(true);
    expect(isOver(s, o())).toBe(false);
    // cleared with an empty stock → 0
    const t = gb({ t3: ['6S'], waste: ['5H'] });
    expect((t.piles.stock as CardId[]).length).toBe(0);
    applyMove(g, t, play('t3', 0), o());
    expect(score(t)).toBe(0);
    expect(isWon(t)).toBe(true);
  });

  it('isOver: only with an empty stock and no playable top; never when won; the King rules matter', () => {
    const s = gb({ t0: ['9S'], t1: ['JD'], waste: ['5H'] });
    expect(isOver(s, o())).toBe(true);
    expect(legalMoves(s, o())).toEqual([]);
    expect(isOver(gb({ t0: ['9S'], waste: ['5H'] }, ['2C']), o())).toBe(false);
    expect(isOver(gb({ t0: ['4S'], waste: ['5H'] }), o())).toBe(false);
    const k = gb({ t0: ['QS'], t1: ['AD'], waste: ['KH'] });
    expect(isOver(k, o('wrap'))).toBe(false);
    expect(isOver(k, o('queen'))).toBe(false);
    expect(isOver(k, o('stop'))).toBe(true);
    const a = gb({ t0: ['KS'], waste: ['AH'] });
    expect(isOver(a, o('wrap'))).toBe(false);
    expect(isOver(a, o('queen'))).toBe(true);
    const won = gb({ waste: ['AH'] });
    expect(isOver(won, o())).toBe(false);
    expect(isWon(won)).toBe(true);
  });

  it('Golf "stop" with a King on the waste: only a draw continues; A on the waste without wrap: only 2s play', () => {
    const s = gb({ t0: ['QS'], t1: ['AD'], t2: ['2C'], waste: ['KH'] }, ['9D']);
    expect(legalMoves(s, o('stop'))).toEqual([{ t: 'draw' }]);
    const t = gb({ t0: ['KS'], t1: ['2C'], waste: ['AH'] }, ['9D']);
    expect(legalMoves(t, o('queen'))).toEqual([play('t1', 0), { t: 'draw' }]);
    expect(legalMoves(t, o('wrap'))).toEqual([play('t0', 0), play('t1', 0), { t: 'draw' }]);
  });
});

describe('Golf tap and refusals (§7)', () => {
  it('tap: the playable top → its move; anything else null; the stock → draw / null', () => {
    const s = gb({ t0: ['9S', 'QH'], t1: ['JD'], waste: ['KS'] }, ['2C']);
    expect(tapAction(s, 't0', 1, o())).toEqual(play('t0', 1));
    expect(tapAction(s, 't0', 0, o())).toBeNull();
    expect(golf.tapAction!(s, 't1', 0, o())).toBeNull();
    expect(tapAction(s, 't0', 1, o('stop'))).toBeNull();
    expect(tapAction(s, 'stock', 0, o())).toEqual({ t: 'draw' });
    expect(tapAction(s, 'waste', 0, o())).toBeNull();
    expect(tapAction(gb({ t0: ['9S'], waste: ['KS'] }), 'stock', -1, o())).toBeNull();
  });

  it('whyNot: covered below the top; kingStop for a Queen on a King (stop); stockEmpty; a mismatch → null', () => {
    const s = gb({ t0: ['9S', 'QH'], t1: ['JD'], waste: ['KS'] }, ['2C']);
    expect(whyNot(s, 't0', 0, null, o())).toEqual({ code: 'covered' });
    expect(whyNot(s, 't0', 0, 'waste', o())).toEqual({ code: 'covered' });
    expect(whyNot(s, 't0', 1, null, o('stop'))).toEqual({ code: 'kingStop' });
    expect(golf.whyNot!(s, 't0', 1, 'waste', o('stop'))).toEqual({ code: 'kingStop' });
    expect(whyNot(s, 't0', 1, null, o('queen'))).toBeNull(); // it plays
    expect(whyNot(s, 't1', 0, null, o('stop'))).toBeNull(); // a Jack: plain mismatch
    expect(whyNot(s, 'stock', 0, null, o())).toBeNull();
    const e = gb({ t0: ['9S'], waste: ['5H'] });
    expect(whyNot(e, 'stock', -1, null, o())).toEqual({ code: 'stockEmpty' });
    expect(whyNot(e, 'waste', 0, null, o())).toBeNull();
    expect(whyNot(e, 't0', 0, 't1', o())).toBeNull();
  });

  it('hintScore is 0 for every move', () => {
    const s = golf.deal(9, o());
    for (const m of legalMoves(s, o())) expect(hintScore(s, m, o())).toBe(0);
  });
});

describe('Golf validateState', () => {
  it('rejects broken boards', () => {
    expect(validateState(deal(5))).toBe(true);
    const bad: ((s: GameState) => void)[] = [
      (s) => void (s.faceUp[(s.piles.t0 as CardId[])[0] as CardId] = 0),
      (s) => void (s.piles.t0 as CardId[]).push((s.piles.stock as CardId[]).shift() as CardId),
      (s) => void (s.piles.stock as CardId[]).push(...(s.piles.waste as CardId[]).splice(0)),
      (s) => void (s.faceUp[(s.piles.stock as CardId[])[0] as CardId] = 1),
      (s) => void (s.counters.chain = 1.5),
      (s) => void delete s.piles.t6,
    ];
    for (const f of bad) {
      const s = deal(5);
      f(s);
      expect(validateState(s)).toBe(false);
    }
  });
});

describe('Golf options, meta, shelf', () => {
  it('normalizeOptions, variant keys and labels, holes', () => {
    expect(normalizeOptions(undefined)).toEqual({ kings: 'wrap', round: false });
    expect(normalizeOptions({ kings: 'stop', round: 'true' })).toEqual({ kings: 'stop', round: true });
    expect(normalizeOptions({ kings: 'queen', round: true })).toEqual({ kings: 'queen', round: true });
    expect(normalizeOptions({ kings: 'x', round: 1 })).toEqual(DEFAULT_OPTIONS);
    expect(['wrap', 'queen', 'stop'].map((k) => variantKey(o(k as GolfOptions['kings'], true)))).toEqual(['wrap', 'queen', 'stop']);
    expect(['wrap', 'queen', 'stop'].map((k) => variantLabel(o(k as GolfOptions['kings'])))).toEqual(['Rundlauf', 'Ohne Rundlauf', 'Klassisch']);
    expect(holes(o('wrap', true))).toBe(9);
    expect(holes(o('wrap', false))).toBe(0);
    expect(golf.holes?.(o('stop', true))).toBe(9);
    expect(OPTIONS.map((x) => [x.key, x.label, x.choices])).toEqual([
      [
        'kings',
        'Auf einen König passt',
        [
          { value: 'wrap', label: 'Dame oder Ass (Rundlauf)' },
          { value: 'queen', label: 'Nur eine Dame' },
          { value: 'stop', label: 'Nichts (klassisch)' },
        ],
      ],
      [
        'round',
        'Spielart',
        [
          { value: false, label: 'Einzelspiel' },
          { value: true, label: 'Runde über 9 Löcher' },
        ],
      ],
    ]);
    expect(OPTIONS[0]?.note).toBe(
      'Mit Rundlauf passt auch ein Ass auf einen König und ein König auf ein Ass. Klassisch ist ein König auf dem Abwurfstapel eine Sackgasse: Erst die nächste Karte vom Stapel geht weiter.',
    );
    expect(OPTIONS[1]?.note).toBe(
      'Jede Karte, die liegen bleibt, zählt als Schlag – wenig ist gut. Räumst du alles ab, zählt jede Karte, die noch im Stapel liegt, als Minuspunkt. Neun Spiele ergeben eine Runde.',
    );
  });

  it('module surface', () => {
    expect(golf.id).toBe('golf');
    expect([golf.rulesVersion, golf.dealVersion, golf.nCards]).toEqual([1, 1, 52]);
    expect(golf.meta).toEqual({
      title: 'Golf',
      description: 'Sieben offene Spalten: Lege Karten eins höher oder niedriger ab – je weniger übrig bleiben, desto besser.',
      decks: 1,
      category: 'chain',
      difficulty: 2,
      minutes: 3,
    });
    expect(golf.ownTap).toBe(true);
    expect(golf.result).toBe('left');
    const m = golf as unknown as Record<string, unknown>;
    for (const k of ['solve', 'autoMove', 'autoCompleteStep', 'canAutoComplete', 'knownUnsolvable', 'followUp', 'faces', 'isStuck']) expect(m[k], k).toBeUndefined();
  });

  it('shelf agrees with the module', () => {
    expect(golfShelf.description).toBe(golf.meta.description);
    expect(golfShelf.progressUnit).toBe('cleared');
    expect(golfShelf.tableauCards).toBe(35);
    expect(golfShelf.result).toBe('left');
    expect(golfShelf.nCards).toBe(52);
    expect(golfShelf.variantLabel({ kings: 'stop' })).toBe('Klassisch');
    expect(golfShelf.numbered?.isDefaultVariant({ round: true })).toBe(true);
    expect(golfShelf.numbered?.isDefaultVariant({ kings: 'queen' })).toBe(false);
    expect(golfShelf.art.length).toBeLessThanOrEqual(6);
    for (const or of ['portrait', 'landscape'] as const) expect(golfShelf.layout({ kings: 'stop' }, or)).toEqual(golf.layout(o('stop'), or));
  });
});
