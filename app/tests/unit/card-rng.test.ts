import { describe, expect, it } from 'vitest';
import { cardId, cardLabel, cardName, colorOf, deckOf, isRed, rankOf, suitOf } from '../../src/engine/card';
import { MAX_SEED, formatDealNumber, isValidSeed, parseDealNumber, randomSeed, shuffleV1, mulberry32 } from '../../src/engine/rng';
import { c } from './helpers';

describe('card model', () => {
  it('uses the legacy encoding suit*13 + rank-1 with ♠♥♦♣', () => {
    expect(cardId(0, 1)).toBe(0); // Pik Ass
    expect(cardId(1, 13)).toBe(25); // Herz König
    expect(cardId(2, 12)).toBe(37); // Karo Dame
    expect(cardId(3, 10)).toBe(48); // Kreuz 10
    expect(cardId(3, 10, 1)).toBe(100); // second deck
    for (let id = 0; id < 104; id++) expect(cardId(suitOf(id), rankOf(id), deckOf(id))).toBe(id);
  });
  it('colours, labels and names', () => {
    expect(isRed(c('Ah'))).toBe(true);
    expect(isRed(c('Ad'))).toBe(true);
    expect(colorOf(c('As'))).toBe('black');
    expect(colorOf(c('Ac'))).toBe('black');
    expect(cardLabel(c('Qh'))).toBe('♥D');
    expect(cardLabel(c('Js'))).toBe('♠B');
    expect(cardLabel(c('10d'))).toBe('♦10');
    expect(cardName(c('Kc'))).toBe('Kreuz König');
  });
});

describe('rng and deal numbers', () => {
  it('shuffleV1 is a permutation and deterministic', () => {
    const a = shuffleV1([...Array(52).keys()], mulberry32(7));
    const b = shuffleV1([...Array(52).keys()], mulberry32(7));
    expect(a).toEqual(b);
    expect([...a].sort((x, y) => x - y)).toEqual([...Array(52).keys()]);
  });
  it('randomSeed stays in the legacy range', () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.999999999999)).toBe(MAX_SEED - 1);
    expect(isValidSeed(randomSeed())).toBe(true);
  });
  it('formats with German grouping', () => {
    expect(formatDealNumber(0)).toBe('0');
    expect(formatDealNumber(999)).toBe('999');
    expect(formatDealNumber(1234567)).toBe('1.234.567');
    expect(formatDealNumber(2147483647)).toBe('2.147.483.647');
    expect(formatDealNumber(1234567, { group: false })).toBe('1234567');
  });
  it.each([
    ['1234567', 1234567],
    ['1.234.567', 1234567],
    [' 1 234 567 ', 1234567],
    ['1 234 567', 1234567],
    ['Nr. 42', 42],
    ['Spiel Nr. 2.147.483.647', 2147483647],
    ['#7', 7],
    ['0', 0],
    ['Spiel 12', 12],
    ['Spiel: 12', 12],
    ['Spiel-Nr. 12', 12],
    ['1’234', 1234],
    ["1'234'567", 1234567],
    ['1,234,567', 1234567],
    ['1\u202f234', 1234],
  ])('parses %j', (text, n) => {
    expect(parseDealNumber(text)).toBe(n);
  });
  it.each(['', 'abc', '-5', '2147483648', '12a', '1.5e3', '99999999999', '12,5', '1.23', '1.2345', 'Spiel', 'Nr.'])('rejects %j', (text) => {
    expect(parseDealNumber(text)).toBeNull();
  });
  it('round-trips format → parse', () => {
    const r = mulberry32(1);
    for (let i = 0; i < 200; i++) {
      const s = Math.floor(r() * MAX_SEED);
      expect(parseDealNumber(formatDealNumber(s))).toBe(s);
    }
  });
});
