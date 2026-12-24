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

import type { CardId, FaceTable, Suit } from '../engine/card';
import type { DealPool } from '../engine/deal-list';
import type { Effect, Move } from '../engine/moves';
import type { LayoutSpec, Orientation } from '../engine/pile';
import type { GameState, PileId } from '../engine/state';
import type { DealLevel } from './level';

export type { CardId, FaceTable, Suit, Effect, Move, LayoutSpec, Orientation, GameState, PileId };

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
  category: 'build' | 'pair' | 'freecell' | 'spider' | 'chain';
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
 * `applyMove` and autoplay 'off' (automatic foundation moves are listed explicitly; forced
 * follow-ups (`followUp`) are never listed, the session re-derives them).
 * `unsolvable` is a proof (the search space was exhausted); `unknown` = budget ran out.
 *
 * Games with hidden cards (Spider) cannot solve the whole game from what the player sees: their
 * `solved.moves` may lead only to the next progress point (a revealed card, a finished run),
 * and they never return `unsolvable`.
 */
export type SolveResult =
  | { status: 'solved'; moves: Move[]; nodes: number }
  | { status: 'unsolvable'; nodes: number }
  | { status: 'unknown'; nodes: number };

/**
 * Why a tap or drop was refused, when the reason is worth telling (toast):
 * - `capacity`: the run is longer than free cells/columns allow (FreeCell);
 * - `mixedRun`: only a run of one suit moves as a unit (Spider);
 * - `notRun`: only a descending run in alternating colours moves as a unit (FreeCell, tap or drag);
 * - `dealBlocked`: a row cannot be dealt while a column is empty (Spider, stock tap);
 * - `covered`: the card is still covered by other cards (Pyramide, Golf);
 * - `kingStop`: nothing goes on a King on the waste (classic Golf);
 * - `noPair`: no free card makes 13 with this one (Pyramide);
 * - `stockEmpty`: a stock tap with an empty stock and no recycle (TriPeaks, Golf);
 * - `kingOnly`: only a King (with what lies on it) goes to an empty column (Yukon);
 * - `sameSuit`: the value fits but the suit does not (Yukon "Russisch": build down in suit);
 * - `notFree`: the card is the next one for a foundation, but others lie on it (Yukon).
 */
export type MoveRefusal =
  | { code: 'capacity'; max: number; toEmpty: boolean }
  | { code: 'mixedRun' }
  | { code: 'notRun' }
  | { code: 'dealBlocked' }
  | { code: 'covered' }
  | { code: 'kingStop' }
  | { code: 'noPair' }
  | { code: 'stockEmpty' }
  | { code: 'kingOnly' }
  | { code: 'sameSuit' }
  | { code: 'notFree' };

/**
 * What a tap does (`GameModule.tapAction`): a move, `null` = refuse (shake + `whyNot` toast), or
 * `'select'` = mark this card and wait for a second tap on a pile that `canDrop` accepts (Pyramide
 * with two or more partners).
 */
export type TapResult = Move | null | 'select';

/**
 * What a quick game's score means: 'points' (higher is better; TriPeaks, Pyramide) or 'left'
 * (cards left on the board, lower is better; Golf).
 */
export type ResultKind = 'points' | 'left';

/** A way on: legal moves, the last one brings about `event`. */
export interface WayOn {
  moves: Move[];
  event: string;
}

/**
 * "Zurück, bis es weitergeht" (engine/way-back.ts): how a game describes its progress, so that a
 * dead end leads back to an earlier board with another way on. Both functions are pure.
 */
