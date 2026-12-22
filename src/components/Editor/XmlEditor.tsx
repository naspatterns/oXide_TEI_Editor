import { useCallback, useMemo, useRef, useEffect, useState, useSyncExternalStore } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import type { EditorState, StateEffect } from '@codemirror/state';
import { useEditor } from '../../store/useEditor';
import { useActiveSchema } from '../../hooks/useActiveSchema';
import { useSchema } from '../../store/useSchema';
import { useXPath2Engine } from '../../hooks/useSchematronStatus';
import { useCursor } from '../../store/useCursor';
import { useFileDrop } from '../../hooks/useFileDrop';
import { useWrapSelection } from '../../hooks/useWrapSelection';
import {
  editorKeyOf,
  getEmbedReadOnly,
  notifyLintResult,
  useEmbedEditorExtension,
  useEmbedReadOnly,
} from '../../embed/embedMode';
import { createEditorExtensions, FILE_DROP_EVENT, QUICK_TAG_MENU_EVENT } from './extensions';
import { usePreference } from '../../settings/preferences';
import { validationErrorsCompartment, validationErrorsFacet } from './scrollbarMarkers';
import {
  captureEditorState,
  EditorStateCache,
  restorableState,
  selectionAt,
} from './editorStateCache';
import type { ValidationError } from '../../types/schema';
import { goToLineInView } from '../../utils/goToLineInView';

/** A reveal request nobody could serve within this time is dropped. */
const REVEAL_TTL_MS = 30_000;

// Subscribe to theme changes via MutationObserver
function subscribeToTheme(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  return () => observer.disconnect();
}

function getThemeSnapshot() {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}
import { QuickTagMenu } from './QuickTagMenu';
import { EDITOR_BASIC_SETUP } from './editorSetup';
import { useLocale, useT } from '../../i18n/i18n';
import './XmlEditor.css';

