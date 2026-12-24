/**
 * Saved games: one slot per game under 'game/<id>'; the "Tagesaufgabe" has its own (src/daily/store.ts).
 *
 * Format (v1), kept small (a few KB) because it is written after every move:
 *
 *   { v:1, game, rulesVersion, dealVersion, seed, opts,
 *     base?,     // state the move log starts from; absent = deal(seed, opts)
 *     legacy?,   // migrated legacy undo snapshots (oldest first) leading up to `base`
 *     log,       // undo entries above base, oldest first: { m: Move[], k?: 'auto' }
 *                // (forced follow-up steps are left out; replay re-derives them)
 *     redo,      // redo entries, next-to-redo first; a migrated legacy undo step that
 *                // was undone is { m: [custom 'legacy-undo'], k: 'legacy', a: state after }
 *     snapshot,  // the current state (authoritative fallback)
 *     deadEnds?, // "Zurück, bis es weitergeht": the dead ends so far (event keys); absent = none
 *     goal?,     // … and the way back just taken: { at: undo entries, tried: event keys, plan?: its moves from here }
 *     seen?,     // … and the cards seen on moves taken back since (ids)
 *     flags, savedAt }
 *
 * Loading replays `log` (and `redo`) from `base` to rebuild the full undo/redo history
 * and checks the result against `snapshot`. If replay is impossible (rules changed, bad
 * data) the snapshot is used without history. If the snapshot is broken too, the replay
 * result is used. If both fail, the slot is treated as empty — the app never crashes on
 * a bad save.
 */

import { drainFollowUps } from '../engine/autoplay';
import { History, type EntryKind, type HistoryEntry, type Step } from '../engine/history';
import { applyMove, isMove, restoreEffect, type Move } from '../engine/moves';
import { isValidSeed } from '../engine/rng';
import { GameSession, type SessionFlags } from '../engine/session';
import { cloneState, deserializeState, serializeState, statesEqual, type GameState, type SerializedState } from '../engine/state';
import { undoEntry } from '../engine/history';
import { MAX_DEAD_ENDS } from '../engine/way-back';
import type { GameModule } from '../games/types';
import type { Kv } from './kv';

export const SAVE_VERSION = 1;

export interface SavedEntry {
  m: Move[];
  k?: 'auto' | 'legacy';
  /** Only for k 'legacy' (redo stack): the board this legacy step restores. */
  a?: SerializedState;
}

const LEGACY_MOVE: Move = { t: 'custom', name: 'legacy-undo' };

export interface SavedGame {
  v: 1;
  game: string;
  rulesVersion: number;
  dealVersion: number;
  seed: number;
  opts: unknown;
  base?: SerializedState;
  legacy?: SerializedState[];
  log: SavedEntry[];
  redo: SavedEntry[];
  snapshot: SerializedState;
  /** `assisted` is absent in saves of older builds (and the legacy migration): see decodeSession. */
  flags: Omit<SessionFlags, 'assisted'> & { assisted?: boolean };
  /** Additive (older builds ignore them, a damaged value reads as none). */
  deadEnds?: string[][];
  goal?: { at: number; tried: string[]; plan?: Move[] };
  seen?: number[];
  /** "Tagesaufgabe" only (its own key, src/daily/store.ts): the calendar day this game belongs to. */
  day?: string;
  savedAt: number;
}

export const gameKey = (gameId: string): string => `game/${gameId}`;

/* ------------------------------------------------------------------ encode */

function toSaved(e: HistoryEntry): SavedEntry {
  if (e.kind === 'legacy') {
    const eff = e.steps[0]?.effects[0];
    if (!eff || eff.t !== 'restore') throw new Error('legacy entry without restore effect');
    return { m: [LEGACY_MOVE], k: 'legacy', a: serializeState(eff.after) };
  }
  // Forced follow-ups are not stored: replay re-derives them (format unchanged, v1).
  const out: SavedEntry = { m: e.steps.filter((s) => !s.follow).map((s) => s.move) };
  if (e.kind === 'auto') out.k = 'auto';
  return out;
}

