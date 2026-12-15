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
const PreviewPanel = lazy(() => import('./components/Preview/PreviewPanel').then(m => ({ default: m.PreviewPanel })));
import { AlertDialog } from './components/FileDialog/AlertDialog';
import { ConfirmDialog } from './components/FileDialog/ConfirmDialog';
import { HelpDialog } from './components/Toolbar/HelpDialog';
import { ProblemReportDialog } from './components/ProblemReport/ProblemReportDialog';
import { UpdateNotifier } from './pwa/UpdateNotifier';
import logoUrl from '../imgs/logo-oxygen-style-transparent.svg';
import type { Command } from './components/CommandPalette/CommandPalette';
import { openFile, saveFile, saveAsFile, isUserCancelledError } from './file/fileSystemAccess';
import { startAutoSave, stopAutoSave, saveSnapshotToIDB, loadRecoverableSnapshots, clearSnapshotByKey, initAutosaveLiveness, type RecoverableSnapshot, type AutosavedDocument } from './file/autoSave';
import { createNewDocument } from './types/workspace';
import { useConfirmedTabClose } from './hooks/useConfirmedTabClose';
import { detectSchemaIdFromContent } from './utils/schemaDetector';
import { SchemaIntakeProvider } from './components/SchemaIntake/SchemaIntake';
import { useSchemaIntake } from './components/SchemaIntake/useSchemaIntake';
import { undo, redo } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';

// Lazy load CommandPalette (only shown when user presses Ctrl+K)
const CommandPalette = lazy(() => import('./components/CommandPalette/CommandPalette').then(m => ({ default: m.CommandPalette })));

/** Safely set localStorage item (handles Private Mode) */
function safeSetItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private Mode — theme will reset on reload
  }
}