export function XmlEditor() {
  const t = useT();
  const locale = useLocale();
  const {
    multiTabState,
    getActiveDocument,
    setContent,
    setCursor,
    setTabCursor,
    setTabErrors,
    editorViewRef,
    revealRequest,
  } = useEditor();
  const schema = useActiveSchema();
  const { schematron } = useSchema();
  // Reference checks (v0.8.0): a persisted preference; a change re-lints.
  const referenceChecks = usePreference('referenceChecks');
  // The XPath 2.0 engine failed / came back after a retry (v0.7.0): a new
  // linter re-validates with or without it.
  const xpath2Failed = useXPath2Engine().status === 'failed';
  const { setLiveCursor } = useCursor();
  const wrapSelection = useWrapSelection();
  const { isDragOver, resetDragState, dragProps } = useFileDrop();

  // Cursor handling — see C7 in CHANGELOG. CursorContext is updated on every
  // selection change for live display (StatusBar / BreadcrumbBar). The
  // active document's persisted cursor is written on a 500 ms debounce so
  // tab switches restore the cursor without flooding the reducer.
  const lastCursorRef = useRef<{ line: number; column: number }>({ line: 1, column: 1 });
  const cursorPersistTimerRef = useRef<number | null>(null);
  const persistCursorDebounced = useCallback(() => {
    if (cursorPersistTimerRef.current !== null) {
      window.clearTimeout(cursorPersistTimerRef.current);
    }
    cursorPersistTimerRef.current = window.setTimeout(() => {
      cursorPersistTimerRef.current = null;
      setCursor(lastCursorRef.current.line, lastCursorRef.current.column);
    }, 500);
  }, [setCursor]);

  // Subscribe to theme changes to update syntax highlighting
  const isDarkMode = useSyncExternalStore(subscribeToTheme, getThemeSnapshot);

  // Get the active document
  const activeDoc = getActiveDocument();

  // Use a ref to track content without causing re-renders
  const contentRef = useRef(activeDoc?.content ?? '');

  // Local ref for capturing EditorView from CodeMirror
  const localViewRef = useRef<EditorView | null>(null);

  // Per-document editor state (v0.7.1): see editorStateCache.ts.
  const [stateCache] = useState(() => new EditorStateCache());
  // Each live view's latest state and scroll position, by document id
  // (updated on every transaction / scroll — references only, no
  // serialisation). Keyed by id because the next document's view can be
  // created before the previous one's cleanup runs.
  const [liveStates] = useState(
    () => new Map<string, { state: EditorState; scroll: StateEffect<unknown> | null }>(),
  );
  // Which document each view shows: lint results go to THAT document, never
  // to whichever tab happens to be active when an async pass finishes.
  const [viewDocIds] = useState(() => new WeakMap<EditorView, string>());
  // Which document (id + version) the live view shows — a reveal request
  // waits for the view of ITS document (v0.7.1).
  const [shownDocKey, setShownDocKey] = useState<string | null>(null);
  const handledRevealRef = useRef(0);
  // The open documents, for reading the left document's text on a switch.
  const openDocumentsRef = useRef(multiTabState.openDocuments);
  useEffect(() => {
    openDocumentsRef.current = multiTabState.openDocuments;
  });

  // Quick tag menu state
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [selectedText, setSelectedText] = useState('');
  const selectionTimeoutRef = useRef<number | null>(null);
  // Suppress menu after wrap operation (prevents menu from reappearing)
  const suppressMenuUntilRef = useRef<number>(0);

  // Update content ref when active document changes
  useEffect(() => {
    if (activeDoc) {
      contentRef.current = activeDoc.content;
    }
  }, [activeDoc]);

  // On tab switch: push the newly-active doc's saved cursor into
  // CursorContext so StatusBar / BreadcrumbBar reflect it immediately.
  // We intentionally key on doc id only — `cursorLine` / `cursorColumn`
  // updates feed back here and would loop.
  const activeDocId = activeDoc?.id;
  const activeDocVersion = activeDoc?.documentVersion;
  useEffect(() => {
    // The live cursor of the newly shown document is set from its view when
    // that view is created (handleCreateEditor), so Ln/Col always describes
    // the caret actually shown (v0.7.1).
    // On tab switch (or unmount) this cleanup runs BEFORE the effect re-runs
    // for the new doc — while lastCursorRef still holds THIS doc's latest
    // cursor. Flush any pending debounced write to THIS doc by id, then clear
    // the timer. XmlEditor stays mounted across tab switches (only the inner
    // CodeMirror is re-keyed), so without this the pending 500 ms write either
    // never fires or fires against the already-switched active tab — losing
    // the last <500 ms of cursor position for the tab being left (#13).
    return () => {
      if (cursorPersistTimerRef.current !== null) {
        window.clearTimeout(cursorPersistTimerRef.current);
        cursorPersistTimerRef.current = null;
        if (activeDocId) {
          setTabCursor(activeDocId, lastCursorRef.current.line, lastCursorRef.current.column);
        }
      }
      // Keep the left document's editor state (history, selection, folds,
      // scroll) for when its tab is shown again (v0.7.1). Only a state whose
      // text is exactly the document's current text is kept.
      const latest = activeDocId ? liveStates.get(activeDocId) : undefined;
      if (activeDocId && latest) {
        const leaving = openDocumentsRef.current.find((d) => d.id === activeDocId);
        const entry = leaving
          ? captureEditorState(
              latest.state,
              leaving.content,
              leaving.documentVersion,
              latest.scroll,
            )
          : null;
        stateCache.set(activeDocId, entry);
      }
      if (activeDocId) liveStates.delete(activeDocId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per shown document (id + reload version); see "Known intentional disables"
  }, [activeDocId, activeDocVersion]);

  // Drop the cached state of a tab once it is closed.
  const openIdsKey = multiTabState.tabOrder.join('\n');
  useEffect(() => {
    stateCache.prune(openIdsKey ? openIdsKey.split('\n') : []);
  }, [openIdsKey, stateCache]);

  // Remount CodeMirror only on tab switch / doc reload (id or documentVersion
  // change), never on a keystroke.
  const editorKey = activeDoc ? editorKeyOf(activeDoc) : 'editor-empty';
  // The value passed to CodeMirror is the doc content captured at MOUNT (keyed
  // on editorKey), NOT the live content. Feeding live content back made @uiw's
  // value-sync effect run on every keystroke — re-materializing the whole doc
  // via toString() and doing an O(n) string compare. CodeMirror now owns the
  // live text; React state stays current via handleChange's setContent for
  // other consumers. INVARIANT: any external reset of the active doc's content
  // must bump documentVersion (→ new editorKey → remount) to reach the editor.
  //
  // Per-tab state (v0.7.1): when the document's state was kept on leaving
  // and its text is unchanged, the editor starts FROM that state (history,
  // selection, folds); otherwise from the text with the caret at the
  // document's saved cursor position.
  const mount = useMemo(() => {
    const content = activeDoc?.content ?? '';
    if (!activeDoc)
      return { content, initialState: undefined, selection: undefined, cached: undefined };
    const cached = stateCache.get(activeDoc.id);
    const initialState = restorableState(cached, content, activeDoc.documentVersion);
    return {
      content,
      initialState,
      cached: initialState ? cached : undefined,
      selection: initialState
        ? undefined
        : selectionAt(content, activeDoc.cursorLine, activeDoc.cursorColumn),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recapture only when editorKey changes, not on content edits
  }, [editorKey]);

  // Register EditorView with the context when it changes. A new view is
  // created per shown document (id + documentVersion): remember which
  // document it shows (lint results are routed by it), restore the scroll
  // position of a cached state, and put Ln/Col where the caret really is.
  const handleCreateEditor = useCallback(
    (view: EditorView) => {
      localViewRef.current = view;
      editorViewRef.current = view;
      if (!activeDocId) return;
      viewDocIds.set(view, activeDocId);
      setShownDocKey(editorKey);
      const cached = mount.cached;
      const live = { state: view.state, scroll: cached?.scroll ?? null };
      liveStates.set(activeDocId, live);
      if (cached?.scroll) view.dispatch({ effects: cached.scroll });
      const head = view.state.selection.main.head;
      const line = view.state.doc.lineAt(head);
      lastCursorRef.current = { line: line.number, column: head - line.from + 1 };
      setLiveCursor(line.number, head - line.from + 1);
      // Track the scroll position while this view is shown (cheap: one
      // snapshot per animation frame while scrolling).
      let frame = 0;
      view.scrollDOM.addEventListener(
        'scroll',
        () => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            if (liveStates.get(activeDocId) === live) live.scroll = view.scrollSnapshot();
          });
        },
        { passive: true },
      );
    },
    [editorViewRef, activeDocId, setLiveCursor, mount, viewDocIds, liveStates, editorKey],
  );

  // Serve a reveal request (Problems panel, status bar list, Outline, XPath
  // search, breadcrumb…) once the view of its document is shown. Each
  // request is served once; a repeated click is a new request.
  const activeFilePath = activeDoc?.filePath ?? null;
  useEffect(() => {
    const request = revealRequest;
    const view = localViewRef.current;
    if (!request || !view || !activeDocId || shownDocKey !== editorKey) return;
    if (handledRevealRef.current >= request.nonce) return;
    const forThisDoc = request.docId
      ? request.docId === activeDocId
      : !!request.filePath && request.filePath === activeFilePath;
    if (!forThisDoc) return;
    handledRevealRef.current = request.nonce;
    if (Date.now() - request.at > REVEAL_TTL_MS) return;
    goToLineInView(view, request.line, request.column);
  }, [revealRequest, shownDocKey, editorKey, activeDocId, activeFilePath]);

  // Cleanup on unmount: EditorView 참조 + 타임아웃 정리
  useEffect(() => {
    return () => {
      // EditorView 참조 정리
      if (editorViewRef.current === localViewRef.current) {
        editorViewRef.current = null;
      }
      // 대기 중인 선택 타임아웃 정리 (메모리 누수 방지)
      if (selectionTimeoutRef.current) {
        clearTimeout(selectionTimeoutRef.current);
      }
    };
  }, [editorViewRef]);

  // ═══════════════════════════════════════════════════════════════════════════
  // QuickTagMenu event handling (from CodeMirror extension)
  // ═══════════════════════════════════════════════════════════════════════════
  // The mouseup handler is now in CodeMirror extension (createMouseUpExtension)
  // which ensures the menu only appears when mouseup occurs inside the editor.
  // ═══════════════════════════════════════════════════════════════════════════
  useEffect(() => {
    const handleQuickTagMenuEvent = (e: Event) => {
      const customEvent = e as CustomEvent<{
        selection?: string;
        x?: number;
        y?: number;
        cancel?: boolean;
      }>;
      const { selection, x, y, cancel } = customEvent.detail;

      // Handle cancel event (mousedown started)
      if (cancel) {
        if (selectionTimeoutRef.current) {
          clearTimeout(selectionTimeoutRef.current);
          selectionTimeoutRef.current = null;
        }
        return;
      }

      // Nothing to wrap in a read-only editor (embed mode, v0.11.0).
      if (getEmbedReadOnly()) return;

      // Check suppression timeout
      if (Date.now() < suppressMenuUntilRef.current) return;

      // Schedule menu display with delay
      if (selectionTimeoutRef.current) {
        clearTimeout(selectionTimeoutRef.current);
      }

      selectionTimeoutRef.current = window.setTimeout(() => {
        if (Date.now() < suppressMenuUntilRef.current) return;

        if (selection && x !== undefined && y !== undefined) {
          setSelectedText(selection);
          setMenuPosition({ x, y });
        }
      }, 200); // 200ms delay for menu display
    };

    document.addEventListener(QUICK_TAG_MENU_EVENT, handleQuickTagMenuEvent);
    return () => document.removeEventListener(QUICK_TAG_MENU_EVENT, handleQuickTagMenuEvent);
  }, []);

  // CodeMirror stops a drop from bubbling to this component's own drop
  // handler and re-dispatches it as FILE_DROP_EVENT, which the app-level
  // <WindowDropGuard> opens (one drop handler for the whole app, v0.6.2).
  // Here only the drag-over overlay has to be cleared.
  useEffect(() => {
    document.addEventListener(FILE_DROP_EVENT, resetDragState);
    return () => document.removeEventListener(FILE_DROP_EVENT, resetDragState);
  }, [resetDragState]);

  // Extensions는 schema, schematron, isDarkMode 변경 시에만 재생성
  // (reconfigure는 교체 방식 — tests/editorExtensions.test.ts가 고정)
  // 에러 업데이트는 useEffect에서 Compartment.reconfigure()로 처리
  const handleLintResult = useCallback(
    (errors: ValidationError[], view: EditorView) => {
      const docId = viewDocIds.get(view);
      if (docId) {
        setTabErrors(docId, errors);
        // Embed mode reports each pass with the text it checked (v0.10.0).
        notifyLintResult(docId, errors, () => view.state.doc.toString());
      }
    },
    [setTabErrors, viewDocIds],
  );
  // Embed mode: the host can make the editor read-only (v0.10.0).
  const readOnly = useEmbedReadOnly();
  // Highlights and cursor/click events of the embed chunk (v0.11.0).
  const embedExtension = useEmbedEditorExtension();
  const embedded = useMemo(
    () => (embedExtension && activeDocId ? embedExtension(editorKey) : null),
    [embedExtension, activeDocId, editorKey],
  );
  const extensions = useMemo(() => {
    void xpath2Failed;
    const base = createEditorExtensions(
      schema,
      handleLintResult,
      isDarkMode,
      schematron,
      { references: referenceChecks },
      // v0.10.1: CodeMirror's words and the lint tooltips follow the UI language.
      { readOnly, locale },
    );
    return embedded ? [...base, embedded] : base;
  }, [
    schema,
    handleLintResult,
    isDarkMode,
    schematron,
    xpath2Failed,
    referenceChecks,
    readOnly,
    locale,
    embedded,
  ]);

  // ═══════════════════════════════════════════════════════════════════════════
  // Scrollbar 에러 마커 동적 업데이트
  // ═══════════════════════════════════════════════════════════════════════════
  // Compartment.reconfigure()를 사용하여 extensions 배열 재생성 없이
  // 에러 데이터만 업데이트합니다. 이렇게 하면:
  // - CodeMirror 내부 상태(자동완성, 커서 등)가 유지됩니다
  // - 성능이 향상됩니다 (불필요한 extensions 재생성 방지)
  // ═══════════════════════════════════════════════════════════════════════════
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;

    // Schematron checks that could not run are not places in the text (v0.7.0).
    const currentErrors = (activeDoc?.errors ?? []).filter((e) => e.notice !== 'skipped');

    // Compartment를 통해 facet 값만 동적으로 업데이트
    view.dispatch({
      effects: validationErrorsCompartment.reconfigure(validationErrorsFacet.of(currentErrors)),
    });
  }, [activeDoc?.errors, editorViewRef]);

  // ═══════════════════════════════════════════════════════════════════════════
  // 성능 최적화 핵심 로직
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // CodeMirror는 "uncontrolled" 모드로 동작:
  // - controlled mode (value={state.content})를 사용하면 React 재렌더링 시
  //   stale content가 CodeMirror로 전달되어 타이핑한 문자가 삭제되는 버그 발생
  // - 따라서 onChange에서는 contentRef만 업데이트하고, React state는
  //   handleUpdate에서 UPDATE_CONTENT_AND_CURSOR로 한 번에 업데이트
  //
  // 최적화 결과:
  // - dispatch 2회 → 1회로 감소 (content + cursor 통합)
  // - React 재렌더링 1회 감소 → 타이핑 반응성 향상
  // ═══════════════════════════════════════════════════════════════════════════

  // onChange: fires on every real doc change (not @uiw's own value-sync). The
  // `value` string was ALREADY materialized from the doc by @uiw, so reuse it
  // here for both contentRef and the React-state dispatch instead of calling
  // doc.toString() a second time in handleUpdate.
  const handleChange = useCallback(
    (value: string) => {
      contentRef.current = value;
      setContent(value);
    },
    [setContent],
  );

  // handleUpdate: docChanged + selectionSet을 분리 처리.
  // - 커서 변경: CursorContext에 즉시 반영(narrow consumer만 재렌더), reducer
  //   쓰기는 디바운스
  // - 콘텐츠 변경: SET_CONTENT 디스패치 (reducer state는 cursor와 분리)
  const handleUpdate = useCallback(
    (update: ViewUpdate) => {
      const docId = viewDocIds.get(update.view);
      const live = docId ? liveStates.get(docId) : undefined;
      if (live) live.state = update.state;
      if (update.selectionSet || update.docChanged) {
        const pos = update.state.selection.main.head;
        const line = update.state.doc.lineAt(pos);
        const cursorLine = line.number;
        const cursorColumn = pos - line.from + 1;
        // Live update — cheap, only re-renders cursor consumers.
        setLiveCursor(cursorLine, cursorColumn);
        lastCursorRef.current = { line: cursorLine, column: cursorColumn };
        // Persist to active document on a 500 ms debounce for tab-switch
        // restoration.
        persistCursorDebounced();
      }

      // Content is persisted in handleChange (onChange) — no doc.toString()
      // here. handleUpdate only handles cursor + selection UI below.

      // Toggle 'has-selection' class based on selection state.
      // Only update DOM class when selection actually changes (perf).
      const { from, to } = update.state.selection.main;
      const hasSelection = from !== to;
      if (update.selectionSet) {
        update.view.dom.classList.toggle('has-selection', hasSelection);
      }

      // Close quick tag menu when selection is cleared.
      // Menu display is handled by mouseup handler only (not by selectionSet).
      if (update.selectionSet && from === to) {
        setMenuPosition(null);
        setSelectedText('');
      }
    },
    [setLiveCursor, persistCursorDebounced, viewDocIds, liveStates],
  );

  // Handle tag selection from quick menu
  const handleQuickTagSelect = useCallback(
    (tagName: string) => {
      // Suppress menu for 500ms to prevent it from reappearing after wrap
      suppressMenuUntilRef.current = Date.now() + 500;
      wrapSelection(tagName);
      setMenuPosition(null);
      setSelectedText('');
    },
    [wrapSelection],
  );

  // Close quick tag menu
  const handleMenuClose = useCallback(() => {
    setMenuPosition(null);
    setSelectedText('');
  }, []);

  // Handle Escape from quick tag menu — close it but KEEP the editor
  // selection. The user dismissed the menu, not their selection; follow-up
  // actions (replace-typing, copy, the toolbar Wrap button) still need it.
  const handleMenuEscape = useCallback(() => {
    editorViewRef.current?.focus();
    setMenuPosition(null);
    setSelectedText('');
  }, [editorViewRef]);

  // No active document - show empty state
  if (!activeDoc) {
    return (
      <div
        className={`xml-editor xml-editor-empty ${isDragOver ? 'drag-over' : ''}`}
        {...dragProps}
      >
        <div className="empty-state">
          <div className="empty-icon">📄</div>
          <p>{t('panels.editor.empty')}</p>
          <p className="empty-hint">
            {t('panels.editor.hintNew')}
            <br />
            {t('panels.editor.hintOpen')}
            <br />
            {t('panels.editor.hintDrag')}
          </p>
        </div>
        {isDragOver && (
          <div className="drop-overlay">
            <div className="drop-overlay-content">
              <span className="drop-icon">📄</span>
              <span className="drop-text">{t('panels.editor.drop')}</span>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`xml-editor ${isDragOver ? 'drag-over' : ''}`}
      style={{ '--editor-font-size': `${multiTabState.editorFontSize}px` } as React.CSSProperties}
      {...dragProps}
    >
      <CodeMirror
        key={editorKey}
        value={mount.content}
        initialState={mount.initialState}
        selection={mount.selection}
        height="100%"
        extensions={extensions}
        onChange={handleChange}
        onUpdate={handleUpdate}
        onCreateEditor={handleCreateEditor}
        basicSetup={EDITOR_BASIC_SETUP}
      />

      {/* Quick tag menu - appears when text is selected */}
      <QuickTagMenu
        position={menuPosition}
        selectedText={selectedText}
        onSelectTag={handleQuickTagSelect}
        onClose={handleMenuClose}
        onEscape={handleMenuEscape}
      />

      {/* Drop overlay - appears when dragging files over editor */}
      {isDragOver && (
        <div className="drop-overlay">
          <div className="drop-overlay-content">
            <span className="drop-icon">📄</span>
            <span className="drop-text">{t('panels.editor.drop')}</span>
          </div>
        </div>
      )}
    </div>
  );
}
