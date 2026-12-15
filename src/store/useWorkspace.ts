import { createContext, useContext } from 'react';
import type { FileTreeNode, WorkspaceState } from '../types/workspace';
import type { BatchFileResult } from '../file/batchValidation';

/** Batch-validation UI state (results shared between trigger and panel). */
export interface BatchValidationState {
  running: boolean;
  done: number;
  total: number;
  /** null = never run (or cleared); [] = ran on an empty workspace. */
  results: BatchFileResult[] | null;
  /** The user stopped the run: `results` covers only the files checked so far. */
  cancelled: boolean;
  /** Files in the tree that were not checked because they are schema files. */
  skipped: number;
}

/**
 * One batch run (v0.6.2). Progress and results are accepted only from the
 * CURRENT run: closing/switching the workspace or clearing the results
 * invalidates the token and aborts `signal`, so a run that is still going
 * can never write into the next workspace's state.
 */
export interface BatchRun {
  token: number;
  signal: AbortSignal;
}

export interface WorkspaceContextValue {
  state: WorkspaceState;
  /** Whether directory picker is supported in this browser */
  isSupported: boolean;
  /** Open a folder as workspace */
  openWorkspace: () => Promise<void>;
  /** Close the current workspace */
  closeWorkspace: () => void;
  /** Refresh the file tree (re-scan directory) */
  refreshFileTree: () => Promise<void>;
  /** Toggle directory expanded/collapsed state */
  toggleDirectory: (path: string) => void;
  /** Find a file node by path */
  findFileNode: (path: string) => FileTreeNode | null;
  /** Batch-validation state (results shown in the Problems panel) */
  batch: BatchValidationState;
  startBatch: (total: number) => BatchRun;
  reportBatchProgress: (token: number, done: number) => void;
  finishBatch: (
    token: number,
    results: BatchFileResult[],
    outcome?: { cancelled?: boolean; skipped?: number },
  ) => void;
  /** Stop the running batch; the files checked so far stay, marked partial. */
  cancelBatch: () => void;
  /** Forget the results and abandon any running batch. */
  clearBatch: () => void;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
