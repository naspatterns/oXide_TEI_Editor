/**
 * useBatchValidation run wiring (v0.6.2 #7): progress throttled to ~10 Hz,
 * every write carries the run's token, the signal reaches the loop, and a
 * cancelled run finishes as "cancelled".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useBatchValidation } from '../src/hooks/useBatchValidation';

const ws = vi.hoisted(() => ({
  state: { fileTree: [] as unknown[] },
  batch: { running: false },
  startBatch: vi.fn(),
  reportBatchProgress: vi.fn(),
  finishBatch: vi.fn(),
}));
const core = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../src/store/useWorkspace', () => ({ useWorkspace: () => ws }));
vi.mock('../src/store/useSchema', () => ({
  useSchema: () => ({
    ensureSchema: vi.fn(),
    resolveSchema: vi.fn(),
    registerCustomSchema: vi.fn(),
    schematron: null,
  }),
}));
vi.mock('../src/file/batchValidation', () => ({
  flattenFileNodes: (tree: unknown[]) => tree,
  runBatchValidation: (...args: unknown[]) => core.run(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
  ws.state.fileTree = Array.from({ length: 500 }, (_, i) => ({ type: 'file', path: `f${i}.xml` }));
});

describe('useBatchValidation', () => {
  it('reports progress at most every 100 ms and finishes with the run token', async () => {
    const controller = new AbortController();
    ws.startBatch.mockReturnValue({ token: 7, signal: controller.signal });
    let now = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    core.run.mockImplementation(async (_tree, _resolve, _sch, onProgress, options) => {
      expect(options.signal).toBe(controller.signal);
      for (let i = 0; i < 500; i++) {
        now += 1; // 1 ms per file → 500 ms in all
        onProgress({ done: i, total: 500, currentPath: '' });
      }
      options.stats.skipped = 3;
      return [{ path: 'f0.xml' }];
    });
    const { result } = renderHook(() => useBatchValidation());
    await result.current();
    clock.mockRestore();

    expect(ws.startBatch).toHaveBeenCalledWith(500);
    expect(ws.reportBatchProgress.mock.calls.length).toBeLessThanOrEqual(6);
    expect(ws.reportBatchProgress.mock.calls.every(([token]) => token === 7)).toBe(true);
    expect(ws.finishBatch).toHaveBeenCalledWith(7, [{ path: 'f0.xml' }], {
      cancelled: false,
      skipped: 3,
    });
  });

  it('a cancelled run finishes as cancelled with the partial results', async () => {
    const controller = new AbortController();
    ws.startBatch.mockReturnValue({ token: 8, signal: controller.signal });
    core.run.mockImplementation(async () => {
      controller.abort();
      return [{ path: 'f0.xml' }];
    });
    const { result } = renderHook(() => useBatchValidation());
    await result.current();
    expect(ws.finishBatch).toHaveBeenCalledWith(8, [{ path: 'f0.xml' }], {
      cancelled: true,
      skipped: 0,
    });
  });
});
