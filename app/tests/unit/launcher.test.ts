import { describe, expect, it } from 'vitest';
import { RANK_LABELS_DE, RANK_LABELS_INTL } from '../../src/engine/card';
import { GameSession } from '../../src/engine/session';
import { serializeState } from '../../src/engine/state';
import { klondike, type KlondikeOptions } from '../../src/games/klondike';
import { freecell } from '../../src/games/freecell';
import { spider } from '../../src/games/spider';
import { GAMES, findGame, type GameEntry } from '../../src/games/registry';
import { Kv, MemoryStorage } from '../../src/persist/kv';
import { gameKey, peekSavedGame, saveGame, type SaveSummary } from '../../src/persist/savegame';
import { miniBoard, miniBoardSvg } from '../../src/render/mini-board';
import { boardFits, isResumable, pickContinue, tileExtras, tileLead, tileStats, type TileStats } from '../../src/app/shell/launcher-model';
import { LEGACY_VARIANT, emptyStats, recordStarted, recordWin } from '../../src/stats/stats';

const o1: KlondikeOptions = { draw: 1, passes: 'unlimited', scoring: 'none' };
const o3: KlondikeOptions = { draw: 3, passes: 'unlimited', scoring: 'none' };
const entry = GAMES.find((g) => g.id === 'klondike') as GameEntry;

function played(opts: KlondikeOptions, n = 25, seed = 4242): GameSession<KlondikeOptions> {
  const s = GameSession.deal(klondike, seed, opts);
  for (let i = 0; i < n; i++) {
    const m = s.hint() ?? s.legalMoves()[0];
    if (!m) break;
    s.play(m, 'safe');
  }
  s.state.timeMs = 272_000;
  return s;
}

function summary(over: Partial<SaveSummary>): SaveSummary {
  return { game: 'klondike', seed: 1, moves: 5, timeMs: 1000, started: true, won: false, savedAt: 100, opts: o1, board: null, ...over };
}

describe('tile statistics', () => {
  it('no games yet: no rate', () => {
    expect(tileStats(emptyStats(), 'klondike')).toEqual({ played: 0, won: 0, ratePct: null, bestTimeMs: null, streak: 0 });
  });

  it('sums every variant incl. the games taken over from the old app, rounds to whole percent', () => {
    const d = emptyStats();
    for (let i = 0; i < 20; i++) recordStarted(d, 'klondike', 'draw1');
    for (let i = 0; i < 8; i++) recordWin(d, 'klondike', 'draw1', { timeMs: 100_000, moves: 100 });
    for (let i = 0; i < 9; i++) recordStarted(d, 'klondike', 'draw3');
    recordWin(d, 'klondike', 'draw3', { timeMs: 100_000, moves: 100 });
    d.games.klondike![LEGACY_VARIANT] = { ...d.games.klondike!.draw1!, played: 3, won: 1 };
    // 32 played, 10 won → 31.25 %
    expect(tileStats(d, 'klondike')).toMatchObject({ played: 32, won: 10, ratePct: 31, bestTimeMs: 100_000 });
    expect(tileStats(d, 'freecell')).toEqual({ played: 0, won: 0, ratePct: null, bestTimeMs: null, streak: 0 });
  });

  it('rounds half up and reaches 100 %', () => {
    const d = emptyStats();
    recordStarted(d, 'klondike', 'draw1');
    recordStarted(d, 'klondike', 'draw1');
    recordWin(d, 'klondike', 'draw1', { timeMs: 1, moves: 1 });
    expect(tileStats(d, 'klondike').ratePct).toBe(50);
    recordWin(d, 'klondike', 'draw1', { timeMs: 1, moves: 1 });
    expect(tileStats(d, 'klondike').ratePct).toBe(100);
  });

  it('a running game is not a lost one: the first game shows no rate, later ones leave it out', () => {
    const d = emptyStats();
    recordStarted(d, 'klondike', 'draw1'); // the stats count a game from its first move
    expect(tileStats(d, 'klondike', true)).toMatchObject({ played: 0, ratePct: null });
    expect(tileStats(d, 'klondike', false)).toMatchObject({ played: 1, ratePct: 0 });
    recordWin(d, 'klondike', 'draw1', { timeMs: 90_000, moves: 100 });
    recordStarted(d, 'klondike', 'draw1');
    recordWin(d, 'klondike', 'draw1', { timeMs: 80_000, moves: 100 });
    recordStarted(d, 'klondike', 'draw1');
    // 3 counted, 2 won, the third still running: 2 of 2 finished games won
    expect(tileStats(d, 'klondike', true)).toMatchObject({ played: 2, won: 2, ratePct: 100, bestTimeMs: 80_000, streak: 2 });
    // never below zero (stats reset while a game runs)
    expect(tileStats(emptyStats(), 'klondike', true)).toMatchObject({ played: 0, won: 0, ratePct: null });
  });
});

