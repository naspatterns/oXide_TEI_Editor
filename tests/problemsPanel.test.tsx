/**
 * ProblemsPanel UI tests (audit #U6).
 *
 * Corpus-validation panel: renders the empty/running/summary states and, on a
 * diagnostic click, opens the offending file (deduped) and navigates to the
 * line. The three data hooks + the file reader are mocked so the panel renders
 * without the Workspace/Editor providers.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { ProblemsPanel } from '../src/components/Problems/ProblemsPanel';

const ws = vi.hoisted(() => ({
  state: { rootHandle: null as unknown },
  batch: {
    results: null as null | Array<Record<string, unknown>>,
    running: false,
    done: 0,
    total: 0,
  },
  findFileNode: vi.fn(),
  cancelBatch: vi.fn(),
}));
const ed = vi.hoisted(() => ({ goToLine: vi.fn() }));
const runBatch = vi.hoisted(() => vi.fn());
const intake = vi.hoisted(() => ({ openFileHandle: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn() }));

vi.mock('../src/store/useWorkspace', () => ({ useWorkspace: () => ws }));
vi.mock('../src/store/useEditor', () => ({ useEditor: () => ed }));
vi.mock('../src/hooks/useBatchValidation', () => ({ useBatchValidation: () => runBatch }));
vi.mock('../src/components/SchemaIntake/useSchemaIntake', () => ({
  useSchemaIntake: () => intake,
}));
vi.mock('../src/components/Toast/useToast', () => ({ useToast: () => toast }));

// v0.7.0: the Schematron counts come from useSchematronStatus (needs the
// editor + schema providers); no rule set applies in these tests.
vi.mock('../src/hooks/useSchematronStatus', () => ({
  useSchematronStatus: () => ({
    ruleSets: [],
    engine: { status: 'idle', version: 0, error: null },
  }),
  useXPath2Engine: () => ({ status: 'idle', version: 0, error: null }),
}));

function resetState() {
  ws.state = { rootHandle: null };
  ws.batch = { results: null, running: false, done: 0, total: 0 };
  ws.findFileNode.mockReset();
  ws.cancelBatch.mockReset();
  ed.goToLine.mockReset();
  runBatch.mockReset();
  intake.openFileHandle.mockReset();
  toast.error.mockReset();
  toast.warning.mockReset();
}

beforeEach(resetState);
afterEach(cleanup);

describe('ProblemsPanel render states (#U6)', () => {
  it('prompts to open a folder and disables the run button with no workspace', () => {
    render(<ProblemsPanel />);
    expect(screen.getByText(/Open a project folder to validate/)).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'Validate workspace' });
    expect(btn).toBeDisabled();
  });

  it('enables the run button and prompts to run once a workspace is open', () => {
    ws.state = { rootHandle: {} };
    render(<ProblemsPanel />);
    expect(screen.getByText(/Run .Validate workspace./)).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'Validate workspace' });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(runBatch).toHaveBeenCalledTimes(1);
  });

  it('shows progress and disables the button while validating', () => {
    ws.state = { rootHandle: {} };
    ws.batch = { results: null, running: true, done: 2, total: 5 };
    render(<ProblemsPanel />);
    const btn = screen.getByRole('button', { name: /Validating… 2\/5/ });
    expect(btn).toBeDisabled();
  });

  it('reports a clean corpus with a summary line', () => {
    ws.state = { rootHandle: {} };
    ws.batch = {
      results: [
        {
          path: 'a.xml',
          fileName: 'a.xml',
          schemaId: 'tei_lite',
          errors: [],
          errorCount: 0,
          warningCount: 0,
          checkingLevel: 'full',
        },
        {
          path: 'b.xml',
          fileName: 'b.xml',
          schemaId: 'tei_lite',
          errors: [],
          errorCount: 0,
          warningCount: 0,
          checkingLevel: 'full',
        },
      ],
      running: false,
      done: 2,
      total: 2,
    };
    render(<ProblemsPanel />);
    expect(screen.getByText('✓ All files valid')).toBeInTheDocument();
    expect(screen.getByText(/2 files checked/)).toBeInTheDocument();
    expect(screen.getByText(/0 errors/)).toBeInTheDocument();
  });

  it('groups diagnostics per file and lists each error with its line', () => {
    ws.state = { rootHandle: {} };
    ws.batch = {
      results: [
        {
          path: 'nested/poem.xml',
          fileName: 'poem.xml',
          schemaId: 'tei_all',
          errorCount: 1,
          warningCount: 1,
          checkingLevel: 'full',
          errors: [
            { line: 12, column: 3, message: 'Unknown element <foo>', severity: 'error' },
            { line: 20, column: 1, message: 'Missing required attribute', severity: 'warning' },
          ],
        },
      ],
      running: false,
      done: 1,
      total: 1,
    };
    render(<ProblemsPanel />);
    expect(screen.getByText('poem.xml')).toBeInTheDocument();
    expect(screen.getByText('tei_all')).toBeInTheDocument();
    expect(screen.getByText('Unknown element <foo>')).toBeInTheDocument();
    expect(screen.getByText(/^:12:/)).toBeInTheDocument();
    expect(screen.getByText(/^:20:/)).toBeInTheDocument();
  });
});

describe('ProblemsPanel diagnostic navigation (#U6)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('opens the file (deduped) and navigates to the error line on click', async () => {
    ws.state = { rootHandle: {} };
    const handle = { kind: 'file' };
    ws.findFileNode.mockReturnValue({ type: 'file', name: 'poem.xml', handle });
    intake.openFileHandle.mockResolvedValue('opened');
    ws.batch = {
      results: [
        {
          path: 'nested/poem.xml',
          fileName: 'poem.xml',
          schemaId: 'tei_all',
          errorCount: 1,
          warningCount: 0,
          checkingLevel: 'full',
          errors: [{ line: 12, column: 3, message: 'Unknown element <foo>', severity: 'error' }],
        },
      ],
      running: false,
      done: 1,
      total: 1,
    };
    render(<ProblemsPanel />);

    await act(async () => {
      fireEvent.click(screen.getByText('Unknown element <foo>'));
    });

    expect(ws.findFileNode).toHaveBeenCalledWith('nested/poem.xml');
    // Through SchemaIntake: deduped by path AND by file identity (v0.6.2).
    // v0.7.1: the place travels WITH the open as a reveal request that the
    // editor serves once that document's view exists — no blind timers.
    expect(intake.openFileHandle).toHaveBeenCalledWith(handle, {
      filePath: 'nested/poem.xml',
      reveal: { line: 12, column: 3 },
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(ed.goToLine).not.toHaveBeenCalled();
  });
});

describe('ProblemsPanel grouping (v0.5.2)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('shows a repeated kind once per file with a count; each location still navigates', async () => {
    ws.state = { rootHandle: {} };
    const handle = { kind: 'file' };
    ws.findFileNode.mockReturnValue({ type: 'file', name: 'poem.xml', handle });
    intake.openFileHandle.mockResolvedValue('opened');
    const errors = [3, 7, 11].map((line) => ({
      line,
      column: 1,
      message: 'Unknown element <foo>',
      severity: 'error',
    }));
    ws.batch = {
      results: [
        {
          path: 'poem.xml',
          fileName: 'poem.xml',
          schemaId: 'tei_all',
          errorCount: 3,
          warningCount: 0,
          checkingLevel: 'full',
          errors,
        },
      ],
      running: false,
      done: 1,
      total: 1,
    };
    render(<ProblemsPanel />);

    const header = screen.getByRole('button', { name: /Unknown element <foo>.*3 occurrences/ });
    expect(screen.queryByText(':7:1')).toBeNull();
    fireEvent.click(header);
    await act(async () => {
      fireEvent.click(screen.getByText(':7:1'));
    });
    expect(intake.openFileHandle).toHaveBeenCalledWith(handle, {
      filePath: 'poem.xml',
      reveal: { line: 7, column: 1 },
    });
  });
});

describe('ProblemsPanel v0.8.0 reference warnings', () => {
  it('files with only reference warnings: still "All files valid", warnings counted apart and listed', () => {
    ws.state = { rootHandle: {} };
    const warning = {
      message: '"#x" in attribute "target" on <ref> points to no xml:id in this document',
      line: 3,
      column: 4,
      severity: 'warning',
      advisory: 'reference',
    };
    ws.batch = {
      results: [
        {
          path: 'a.xml',
          fileName: 'a.xml',
          schemaId: 'tei_lite',
          errors: [warning],
          errorCount: 0,
          warningCount: 0,
          referenceWarningCount: 1,
          checkingLevel: 'full',
        },
        {
          path: 'b.xml',
          fileName: 'b.xml',
          schemaId: 'tei_lite',
          errors: [],
          errorCount: 0,
          warningCount: 0,
          checkingLevel: 'full',
        },
      ],
      running: false,
      done: 2,
      total: 2,
    };
    render(<ProblemsPanel />);
    expect(screen.getByText(/✓ All files valid/)).toHaveTextContent(
      '✓ All files valid (reference warnings below)',
    );
    expect(screen.getByTestId('problems-reference-count')).toHaveTextContent('1 reference warning');
    expect(screen.getByText('a.xml')).toBeInTheDocument();
    expect(screen.getByText(/points to no xml:id/)).toBeInTheDocument();
  });
});

describe('ProblemsPanel v0.6.2 (cancel, partial results, dead clicks)', () => {
  const result = {
    path: 'nested/poem.xml',
    fileName: 'poem.xml',
    schemaId: 'tei_all',
    errorCount: 1,
    warningCount: 0,
    checkingLevel: 'full',
    errors: [{ line: 12, column: 3, message: 'Unknown element <foo>', severity: 'error' }],
  };

  it('offers Cancel while a run is going', () => {
    ws.state = { rootHandle: {} };
    ws.batch = { results: null, running: true, done: 2, total: 5 };
    render(<ProblemsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel workspace validation' }));
    expect(ws.cancelBatch).toHaveBeenCalledTimes(1);
  });

  it('labels the results of a cancelled run as partial and never says "All files valid"', () => {
    ws.state = { rootHandle: {} };
    ws.batch = {
      results: [
        {
          path: 'a.xml',
          fileName: 'a.xml',
          schemaId: 'tei_lite',
          errors: [],
          errorCount: 0,
          warningCount: 0,
          checkingLevel: 'full',
        },
      ],
      running: false,
      done: 1,
      total: 4,
      cancelled: true,
      skipped: 0,
    } as typeof ws.batch;
    render(<ProblemsPanel />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Cancelled — partial results: only 1 of 4 files were checked.',
    );
    expect(screen.queryByText('✓ All files valid')).toBeNull();
    expect(screen.getByText('No problems in the files checked so far')).toBeInTheDocument();
  });

  it('says how many schema files were skipped', () => {
    ws.state = { rootHandle: {} };
    ws.batch = {
      results: [],
      running: false,
      done: 2,
      total: 2,
      cancelled: false,
      skipped: 2,
    } as typeof ws.batch;
    render(<ProblemsPanel />);
    expect(screen.getByText(/0 files checked \(2 schema files skipped\)/)).toBeInTheDocument();
  });

  it('a row whose file cannot be read is not a dead click: it explains (#8)', async () => {
    ws.state = { rootHandle: {} };
    ws.findFileNode.mockReturnValue({ type: 'file', name: 'poem.xml', handle: {} });
    intake.openFileHandle.mockRejectedValue(new Error('A requested file could not be found'));
    ws.batch = { results: [result], running: false, done: 1, total: 1 };
    render(<ProblemsPanel />);
    await act(async () => {
      fireEvent.click(screen.getByText('Unknown element <foo>'));
    });
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('Could not open nested/poem.xml'),
      8000,
    );
    expect(ed.goToLine).not.toHaveBeenCalled();
  });

  it('a row whose file left the folder explains instead of doing nothing (#8)', async () => {
    ws.state = { rootHandle: {} };
    ws.findFileNode.mockReturnValue(null);
    ws.batch = { results: [result], running: false, done: 1, total: 1 };
    render(<ProblemsPanel />);
    await act(async () => {
      fireEvent.click(screen.getByText('Unknown element <foo>'));
    });
    expect(toast.warning).toHaveBeenCalledWith(
      expect.stringContaining('no longer in the open folder'),
      8000,
    );
  });
});

describe('ProblemsPanel v0.6.3 (checking levels)', () => {
  const clean = (path: string, checkingLevel: string) => ({
    path,
    fileName: path,
    schemaId: 'custom_x',
    errors: [],
    errorCount: 0,
    warningCount: 0,
    checkingLevel,
  });

  it('never says "All files valid" when a file was checked without the full grammar', () => {
    ws.state = { rootHandle: {} };
    ws.batch = {
      results: [clean('a.xml', 'full'), clean('b.xml', 'basic'), clean('c.xml', 'limited')],
      running: false,
      done: 3,
      total: 3,
    };
    render(<ProblemsPanel />);
    expect(screen.queryByText(/All files valid/)).toBeNull();
    expect(screen.getByText(/only 1 of 3 files were fully checked/)).toBeInTheDocument();
    expect(screen.getByTestId('problems-levels')).toHaveTextContent(
      'Checking: 1 fully checked, 1 limited checking, 1 basic checking.',
    );
  });

  it('still says "All files valid" when every file got the full check', () => {
    ws.state = { rootHandle: {} };
    ws.batch = {
      results: [clean('a.xml', 'full'), clean('b.xml', 'full')],
      running: false,
      done: 2,
      total: 2,
    };
    render(<ProblemsPanel />);
    expect(screen.getByText('✓ All files valid')).toBeInTheDocument();
    expect(screen.queryByTestId('problems-levels')).toBeNull();
  });
});