export function encodeSession<O extends object>(session: GameSession<O>, now = Date.now()): SavedGame {
  const { game, state } = session;
  const undo = session.history.undoEntries();
  let nLegacy = 0;
  while (nLegacy < undo.length && (undo[nLegacy] as HistoryEntry).kind === 'legacy') nLegacy++;
  // Base = current state with all non-legacy undo entries reverted.
  const base = cloneState(state);
  for (let i = undo.length - 1; i >= nLegacy; i--) undoEntry(base, undo[i] as HistoryEntry);

  const saved: SavedGame = {
    v: 1,
    game: game.id,
    rulesVersion: game.rulesVersion,
    dealVersion: game.dealVersion,
    seed: session.seed,
    opts: session.opts,
    log: undo.slice(nLegacy).map(toSaved),
    redo: session.history.redoEntries().map(toSaved),
    snapshot: serializeState(state),
    flags: { ...session.flags },
    savedAt: now,
  };
  // all of this only once the game met a dead end: any other game is saved as it always was
  if (session.deadEnds.length) {
    saved.deadEnds = session.deadEnds.map((d) => d.slice());
    if (session.seen.size) saved.seen = [...session.seen];
  }
  if (session.goal) {
    saved.goal = { at: session.goal.at, tried: [...session.goal.tried] };
    // the way itself: a fresh search from this board may be too short to find it again
    const plan = session.planAhead();
    if (plan.length) saved.goal.plan = plan.slice();
  }
  const fresh = game.deal(session.seed, session.opts);
  if (nLegacy > 0 || !statesEqual(base, fresh)) saved.base = serializeState(base);
  if (nLegacy > 0) {
    saved.legacy = undo.slice(0, nLegacy).map((e) => {
      const eff = e.steps[0]?.effects[0];
      if (!eff || eff.t !== 'restore') throw new Error('legacy entry without restore effect');
      return serializeState(eff.before);
    });
  }
  return saved;
}

/* ------------------------------------------------------------------ decode */

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function decodeEntries(x: unknown): SavedEntry[] | null {
  if (!Array.isArray(x)) return null;
  const out: SavedEntry[] = [];
  for (const e of x) {
    if (!isObj(e) || !Array.isArray(e.m) || !e.m.length || !e.m.every(isMove)) return null;
    if (e.k === 'legacy') out.push({ m: e.m as Move[], k: 'legacy', a: e.a as SerializedState });
    else out.push(e.k === 'auto' ? { m: e.m as Move[], k: 'auto' } : { m: e.m as Move[] });
  }
  return out;
}

/** Plays a saved entry; null if any move is illegal (rules changed / corrupt log). */
function replayEntry<O extends object>(game: GameModule<O>, s: GameState, o: O, e: SavedEntry): HistoryEntry | null {
  const steps: Step[] = [];
  try {
    for (const m of e.m) {
      if (!game.isLegal(s, m, o)) return null;
      steps.push(applyMove(game, s, m, o));
      steps.push(...drainFollowUps(game, s, o));
    }
  } catch {
    return null;
  }
  const kind: EntryKind = e.k === 'auto' ? 'auto' : 'player';
  return { kind, steps };
}

const isKeys = (x: unknown): x is string[] => Array.isArray(x) && x.every((e) => typeof e === 'string');

/** Way-back memory of a save; anything unreadable is dropped (it only costs a repeated branch or a hint). */
function decodeWayBack<O extends object>(session: GameSession<O>, raw: Record<string, unknown>): void {
  const { deadEnds, goal, seen } = raw;
  if (Array.isArray(deadEnds)) session.deadEnds = deadEnds.filter(isKeys).slice(-MAX_DEAD_ENDS);
  if (Array.isArray(seen)) session.seen = new Set(seen.filter((c): c is number => Number.isInteger(c) && c >= 0 && c < session.game.nCards));
  if (!isObj(goal) || !Number.isInteger(goal.at) || !isKeys(goal.tried)) return;
  session.goal = { at: goal.at as number, tried: new Set(goal.tried) };
  // illegal moves: no plan (the hint then searches the way again)
  if (Array.isArray(goal.plan) && goal.plan.every(isMove)) session.adoptPlan(goal.plan as Move[]);
}

export type LoadOutcome = 'replayed' | 'snapshot' | 'replay-only';

export interface LoadedGame<O extends object> {
  session: GameSession<O>;
  /** How the game was restored ('snapshot' = undo history was lost). */
  outcome: LoadOutcome;
  /** SavedGame.day ("Tagesaufgabe"). */
  day?: string;
}