function EditorLayout() {
  const {
    state,
    multiTabState,
    setFile,
    markSaved,
    openTab,
    createNewTab,
    getActiveDocument,
    setActiveTab,
    editorViewRef,
  } = useEditor();
  const toast = useToast();
  const { openDocument, pickSchemaFile } = useSchemaIntake();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [showExplorer, setShowExplorer] = useState(true);
  const [recoveryData, setRecoveryData] = useState<RecoverableSnapshot | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  // Dirty-guarded tab closing shared by menu / Ctrl+W / command palette
  const { pending: pendingTabClose, requestClose, confirm: confirmTabClose, cancel: cancelTabClose } = useConfirmedTabClose();

  // ═══════════════════════════════════════════════════════════
  // Shared action handlers (used by both menus and keyboard shortcuts)
  // ═══════════════════════════════════════════════════════════

  const handleOpenFile = useCallback(async () => {
    try {
      const result = await openFile();
      // openDocument resolves the declared schema and asks before turning a
      // RELAX NG schema file into a document tab.
      if (openDocument(result.content, result.fileName, result.fileHandle, null)) {
        toast.info(`Opened ${result.fileName}`);
      }
    } catch (error) {
      if (!isUserCancelledError(error)) {
        toast.error(`Could not open file: ${error instanceof Error ? error.message : 'unknown error'}`, 8000);
      }
    }
  }, [openDocument, toast]);

  const handleSave = useCallback(async () => {
    try {
      const activeDoc = getActiveDocument();
      if (!activeDoc) return;
      const result = await saveFile(activeDoc.content, activeDoc.fileHandle, activeDoc.fileName);
      setFile(result.fileName, result.fileHandle);
      if (result.downloaded) {
        // No File System Access API (Firefox/Safari): the only save is a
        // best-effort download to the Downloads folder, which cannot be
        // confirmed. Keep the document dirty so the unsaved-changes guard
        // stays active, and don't claim it was durably saved (audit #14).
        toast.success(`Downloaded ${result.fileName} — check your Downloads folder`);
      } else {
        markSaved();
        toast.success(`Saved ${result.fileName}`);
      }
    } catch (error) {
      if (!isUserCancelledError(error)) {
        // Real failure (revoked permission, locked/removed file, disk full):
        // the document stays dirty — tell the user instead of pretending
        // the save was cancelled.
        toast.error(`Save failed: ${error instanceof Error ? error.message : 'unknown error'}`, 8000);
      }
    }
  }, [getActiveDocument, setFile, markSaved, toast]);

  const handleSaveAs = useCallback(async () => {
    try {
      const activeDoc = getActiveDocument();
      if (!activeDoc) return;
      const result = await saveAsFile(activeDoc.content, activeDoc.fileName);
      setFile(result.fileName, result.fileHandle);
      if (result.downloaded) {
        // Download fallback (no File System Access API): keep the document
        // dirty and report the download honestly (audit #14).
        toast.success(`Downloaded ${result.fileName} — check your Downloads folder`);
      } else {
        markSaved();
        toast.success(`Saved as ${result.fileName}`);
      }
    } catch (error) {
      if (!isUserCancelledError(error)) {
        toast.error(`Save failed: ${error instanceof Error ? error.message : 'unknown error'}`, 8000);
      }
    }
  }, [getActiveDocument, setFile, markSaved, toast]);

  const handleCloseTab = useCallback(() => {
    if (multiTabState.activeDocumentId) {
      requestClose(multiTabState.activeDocumentId);
    }
  }, [multiTabState.activeDocumentId, requestClose]);

  const handleToggleExplorer = useCallback(() => {
    setShowExplorer(prev => !prev);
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
    if (view) { undo(view); view.focus(); }
  }, [editorViewRef]);

  const handleRedo = useCallback(() => {
    const view = editorViewRef.current;
    if (view) { redo(view); view.focus(); }
  }, [editorViewRef]);

  const handleFind = useCallback(() => {
    const view = editorViewRef.current;
    if (view) { openSearchPanel(view); }
  }, [editorViewRef]);

  const handleReplace = useCallback(() => {
    const view = editorViewRef.current;
    if (view) {
      // openSearchPanel opens find; Ctrl+H opens replace in CodeMirror's default keybindings
      // We simulate Ctrl+H by dispatching a keydown event
      openSearchPanel(view);
      // After the search panel opens, click the replace toggle if available
      setTimeout(() => {
        const replaceBtn = view.dom.closest('.cm-editor')?.querySelector('.cm-search [name=replace]') as HTMLInputElement | null;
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
    setDialogOpen(true);
  }, []);

  // Keyboard shortcuts
  const handleKeyDown = useCallback(
    async (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      switch (e.key.toLowerCase()) {
        case 'n':
          e.preventDefault();
          if (e.shiftKey) {
            createNewTab();
          } else {
            setDialogOpen(true);
          }
          break;
        case 'o':
          e.preventDefault();
          handleOpenFile();
          break;
        case 's':
          e.preventDefault();
          if (e.shiftKey) {
            handleSaveAs();
          } else {
            handleSave();
          }
          break;
        case 'b':
          e.preventDefault();
          handleToggleExplorer();
          break;
        case 'k':
          e.preventDefault();
          setCommandPaletteOpen(true);
          break;
        case 'p':
          if (e.shiftKey) {
            e.preventDefault();
            setCommandPaletteOpen(true);
          }
          break;
        case 'w':
          e.preventDefault();
          handleCloseTab();
          break;
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
        case '6':
        case '7':
        case '8': {
          e.preventDefault();
          const tabIndex = parseInt(e.key) - 1;
          if (tabIndex < multiTabState.tabOrder.length) {
            setActiveTab(multiTabState.tabOrder[tabIndex]);
          }
          break;
        }
      }
    },
    [createNewTab, handleOpenFile, handleSave, handleSaveAs, handleToggleExplorer, handleCloseTab, multiTabState, setActiveTab],
  );

  // Define available commands for Command Palette
  const commands = useMemo<Command[]>(() => {
    return [
      { id: 'file:new', label: 'New Document', category: 'File', shortcut: 'Ctrl+N', icon: '📄', action: handleNewDocument },
      { id: 'file:new-empty', label: 'New Empty Tab', category: 'File', shortcut: 'Ctrl+Shift+N', icon: '➕', action: createNewTab },
      { id: 'file:open', label: 'Open File', category: 'File', shortcut: 'Ctrl+O', icon: '📂', action: handleOpenFile },
      { id: 'file:save', label: 'Save', category: 'File', shortcut: 'Ctrl+S', icon: '💾', action: handleSave },
      { id: 'file:save-as', label: 'Save As...', category: 'File', shortcut: 'Ctrl+Shift+S', icon: '💾', action: handleSaveAs },
      { id: 'schema:load', label: 'Load Schema (.rng)...', category: 'Schema', icon: '📋', action: pickSchemaFile },
      { id: 'edit:close-tab', label: 'Close Tab', category: 'Edit', shortcut: 'Ctrl+W', icon: '✕', action: handleCloseTab },
      { id: 'view:toggle-explorer', label: 'Toggle File Explorer', category: 'View', shortcut: 'Ctrl+B', icon: '📁', action: handleToggleExplorer },
      { id: 'help:shortcuts', label: 'Keyboard Shortcuts', category: 'Help', icon: '⌨️', action: handleKeyboardShortcuts },
      { id: 'help:report', label: 'Report a Problem…', category: 'Help', icon: '🐞', action: handleReportProblem },
      { id: 'help:about', label: 'About oXide TEI Editor', category: 'Help', icon: 'ℹ️', action: handleAbout },
    ];
  }, [createNewTab, handleOpenFile, handleSave, handleSaveAs, handleCloseTab, handleToggleExplorer, handleKeyboardShortcuts, handleReportProblem, handleAbout, handleNewDocument, pickSchemaFile]);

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
        phase === 'save'
          ? 'Autosave unavailable in this browser session (often Private/Incognito mode). Save manually before closing.'
          : 'Could not check for recoverable autosaves (storage unavailable).';
      toast.warning(message, 8000);
    },
    [toast],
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
        .filter(doc => doc.isDirty)
        .map(doc => ({ fileName: doc.fileName, content: doc.content })),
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
    try {
      void navigator.storage?.persist?.().catch(() => { /* denied or unsupported */ });
    } catch { /* older browsers without navigator.storage */ }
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

    initAutosaveLiveness();

    (async () => {
      const saved = await loadRecoverableSnapshots(handleAutosaveError);
      if (saved) {
        const age = Date.now() - saved.timestamp;
        if (age < 24 * 60 * 60 * 1000) {
          // Less than 24 hours old - show recovery dialog
          setRecoveryData(saved);
        }
      }
    })();
  // Only run on mount

  }, [handleAutosaveError]);

  const handleRecoverDocument = useCallback(() => {
    if (!recoveryData) return;
    // Recover into NEW tabs (never overwrite whatever is currently active)
    // and keep them dirty — the recovered content exists nowhere on disk.
    // schemaId is re-detected from the content's xml-model PI: autosave
    // deliberately does not persist it (a manual override without a PI is
    // lost across recovery — acceptable).
    recoveryData.documents.forEach(saved => {
      // Guard each document so one that can't be processed can't abort recovery
      // of the rest (defense in depth alongside the schemaDetector fix — audit #11).
      try {
        const doc = createNewDocument(
          saved.fileName ?? 'Recovered.xml',
          saved.content,
          detectSchemaIdFromContent(saved.content) ?? 'tei_lite',
        );
        doc.isDirty = true;
        openTab(doc);
      } catch (err) {
        console.error('Failed to recover a document:', err);
      }
    });
    toast.success(
      recoveryData.documents.length === 1
        ? 'Document recovered successfully'
        : `${recoveryData.documents.length} documents recovered successfully`,
    );
    // Drop the crashed instance's record — its docs now live in this
    // instance's tabs (and will be re-snapshotted under our own key).
    void clearSnapshotByKey(recoveryData.sourceKey);
    setRecoveryData(null);
  }, [recoveryData, openTab, toast]);

  const handleDiscardRecovery = useCallback(() => {
    // The user chose to drop the recovery copy — clear that specific record
    // so the prompt doesn't reappear on every launch.
    if (recoveryData) void clearSnapshotByKey(recoveryData.sourceKey);
    setRecoveryData(null);
  }, [recoveryData]);

  // Warn before closing with unsaved changes
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      // Check if any document is dirty
      const hasUnsavedChanges = multiTabState.openDocuments.some(doc => doc.isDirty);
      if (hasUnsavedChanges) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [multiTabState.openDocuments]);

  return (
    <>
      <AppShell toolbar={
        <Toolbar
          onNewDocument={handleNewDocument}
          onNewEmptyTab={createNewTab}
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
        />
      }>
        <MainLayout
          left={<FileExplorer />}
          center={
            <div className="editor-container">
              <EditorTabBar />
              <BreadcrumbBar />
              <XmlEditor />
            </div>
          }
          right={
            <ErrorBoundary label="패널" resetKeys={[multiTabState.activeDocumentId, state.viewMode]}>
              {state.viewMode === 'preview' ? (
                <Suspense fallback={<div className="panel-loader"><span className="loader-spinner" /><span>Loading...</span></div>}>
                  <PreviewPanel />
                </Suspense>
              ) : <RightPanel />}
            </ErrorBoundary>
          }
          showLeft={showExplorer}
        />
      </AppShell>
      <NewDocumentDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ProblemReportDialog open={reportOpen} onClose={() => setReportOpen(false)} />
      <UpdateNotifier />
      <AlertDialog
        open={aboutOpen}
        logo={logoUrl}
        message={`v${__APP_VERSION__}\n\nA lightweight, browser-based TEI XML editor for Digital Humanities researchers.\n\n• Schema-aware autocomplete\n• Real-time validation\n• Multiple document tabs\n• Dark/Light themes`}
        onClose={() => setAboutOpen(false)}
      />
      <ConfirmDialog
        open={recoveryData !== null}
        title={recoveryData && recoveryData.documents.length > 1 ? 'Recover Documents' : 'Recover Document'}
        message={
          recoveryData
            ? `Found ${recoveryData.documents.length} autosaved document${recoveryData.documents.length > 1 ? 's' : ''} (${recoveryData.documents
                .map(d => d.fileName ?? 'Untitled')
                .join(', ')}) from ${new Date(recoveryData.timestamp).toLocaleString()}. Recover ${recoveryData.documents.length > 1 ? 'them' : 'it'} into new tab${recoveryData.documents.length > 1 ? 's' : ''}?`
            : ''
        }
        confirmLabel="Recover"
        cancelLabel="Discard"
        onConfirm={handleRecoverDocument}
        onCancel={handleDiscardRecovery}
      />
      <ConfirmDialog
        open={pendingTabClose !== null}
        title="Unsaved Changes"
        message={`"${pendingTabClose?.fileName}" has unsaved changes. Close anyway?`}
        confirmLabel="Close"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={confirmTabClose}
        onCancel={cancelTabClose}
      />
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={commandPaletteOpen}
            onClose={() => setCommandPaletteOpen(false)}
            commands={commands}
          />
        </Suspense>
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
