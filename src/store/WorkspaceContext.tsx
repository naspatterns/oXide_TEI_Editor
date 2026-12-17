import {
  useReducer,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { FileTreeNode, WorkspaceState } from '../types/workspace';
import type { BatchFileResult } from '../file/batchValidation';
import {
  openDirectory,
  buildFileTree,
  supportsDirectoryPicker,
  isUserCancelledError,
  describeTreeScanProblems,
  type FileTreeScanReport,
} from '../file/fileSystemAccess';
import { ToastContext } from '../components/Toast/useToast';
import { errorMessage } from '../utils/errorMessage';
import { t } from '../i18n/i18n';
import { isEmbedMode } from '../embed/embedMode';
import { WorkspaceContext, type BatchRun, type BatchValidationState } from './useWorkspace';

const IDLE_BATCH: BatchValidationState = {
  running: false,
  done: 0,
  total: 0,
  results: null,
  cancelled: false,
  skipped: 0,
};

/**
 * Actions for workspace state management.
 */
type WorkspaceAction =
  | { type: 'SET_ROOT'; handle: FileSystemDirectoryHandle; name: string }
  | { type: 'SET_FILE_TREE'; fileTree: FileTreeNode[] }
  | { type: 'SET_LOADING'; isLoading: boolean }
  | { type: 'CLOSE_WORKSPACE' }
  | { type: 'TOGGLE_DIRECTORY'; path: string };

function reducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'SET_ROOT':
      return {
        ...state,
        rootHandle: action.handle,
        rootName: action.name,
        isLoading: true,
      };

    case 'SET_FILE_TREE':
      return {
        ...state,
        fileTree: action.fileTree,
        isLoading: false,
      };

    case 'SET_LOADING':
      return { ...state, isLoading: action.isLoading };

    case 'CLOSE_WORKSPACE':
      return {
        rootHandle: null,
        rootName: null,
        fileTree: [],
        isLoading: false,
      };

    case 'TOGGLE_DIRECTORY': {
      // Recursively find and toggle the directory
      const toggleDir = (nodes: FileTreeNode[]): FileTreeNode[] =>
        nodes.map((node) => {
          if (node.path === action.path && node.type === 'directory') {
            return { ...node, isExpanded: !node.isExpanded };
          }
          if (node.children) {
            return { ...node, children: toggleDir(node.children) };
          }
          return node;
        });

      return { ...state, fileTree: toggleDir(state.fileTree) };
    }

    default:
      return state;
  }
}

