/** Spider positions from real games that the Phase 5 reviews found (serialized states, shared by unit and e2e tests). */

import type { SerializedState } from '../../src/engine/state';

/** R1, in play: 1 suit, deal 6, following the app's hints; after move 72 the board was called stuck. */
export const DEAL6: SerializedState = {
  piles: {
    stock: [],
    f0: [39, 92, 2, 55, 17, 18, 58, 59, 21, 74, 88, 76, 25],
    f1: [13, 27, 54, 68, 82, 70, 19, 20, 73, 9, 36, 102, 51],
    f2: [],
    f3: [],
    f4: [],
    f5: [],
    f6: [],
    f7: [],
    t0: [28, 53, 91],
    t1: [6, 42, 31, 43, 0, 35, 34],
    t2: [29, 56, 63, 30, 16, 67, 40, 22, 99, 72, 45, 5, 4, 3, 41, 14, 78, 44, 95, 94, 93, 66],
    t3: [38, 11, 75, 100, 47, 85, 84, 96],
    t4: [32, 62, 48, 10, 103, 89, 49, 87, 60, 98, 71, 57],
    t5: [97, 101, 80, 24, 90, 7, 69, 77, 37, 50, 23, 61, 8, 33],
    t6: [86],
    t7: [64, 65],
    t8: [15, 1, 52],
    t9: [26, 81, 46, 83, 12, 79],
  },
  faceUp: '11111101111111111111111101011010011111111101110101111111011111000111111111111111001011111111111110111011',
  counters: {},
  moves: 71,
  timeMs: 0,
  started: true,
  won: false,
};

/** D3 (and R1): 2 suits, deal 127, hint-driven to an empty stock; reported as "no hint". */
export const DEAL127: SerializedState = {
  piles: {
    stock: [],
    f0: [],
    f1: [],
    f2: [],
    f3: [],
    f4: [],
    f5: [],
    f6: [],
    f7: [],
    t0: [45, 64, 102, 60, 96, 24, 10, 87, 25, 50, 101, 97, 44, 4, 29, 54, 13, 77, 41, 53],
    t1: [9, 100, 1, 42, 38, 30, 98, 32, 17, 81, 2, 57, 95, 55],
    t2: [59, 92, 15, 37, 94, 6, 83, 82, 90, 78, 62, 61, 72, 71, 18],
    t3: [],
    t4: [84, 103, 22, 99, 11, 75, 74, 21, 46, 58, 5],
    t5: [63, 14, 43, 0, 67, 47, 40, 39, 31, 73, 8],
    t6: [65, 86, 33, 56, 68, 80, 79, 52, 27, 16, 3],
    t7: [12],
    t8: [36, 7, 76, 85, 28, 49, 48, 88, 35, 34, 23],
    t9: [19, 20, 89, 70, 93, 91, 69, 51, 26, 66],
  },
  faceUp: '00111110101111001110011111111111101100011100101111111111111001100011110111110111111100011011010101110101',
  counters: {},
  moves: 35,
  timeMs: 0,
  started: true,
  won: false,
};

/** D3: 2 suits, deal 8, hint-driven to an empty stock: 12 legal moves, 1 112 visible states, no progress. */
export const DEAL8: SerializedState = {
  piles: {
    stock: [],
    f0: [],
    f1: [],
    f2: [],
    f3: [],
    f4: [],
    f5: [],
    f6: [],
    f7: [],
    t0: [40, 100, 68, 32, 39, 77, 89, 75, 95, 3, 67, 9, 60, 85],
    t1: [47, 63, 69, 41, 0, 79, 65, 64, 11, 6, 31, 36, 61, 21, 46, 97, 96, 17, 94, 93, 92, 91],
    t2: [43],
    t3: [53, 51],
    t4: [102, 58, 44, 4, 55, 80, 1, 26, 14, 52, 88, 74, 73, 20, 72, 34],
    t5: [57, 35, 78, 71, 70, 82, 29, 2],
    t6: [12, 83, 56],
    t7: [49, 22, 66, 15, 81, 23, 48, 99, 7, 84, 18, 38, 37, 62, 87, 50, 25],
    t8: [33, 28, 86, 101, 8, 59, 45, 5, 30, 16, 10, 24, 42, 98, 19],
    t9: [103, 76, 90, 54, 27, 13],
  },
  faceUp: '01111111111111101111110111110111001111100011111010111011111111101101001111111111111111011111111111110011',
  counters: {},
  moves: 67,
  timeMs: 0,
  started: true,
  won: false,
};

