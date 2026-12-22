import { createContext, useContext, type MutableRefObject } from 'react';
import type { EditorView } from '@codemirror/view';
import type { ViewMode } from '../types/editor';
import type { ValidationError } from '../types/schema';
import type { OpenDocument, MultiTabEditorState, SchemaSource } from '../types/workspace';

/**
 * Legacy-compatible state interface.
 * Maps to the active document for backwards compatibility.
 */
export interface LegacyEditorState {
  content: string;
  fileName: string | null;
  fileHandle: FileSystemFileHandle | null;
  isDirty: boolean;
  cursorLine: number;
  cursorColumn: number;
  errors: ValidationError[];
  isValidating: boolean;
  viewMode: ViewMode;
  documentVersion: number;
  editorFontSize: number;
  outlineFontSize: number;
}

/** What a save wrote, for `applySaveResult` (v0.6.2). */
export interface SaveResult {
  fileName: string;
  fileHandle: FileSystemFileHandle | null;
  /** New workspace path; `undefined` keeps the current one, null clears it. */
  filePath?: string | null;
  /** The exact text that was written. */
  savedContent: string;
  /** Browser-download fallback: nothing durable was written. */
  downloaded?: boolean;
}

/**
 * "Show this place in this document" (v0.7.1, plan R5 item 3). The editor
 * consumes it once the view for THAT document exists — on slow machines too,
 * never on another tab — then forgets it; a new request (new nonce) for the
 * same place works again. Replaces the blind 50 ms / 400 ms timers.
 */
export interface RevealRequest {
  /** The document; when unknown (file not open yet), its workspace path. */
  docId?: string;
  filePath?: string;
  line: number;
  /** 1-based; the line start when absent. */
  column?: number;
  nonce: number;
  /** Date.now() when requested: a request nobody could serve expires. */
  at: number;
}

export interface EditorContextValue {
  /** Multi-tab state */
  multiTabState: MultiTabEditorState;
  /** Legacy-compatible single-document state (active document) */
  state: LegacyEditorState;
  /** Get active document */
  getActiveDocument: () => OpenDocument | null;
  /** Get document by ID */
  getDocument: (id: string) => OpenDocument | undefined;

  // Tab management
  openTab: (document: OpenDocument) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  /** Open a file in a new tab; returns the new document's id. */
  openFileAsTab: (
    content: string,
    fileName: string,
    fileHandle: FileSystemFileHandle | null,
    filePath?: string | null,
  ) => string;
  /** Create a new empty tab */
  createNewTab: (content?: string, fileName?: string) => void;

  // Active document updates (legacy API)
  setContent: (content: string) => void;
  setFile: (
    fileName: string | null,
    fileHandle: FileSystemFileHandle | null,
    filePath?: string | null,
  ) => void;
  markSaved: () => void;
  setCursor: (line: number, column: number) => void;
  /** 성능 최적화: content와 cursor를 한 번에 업데이트 (dispatch 1회) */
  updateContentAndCursor: (content: string, line: number, column: number) => void;
  setErrors: (errors: ValidationError[]) => void;
  setValidating: (isValidating: boolean) => void;
  setViewMode: (viewMode: ViewMode) => void;

  // Specific tab updates
  updateTabContent: (id: string, content: string) => void;
  markTabSaved: (id: string) => void;
  /**
   * Record a finished save on the document `id` (not the active one): file
   * name/handle/path, the on-disk fingerprint, and clean only if the tab's
   * text still equals what was written.
   */
  applySaveResult: (id: string, result: SaveResult) => void;
  /** Replace a document's text and make it clean, as if just opened (v0.11.0). */
  resetTabContent: (id: string, content: string) => void;
  setTabErrors: (id: string, errors: ValidationError[]) => void;
  setTabCursor: (id: string, line: number, column: number) => void;
  /**
   * Associate a schema id with a specific document (M3 per-doc schema).
   * `source` defaults to 'user': re-detection from the document's xml-model
   * declaration will not override it (v0.6.3).
   */
  setDocumentSchemaId: (id: string, schemaId: string, source?: SchemaSource) => void;

  // Global settings
  setEditorFontSize: (size: number) => void;
  setOutlineFontSize: (size: number) => void;

  // Editor view ref and helpers
  editorViewRef: MutableRefObject<EditorView | null>;
  /** Show a line (and column) of the ACTIVE document (a reveal request). */
  scrollToLine: (line: number, column?: number) => void;
  /** Alias for scrollToLine - used by XPath search */
  goToLine: (line: number, column?: number) => void;
  /** The pending reveal request, for the editor (v0.7.1). */
  revealRequest: RevealRequest | null;
  /** Ask the editor to show a place in a (possibly not yet open) document. */
  requestReveal: (
    target: { docId?: string; filePath?: string | null },
    line: number,
    column?: number,
  ) => void;
  getSelection: () => string;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used within EditorProvider');
  return ctx;
}
