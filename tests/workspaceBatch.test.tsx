/**
 * Workspace batch-state reset tests (unverified-tier fix #2/#12).
 *
 * clearBatch was defined and exposed but never called: neither openWorkspace
 * nor closeWorkspace reset the corpus-validation results, so results from a
 * previous workspace survived a switch/close. A diagnostic click then resolved
 * a stale file path against the new tree — wrong file or none. Both paths now
 * clear the batch.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { useWorkspace } from '../src/store/useWorkspace';
import type { BatchFileResult } from '../src/file/batchValidation';
import { ToastContext, type ToastContextValue } from '../src/components/Toast/useToast';

const fsa = vi.hoisted(() => ({
  openDirectory: vi.fn(),
  buildFileTree: vi.fn(),
  supportsDirectoryPicker: vi.fn(() => true),
}));
vi.mock('../src/file/fileSystemAccess', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/file/fileSystemAccess')>();
  return {
    ...fsa,
    isUserCancelledError: real.isUserCancelledError,
    describeTreeScanProblems: real.describeTreeScanProblems,
  };
});

function renderWorkspace() {
  return renderHook(() => useWorkspace(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <WorkspaceProvider>{children}</WorkspaceProvider>
    ),
  });
}

const SAMPLE_RESULTS: BatchFileResult[] = [
  {
    path: 'old/a.xml',
    fileName: 'a.xml',
    schemaId: 'tei_lite',
    errors: [],
    errorCount: 0,
    warningCount: 0,
    checkingLevel: 'full',
  },
];

afterEach(() => {
  cleanup();
  fsa.openDirectory.mockReset();
  fsa.buildFileTree.mockReset();
});

describe('workspace batch reset (#2/#12)', () => {
  it('closeWorkspace clears stale corpus results', () => {
    const { result } = renderWorkspace();
    act(() => {
      const run = result.current.startBatch(1);
      result.current.finishBatch(run.token, SAMPLE_RESULTS);
    });
    expect(result.current.batch.results).toHaveLength(1);

    act(() => result.current.closeWorkspace());
    expect(result.current.batch.results).toBeNull();
    expect(result.current.batch.running).toBe(false);
  });

  it('openWorkspace clears the previous workspace results before loading the new tree', async () => {
    fsa.openDirectory.mockResolvedValue({ handle: {}, name: 'new-project' });
    fsa.buildFileTree.mockResolvedValue({
      name: 'new-project',
      type: 'directory',
      path: 'new-project',
      children: [],
    });

    const { result } = renderWorkspace();
    act(() => {
      const run = result.current.startBatch(1);
      result.current.finishBatch(run.token, SAMPLE_RESULTS);
    });
    expect(result.current.batch.results).toHaveLength(1);

    await act(async () => {
      await result.current.openWorkspace();
    });

    expect(result.current.batch.results).toBeNull();
    expect(result.current.state.rootName).toBe('new-project');
  });

  it('leaves batch results intact when the open picker is cancelled', async () => {
    fsa.openDirectory.mockRejectedValue(new DOMException('cancelled', 'AbortError'));

    const { result } = renderWorkspace();
    act(() => {
      const run = result.current.startBatch(1);
      result.current.finishBatch(run.token, SAMPLE_RESULTS);
    });

    await act(async () => {
      await result.current.openWorkspace();
    });

    // No new workspace was opened, so the existing results should survive.
    expect(result.current.batch.results).toHaveLength(1);
  });
});

describe('batch run lifecycle (v0.6.2 #7)', () => {
  it('a run that was going when the workspace closed cannot write its results afterwards', () => {
    const { result } = renderWorkspace();
    let run!: ReturnType<typeof result.current.startBatch>;
    act(() => {
      run = result.current.startBatch(3);
    });
    act(() => result.current.closeWorkspace());
    expect(run.signal.aborted).toBe(true);
    act(() => {
      result.current.reportBatchProgress(run.token, 2);
      result.current.finishBatch(run.token, SAMPLE_RESULTS);
    });
    expect(result.current.batch.results).toBeNull();
    expect(result.current.batch.running).toBe(false);
  });

  it('after close + reopen, only the NEW run writes (no overlap)', () => {
    const { result } = renderWorkspace();
    let first!: ReturnType<typeof result.current.startBatch>;
    let second!: ReturnType<typeof result.current.startBatch>;
    act(() => {
      first = result.current.startBatch(3);
    });
    act(() => result.current.clearBatch());
    act(() => {
      second = result.current.startBatch(2);
    });
    act(() => result.current.finishBatch(first.token, SAMPLE_RESULTS));
    expect(result.current.batch.running).toBe(true);
    expect(result.current.batch.results).toBeNull();
    act(() => result.current.finishBatch(second.token, []));
    expect(result.current.batch.results).toEqual([]);
  });

  it('Cancel aborts the run and keeps its results marked as partial', () => {
    const { result } = renderWorkspace();
    let run!: ReturnType<typeof result.current.startBatch>;
    act(() => {
      run = result.current.startBatch(10);
    });
    act(() => result.current.reportBatchProgress(run.token, 1));
    act(() => result.current.cancelBatch());
    expect(run.signal.aborted).toBe(true);
    act(() => result.current.finishBatch(run.token, SAMPLE_RESULTS, { cancelled: true }));
    expect(result.current.batch).toMatchObject({
      running: false,
      cancelled: true,
      done: 1,
      total: 10,
    });
    expect(result.current.batch.results).toHaveLength(1);
  });
});

describe('workspace errors are not silent (v0.6.2 #8)', () => {
  function renderWithToast() {
    const toast = { error: vi.fn(), warning: vi.fn() };
    const hook = renderHook(() => useWorkspace(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ToastContext.Provider value={toast as unknown as ToastContextValue}>
          <WorkspaceProvider>{children}</WorkspaceProvider>
        </ToastContext.Provider>
      ),
    });
    return { ...hook, toast };
  }

  it('a cancelled folder picker says nothing', async () => {
    fsa.openDirectory.mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    const { result, toast } = renderWithToast();
    await act(async () => {
      await result.current.openWorkspace();
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('a refused folder permission is reported', async () => {
    fsa.openDirectory.mockRejectedValue(
      new DOMException('The user did not grant permission.', 'NotAllowedError'),
    );
    const { result, toast } = renderWithToast();
    await act(async () => {
      await result.current.openWorkspace();
    });
    expect(toast.error).toHaveBeenCalledWith(
      'Could not open the folder: The user did not grant permission.',
      8000,
    );
  });

  it('a partially scanned tree is reported', async () => {
    fsa.openDirectory.mockResolvedValue({ handle: {}, name: 'p' });
    fsa.buildFileTree.mockImplementation(async (_h, _b, _d, report) => {
      report.unreadable.push('locked');
      report.tooDeep.push('a/b/c/d/e/f/g/h/i/j');
      return [];
    });
    const { result, toast } = renderWithToast();
    await act(async () => {
      await result.current.openWorkspace();
    });
    expect(toast.warning).toHaveBeenCalledWith(
      expect.stringMatching(
        /file tree is incomplete: 1 folder could not be read \(locked\); 1 folder is nested too deeply/,
      ),
      12000,
    );
  });
});