describe('"Weiterspielen" card', () => {
  it('only started, unfinished games can be continued', () => {
    expect(isResumable(null)).toBe(false);
    expect(isResumable(summary({ started: false }))).toBe(false);
    expect(isResumable(summary({ won: true }))).toBe(false);
    expect(isResumable(summary({}))).toBe(true);
  });

  it('picks the most recently saved resumable game; the variant comes from the save', () => {
    const other: GameEntry = { ...entry, id: 'other', title: 'Andere' };
    const saves: Record<string, SaveSummary> = {
      klondike: summary({ savedAt: 200, opts: o3 }),
      other: summary({ game: 'other', savedAt: 100 }),
    };
    const got = pickContinue([other, entry], (id) => saves[id] ?? null);
    expect(got?.entry.id).toBe('klondike');
    expect(got?.variant).toBe('3 Karten');
    saves.klondike = summary({ savedAt: 300, won: true });
    expect(pickContinue([other, entry], (id) => saves[id] ?? null)?.entry.id).toBe('other');
    expect(pickContinue([entry], () => null)).toBeNull();
  });

  it('numbered deals: the card names the deal like the HUD ("Nr. 617", variant only when not the default)', () => {
    const fc = GAMES.find((g) => g.id === 'freecell') as GameEntry;
    const at = (opts: unknown) => pickContinue([fc], () => summary({ game: 'freecell', seed: 11982, opts }))?.variant;
    expect(at({ cells: 4 })).toBe('Nr. 11.982');
    expect(at({ cells: 2 })).toBe('Nr. 11.982 · 2 Zellen');
  });

  it('peekSavedGame returns the saved board (and null for a malformed one)', () => {
    const kv = new Kv(new MemoryStorage(), 'solitaire/');
    const s = played(o1);
    saveGame(kv, s, 1234);
    const p = peekSavedGame(kv, 'klondike');
    const snap = serializeState(s.state);
    expect(p).toMatchObject({ moves: s.state.moves, timeMs: 272_000, started: true, won: false, savedAt: 1234 });
    expect(p?.board).toEqual({ piles: snap.piles, faceUp: snap.faceUp });

    const raw = JSON.parse(kv.getRaw(gameKey('klondike')) as string);
    raw.snapshot.piles.t0 = [1, 2, 99];
    kv.set(gameKey('klondike'), raw);
    expect(peekSavedGame(kv, 'klondike')?.board).toBeNull();
    raw.snapshot.piles.t0 = [1];
    raw.snapshot.faceUp = 'yes';
    kv.set(gameKey('klondike'), raw);
    const q = peekSavedGame(kv, 'klondike');
    expect(q?.board).toBeNull();
    expect(q?.moves).toBe(s.state.moves); // the card still works, only without a picture
  });

  it('peekSavedGame never reports negative or broken numbers', () => {
    const kv = new Kv(new MemoryStorage(), 'solitaire/');
    saveGame(kv, played(o1), 1);
    const raw = JSON.parse(kv.getRaw(gameKey('klondike')) as string);
    raw.snapshot.moves = -5;
    raw.snapshot.timeMs = -61_000;
    kv.set(gameKey('klondike'), raw);
    expect(peekSavedGame(kv, 'klondike')).toMatchObject({ moves: 0, timeMs: 0 });
    raw.snapshot.timeMs = Infinity;
    raw.snapshot.moves = 12.7;
    kv.set(gameKey('klondike'), raw);
    expect(peekSavedGame(kv, 'klondike')).toMatchObject({ moves: 12, timeMs: 0 });
  });

  it('boardFits: the preview only draws a board with every card exactly once', () => {
    const snap = serializeState(played(o1).state);
    const b = { piles: snap.piles, faceUp: snap.faceUp };
    expect(boardFits(b, 52)).toBe(true);
    expect(boardFits(b, 104)).toBe(false); // wrong deck size
    const t0 = b.piles.t0 ?? [];
    expect(boardFits({ ...b, piles: { ...b.piles, t0: [...t0, t0[0] ?? 0] } }, 52)).toBe(false); // a card twice
    expect(boardFits({ ...b, piles: { ...b.piles, t0: t0.slice(1) } }, 52)).toBe(false); // a card missing
    expect(boardFits({ ...b, piles: { ...b.piles, t0: [...t0, ...Array.from({ length: 20_000 }, () => 0)] } }, 52)).toBe(false); // huge pile
    expect(boardFits({ ...b, faceUp: b.faceUp + '1' }, 52)).toBe(false);
  });
});