/**
 * Restores a session from a stored value. Returns null if the value is unusable for
 * this game module.
 */
export function decodeSession<O extends object>(game: GameModule<O>, raw: unknown): LoadedGame<O> | null {
  if (!isObj(raw) || raw.v !== 1 || raw.game !== game.id || !isValidSeed(raw.seed)) return null;
  const opts = game.normalizeOptions(raw.opts);
  const seed = raw.seed;
  const expect = { nCards: game.nCards, pileIds: game.pileIds(opts) };
  const valid = (x: unknown): GameState | null => {
    const s = deserializeState(x, expect);
    return s && (!game.validateState || game.validateState(s, opts)) ? s : null;
  };
  const flagsRaw = isObj(raw.flags) ? raw.flags : {};
  const flags: Partial<SessionFlags> = { restarted: flagsRaw.restarted === true };
  if (typeof flagsRaw.counted === 'boolean') flags.counted = flagsRaw.counted;
  // `assisted` (undo or a shown hint) is newer than the format: a save without it (or with a damaged
  // value) that had started counts as assisted (an older build may have used undo); see withAssisted.
  const assistedRaw = flagsRaw.assisted;

  const snapshot = valid(raw.snapshot);

  // --- try full replay
  let replayed: { state: GameState; history: History } | null = null;
  const log = decodeEntries(raw.log);
  const redo = decodeEntries(raw.redo ?? []);
  if (raw.rulesVersion === game.rulesVersion && log && redo) {
    let base: GameState | null = null;
    if (raw.base !== undefined) base = valid(raw.base);
    else if (raw.dealVersion === game.dealVersion) base = game.deal(seed, opts);
    if (base) replayed = replay(game, opts, base, log, redo, raw.legacy, valid);
  }

  const meta = (from: GameState | null): Pick<GameState, 'timeMs' | 'started'> => (from ? { timeMs: from.timeMs, started: from.started } : { timeMs: 0, started: true });

  // `won` always follows the board: a stored flag on a board that is not won would freeze it
  // assisted = raw.assisted === true || (raw.assisted !== false && counted): a missing (older build)
  // or damaged value never reads as "no help" for a game that had started
  const withAssisted = (s: GameState): Partial<SessionFlags> => ({
    ...flags,
    assisted: assistedRaw === true || (assistedRaw !== false && (flags.counted ?? s.started)),
  });
  if (replayed && (!snapshot || statesEqual(replayed.state, snapshot))) {
    Object.assign(replayed.state, meta(snapshot));
    replayed.state.won = game.isWon(replayed.state);
    const session = new GameSession(game, opts, seed, replayed.state, replayed.history, withAssisted(replayed.state));
    decodeWayBack(session, raw);
    return { session, outcome: snapshot ? 'replayed' : 'replay-only' };
  }
  if (snapshot) {
    snapshot.won = game.isWon(snapshot);
    return { session: new GameSession(game, opts, seed, snapshot, new History(), withAssisted(snapshot)), outcome: 'snapshot' };
  }
  return null;
}

function replay<O extends object>(
  game: GameModule<O>,
  opts: O,
  base: GameState,
  log: SavedEntry[],
  redo: SavedEntry[],
  legacyRaw: unknown,
  valid: (x: unknown) => GameState | null,
): { state: GameState; history: History } | null {
  const undo: HistoryEntry[] = [];
  // Legacy restore entries: before_i = legacy[i], after_i = legacy[i+1] ?? base. A broken
  // snapshot cuts the chain: only the newest contiguous valid part is kept.
  if (Array.isArray(legacyRaw)) {
    const states = legacyRaw.map(valid);
    let start = states.length;
    while (start > 0 && states[start - 1]) start--;
    for (let i = start; i < states.length; i++) {
      const before = states[i] as GameState;
      const after = (states[i + 1] as GameState | undefined) ?? base;
      undo.push({ kind: 'legacy', steps: [{ move: { t: 'custom', name: 'legacy-undo' }, effects: [restoreEffect(before, after)] }] });
    }
  }
  const s = cloneState(base);
  for (const e of log) {
    const h = replayEntry(game, s, opts, e);
    if (!h) return null;
    undo.push(h);
  }
  const redone: HistoryEntry[] = [];
  const probe = cloneState(s);
  for (const e of redo) {
    let h: HistoryEntry | null;
    if (e.k === 'legacy') {
      // An undone legacy step: redo restores the stored board (only before any normal entry).
      const after = redone.every((x) => x.kind === 'legacy') ? valid(e.a) : null;
      h = after ? { kind: 'legacy', steps: [{ move: LEGACY_MOVE, effects: [restoreEffect(probe, after)] }] } : null;
      if (h && after) {
        const keep = { timeMs: probe.timeMs, started: probe.started, won: probe.won };
        Object.assign(probe, cloneState(after), keep);
      }
    } else h = replayEntry(game, probe, opts, e);
    if (!h) break; // keep what is valid; redo is a convenience
    redone.push(h);
  }
  return { state: s, history: new History(undo, redone) };
}

