/**
 * The contract every game implements (see docs/analyse/architektur.md §3).
 *
 * Rules for implementers:
 * - Everything is pure and DOM-free (runs in node, workers and tests).
 * - `apply` mutates the state ONLY through the effect helpers in engine/moves.ts and
 *   returns the effects; undo/redo are generic. Never touch `moves`, `timeMs`,
 *   `started` or `won` in `apply` — the engine does that.
 * - `deal` must be deterministic for (seed, options). Bump `dealVersion` if it changes.
 * - Bump `rulesVersion` when the meaning of a stored Move changes; saved games then
 *   fall back to their snapshot instead of replaying the move log.
 *
 * Differences to the architecture draft (deliberate): `canPickUp`/`canDrop` also get the
 * options, `isLegal`, `pileIds`, `nCards`, `normalizeOptions`, `validateState`,
 * `autoMove(mode)` and `autoCompleteStep` were added, and `score` returns the current
 * score instead of a delta (scores live in a counter, so undo restores them).
 */

import type { CardId, Suit } from '../engine/card';
import type { Effect, Move } from '../engine/moves';
import type { LayoutSpec, Orientation } from '../engine/pile';
import type { GameState, PileId } from '../engine/state';

export type { CardId, Suit, Effect, Move, LayoutSpec, Orientation, GameState, PileId };

export type OptionValue = string | number | boolean;

export interface OptionSpec {
  key: string;
  /** German label, e.g. "Vom Stapel ziehen". */
  label: string;
  choices: { value: OptionValue; label: string }[];
  /** Optional German explanation shown under the choices. */
  note?: string;
}

export interface GameMeta {
  /** German display title, e.g. "Klondike". */
  title: string;
  /** One-line German description for the launcher. */
  description: string;
  decks: 1 | 2;
  category: 'build' | 'pair' | 'freecell' | 'spider';
  difficulty: 1 | 2 | 3;
  /** Typical minutes per game. */
  minutes: number;
}

export type AutoMoveMode = 'safe' | 'always';

/** Budget of one `solve()` call. `nodes` = states expanded. */
export interface SolveBudget {
  maxNodes: number;
  /** Wall-clock limit in ms (checked now and then, not after every node). */
  maxMs?: number;
}

/**
 * Result of `solve()`. `solved.moves` replay from the given state to a won state with
 * `applyMove` and autoplay 'off' (automatic foundation moves are listed explicitly).
 * `unsolvable` is a proof (the search space was exhausted); `unknown` = budget ran out.
 */
export type SolveResult =
  | { status: 'solved'; moves: Move[]; nodes: number }
  | { status: 'unsolvable'; nodes: number }
  | { status: 'unknown'; nodes: number };

/** Why a tap or drop was refused, when the reason is worth telling (toast). */
export type MoveRefusal = { code: 'capacity'; max: number; toEmpty: boolean };

/** Range of numbered deals (inclusive), e.g. FreeCell's game numbers 1 … 1 000 000. */
export interface DealRange {
  min: number;
  max: number;
}

export interface GameModule<O extends object = Record<string, OptionValue>> {
  id: string;
  rulesVersion: number;
  dealVersion: number;
  meta: GameMeta;
  options: OptionSpec[];
  defaultOptions: O;
  /** Validates options from storage / UI; unknown or invalid values fall back to defaults. */
  normalizeOptions(raw: unknown): O;
  /** Stats bucket for these options, e.g. 'draw1', 'draw3-p3'. */
  variantKey(o: O): string;
  /** Short German variant label for stats/headers, e.g. "1 Karte" / "3 Karten · 3 Durchgänge". */
  variantLabel(o: O): string;

  /** Total number of cards (52 × decks). */
  nCards: number;
  /** All pile ids of a state for these options (used to validate saved games). */
  pileIds(o: O): PileId[];
  layout(o: O, orientation: Orientation): LayoutSpec;
  deal(seed: number, o: O): GameState;

  /** Can the player grab the card at `index` (and everything above it) in `pile`? */
  canPickUp(s: GameState, pile: PileId, index: number, o: O): boolean;
  /** Can that grabbed run be dropped on pile `to`? Implies canPickUp. */
  canDrop(s: GameState, from: PileId, index: number, to: PileId, o: O): boolean;
  /** Is `m` legal right now (covers draw/recycle etc., not only drags)? */
  isLegal(s: GameState, m: Move, o: O): boolean;
  /** Mutates `s`, returns the effects. Precondition: isLegal(s, m, o). */
  apply(s: GameState, m: Move, o: O): Effect[];
  /** All legal moves, canonical (no duplicate targets that mean the same thing). */
  legalMoves(s: GameState, o: O): Move[];