const initialState: WorkspaceState = {
  rootHandle: null,
  rootName: null,
  fileTree: [],
  isLoading: false,
};

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const isSupported = supportsDirectoryPicker();
  // Optional so the provider also works without a ToastProvider (tests).
  const toast = useContext(ToastContext);
  const warn = toast?.warning;
  const fail = toast?.error;

  // ─── Batch validation state (the RUN logic lives in useBatchValidation,
  //     which joins this provider with SchemaContext — A1 boundary) ───
  const [batch, setBatch] = useState<BatchValidationState>(IDLE_BATCH);
  // The current run. A newer run, a clear, a close or a switch replaces it;
  // writes carrying another token are ignored (v0.6.2).
  const runRef = useRef<{ token: number; controller: AbortController } | null>(null);
  const tokenSeq = useRef(0);

  const startBatch = useCallback((total: number): BatchRun => {
    runRef.current?.controller.abort();
    const run = { token: ++tokenSeq.current, controller: new AbortController() };
    runRef.current = run;
    setBatch({ running: true, done: 0, total, results: null, cancelled: false, skipped: 0 });
    return { token: run.token, signal: run.controller.signal };
  }, []);

  const reportBatchProgress = useCallback((token: number, done: number) => {
    if (runRef.current?.token !== token) return;
    setBatch((prev) => (prev.running ? { ...prev, done } : prev));
  }, []);

  const finishBatch = useCallback(
    (
      token: number,
      results: BatchFileResult[],
      outcome: { cancelled?: boolean; skipped?: number } = {},
    ) => {
      if (runRef.current?.token !== token) return; // stale run: its workspace is gone
      runRef.current = null;
      setBatch((prev) => ({
        running: false,
        done: outcome.cancelled ? prev.done : prev.total,
        total: prev.total,
        results,
        cancelled: outcome.cancelled ?? false,
        skipped: outcome.skipped ?? 0,
      }));
    },
    [],
  );

  const cancelBatch = useCallback(() => {
    // The run notices the abort, stops, and finishes with what it has.
    runRef.current?.controller.abort();
  }, []);

  const clearBatch = useCallback(() => {
    runRef.current?.controller.abort();
    runRef.current = null;
    setBatch(IDLE_BATCH);
  }, []);

  const loadTree = useCallback(
    async (handle: FileSystemDirectoryHandle) => {
      const report: FileTreeScanReport = { unreadable: [], tooDeep: [] };
      const fileTree = await buildFileTree(handle, '', undefined, report);
      dispatch({ type: 'SET_FILE_TREE', fileTree });
      const problem = describeTreeScanProblems(report);
      if (problem) warn?.(problem, 12000);
    },
    [warn],
  );

  const openWorkspace = useCallback(async () => {
    // Embed mode (v0.10.0): the workspace is off.
    if (isEmbedMode()) return;
    let handle: FileSystemDirectoryHandle;
    let name: string;
    try {
      ({ handle, name } = await openDirectory());
    } catch (error) {
      // Backing out of the picker is not an error; anything else (permission
      // refused, unsupported) must not look like nothing happened.
      if (!isUserCancelledError(error)) {
        fail?.(t('files.workspace.openFailed', errorMessage(error)), 8000);
      }
      return;
    }
    dispatch({ type: 'SET_ROOT', handle, name });
    // Corpus results from the previous workspace are stale — their file
    // paths no longer resolve here, so a diagnostic click could open the
    // wrong file (or nothing). Reset (and stop a running batch) before the
    // new tree loads (#2/#12, v0.6.2).
    clearBatch();
    try {
      await loadTree(handle);
    } catch (error) {
      dispatch({ type: 'SET_LOADING', isLoading: false });
      fail?.(t('files.workspace.readFailed', name, errorMessage(error)), 8000);
    }
  }, [clearBatch, loadTree, fail]);

  const closeWorkspace = useCallback(() => {
    dispatch({ type: 'CLOSE_WORKSPACE' });
    // Drop the closed workspace's corpus results too (#2/#12).
    clearBatch();
  }, [clearBatch]);

  const refreshFileTree = useCallback(async () => {
    if (!state.rootHandle) return;

    dispatch({ type: 'SET_LOADING', isLoading: true });
    try {
      await loadTree(state.rootHandle);
    } catch (error) {
      dispatch({ type: 'SET_LOADING', isLoading: false });
      fail?.(t('files.workspace.refreshFailed', errorMessage(error)), 8000);
    }
  }, [state.rootHandle, loadTree, fail]);

  const toggleDirectory = useCallback((path: string) => {
    dispatch({ type: 'TOGGLE_DIRECTORY', path });
  }, []);

  const findFileNode = useCallback(
    (path: string): FileTreeNode | null => {
      const searchInNodes = (nodes: FileTreeNode[]): FileTreeNode | null => {
        for (const node of nodes) {
          if (node.path === path) return node;
          if (node.children) {
            const found = searchInNodes(node.children);
            if (found) return found;
          }
        }
        return null;
      };
      return searchInNodes(state.fileTree);
    },
    [state.fileTree],
  );

  const value = useMemo(
    () => ({
      state,
      isSupported,
      openWorkspace,
      closeWorkspace,
      refreshFileTree,
      toggleDirectory,
      findFileNode,
      batch,
      startBatch,
      reportBatchProgress,
      finishBatch,
      cancelBatch,
      clearBatch,
    }),
    [
      state,
      isSupported,
      openWorkspace,
      closeWorkspace,
      refreshFileTree,
      toggleDirectory,
      findFileNode,
      batch,
      startBatch,
      reportBatchProgress,
      finishBatch,
      cancelBatch,
      clearBatch,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
