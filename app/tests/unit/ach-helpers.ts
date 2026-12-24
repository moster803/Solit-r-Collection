/** Helpers for the achievements tests: fake stats, events and the registered games. */
import { emptyStats, normalizeVariant, type StatsData, type VariantStats } from '../../src/stats/stats';
import type { GameEndEvent, GameRef } from '../../src/achievements';

/** The six games of the build before Yukon. */
export const SIX: GameRef[] = [
  { id: 'klondike', group: 'classic' },
  { id: 'freecell', group: 'classic' },
  { id: 'spider', group: 'classic' },
  { id: 'tripeaks', group: 'quick' },
  { id: 'golf', group: 'quick' },
  { id: 'pyramid', group: 'quick' },
];
/** The seven registered games (registry order: Yukon is the fourth Klassiker). */
export const SEVEN: GameRef[] = [...SIX.slice(0, 3), { id: 'yukon', group: 'classic' }, ...SIX.slice(3)];
/** Without Pyramide: its defs are hidden (a game that is not registered). */
export const FIVE: GameRef[] = SIX.filter((g) => g.id !== 'pyramid');

/** Stats from { game: { variant: partial bucket } }. */
export function stats(spec: Record<string, Record<string, Partial<VariantStats>>>): StatsData {
  const s = emptyStats();
  for (const [g, vs] of Object.entries(spec)) {
    s.games[g] = {};
    for (const [v, b] of Object.entries(vs)) (s.games[g] as Record<string, VariantStats>)[v] = normalizeVariant({ played: b.won ?? 0, ...b });
  }
  return s;
}

/** A won Klondike game on 2026-12-07 at noon (local), unless overridden. */
export function ev(x: Partial<GameEndEvent> = {}): GameEndEvent {
  return {
    game: 'klondike',
    variant: 'draw1',
    outcome: 'won',
    timeMs: 300_000,
    moves: 120,
    restarted: false,
    assisted: true,
    result: null,
    maxChain: 0,
    counters: {},
    day: '2026-12-07',
    at: new Date(2026, 11, 7, 12).getTime(),
    ...x,
  };
}