/** D1: 1 suit, deal 4, move 98: the hint fills the empty t1 with 5♠…A♠ from t5 (the deal is blocked); a plain tap sent the run to t9 and back. */
export const DEAL4_FILL: SerializedState = {
  piles: {
    stock: [68, 88, 10, 20, 71, 51, 58, 9, 73, 17],
    f0: [78, 53, 93, 29, 30, 44, 45, 33, 99, 100, 62, 24, 103],
    f1: [13, 1, 2, 55, 4, 57, 19, 98, 60, 61, 49, 76, 64],
    f2: [91, 14, 80, 94, 69, 18, 84, 7, 86, 74, 75, 50, 77],
    f3: [52, 79, 67, 81, 43, 96, 32, 46, 8, 22, 23, 89, 12],
    f4: [0, 40, 54, 3, 82, 31, 97, 59, 34, 48, 101, 63, 38],
    f5: [39, 92, 28, 42, 56, 83, 6, 85, 21, 35, 36, 11, 90],
    f6: [],
    f7: [],
    t0: [41, 27, 65],
    t1: [],
    t2: [87, 47, 72],
    t3: [37],
    t4: [],
    t5: [5, 95, 16, 15, 66, 26],
    t6: [],
    t7: [25, 102],
    t8: [],
    t9: [70],
  },
  faceUp: '11111111100111111011011111111111111111111111111111101111110111111111011010111111111111110111111111111111',
  counters: {},
  moves: 98,
  timeMs: 0,
  started: true,
  won: false,
};

/**
 * Feinschliff item 2: 4 suits, deal 8, following the hints of the build before the "tidy" change
 * (move 85, empty stock). Looks dead, but is not: the breadth-first lookahead needs ≈ 400 000 states
 * for a plan to a reveal; the planning hint (§21) finds a way on.
 */
export const DEAL8_4SUITS: SerializedState = {
  piles: {
    stock: [],
    f0: [],
    f1: [],
    f2: [],
    f3: [],
    f4: [],
    f5: [],
    f6: [],
    f7: [],
    t0: [40, 100, 68, 32, 39, 77, 89, 23, 22, 73, 95, 94, 93, 14, 13, 46, 9, 17],
    t1: [47, 63, 69, 41, 0, 79, 65, 64, 6, 57, 4, 55, 28, 1, 52, 36, 87, 97, 96, 92],
    t2: [103, 37, 10, 61, 8, 59, 58, 70, 82, 3, 19],
    t3: [5, 56, 29, 80, 27, 91, 60],
    t4: [86, 33, 45, 44, 43, 16, 15, 66, 26, 88, 35, 72, 34],
    t5: [51, 102, 101, 78, 71],
    t6: [12, 11, 62, 83, 2],
    t7: [49, 48, 99, 7, 84, 31, 30, 81, 67, 53, 38, 76, 75, 74, 21, 20, 50, 25],
    t8: [85, 24, 42, 98],
    t9: [18, 90, 54],
  },
  faceUp: '01111111111111111111111111111111011111100011111011111111111111101111001111111111111111111111111111110111',
  counters: {},
  moves: 85,
  timeMs: 0,
  started: true,
  won: false,
};

/**
 * §21: 4 suits, deal 66, following the planning hints (move 94, empty stock): no hint, and the
 * thorough check runs out of budget. Nothing is proved, so the honest answer is the "no way forward"
 * toast with "Zug zurücknehmen", never "Kein Tipp gefunden" and never the stuck sheet. The same
 * after ♠9 (card 60, t1) moves onto t2.
 */
export const DEAL66_4SUITS: SerializedState = {
  piles: {
    stock: [],
    f0: [],
    f1: [],
    f2: [],
    f3: [],
    f4: [],
    f5: [],
    f6: [],
    f7: [],
    t0: [61, 24, 82, 93, 94, 15, 40, 44, 48],
    t1: [97, 96, 43, 42, 41, 92, 91, 12, 63, 62, 9, 60],
    t2: [38, 37, 10, 100],
    t3: [23, 77, 103, 102, 65],
    t4: [47],
    t5: [98, 30, 81, 80, 27, 85, 76, 88, 22, 86, 79, 78, 75, 35],
    t6: [8, 59, 6, 5, 4, 55, 54, 1, 52, 3, 2, 53, 0, 39, 29],
    t7: [64, 32, 31, 17, 36, 87, 34, 72, 71, 70, 69, 16, 67, 14, 66, 13, 46, 19, 18],
    t8: [56, 89, 49, 45, 51, 50, 101, 74, 99, 20, 84, 83, 73, 7, 58, 26],
    t9: [57, 11, 90, 95, 68, 28, 25, 21, 33],
  },
  faceUp: '11111111111011111111111001111111111111111111101110111111001110111111111111111111110111111001101111011111',
  counters: {},
  moves: 94,
  timeMs: 0,
  started: true,
  won: false,
};
