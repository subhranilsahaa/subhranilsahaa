import type { Project } from './types';

export interface HistoryEntry {
  label: string;
  before: Project;
  after: Project;
  timestamp: number;
  coalesceKey?: string;
}

export class ProjectHistoryStack {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private maxEntries: number;

  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
  }

  push(label: string, before: Project, after: Project, coalesceKey?: string): void {
    const now = Date.now();
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      coalesceKey &&
      top &&
      top.coalesceKey === coalesceKey &&
      now - top.timestamp < 800
    ) {
      top.after = structuredClone(after);
      top.timestamp = now;
      this.redoStack = [];
      return;
    }

    this.undoStack.push({
      label,
      before: structuredClone(before),
      after: structuredClone(after),
      timestamp: now,
      coalesceKey,
    });
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  nextUndoLabel(): string | null {
    const top = this.undoStack[this.undoStack.length - 1];
    return top ? top.label : null;
  }

  nextRedoLabel(): string | null {
    const top = this.redoStack[this.redoStack.length - 1];
    return top ? top.label : null;
  }

  undo(): { project: Project; label: string } | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    return { project: structuredClone(entry.before), label: entry.label };
  }

  redo(): { project: Project; label: string } | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    return { project: structuredClone(entry.after), label: entry.label };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  getCounts(): { undoCount: number; redoCount: number } {
    return {
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
    };
  }
}
