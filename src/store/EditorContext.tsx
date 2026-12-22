import { useReducer, useCallback, useRef, useMemo, useState, type ReactNode } from 'react';
import type { EditorView } from '@codemirror/view';
import type { ViewMode } from '../types/editor';
import type { ValidationError } from '../types/schema';
import type { OpenDocument, MultiTabEditorState, SchemaSource } from '../types/workspace';
import { generateDocumentId, createNewDocument } from '../types/workspace';
// Pure content→schema-id detection (keeps EditorProvider decoupled from
// SchemaContext — the A1 boundary): every open/create path stamps the
// document's schemaId here, and useActiveSchema resolves it later.
import { detectSchemaAssignment } from '../utils/schemaDetector';
import { validationErrorsEqual } from '../utils/validationErrors';
import { contentFingerprint } from '../utils/contentFingerprint';
import {
  EditorContext,
  type LegacyEditorState,
  type RevealRequest,
  type SaveResult,
} from './useEditor';

const DEFAULT_CONTENT = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_lite.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Untitled Document</title>
      </titleStmt>
      <publicationStmt>
        <p>Unpublished</p>
      </publicationStmt>
      <sourceDesc>
        <p>Born digital</p>
      </sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <div>
        <head>Section Title</head>
        <p>Start writing here...</p>
      </div>
    </body>
  </text>
