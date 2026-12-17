import { EditorSelection, type EditorState, type StateEffect } from '@codemirror/state';
import { historyField } from '@codemirror/commands';
import { foldState } from '@codemirror/language';

/**
 * Per-document editor state (v0.7.1, plan R5 item 1).
 *
 * The editor remounts CodeMirror when the active tab changes. Without this,
 * every switch rebuilt the view from the text: undo history, selection,
 * folds and scroll position were lost. On leaving a tab its state is
 * serialised (history + folds + selection; the text itself is NOT kept here —
 * the document's own `content` is the single copy) and restored through
 * @uiw/react-codemirror's `initialState` when the tab is shown again.
 *
 * Safety rules:
 * - A cached state is only ever restored onto the SAME text it was captured
 *   from (`content` equality). If the document's text was replaced while the
 *   tab was in the background (recovery, a reload, an external write), the
 *   cache entry is ignored — the history of the old text can never be
 *   applied to new text, and stale text is never resurrected.
 * - The entry is keyed by document id and `documentVersion`: a version bump
 *   (explicit reload) discards it.
 * - Each document's history lives in its own entry, so undo after a round
 *   trip can only undo THAT document's edits.
 * - The entry is dropped when the tab closes (`pruneEditorStateCache`).
 */

/** Fields serialised with the state (passed to toJSON / fromJSON). */
export const PERSISTED_FIELDS = { history: historyField, folds: foldState } as const;

export interface CachedEditorState {
  /** State JSON without `doc` (selection + PERSISTED_FIELDS). */
  json: Record<string, unknown>;
  /** The document text the state belongs to (shared with the document). */
  content: string;
  documentVersion: number;
  /** Scroll position of the view when it was left. */
  scroll: StateEffect<unknown> | null;
}

/**
 * Capture `state` for later restore. Returns null when the state's text is
 * not exactly `content` (then there is nothing safe to restore).
 */
export function captureEditorState(
  state: EditorState,
  content: string,
  documentVersion: number,
  scroll: StateEffect<unknown> | null,
): CachedEditorState | null {
  if (state.doc.length !== content.length) return null;
  const json = state.toJSON(PERSISTED_FIELDS) as Record<string, unknown>;
  if (json.doc !== content) return null;
  delete json.doc;
  return { json, content, documentVersion, scroll };
}

/**
 * The `initialState` for a document's editor, or undefined when the cached
 * entry does not belong to this exact text/version (then the editor starts
 * from the text, with the caret at `cursor`).
 */
export function restorableState(
  cached: CachedEditorState | undefined,
  content: string,
  documentVersion: number,
): { json: Record<string, unknown>; fields: typeof PERSISTED_FIELDS } | undefined {
  if (!cached || cached.documentVersion !== documentVersion || cached.content !== content)
    return undefined;
  return { json: { ...cached.json, doc: content }, fields: PERSISTED_FIELDS };
}

/** Caret at a 1-based line/column, clamped into `content`. */
export function selectionAt(content: string, line: number, column: number): EditorSelection {
  let offset = 0;
  let current = 1;
  while (current < line) {
    const nl = content.indexOf('\n', offset);
    if (nl === -1) break;
    offset = nl + 1;
    current++;
  }
  const lineEnd = content.indexOf('\n', offset);
  const end = lineEnd === -1 ? content.length : lineEnd;
  return EditorSelection.single(Math.min(offset + Math.max(0, column - 1), end));
}

/** The per-document entries of one editor (keyed by document id). */
export class EditorStateCache {
  private readonly entries = new Map<string, CachedEditorState>();

  get(id: string): CachedEditorState | undefined {
    return this.entries.get(id);
  }

  set(id: string, entry: CachedEditorState | null): void {
    if (entry) this.entries.set(id, entry);
    else this.entries.delete(id);
  }

  /** Drop the entries of documents that are no longer open. */
  prune(openIds: Iterable<string>): void {
    const open = new Set(openIds);
    for (const id of [...this.entries.keys()]) if (!open.has(id)) this.entries.delete(id);
  }

  get size(): number {
    return this.entries.size;
  }
}