export interface WayBackRules<O extends object> {
  /**
   * The walk is so short that the "stuck" sheet can wait for it (GameScreen.backLookMs): it only
   * offers the way back when there is one. Without it the player finds out by asking.
   */
  quick?: true;
  /**
   * What happened between two boards as event keys, e.g. a face-down card turned over (named by its
   * place, not by the card) or a stock card played. Never undone by a later move.
   */
  events(before: GameState, after: GameState): string[];
  /**
   * A search for one walk back. The returned function gets the earlier boards one after another,
   * each with a `tried` that contains the one before, and gives the shortest way from that board to
   * an event outside `tried` (its last move), or null when there is none or the search gave up. It
   * must not depend on hidden cards: face-down column cards are opaque, a stock card may be used
   * only if it is in `seen`. The moves must be legal one after another (`applyMove`).
   */
  search(o: O, seen: ReadonlySet<CardId>): (s: GameState, tried: ReadonlySet<string>) => WayOn | null;
}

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
  /**
   * Displayed face per card id for these options (1- and 2-suit Spider). Absent = the ids are
   * the faces. Must return the same instance for equal options. Rules, rendering, the mini-board
   * and ARIA names use `faceOf(faces, id)`; state, saves and animation keep the ids.
   */
  faces?(o: O): FaceTable;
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

  /**
   * A forced move the game makes by itself after every applied move (Spider: a finished K→A run
   * goes to a foundation). Not a player choice and independent of the autoplay setting. The
   * engine applies it with `applyMove(…, { count: false })` as its own Step (`follow: true`) and
   * repeats until null (at most MAX_FOLLOW_UPS). Never part of saves, plans or solver output:
   * they are re-derived.
   */
  followUp?(s: GameState, o: O): Move | null;

  /**
   * What a single tap on a card/pile should do: a move, null = refuse (shake + `whyNot` toast),
   * 'select' = mark this card and wait for a second tap on a `canDrop` target (Pyramide).
   */
  tapAction?(s: GameState, pile: PileId, index: number, o: O): TapResult;
  /**
   * The game's `tapAction` decides in both "Antippen" settings (quick games: one tap plays a
   * card; the select-then-target mode does not apply).
   */
  ownTap?: true;
  /**
   * Quick games: what the score means ('points' higher is better, 'left' = cards left, lower is
   * better). Finished games (won or over) record it as a result in the stats.
   */
  result?: ResultKind;
  /**
   * Exact end test: not won and no move can ever be made again. Runs after every move (keep it
   * cheap). True ends the game: the result is recorded, the save cleared, the sheet "Keine Züge
   * mehr" shows. Games without it keep the heuristic `isStuck` dialog.
   */
  isOver?(s: GameState, o: O): boolean;
  /** Current chain length (0 = none): pitch of the 'chain' sound, the "Kette n" pill. */
  chain?(s: GameState, o: O): number;
  /** Holes of a round for these options (Golf: 9 with "Runde"); 0 or absent = single games. */
  holes?(o: O): number;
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
   * false when the budget runs out). `thorough`: the player asked for a hint and none was
   * found, so a bounded search of a few hundred ms is fine (games may ignore it).
   */
  isStuck?(s: GameState, o: O, thorough?: boolean): boolean;
  /**
   * The stuck sheet's way back ("Zurück, bis es weitergeht"). Absent = the sheet takes back one move.
   */
  wayBack?: WayBackRules<O>;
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
   * The deals that random games come from (instead of `randomSeed`), each proved solvable for exactly
   * this variant: those of the chosen level (`o.level`, games/level.ts), else with "Nur lösbare Spiele"
   * (Klondike) the solvable ones. Null = any deal: nothing of that is chosen, or there is no list for
   * these rules.
   */
  dealPool?(o: O): DealPool | null;
  /**
   * Which level this deal is listed under for the rules `o` (whatever level `o` asks for), or null:
   * most deals are in no list. For the HUD tag of a number the player typed.
   */
  dealLevel?(seed: number, o: O): DealLevel | null;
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
}

/** One card of a launcher tile's artwork. Positions in card widths from the art's top-left. */
export interface ShelfCard {
  card: CardId;
  up: boolean;
  x: number;
  y: number;
  /** Degrees. */
  rot?: number;
  /** Never shows its centre art (covered in the art): the tile drops its `.ctr` group. */
  bare?: true;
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
  /** Faces for the preview (= module.faces?.(normalizeOptions(raw))); absent = ids are faces. */
  faces?(rawOpts: unknown): FaceTable;
  /**
   * What the "Weiterspielen" card counts: cards on the foundations (default, "26 von 52 Karten
   * abgelegt"), finished 13-card runs ('run', "3 von 8 Folgen fertig") or cards cleared from the
   * tableau ('cleared', "12 von 28 Karten abgeräumt", needs `tableauCards`).
   */
  progressUnit?: 'card' | 'run' | 'cleared';
  /** With 'cleared': cards dealt to the tableau (TriPeaks 28, Golf 35, Pyramide 28). */
  tableauCards?: number;
  /** = module.result (tile extras, stats direction). */
  result?: ResultKind;
  /**
   * Cut the "Weiterspielen" picture to the saved board's content (render/mini-board.ts
   * cropMiniBoard), e.g. Spider's long columns that start short. Absent = the full box.
   */
  previewCrop?: boolean;
}

/** Erased form used by registries and generic code. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGameModule = GameModule<any>;
