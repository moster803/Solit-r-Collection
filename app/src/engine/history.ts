/**
 * Undo/redo stacks of effect lists.
 *
 * One `HistoryEntry` is one undo step. It may contain several moves (`steps`): a player
 * move plus the automatic foundation moves and forced follow-ups (`Step.follow`) it
 * triggered, or a whole auto-complete run.
 * Each step keeps its own effects so the renderer can animate them in sequence.
 *
 * Entries migrated from the legacy app hold a single 'restore' effect (kind 'legacy');
 * they always sit at the bottom of the undo stack.
 */

import { applyEffects, revertEffects, type Effect, type Move } from './moves';
import type { GameState } from './state';

export interface Step {
  move: Move;
  effects: Effect[];
  /**
   * Forced follow-up (`GameModule.followUp`, e.g. a finished Spider run leaving the board).
   * Not counted as a move, never stored in saves (replay re-derives it), undone together with
   * the move that caused it.
   */
  follow?: true;
}

/** 'player' = a move (+ triggered autoplay), 'auto' = auto-complete run, 'legacy' = migrated snapshot. */
export type EntryKind = 'player' | 'auto' | 'legacy';

export interface HistoryEntry {
  kind: EntryKind;
  steps: Step[];
}

export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  constructor(undo: HistoryEntry[] = [], redo: HistoryEntry[] = []) {
    this.undoStack = undo.slice();
    // `redo` is given next-to-redo first; internally the next one is at the end.
    this.redoStack = redo.slice().reverse();
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get undoCount(): number {
    return this.undoStack.length;
  }
  get redoCount(): number {
    return this.redoStack.length;
  }

  /** Records a new entry and drops the redo stack. */
  push(entry: HistoryEntry): void {
    this.undoStack.push(entry);
    this.redoStack.length = 0;
  }

  /** Reverts the newest entry on `s` and moves it to the redo stack. */
  undo(s: GameState): HistoryEntry | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    undoEntry(s, e);
    this.redoStack.push(e);
    return e;
  }

  /** Re-applies the next redo entry on `s` and moves it back to the undo stack. */
  redo(s: GameState): HistoryEntry | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    redoEntry(s, e);
    this.undoStack.push(e);
    return e;
  }

  /** Undo entries, oldest first. */
  undoEntries(): readonly HistoryEntry[] {
    return this.undoStack;
  }
  /** Redo entries, next-to-redo first. */
  redoEntries(): HistoryEntry[] {
    return this.redoStack.slice().reverse();
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

export function undoEntry(s: GameState, e: HistoryEntry): void {
  for (let i = e.steps.length - 1; i >= 0; i--) revertEffects(s, (e.steps[i] as Step).effects);
}

export function redoEntry(s: GameState, e: HistoryEntry): void {
  for (const step of e.steps) applyEffects(s, step.effects);
}

/** All effects of an entry in forward order. */
export function entryEffects(e: HistoryEntry): Effect[] {
  return e.steps.flatMap((st) => st.effects);
}