describe('mini board', () => {
  const W = 320;
  const H = 212;
  const fresh = serializeState(klondike.deal(4242, o1));
  const board = { piles: fresh.piles, faceUp: fresh.faceUp };

  it('lays the deal out like the board: 13 slots, the stock as one card, all 28 tableau cards', () => {
    const m = miniBoard(klondike.layout(o1, 'portrait'), board, W, H);
    expect(m.slots).toHaveLength(13);
    expect(m.totalCards).toBe(52);
    expect(m.foundationCards).toBe(0);
    expect(m.cards).toHaveLength(28 + 1);
    expect(m.cards.filter((c) => c.up)).toHaveLength(7);
    expect(m.cards.filter((c) => c.top)).toHaveLength(8);
    for (const c of m.cards) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + m.cw).toBeLessThanOrEqual(W + 0.01);
      expect(c.y + m.ch).toBeLessThanOrEqual(H + 0.01);
    }
    // stock top-left, as on the board; left-hand mode mirrors it
    const stock = m.slots.find((s) => s.kind === 'stock')!;
    expect(stock.x).toBeLessThan(W / 2);
    const left = miniBoard(klondike.layout(o1, 'portrait'), board, W, H, true);
    expect(left.slots.find((s) => s.kind === 'stock')!.x).toBeGreaterThan(W / 2);
  });

  it('a played game: progress counts foundation cards, long columns stay inside the box', () => {
    const s = played(o3, 60);
    const snap = serializeState(s.state);
    const m = miniBoard(klondike.layout(o3, 'portrait'), { piles: snap.piles, faceUp: snap.faceUp }, W, H);
    const onF = ['f0', 'f1', 'f2', 'f3'].reduce((n, f) => n + (snap.piles[f]?.length ?? 0), 0);
    expect(m.foundationCards).toBe(onF);
    expect(m.cards.every((c) => c.y + m.ch <= H + 0.01)).toBe(true);
    // draw-3 waste: at most three cards spread, the rest hidden under them
    const waste = snap.piles.waste ?? [];
    const shownWaste = m.cards.filter((c) => waste.includes(c.card));
    expect(shownWaste.length).toBe(Math.min(3, waste.length));
  });

  it('one SVG string: a <use> per visible back, one rank per visible face, chosen labels', () => {
    const m = miniBoard(klondike.layout(o1, 'portrait'), board, W, H);
    const svg = miniBoardSvg(m, RANK_LABELS_DE, 'pv');
    expect(svg.startsWith('<svg class="mini" viewBox="0 0 320 212"')).toBe(true);
    expect(svg.match(/<use href="#pv-b"/g)).toHaveLength(m.cards.filter((c) => !c.up).length);
    expect(svg.match(/<text /g)).toHaveLength(m.cards.filter((c) => c.up).length);
    expect(svg).not.toMatch(/NaN|undefined/);
    // a king among the face-up cards shows K in both label sets; a court with B/D only in German
    const all = serializeState(klondike.deal(1, o1));
    const allUp = { piles: { ...all.piles, t6: [...(all.piles.t6 ?? []), ...(all.piles.stock ?? [])], stock: [] }, faceUp: '1'.repeat(52) };
    const big = miniBoard(klondike.layout(o1, 'portrait'), allUp, W, H);
    expect(miniBoardSvg(big, RANK_LABELS_DE)).toMatch(/>D</);
    expect(miniBoardSvg(big, RANK_LABELS_INTL)).toMatch(/>Q</);
    expect(miniBoardSvg(big, RANK_LABELS_INTL)).not.toMatch(/>D</);
  });

  it('a very long column (Yukon): cards that show too little get no index instead of half a number', async () => {
    const spec = findGame('yukon')!.shelf.layout(undefined, 'portrait');
    const col = (n: number) => ({ piles: { t0: Array.from({ length: n }, (_, i) => i), t1: [50, 51] }, faceUp: '1'.repeat(52) });
    const long = miniBoard(spec, col(30), W, H);
    expect(long.cards.filter((c) => c.bare)).toHaveLength(29); // all but the last of the column
    expect(long.cards.every((c) => c.y + long.ch <= H + 0.01)).toBe(true);
    const svg = miniBoardSvg(long, RANK_LABELS_DE);
    expect(svg.match(/<rect class="mc"/g)).toHaveLength(32);
    expect(svg.match(/<text /g)).toHaveLength(3);
    // an ordinary column keeps every index
    expect(miniBoard(spec, col(11), W, H).cards.some((c) => c.bare)).toBe(false);
  });

  it('missing piles in a save are treated as empty', () => {
    const m = miniBoard(klondike.layout(o1, 'portrait'), { piles: { t0: [0] }, faceUp: '1'.repeat(52) }, W, H);
    expect(m.slots).toHaveLength(13);
    expect(m.cards).toHaveLength(1);
    expect(m.totalCards).toBe(1);
  });

  it('empty fixed-suit foundations (FreeCell) show their faint suit symbol, as on the board; other games unchanged', () => {
    const fo = freecell.normalizeOptions(undefined);
    const fc = serializeState(freecell.deal(1234, fo));
    const spec = freecell.layout(fo, 'portrait');
    const m = miniBoard(spec, { piles: fc.piles, faceUp: fc.faceUp }, W, H);
    const ghosts = m.slots.filter((s) => s.suit !== undefined);
    expect(ghosts.map((s) => s.kind)).toEqual(['foundation', 'foundation', 'foundation', 'foundation']);
    // each the suit of its pile spec (♠ ♥ ♣ ♦ fixed places)
    for (const g of ghosts) expect(g.suit).toBe(spec.piles.find((p) => p.id === g.pile)?.suit);
    expect(new Set(ghosts.map((s) => s.suit)).size).toBe(4);
    const svg = miniBoardSvg(m, RANK_LABELS_DE, 'pv');
    const uses = svg.match(/<use class="mg" href="#s[0-3]"[^>]*>/g) ?? [];
    expect(uses).toHaveLength(4);
    // centred in the slot, 46 % of the card width (like .slot svg.suit-ghost)
    const g0 = ghosts[0]!;
    const re = new RegExp(`<use class="mg" href="#s${g0.suit}" x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)"`);
    const [, x, y, w] = re.exec(svg)!.map(Number);
    expect(w).toBeCloseTo(m.cw * 0.46, 0);
    expect(x! + w! / 2).toBeCloseTo(g0.x + m.cw / 2, 0);
    expect(y! + w! / 2).toBeCloseTo(g0.y + m.ch / 2, 0);
    // a foundation with cards: no ghost (the card covers it)
    const f0 = spec.piles.find((p) => p.kind === 'foundation')!.id;
    const ace = (fc.piles[spec.piles.find((p) => p.kind === 'tableau')!.id] ?? []).slice(-1);
    const moved = { ...fc.piles };
    for (const id of Object.keys(moved)) moved[id] = (moved[id] ?? []).filter((c) => !ace.includes(c));
    moved[f0] = ace;
    const m2 = miniBoard(spec, { piles: moved, faceUp: fc.faceUp }, W, H);
    expect(m2.slots.filter((s) => s.suit !== undefined)).toHaveLength(3);
    // Klondike and Spider: no ghosts (their foundations have no fixed suit)
    expect(miniBoardSvg(miniBoard(klondike.layout(o1, 'portrait'), board, W, H), RANK_LABELS_DE)).not.toContain('class="mg"');
    const so = spider.normalizeOptions(undefined);
    const sp = serializeState(spider.deal(4711, so));
    expect(miniBoardSvg(miniBoard(spider.layout(so, 'portrait'), { piles: sp.piles, faceUp: sp.faceUp }, W, H), RANK_LABELS_DE)).not.toContain('class="mg"');
  });
});

