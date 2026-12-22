import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from 'react';
import { SchemaProvider } from './store/SchemaContext';
import { EditorProvider } from './store/EditorContext';
import { useEditor } from './store/useEditor';
import { CursorProvider } from './store/CursorContext';
import { WorkspaceProvider } from './store/WorkspaceContext';
import { AIProvider } from './ai/AIContext';
import { ToastProvider } from './components/Toast/Toast';
import { useToast } from './components/Toast/useToast';
import { AppShell } from './components/Layout/AppShell';
import { MainLayout } from './components/Layout/MainLayout';
import { Toolbar } from './components/Toolbar/Toolbar';
import { FileExplorer } from './components/FileExplorer/FileExplorer';
import { EditorTabBar } from './components/Editor/EditorTabBar';
import { BreadcrumbBar } from './components/Editor/BreadcrumbBar';
import { XmlEditor } from './components/Editor/XmlEditor';
import { RightPanel } from './components/Layout/RightPanel';
import { ErrorBoundary } from './components/ErrorBoundary/ErrorBoundary';
import { NewDocumentDialog } from './components/FileDialog/NewDocumentDialog';

// Lazy load PreviewPanel (only shown in preview mode)
const PreviewPanel = lazy(() =>
  import('./components/Preview/PreviewPanel').then((m) => ({ default: m.PreviewPanel })),
);
import { AlertDialog } from './components/FileDialog/AlertDialog';
import { ConfirmDialog } from './components/FileDialog/ConfirmDialog';
import { RecoveryDialog, type RecoverOutcome } from './components/FileDialog/RecoveryDialog';
import { HelpDialog } from './components/Toolbar/HelpDialog';
import { ProblemReportDialog } from './components/ProblemReport/ProblemReportDialog';
import { UpdateNotifier } from './pwa/UpdateNotifier';
import { WindowDropGuard } from './components/DropGuard/WindowDropGuard';
import logoUrl from '../imgs/logo-oxygen-style-transparent.svg';
import type { Command } from './components/CommandPalette/CommandPalette';
import { openFile, isUserCancelledError } from './file/fileSystemAccess';
import { useDocumentSave } from './hooks/useDocumentSave';
import {
  startAutoSave,
  stopAutoSave,
  saveSnapshotToIDB,
  loadRecoverableSnapshots,
  initAutosaveLiveness,
  type RecoverableSnapshot,
  type AutosavedDocument,
} from './file/autoSave';
import { autosavedDocumentOf, recoverDocuments, recoveredDocument } from './file/recovery';
import { useConfirmedTabClose } from './hooks/useConfirmedTabClose';
import { SchemaIntakeProvider } from './components/SchemaIntake/SchemaIntake';
import { useSchemaIntake } from './components/SchemaIntake/useSchemaIntake';
import { undo, redo } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';
import { matchAppShortcut, OPEN_PROBLEMS_EVENT, shortcutLabel } from './utils/appShortcuts';
import { openDialogCount } from './hooks/useDialogFocus';
import { useT } from './i18n/i18n';
import { insertCharacters, insertSnippet } from './utils/insertText';
import {
  getEmbedReadOnly,
  isEmbedMode,
  requestHostSave,
  storageAllowed,
  useEmbedChrome,
} from './embed/embedMode';
import { useLaunchHandling } from './launch/useLaunchHandling';
import { LazyDialog } from './components/LazyDialog/LazyDialog';
import { preloadable } from './components/LazyDialog/preloadable';

// Dialogs whose code is a lazy chunk: the command palette, and (v0.8.0) the
// character palette (its table is a chunk of its own) and the snippets.
// v0.10.1: they open through <LazyDialog> (a placeholder takes the keys
// typed before the chunk arrives) and are preloaded once the app is idle.
const commandPalette = preloadable(async () => {
  const { CommandPalette } = await import('./components/CommandPalette/CommandPalette');
  return { default: CommandPalette };
});
const characterPalette = preloadable(() => import('./components/Insert/CharacterPalette'));
const snippetsDialog = preloadable(() => import('./components/Insert/SnippetsDialog'));
const CommandPalette = commandPalette.Component;
const CharacterPalette = characterPalette.Component;
const SnippetsDialog = snippetsDialog.Component;