/* ------------------------------------------------------------------ slot API */

/** `daily`: the slot of the "Tagesaufgabe" instead of the game's own, with the day the game belongs to. */
export function saveGame<O extends object>(kv: Kv, session: GameSession<O>, now = Date.now(), daily?: { key: string; day: string }): boolean {
  const save = encodeSession(session, now);
  return daily ? kv.set(daily.key, { ...save, day: daily.day }) : kv.set(gameKey(session.game.id), save);
}

export function loadSavedGame<O extends object>(kv: Kv, game: GameModule<O>, key = gameKey(game.id)): LoadedGame<O> | null {
  let loaded: LoadedGame<O> | null = null;
  kv.get(
    key,
    (raw) => {
      loaded = decodeSession(game, raw);
      const day = (raw as Partial<SavedGame> | null)?.day;
      if (loaded && typeof day === 'string') loaded.day = day;
      return loaded ? true : null; // null → Kv quarantines the unusable value
    },
    { version: SAVE_VERSION }, // a save from a newer app version is left untouched
  );
  return loaded;
}

export function clearSavedGame(kv: Kv, gameId: string, key = gameKey(gameId)): void {
  kv.remove(key);
}

export interface SaveSummary {
  game: string;
  seed: number;
  moves: number;
  timeMs: number;
  started: boolean;
  won: boolean;
  savedAt: number;
  opts: unknown;
  /**
   * The saved board (piles + faceUp of the snapshot) for the launcher preview; null unless it is
   * well-formed: pile arrays of card ids, a '0'/'1' faceUp string. Not checked against the rules.
   */
  board: { piles: Record<string, number[]>; faceUp: string } | null;
  /** SavedGame.day ("Tagesaufgabe"). */
  day?: string;
}

function peekBoard(snap: Partial<SerializedState>): SaveSummary['board'] {
  const { piles, faceUp } = snap;
  if (!isObj(piles) || typeof faceUp !== 'string' || !/^[01]*$/.test(faceUp)) return null;
  const n = faceUp.length;
  const out: Record<string, number[]> = {};
  for (const [id, p] of Object.entries(piles)) {
    if (!Array.isArray(p) || !p.every((c) => Number.isInteger(c) && c >= 0 && c < n)) return null;
    out[id] = p as number[];
  }
  return { piles: out, faceUp };
}

/** Cheap look at a slot for the launcher ("Weiterspielen") without loading the game module. */
export function peekSavedGame(kv: Kv, gameId: string, key = gameKey(gameId)): SaveSummary | null {
  const raw = kv.getRaw(key);
  if (!raw) return null;
  try {
    const x = JSON.parse(raw) as Partial<SavedGame>;
    const snap = x.snapshot;
    if (x.v !== 1 || x.game !== gameId || !snap || typeof snap.moves !== 'number') return null;
    // never show absurd numbers from a damaged save ("-1:-1:-1")
    const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
    return {
      game: gameId,
      seed: x.seed ?? 0,
      moves: count(snap.moves),
      timeMs: count(snap.timeMs),
      started: snap.started === true,
      won: snap.won === true,
      savedAt: typeof x.savedAt === 'number' ? x.savedAt : 0,
      opts: x.opts,
      board: peekBoard(snap),
      ...(typeof x.day === 'string' ? { day: x.day } : {}),
    };
  } catch {
    return null;
  }
}