describe('quick-game tile: the result leads before the first win', () => {
  const base: TileStats = { played: 4, won: 0, ratePct: 0, bestTimeMs: null, streak: 0, bestResult: 810, bestRound: null };
  it('0 wins and a result: the result leads, as [before, number, after]', () => {
    expect(tileLead(base, 'points')).toEqual(['Rekord ', '810', ' Punkte']);
    expect(tileLead({ ...base, bestResult: 7 }, 'left')).toEqual(['Bestes Ergebnis ', '7', '']);
    expect(tileLead({ ...base, bestResult: -2 }, 'left')).toEqual(['Bestes Ergebnis ', '\u22122', '']);
    expect(tileLead({ ...base, bestResult: null, bestRound: 21 }, 'left')).toEqual(['Beste Runde ', '21', '']);
    // the same text as the one extra of a normal tile
    expect(tileLead(base, 'points')!.join('')).toBe(tileExtras(base, 'points')[0]);
  });
  it('a win, no result, no games or a classic game: the win rate leads (null)', () => {
    expect(tileLead({ ...base, won: 1, ratePct: 25 }, 'points')).toBeNull();
    expect(tileLead({ ...base, bestResult: null }, 'points')).toBeNull();
    expect(tileLead({ ...base, played: 0, ratePct: null }, 'points')).toBeNull();
    expect(tileLead(base)).toBeNull();
  });
});