/** Fetch the lazy dialogs' code when the browser is idle (no UI change). */
function preloadLazyDialogs(): () => void {
  const run = () => {
    for (const dialog of [commandPalette, characterPalette, snippetsDialog])
      dialog.preload().catch(() => {
        // Offline or blocked: the dialog loads (or reports) when opened.
      });
  };
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 5000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 2000);
  return () => window.clearTimeout(id);
}
// v0.10.0: only `?embed=1` pages load the embedding bridge.
const EmbedController = lazy(() => import('./embed/EmbedController'));

/**
 * Embed mode (v0.10.0): decided once from the URL. The host page supplies the
 * document and receives saves; file pickers, the workspace, new documents,
 * autosave/recovery, the update notice and the leave-page prompt are off.
 */
const EMBED = isEmbedMode();

/** Safely set localStorage item (handles Private Mode) */
function safeSetItem(key: string, value: string): void {
  if (!storageAllowed()) return; // embed mode: nothing is stored (v0.10.0)
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private Mode — theme will reset on reload
  }
}

function EditorLayout() {
  const { state, multiTabState, openTab, createNewTab, setActiveTab, editorViewRef } = useEditor();
  const toast = useToast();
  const t = useT();
  const panelLabel = t('errorBoundary.panel');
  // Parts of the frame an embedding page hides (v0.11.0; else all shown).
  const chrome = useEmbedChrome();
  // v0.10.1: fetch the lazy dialogs' code once the app is idle (embed mode
  // has no Insert dialogs or palette worth the download).
  useEffect(() => (EMBED ? undefined : preloadLazyDialogs()), []);
  const { openDocument, openFileHandle, pickSchemaFile } = useSchemaIntake();
  // URL parameters, a document in the link, files from the OS (v0.10.0).
  const { copyLink: handleCopyLink } = useLaunchHandling();
  const {
    save,
    saveAs,
    conflict: saveConflict,
    overwrite: overwriteOnDisk,
    cancelConflict: cancelSaveConflict,
  } = useDocumentSave();
  // Always the ACTIVE document: menu/toolbar/palette callers may pass an event.
  const handleSave = useCallback(() => {
    // Embed mode: the text goes to the host page, never to a file picker.
    if (EMBED) {
      if (!requestHostSave()) toast.warning(t('embed.noHost'), 5000);
      return;
    }
    void save();
  }, [save, toast, t]);
  const handleSaveAs = useCallback(() => {
    if (EMBED) {
      handleSave();
      return;
    }
    void saveAs();
  }, [saveAs, handleSave]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [showExplorer, setShowExplorer] = useState(!EMBED);
  const [recoveryData, setRecoveryData] = useState<RecoverableSnapshot[]>([]);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  // Dirty-guarded tab closing shared by menu / Ctrl+W / command palette
  const {
    pending: pendingTabClose,
    requestClose,
    confirm: confirmTabClose,
    cancel: cancelTabClose,
  } = useConfirmedTabClose();

  // ═══════════════════════════════════════════════════════════
  // Shared action handlers (used by both menus and keyboard shortcuts)
  // ═══════════════════════════════════════════════════════════

  const handleOpenFile = useCallback(async () => {
    if (EMBED) return;
    try {
      const result = await openFile();
      // openDocument resolves the declared schema and asks before turning a
      // RELAX NG schema file into a document tab. With a real file handle, a
      // file that is already open is switched to instead of opened twice.
      if (result.fileHandle) {
        const outcome = await openFileHandle(result.fileHandle, { content: result.content });
        if (outcome === 'opened') toast.info(t('app.opened', result.fileName));
        else if (outcome === 'activated') toast.info(t('app.alreadyOpen', result.fileName));
      } else if (openDocument(result.content, result.fileName, null, null)) {
        toast.info(t('app.opened', result.fileName));
      }
    } catch (error) {
      if (!isUserCancelledError(error)) {
        toast.error(
          t('app.openFailed', error instanceof Error ? error.message : t('intake.unknownError')),
          8000,
        );
      }
    }
  }, [openDocument, openFileHandle, toast, t]);

  const handleCloseTab = useCallback(() => {
    if (EMBED) return;
    if (multiTabState.activeDocumentId) {
      requestClose(multiTabState.activeDocumentId);
    }
  }, [multiTabState.activeDocumentId, requestClose]);

  const handleToggleExplorer = useCallback(() => {
    if (EMBED) return;
    setShowExplorer((prev) => !prev);
  }, []);

  const handleToggleTheme = useCallback(() => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.documentElement.removeAttribute('data-theme');
      safeSetItem('tei-editor-theme', 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      safeSetItem('tei-editor-theme', 'dark');
    }
  }, []);

  const handleUndo = useCallback(() => {
    const view = editorViewRef.current;
    if (view) {
      undo(view);
      view.focus();
    }
  }, [editorViewRef]);

  const handleRedo = useCallback(() => {
    const view = editorViewRef.current;
    if (view) {
      redo(view);
      view.focus();
    }
  }, [editorViewRef]);

  const handleFind = useCallback(() => {
    const view = editorViewRef.current;
    if (view) {
      openSearchPanel(view);
    }
  }, [editorViewRef]);

  const handleReplace = useCallback(() => {
    const view = editorViewRef.current;
    if (view) {
      // openSearchPanel opens find; Ctrl+H opens replace in CodeMirror's default keybindings
      // We simulate Ctrl+H by dispatching a keydown event
      openSearchPanel(view);
      // After the search panel opens, click the replace toggle if available
      setTimeout(() => {
        const replaceBtn = view.dom
          .closest('.cm-editor')
          ?.querySelector('.cm-search [name=replace]') as HTMLInputElement | null;
        if (replaceBtn) replaceBtn.focus();
      }, 50);
    }
  }, [editorViewRef]);

  const handleCommandPalette = useCallback(() => {
    setCommandPaletteOpen(true);
  }, []);

  const handleKeyboardShortcuts = useCallback(() => {
    setHelpOpen(true);
  }, []);

  const handleReportProblem = useCallback(() => {
    setReportOpen(true);
  }, []);

  const handleAbout = useCallback(() => {
    setAboutOpen(true);
  }, []);

  const handleNewDocument = useCallback(() => {
    if (!EMBED) setDialogOpen(true);
  }, []);
  const handleNewEmptyTab = useCallback(() => {
    if (!EMBED) createNewTab();
  }, [createNewTab]);

  // Special characters and snippets (v0.8.0): inserted at the editor's
  // selection, which the editor keeps while the dialog has focus.
  const [charPaletteOpen, setCharPaletteOpen] = useState(false);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const openInsertDialog = useCallback(
    (which: 'characters' | 'snippets') => {
      if (!editorViewRef.current) {
        toast.info(t('app.insertNeedsEditor'));
        return;
      }
      if (which === 'characters') setCharPaletteOpen(true);
      else setSnippetsOpen(true);
    },
    [editorViewRef, toast, t],
  );
  const handleSpecialCharacters = useCallback(
    () => openInsertDialog('characters'),
    [openInsertDialog],
  );
  const handleSnippets = useCallback(() => openInsertDialog('snippets'), [openInsertDialog]);
  const handleInsertCharacters = useCallback(
    (text: string) => {
      const view = editorViewRef.current;
      setCharPaletteOpen(false);
      if (view) insertCharacters(view, text);
    },
    [editorViewRef],
  );
  const handleInsertSnippet = useCallback(
    (body: string) => {
      const view = editorViewRef.current;
      setSnippetsOpen(false);
      if (view) insertSnippet(view, body);
    },
    [editorViewRef],
  );

  // Keyboard shortcuts — matched against the ONE table Help, the menus and
  // the palette display from (utils/appShortcuts.ts, v0.7.1): platform
  // modifier only, exact modifiers, nothing an editor/dialog/menu already
  // handled (defaultPrevented), nothing during IME composition. While a modal
  // dialog is open it owns the keyboard.
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (openDialogCount() > 0) return;
      const hit = matchAppShortcut(e);
      if (!hit) return;
      e.preventDefault();
      switch (hit.shortcut.command) {
        case 'newDocument':
          handleNewDocument();
          break;
        case 'newEmptyTab':
          handleNewEmptyTab();
          break;
        case 'openFile':
          void handleOpenFile();
          break;
        case 'save':
          handleSave();
          break;
        case 'saveAs':
          handleSaveAs();
          break;
        case 'closeTab':
          handleCloseTab();
          break;
        case 'goToTab': {
          if (EMBED) break;
          const tabIndex = parseInt(hit.key, 10) - 1;
          if (tabIndex < multiTabState.tabOrder.length) {
            setActiveTab(multiTabState.tabOrder[tabIndex]);
          }
          break;
        }
        case 'commandPalette':
          // Part of the menus: gone with them when an embedding page hides them.
          if (chrome.menuBar) setCommandPaletteOpen(true);
          break;
        case 'toggleExplorer':
          handleToggleExplorer();
          break;
        case 'problems':
          window.dispatchEvent(new CustomEvent(OPEN_PROBLEMS_EVENT));
          break;
        case 'specialCharacters':
          if (!getEmbedReadOnly()) handleSpecialCharacters();
          break;
      }
    },
    [
      handleNewDocument,
      handleNewEmptyTab,
      handleOpenFile,
      handleSave,
      handleSaveAs,
      handleToggleExplorer,
      handleCloseTab,
      multiTabState.tabOrder,
      setActiveTab,
      handleSpecialCharacters,
      chrome.menuBar,
    ],
  );

  // Define available commands for Command Palette
  const commands = useMemo<Command[]>(() => {
    // Spread, not filtered: the React compiler's ref check refuses reading
    // the finished list during render.
    return [
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'file:new',
              label: t('app.menu.newDocument'),
              category: 'File',
              shortcut: shortcutLabel('newDocument'),
              icon: '📄',
              action: handleNewDocument,
            },
          ] satisfies Command[])),
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'file:new-empty',
              label: t('app.menu.newEmptyTab'),
              category: 'File',
              shortcut: shortcutLabel('newEmptyTab'),
              icon: '➕',
              action: handleNewEmptyTab,
            },
          ] satisfies Command[])),
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'file:open',
              label: t('app.menu.openFile'),
              category: 'File',
              shortcut: shortcutLabel('openFile'),
              icon: '📂',
              action: handleOpenFile,
            },
          ] satisfies Command[])),
      {
        id: 'file:save',
        label: t('app.menu.save'),
        category: 'File',
        shortcut: shortcutLabel('save'),
        icon: '💾',
        action: handleSave,
      },
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'file:save-as',
              label: t('app.menu.saveAs'),
              category: 'File',
              shortcut: shortcutLabel('saveAs'),
              icon: '💾',
              action: handleSaveAs,
            },
          ] satisfies Command[])),
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'file:copy-link',
              label: t('link.copy'),
              category: 'File',
              icon: '🔗',
              action: handleCopyLink,
            },
          ] satisfies Command[])),
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'schema:load',
              label: t('app.cmd.loadSchema'),
              category: 'Schema',
              icon: '📋',
              action: pickSchemaFile,
            },
          ] satisfies Command[])),
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'edit:close-tab',
              label: t('app.menu.closeTab'),
              category: 'Edit',
              shortcut: shortcutLabel('closeTab'),
              icon: '✕',
              action: handleCloseTab,
            },
          ] satisfies Command[])),
      // Not in embed mode: opens, creates or closes documents or files.
      ...(EMBED
        ? []
        : ([
            {
              id: 'view:toggle-explorer',
              label: t('app.menu.toggleExplorer'),
              category: 'View',
              shortcut: shortcutLabel('toggleExplorer'),
              icon: '📁',
              action: handleToggleExplorer,
            },
          ] satisfies Command[])),
      {
        id: 'view:problems',
        label: t('app.cmd.showProblems'),
        category: 'View',
        shortcut: shortcutLabel('problems'),
        icon: '⚠',
        action: () => window.dispatchEvent(new CustomEvent(OPEN_PROBLEMS_EVENT)),
      },
      {
        id: 'insert:character',
        label: t('app.cmd.insertCharacter'),
        category: 'Insert',
        shortcut: shortcutLabel('specialCharacters'),
        icon: 'Ω',
        action: handleSpecialCharacters,
      },
      {
        id: 'insert:snippet',
        label: t('app.cmd.insertSnippet'),
        category: 'Insert',
        icon: '✂',
        action: handleSnippets,
      },
      {
        id: 'help:shortcuts',
        label: t('app.menu.keyboardShortcuts'),
        category: 'Help',
        icon: '⌨️',
        action: handleKeyboardShortcuts,
      },
      {
        id: 'help:report',
        label: t('app.menu.reportProblem'),
        category: 'Help',
        icon: '🐞',
        action: handleReportProblem,
      },
      {
        id: 'help:about',
        label: t('app.menu.about'),
        category: 'Help',
        icon: 'ℹ️',
        action: handleAbout,
      },
    ];
  }, [
    handleNewEmptyTab,
    handleCopyLink,
    t,
    handleOpenFile,
    handleSave,
    handleSaveAs,
    handleCloseTab,
    handleToggleExplorer,
    handleKeyboardShortcuts,
    handleReportProblem,
    handleAbout,
    handleNewDocument,
    pickSchemaFile,
    handleSpecialCharacters,
    handleSnippets,
  ]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Surface IndexedDB autosave failures (e.g. Private Mode in Firefox/
  // Safari, quota exceeded) to the user — but only once per session, since
  // the same error fires every 30 seconds.
  const autosaveErrorNotified = useRef(false);
  const handleAutosaveError = useCallback(
    (phase: 'save' | 'load') => {
      if (autosaveErrorNotified.current) return;
      autosaveErrorNotified.current = true;
      const message =
        phase === 'save' ? t('app.autosave.saveUnavailable') : t('app.autosave.loadUnavailable');
      toast.warning(message, 8000);
    },
    [toast, t],
  );

  // Autosave — snapshot ALL dirty tabs. The snapshot reader goes through a
  // ref so this effect (and therefore the 30s interval) is created exactly
  // once: depending on document state here would restart the timer on every
  // keystroke and autosave would only ever fire after 30s of inactivity.
  const openDocumentsRef = useRef(multiTabState.openDocuments);
  useEffect(() => {
    openDocumentsRef.current = multiTabState.openDocuments;
  });

  // The snapshot the interval AND the unload flush both write: the dirty docs.
  const collectDirtySnapshot = useCallback(
    (): AutosavedDocument[] =>
      openDocumentsRef.current
        .filter((doc) => doc.isDirty)
        // A schema the user chose survives a crash (v0.6.3).
        .map(autosavedDocumentOf),
    [],
  );

  useEffect(() => {
    startAutoSave(collectDirtySnapshot, handleAutosaveError);
    return stopAutoSave;
  }, [collectDirtySnapshot, handleAutosaveError]);

  // Reconcile the autosave record on the way out. saveSnapshotToIDB deletes the
  // record when nothing is dirty, so this fixes two P4 failures the 30 s timer
  // alone leaves open: (A) save-then-close within 30 s left a stale pre-save
  // snapshot that triggered a phantom recovery prompt on next launch; (B) edits
  // in the final <30 s before close were never captured. visibilitychange→hidden
  // is the last reliably-fired event; pagehide is the close backstop.
  useEffect(() => {
    const flush = () => {
      void saveSnapshotToIDB(collectDirtySnapshot(), handleAutosaveError);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [collectDirtySnapshot, handleAutosaveError]);

  // Ask the browser not to evict our origin's storage under pressure —
  // the autosave in IndexedDB is the only crash-recovery copy.
  useEffect(() => {
    if (!storageAllowed()) return; // embed mode stores nothing
    try {
      void navigator.storage?.persist?.().catch(() => {
        /* denied or unsupported */
      });
    } catch {
      /* older browsers without navigator.storage */
    }
  }, []);

  // Track if recovery was already attempted (prevents double prompt in Strict Mode)
  const recoveryAttempted = useRef(false);

  // Check for a recoverable autosave from a CRASHED/closed instance on mount.
  // Answering liveness pings (initAutosaveLiveness) must be running so that a
  // sibling tab is not mistaken for a dead one.
  useEffect(() => {
    // Prevent double execution in React Strict Mode
    if (recoveryAttempted.current) return;
    recoveryAttempted.current = true;
    // Embed mode: another session's documents are never offered (v0.10.0).
    if (!storageAllowed()) return;

    initAutosaveLiveness();

    (async () => {
      // Every record of a crashed/closed instance, whatever its age (v0.6.2).
      const saved = await loadRecoverableSnapshots(handleAutosaveError);
      if (saved.length > 0) setRecoveryData(saved);
    })();
    // Only run on mount
  }, [handleAutosaveError]);

  const handleRecoverDocuments = useCallback(
    async (documents: AutosavedDocument[]): Promise<RecoverOutcome> => {
      // Recover into NEW tabs (never overwrite whatever is currently active)
      // and keep them dirty — the recovered content exists nowhere on disk.
      // schemaId is re-detected from the content's xml-model PI unless the
      // user had chosen one for the document — that choice is in the snapshot
      // and restored as such (v0.6.3).
      // Each document is guarded so one that can't be processed can't abort
      // recovery of the rest (audit #11). This instance's own snapshot (with
      // the recovered documents) is stored BEFORE RecoveryDialog deletes the
      // crashed instance's record — otherwise a second crash within 30 s would
      // lose them (v0.6.2).
      const { opened, failed, persisted } = await recoverDocuments(documents, {
        open: (saved) => {
          openTab(recoveredDocument(saved));
        },
        dirtySnapshot: collectDirtySnapshot,
        persist: (snapshot) => saveSnapshotToIDB(snapshot, handleAutosaveError),
      });
      if (opened.length > 0) {
        toast.success(t('app.recovery.recovered', opened.length));
      }
      if (failed.length > 0) {
        toast.error(
          t(
            'app.recovery.failed',
            failed.map((d) => d.fileName ?? t('app.recovery.untitled')).join(', '),
          ),
          12000,
        );
      }
      return { failed, persisted };
    },
    [openTab, toast, t, collectDirtySnapshot, handleAutosaveError],
  );

  const closeRecovery = useCallback(() => setRecoveryData([]), []);

  // Warn before closing with unsaved changes. Not in embed mode: the host
  // page knows the dirty state (events) and decides; a prompt raised by an
  // iframe would block the host's own navigation (v0.10.0).
  useEffect(() => {
    if (EMBED) return;
    const handler = (e: BeforeUnloadEvent) => {
      // Check if any document is dirty
      const hasUnsavedChanges = multiTabState.openDocuments.some((doc) => doc.isDirty);
      if (hasUnsavedChanges) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [multiTabState.openDocuments]);

  return (
    <>
      <AppShell
        banner={
          EMBED ? (
            <Suspense fallback={null}>
              <EmbedController />
            </Suspense>
          ) : undefined
        }
        showStatusBar={chrome.statusBar}
        toolbar={
          chrome.toolbar || chrome.menuBar ? (
            <Toolbar
              onNewDocument={handleNewDocument}
              onNewEmptyTab={handleNewEmptyTab}
              onOpenFile={handleOpenFile}
              onSave={handleSave}
              onSaveAs={handleSaveAs}
              onCloseTab={handleCloseTab}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onFind={handleFind}
              onReplace={handleReplace}
              onToggleExplorer={handleToggleExplorer}
              onToggleTheme={handleToggleTheme}
              onCommandPalette={handleCommandPalette}
              onKeyboardShortcuts={handleKeyboardShortcuts}
              onReportProblem={handleReportProblem}
              onAbout={handleAbout}
              onSpecialCharacters={handleSpecialCharacters}
              onSnippets={handleSnippets}
              onCopyLink={handleCopyLink}
            />
          ) : null
        }
      >
        <MainLayout
          left={EMBED ? null : <FileExplorer />}
          center={
            <div className="editor-container">
              {!EMBED && <EditorTabBar />}
              {chrome.breadcrumb && <BreadcrumbBar />}
              <XmlEditor />
            </div>
          }
          right={
            <ErrorBoundary
              label={panelLabel}
              resetKeys={[multiTabState.activeDocumentId, state.viewMode]}
            >
              {state.viewMode === 'preview' ? (
                <Suspense
                  fallback={
                    <div className="panel-loader">
                      <span className="loader-spinner" />
                      <span>{t('app.loading')}</span>
                    </div>
                  }
                >
                  <PreviewPanel />
                </Suspense>
              ) : (
                <RightPanel />
              )}
            </ErrorBoundary>
          }
          showLeft={showExplorer}
          // Code view = editor only (v0.7.1: it used to keep the right panel —
          // and its Outline/Preview work — on screen).
          showRight={state.viewMode !== 'editor' && chrome.rightPanel}
        />
      </AppShell>
      <NewDocumentDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ProblemReportDialog open={reportOpen} onClose={() => setReportOpen(false)} />
      {/* Embed mode: no service worker registration and no update notice —
          the host page owns this frame's lifetime (v0.10.0). */}
      {!EMBED && <UpdateNotifier />}
      <WindowDropGuard openFiles={!EMBED} />
      <AlertDialog
        open={aboutOpen}
        logo={logoUrl}
        message={t('app.about.message', __APP_VERSION__)}
        onClose={() => setAboutOpen(false)}
      />
      <RecoveryDialog
        snapshots={recoveryData}
        onRecover={handleRecoverDocuments}
        onClose={closeRecovery}
      />
      <ConfirmDialog
        open={saveConflict !== null}
        title={t('app.conflict.title')}
        message={t('app.conflict.message', saveConflict?.fileName ?? '')}
        confirmLabel={t('app.conflict.overwrite')}
        cancelLabel={t('app.common.cancel')}
        variant="danger"
        onConfirm={overwriteOnDisk}
        onCancel={cancelSaveConflict}
      />
      <ConfirmDialog
        open={pendingTabClose !== null}
        title={t('app.unsaved.title')}
        message={t('app.unsaved.message', pendingTabClose?.fileName ?? '')}
        confirmLabel={t('app.common.close')}
        cancelLabel={t('app.common.cancel')}
        variant="danger"
        onConfirm={confirmTabClose}
        onCancel={cancelTabClose}
      />
      {charPaletteOpen && (
        <LazyDialog label={t('files.palette.title')} onClose={() => setCharPaletteOpen(false)}>
          <CharacterPalette
            open
            onClose={() => setCharPaletteOpen(false)}
            onInsert={handleInsertCharacters}
          />
        </LazyDialog>
      )}
      {snippetsOpen && (
        <LazyDialog label={t('files.snippets.title')} onClose={() => setSnippetsOpen(false)}>
          <SnippetsDialog
            open
            onClose={() => setSnippetsOpen(false)}
            onInsert={handleInsertSnippet}
          />
        </LazyDialog>
      )}
      {commandPaletteOpen && (
        <LazyDialog
          label={t('app.palette.searchLabel')}
          onClose={() => setCommandPaletteOpen(false)}
        >
          <CommandPalette
            open={commandPaletteOpen}
            onClose={() => setCommandPaletteOpen(false)}
            commands={commands}
          />
        </LazyDialog>
      )}
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <CursorProvider>
              <AIProvider>
                <SchemaIntakeProvider>
                  <EditorLayout />
                </SchemaIntakeProvider>
              </AIProvider>
            </CursorProvider>
          </EditorProvider>
        </WorkspaceProvider>
      </SchemaProvider>
    </ToastProvider>
  );
}