  /** What a single tap on a card/pile should do (null = nothing sensible, e.g. shake). */
  tapAction?(s: GameState, pile: PileId, index: number, o: O): Move | null;
  /** Next automatic move to a foundation under the given policy, or null. */
  autoMove?(s: GameState, o: O, mode: AutoMoveMode): Move | null;
  /** True when auto-complete would certainly finish the game from here. */
  canAutoComplete?(s: GameState, o: O): boolean;
  /** Next move of the auto-complete runner (null = runner cannot continue). */
  autoCompleteStep?(s: GameState, o: O): Move | null;
  /** Heuristic value of a move for hints; > 0 means "worth suggesting". */
  hintScore?(s: GameState, m: Move, o: O): number;
  /**
   * Multi-move hint for when no single move scores > 0 (e.g. take two cards back from a
   * foundation, then move a run). The session follows the plan step by step, so the
   * player is not sent round in circles. Null = nothing found.
   */
  hintPlan?(s: GameState, o: O): Move[] | null;
  isWon(s: GameState): boolean;
  /**
   * "No productive moves": nothing useful is left without undo. NOT a proof that the
   * game is lost — UI text must say "keine sinnvollen Züge", never "verloren".
   * Runs synchronously after EVERY move: keep it under ~5 ms (bounded search; answer
   * false when the budget runs out).
   */
  isStuck?(s: GameState, o: O): boolean;
  /** Current score (null = scoring off). `timeMs` lets games add a time bonus on win. */
  score?(s: GameState, o: O, timeMs?: number): number | null;
  /** Game-specific invariants for loaded states (face-down only under face-up etc.). */
  validateState?(s: GameState, o: O): boolean;

  /**
   * Numbered deals: seed = game number within this range. Enables the deal number in the
   * HUD tag ("Nr. 11.982"), Menu → "Spiel wählen …" and the range check of `?deal=`.
   */
  dealRange?: DealRange;
  /** Seed for "Neues Spiel" (default: engine `randomSeed()`). Must lie in `dealRange` if set. */
  randomSeed?(o: O, random: () => number): number;
  /**
   * Pure, synchronous solver (DOM-free). Runs in the solver worker (src/solver/), or on the
   * main thread with a small budget when workers are missing. Gives the hints.
   */
  solve?(s: GameState, o: O, budget: SolveBudget): SolveResult;
  /**
   * Deals known to be unsolvable from the start (e.g. FreeCell #11982 with 4 cells). A proof
   * of "unsolvable" later in such a game then says "this deal cannot be won", not "undo".
   */
  knownUnsolvable?(seed: number, o: O): boolean;
  /**
   * Why a tap (`to` = null) or a drop on `to` of the run pile[index…] is refused, if there is
   * a reason worth telling the player (toast). Null = no reason (shake only).
   */
  whyNot?(s: GameState, from: PileId, index: number, to: PileId | null, o: O): MoveRefusal | null;

  /** Solver hooks (Phase 3). */
  solver?: {
    key(s: GameState): string;
    heuristic(s: GameState): number;
    expand?(s: GameState, o: O): Iterable<Move>;
  };
  /** variantKey → precomputed solvable seed list (Phase 3). */
  deals?: Record<string, () => Promise<Uint32Array>>;
}

/** One card of a launcher tile's artwork. Positions in card widths from the art's top-left. */
export interface ShelfCard {
  card: CardId;
  up: boolean;
  x: number;
  y: number;
  /** Degrees. */
  rot?: number;
}

/**
 * What the launcher needs about a game WITHOUT loading its module: small, synchronous and
 * DOM-free (it lives in the main bundle). Must agree with the module (tests/unit/registry.test.ts).
 */
export interface GameShelf {
  /** One-line German description (= meta.description). */
  description: string;
  /** Tile artwork: a few real cards. */
  art: readonly ShelfCard[];
  /** Total number of cards (validates a saved board for the preview). */
  nCards: number;
  /** Board layout for the "Weiterspielen" preview (= module.layout(normalizeOptions(raw), orientation)). */
  layout(rawOpts: unknown, orientation: Orientation): LayoutSpec;
  /** = module.variantLabel(normalizeOptions(raw)). */
  variantLabel(rawOpts: unknown): string;
  /**
   * Optional empty slots drawn in the tile art (positions in card widths, like ShelfCard),
   * e.g. an empty free cell. Drawn below the cards.
   */
  artSlots?: readonly { x: number; y: number; kind: 'cell' | 'foundation'; suit?: Suit }[];
  /**
   * Numbered deals (the module has `dealRange`): the "Weiterspielen" card then names the deal
   * ("Nr. 617") like the HUD, plus the variant only when it is not the default one.
   */
  numbered?: { isDefaultVariant(rawOpts: unknown): boolean };
}

/** Erased form used by registries and generic code. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGameModule = GameModule<any>;