</TEI>`;

// Create initial document
function createInitialDocument(): OpenDocument {
  return {
    id: generateDocumentId(),
    fileName: 'Untitled.xml',
    filePath: null,
    fileHandle: null,
    content: DEFAULT_CONTENT,
    isDirty: false,
    cursorLine: 1,
    cursorColumn: 1,
    errors: [],
    isValidating: true, // until its first lint result (v0.7.1)
    documentVersion: 0,
    schemaId: 'tei_lite', // matches DEFAULT_CONTENT's tei_lite xml-model PI
    schemaSource: 'declared',
  };
}

type Action =
  // Tab management
  | { type: 'OPEN_TAB'; document: OpenDocument }
  | { type: 'CLOSE_TAB'; id: string }
  | { type: 'SET_ACTIVE_TAB'; id: string }
  // Active document updates (route to active tab)
  | { type: 'SET_CONTENT'; content: string }
  | {
      type: 'SET_FILE';
      fileName: string | null;
      fileHandle: FileSystemFileHandle | null;
      filePath?: string | null;
    }
  | { type: 'MARK_SAVED' }
  | { type: 'SET_CURSOR'; line: number; column: number }
  // 성능 최적화: content와 cursor를 한 번에 업데이트 (dispatch 1회로 감소)
  | { type: 'UPDATE_CONTENT_AND_CURSOR'; content: string; line: number; column: number }
  | { type: 'SET_ERRORS'; errors: ValidationError[] }
  | { type: 'SET_VALIDATING'; isValidating: boolean }
  | { type: 'SET_VIEW_MODE'; viewMode: ViewMode }
  // Specific tab updates
  | { type: 'UPDATE_TAB_CONTENT'; id: string; content: string }
  | { type: 'MARK_TAB_SAVED'; id: string }
  | { type: 'RESET_TAB'; id: string; content: string }
  | { type: 'APPLY_SAVE_RESULT'; id: string; result: SaveResult }
  | { type: 'SET_TAB_ERRORS'; id: string; errors: ValidationError[] }
  | { type: 'SET_TAB_CURSOR'; id: string; line: number; column: number }
  | { type: 'SET_TAB_SCHEMA'; id: string; schemaId: string; source: SchemaSource }
  // Global settings
  | { type: 'SET_EDITOR_FONT_SIZE'; size: number }
  | { type: 'SET_OUTLINE_FONT_SIZE'; size: number }
  // Document version (for forcing remount)
  | { type: 'INCREMENT_DOCUMENT_VERSION'; id: string };

/**
 * Helper to update a specific document in the array.
 */
function updateDocument(
  documents: OpenDocument[],
  id: string,
  updates: Partial<OpenDocument>,
): OpenDocument[] {
  return documents.map((doc) => (doc.id === id ? { ...doc, ...updates } : doc));
}

/**
 * New text for a document, with its schema re-detected (v0.6.3): when the
 * xml-model declaration is added, edited or removed, the document follows it.
 * Only the PROLOG is read (detectSchemaDeclarations stops at the root start
 * tag), so this is cheap on every keystroke. A schema the USER chose, or the
 * embedding page supplied ('host', v0.11.0), is never overridden.
 */
function withContent(
  documents: OpenDocument[],
  id: string,
  updates: Partial<OpenDocument> & { content: string },
): OpenDocument[] {
  return documents.map((doc) => {
    if (doc.id !== id) return doc;
    const next = { ...doc, ...updates };
    if (doc.schemaSource === 'user' || doc.schemaSource === 'host') return next;
    const detected = detectSchemaAssignment(updates.content);
    if (
      detected.schemaId !== doc.schemaId ||
      detected.schemaSource !== (doc.schemaSource ?? 'declared')
    ) {
      next.schemaId = detected.schemaId;
      next.schemaSource = detected.schemaSource;
    }
    return next;
  });
}

function reducer(state: MultiTabEditorState, action: Action): MultiTabEditorState {
  switch (action.type) {
    // ─── Tab management ───

    case 'OPEN_TAB': {
      // Check if document with same path is already open
      if (action.document.filePath) {
        const existing = state.openDocuments.find((d) => d.filePath === action.document.filePath);
        if (existing) {
          // Activate existing tab instead
          return { ...state, activeDocumentId: existing.id };
        }
      }
      return {
        ...state,
        openDocuments: [...state.openDocuments, action.document],
        tabOrder: [...state.tabOrder, action.document.id],
        activeDocumentId: action.document.id,
      };
    }

    case 'CLOSE_TAB': {
      const remainingDocs = state.openDocuments.filter((d) => d.id !== action.id);
      const remainingOrder = state.tabOrder.filter((id) => id !== action.id);

      // Determine new active tab
      let newActiveId = state.activeDocumentId;
      if (state.activeDocumentId === action.id) {
        // Find adjacent tab
        const closedIndex = state.tabOrder.indexOf(action.id);
        if (remainingOrder.length > 0) {
          newActiveId = remainingOrder[Math.min(closedIndex, remainingOrder.length - 1)];
        } else {
          newActiveId = null;
        }
      }

      return {
        ...state,
        openDocuments: remainingDocs,
        tabOrder: remainingOrder,
        activeDocumentId: newActiveId,
      };
    }

    case 'SET_ACTIVE_TAB': {
      // 탭 존재 여부 검증 (존재하지 않는 탭 ID면 무시)
      const tabExists = state.openDocuments.some((d) => d.id === action.id);
      if (!tabExists) {
        console.warn(`SET_ACTIVE_TAB: Tab ${action.id} does not exist`);
        return state;
      }
      return { ...state, activeDocumentId: action.id };
    }

    // ─── Active document updates ───

    case 'SET_CONTENT': {
      if (!state.activeDocumentId) return state;
      return {
        ...state,
        openDocuments: withContent(state.openDocuments, state.activeDocumentId, {
          content: action.content,
          isDirty: true,
        }),
      };
    }

    case 'SET_FILE': {
      if (!state.activeDocumentId) return state;
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, state.activeDocumentId, {
          fileName: action.fileName ?? 'Untitled.xml',
          fileHandle: action.fileHandle,
          // `undefined` = keep the path. Saving used to pass no path and
          // so erased it: the explorer / Problems panel then opened a second
          // tab on the same file and relative schema lookup lost its base.
          ...(action.filePath !== undefined ? { filePath: action.filePath } : {}),
        }),
      };
    }

    case 'MARK_SAVED': {
      if (!state.activeDocumentId) return state;
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, state.activeDocumentId, {
          isDirty: false,
        }),
      };
    }

    case 'SET_CURSOR': {
      if (!state.activeDocumentId) return state;
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, state.activeDocumentId, {
          cursorLine: action.line,
          cursorColumn: action.column,
        }),
      };
    }

    // ═══════════════════════════════════════════════════════════════════════
    // UPDATE_CONTENT_AND_CURSOR: 성능 최적화 핵심
    // ═══════════════════════════════════════════════════════════════════════
    // Before: SET_CONTENT + SET_CURSOR → dispatch 2회 → React 재렌더링 2회
    // After:  UPDATE_CONTENT_AND_CURSOR → dispatch 1회 → React 재렌더링 1회
    //
    // 이유: CodeMirror의 onUpdate 콜백에서 content와 cursor를 동시에 알 수 있으므로
    // 별도 dispatch 대신 통합 dispatch로 렌더링 비용 절감
    // ═══════════════════════════════════════════════════════════════════════
    case 'UPDATE_CONTENT_AND_CURSOR': {
      if (!state.activeDocumentId) return state;
      return {
        ...state,
        openDocuments: withContent(state.openDocuments, state.activeDocumentId, {
          content: action.content,
          isDirty: true,
          cursorLine: action.line,
          cursorColumn: action.column,
        }),
      };
    }

    case 'SET_ERRORS': {
      if (!state.activeDocumentId) return state;
      // The linter re-runs on a debounce and rebuilds the array each pass —
      // skip the update (and the whole downstream re-render / Outline reparse)
      // when the diagnostics are unchanged.
      const active = state.openDocuments.find((d) => d.id === state.activeDocumentId);
      if (active && !active.isValidating && validationErrorsEqual(active.errors, action.errors)) {
        return state;
      }
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, state.activeDocumentId, {
          errors: action.errors,
          isValidating: false,
        }),
      };
    }

    case 'SET_VALIDATING': {
      if (!state.activeDocumentId) return state;
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, state.activeDocumentId, {
          isValidating: action.isValidating,
        }),
      };
    }

    case 'SET_VIEW_MODE':
      return { ...state, viewMode: action.viewMode };

    // ─── Specific tab updates ───

    case 'UPDATE_TAB_CONTENT':
      return {
        ...state,
        openDocuments: withContent(state.openDocuments, action.id, {
          content: action.content,
          isDirty: true,
        }),
      };

    // Put a text back as the document's clean state (v0.11.0: the embedding
    // page discards unsaved edits). The new version remounts the editor.
    case 'RESET_TAB': {
      const doc = state.openDocuments.find((d) => d.id === action.id);
      if (!doc) return state;
      return {
        ...state,
        openDocuments: withContent(state.openDocuments, action.id, {
          content: action.content,
          isDirty: false,
          documentVersion: doc.documentVersion + 1,
          isValidating: true,
        }),
      };
    }

    case 'MARK_TAB_SAVED':
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, action.id, {
          isDirty: false,
        }),
      };

    // The outcome of a save, applied to the document that was SAVED — not the
    // active one, which may have changed during the write (v0.6.2). The tab
    // becomes clean only if its text is still exactly what was written.
    case 'APPLY_SAVE_RESULT': {
      const doc = state.openDocuments.find((d) => d.id === action.id);
      if (!doc) return state;
      const { result } = action;
      if (result.downloaded) {
        // Best-effort browser download: nothing durable to point at; the
        // document stays dirty (audit #14).
        return {
          ...state,
          openDocuments: updateDocument(state.openDocuments, action.id, {
            fileName: result.fileName,
          }),
        };
      }
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, action.id, {
          fileName: result.fileName,
          fileHandle: result.fileHandle,
          ...(result.filePath !== undefined ? { filePath: result.filePath } : {}),
          diskFingerprint: result.fileHandle ? contentFingerprint(result.savedContent) : null,
          isDirty: doc.content !== result.savedContent,
        }),
      };
    }

    case 'SET_TAB_ERRORS': {
      const target = state.openDocuments.find((d) => d.id === action.id);
      if (target && !target.isValidating && validationErrorsEqual(target.errors, action.errors)) {
        return state;
      }
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, action.id, {
          errors: action.errors,
          isValidating: false,
        }),
      };
    }

    // Persist a cursor to a SPECIFIC document by id (not the active one).
    // Used to flush the pending debounced cursor of the tab being LEFT — the
    // active tab has already changed by the time the flush runs (#13).
    case 'SET_TAB_CURSOR': {
      const target = state.openDocuments.find((d) => d.id === action.id);
      if (target && target.cursorLine === action.line && target.cursorColumn === action.column) {
        return state;
      }
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, action.id, {
          cursorLine: action.line,
          cursorColumn: action.column,
        }),
      };
    }

    case 'SET_TAB_SCHEMA':
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, action.id, {
          schemaId: action.schemaId,
          schemaSource: action.source,
        }),
      };

    case 'INCREMENT_DOCUMENT_VERSION': {
      const doc = state.openDocuments.find((d) => d.id === action.id);
      if (!doc) return state;
      return {
        ...state,
        openDocuments: updateDocument(state.openDocuments, action.id, {
          documentVersion: doc.documentVersion + 1,
          isValidating: true,
        }),
      };
    }

    // ─── Global settings ───

    case 'SET_EDITOR_FONT_SIZE':
      return { ...state, editorFontSize: action.size };

    case 'SET_OUTLINE_FONT_SIZE':
      return { ...state, outlineFontSize: action.size };

    default:
      return state;
  }
}

// Create initial state with one empty document
const initialDoc = createInitialDocument();
const initialState: MultiTabEditorState = {
  openDocuments: [initialDoc],
  activeDocumentId: initialDoc.id,
  tabOrder: [initialDoc.id],
  editorFontSize: 14,
  outlineFontSize: 12,
  viewMode: 'split',
};

export function EditorProvider({ children }: { children: ReactNode }) {
  const [multiTabState, dispatch] = useReducer(reducer, initialState);

  // Ref to hold the CodeMirror EditorView instance (set by XmlEditor)
  const editorViewRef = useRef<EditorView | null>(null);

  // Get active document
  const getActiveDocument = useCallback(() => {
    if (!multiTabState.activeDocumentId) return null;
    return multiTabState.openDocuments.find((d) => d.id === multiTabState.activeDocumentId) ?? null;
  }, [multiTabState.activeDocumentId, multiTabState.openDocuments]);

  // Get document by ID
  const getDocument = useCallback(
    (id: string) => multiTabState.openDocuments.find((d) => d.id === id),
    [multiTabState.openDocuments],
  );

  // Legacy-compatible state (memoized)
  const state = useMemo<LegacyEditorState>(() => {
    const activeDoc = multiTabState.activeDocumentId
      ? multiTabState.openDocuments.find((d) => d.id === multiTabState.activeDocumentId)
      : null;

    if (!activeDoc) {
      return {
        content: '',
        fileName: null,
        fileHandle: null,
        isDirty: false,
        cursorLine: 1,
        cursorColumn: 1,
        errors: [],
        isValidating: false,
        viewMode: multiTabState.viewMode,
        documentVersion: 0,
        editorFontSize: multiTabState.editorFontSize,
        outlineFontSize: multiTabState.outlineFontSize,
      };
    }

    return {
      content: activeDoc.content,
      fileName: activeDoc.fileName,
      fileHandle: activeDoc.fileHandle,
      isDirty: activeDoc.isDirty,
      cursorLine: activeDoc.cursorLine,
      cursorColumn: activeDoc.cursorColumn,
      errors: activeDoc.errors,
      isValidating: activeDoc.isValidating,
      viewMode: multiTabState.viewMode,
      documentVersion: activeDoc.documentVersion,
      editorFontSize: multiTabState.editorFontSize,
      outlineFontSize: multiTabState.outlineFontSize,
    };
  }, [multiTabState]);

  // ─── Tab management ───

  const openTab = useCallback((document: OpenDocument) => {
    dispatch({ type: 'OPEN_TAB', document });
  }, []);

  const closeTab = useCallback((id: string) => {
    dispatch({ type: 'CLOSE_TAB', id });
  }, []);

  const setActiveTab = useCallback((id: string) => {
    dispatch({ type: 'SET_ACTIVE_TAB', id });
  }, []);

  const openFileAsTab = useCallback(
    (
      content: string,
      fileName: string,
      fileHandle: FileSystemFileHandle | null,
      filePath: string | null = null,
    ) => {
      const { schemaId, schemaSource } = detectSchemaAssignment(content);
      const doc = createNewDocument(fileName, content, schemaId, schemaSource);
      doc.fileHandle = fileHandle;
      doc.filePath = filePath;
      // What this tab believes is on disk (save-conflict check, v0.6.2).
      doc.diskFingerprint = fileHandle ? contentFingerprint(content) : null;
      dispatch({ type: 'OPEN_TAB', document: doc });
      return doc.id;
    },
    [],
  );

  const createNewTab = useCallback(
    (content: string = DEFAULT_CONTENT, fileName: string = 'Untitled.xml') => {
      const { schemaId, schemaSource } = detectSchemaAssignment(content);
      const doc = createNewDocument(fileName, content, schemaId, schemaSource);
      dispatch({ type: 'OPEN_TAB', document: doc });
    },
    [],
  );

  // ─── Active document updates (legacy API) ───

  const setContent = useCallback(
    (content: string) => dispatch({ type: 'SET_CONTENT', content }),
    [],
  );
  const setFile = useCallback(
    (fileName: string | null, fileHandle: FileSystemFileHandle | null, filePath?: string | null) =>
      dispatch({ type: 'SET_FILE', fileName, fileHandle, filePath }),
    [],
  );
  const markSaved = useCallback(() => dispatch({ type: 'MARK_SAVED' }), []);
  const setCursor = useCallback(
    (line: number, column: number) => dispatch({ type: 'SET_CURSOR', line, column }),
    [],
  );
  // 성능 최적화: content와 cursor를 한 번에 업데이트 (React 재렌더링 1회)
  const updateContentAndCursor = useCallback(
    (content: string, line: number, column: number) =>
      dispatch({ type: 'UPDATE_CONTENT_AND_CURSOR', content, line, column }),
    [],
  );
  const setErrors = useCallback(
    (errors: ValidationError[]) => dispatch({ type: 'SET_ERRORS', errors }),
    [],
  );
  const setValidating = useCallback(
    (isValidating: boolean) => dispatch({ type: 'SET_VALIDATING', isValidating }),
    [],
  );
  const setViewMode = useCallback(
    (viewMode: ViewMode) => dispatch({ type: 'SET_VIEW_MODE', viewMode }),
    [],
  );

  // ─── Specific tab updates ───

  const updateTabContent = useCallback(
    (id: string, content: string) => dispatch({ type: 'UPDATE_TAB_CONTENT', id, content }),
    [],
  );
  const markTabSaved = useCallback((id: string) => dispatch({ type: 'MARK_TAB_SAVED', id }), []);
  const resetTabContent = useCallback(
    (id: string, content: string) => dispatch({ type: 'RESET_TAB', id, content }),
    [],
  );
  const applySaveResult = useCallback(
    (id: string, result: SaveResult) => dispatch({ type: 'APPLY_SAVE_RESULT', id, result }),
    [],
  );
  const setTabErrors = useCallback(
    (id: string, errors: ValidationError[]) => dispatch({ type: 'SET_TAB_ERRORS', id, errors }),
    [],
  );
  const setTabCursor = useCallback(
    (id: string, line: number, column: number) =>
      dispatch({ type: 'SET_TAB_CURSOR', id, line, column }),
    [],
  );
  const setDocumentSchemaId = useCallback(
    (id: string, schemaId: string, source: SchemaSource = 'user') =>
      dispatch({ type: 'SET_TAB_SCHEMA', id, schemaId, source }),
    [],
  );

  // ─── Global settings ───

  const setEditorFontSize = useCallback(
    (size: number) => dispatch({ type: 'SET_EDITOR_FONT_SIZE', size }),
    [],
  );
  const setOutlineFontSize = useCallback(
    (size: number) => dispatch({ type: 'SET_OUTLINE_FONT_SIZE', size }),
    [],
  );

  // ─── Editor view helpers ───

  // Reveal requests (v0.7.1): consumed by XmlEditor once the target
  // document's view exists. Kept apart from the reducer state so a request
  // does not re-render every document consumer.
  const [revealRequest, setRevealRequest] = useState<RevealRequest | null>(null);
  const revealNonceRef = useRef(0);
  const requestReveal = useCallback(
    (target: { docId?: string; filePath?: string | null }, line: number, column?: number) => {
      revealNonceRef.current += 1;
      setRevealRequest({
        ...(target.docId ? { docId: target.docId } : {}),
        ...(target.filePath ? { filePath: target.filePath } : {}),
        line,
        ...(column !== undefined ? { column } : {}),
        nonce: revealNonceRef.current,
        at: Date.now(),
      });
    },
    [],
  );

  const activeDocumentId = multiTabState.activeDocumentId;
  const scrollToLine = useCallback(
    (line: number, column?: number) => {
      if (activeDocumentId) requestReveal({ docId: activeDocumentId }, line, column);
    },
    [activeDocumentId, requestReveal],
  );

  const getSelection = useCallback(() => {
    const view = editorViewRef.current;
    if (!view) return '';

    const { from, to } = view.state.selection.main;
    return view.state.doc.sliceString(from, to);
  }, []);

  const value = useMemo(
    () => ({
      multiTabState,
      state,
      getActiveDocument,
      getDocument,
      openTab,
      closeTab,
      setActiveTab,
      openFileAsTab,
      createNewTab,
      setContent,
      setFile,
      markSaved,
      setCursor,
      updateContentAndCursor,
      setErrors,
      setValidating,
      setViewMode,
      updateTabContent,
      markTabSaved,
      applySaveResult,
      resetTabContent,
      setTabErrors,
      setTabCursor,
      setDocumentSchemaId,
      setEditorFontSize,
      setOutlineFontSize,
      editorViewRef,
      scrollToLine,
      goToLine: scrollToLine, // Alias for XPath search
      revealRequest,
      requestReveal,
      getSelection,
    }),
    [
      multiTabState,
      state,
      getActiveDocument,
      getDocument,
      openTab,
      closeTab,
      setActiveTab,
      openFileAsTab,
      createNewTab,
      setContent,
      setFile,
      markSaved,
      setCursor,
      updateContentAndCursor,
      setErrors,
      setValidating,
      setViewMode,
      updateTabContent,
      markTabSaved,
      applySaveResult,
      resetTabContent,
      setTabErrors,
      setTabCursor,
      setDocumentSchemaId,
      setEditorFontSize,
      setOutlineFontSize,
      editorViewRef,
      scrollToLine,
      revealRequest,
      requestReveal,
      getSelection,
    ],
  );

  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}
