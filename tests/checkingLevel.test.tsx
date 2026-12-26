/**
 * Honest verdicts (v0.6.3, plan R3 item 1): what was checked, and with what.
 *
 * Bugs reproduced first:
 *  - the status bar said plain "Valid" when the built-in grammar had failed
 *    to load (heuristics only) and for an uploaded schema without a grammar;
 *  - the Problems panel said "✓ All files valid" when files had been checked
 *    without the full grammar;
 *  - the problem report did not say how thoroughly the document was checked,
 *    nor why the grammar was missing.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';
import { schemaEngine } from '../src/schema/SchemaEngine';
import { SchemaProvider } from '../src/store/SchemaContext';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { EditorProvider } from '../src/store/EditorContext';
import { CursorProvider } from '../src/store/CursorContext';
import { ToastProvider } from '../src/components/Toast/Toast';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import { StatusBar } from '../src/components/Layout/StatusBar';
import { useEditor, type EditorContextValue } from '../src/store/useEditor';
import { useSchema, type SchemaContextValue } from '../src/store/useSchema';
import { useActiveSchema } from '../src/hooks/useActiveSchema';
import { checkingLevel, checkingLevelForDiagnostics } from '../src/schema/schemaQuery';
import { countCheckingLevels, runBatchValidation } from '../src/file/batchValidation';
import { buildProblemReport } from '../src/utils/problemReport';
import type { SchemaInfo } from '../src/types/schema';
import type { FileTreeNode } from '../src/types/workspace';

vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => undefined),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function grammarless(id = 'custom_modular'): SchemaInfo {
  return {
    id,
    name: id.replace(/^custom_/, ''),
    elements: [{ name: 'note' }],
    elementMap: new Map([['note', { name: 'note' }]]),
    hasSalveGrammar: false,
    sourceFileName: `${id.replace(/^custom_/, '')}.rng`,
  };
}

interface Api {
  editor: EditorContextValue;
  schema: SchemaContextValue;
  active: SchemaInfo | null;
}

function mount() {
  const api = {} as Api;
  function Probe() {
    api.editor = useEditor();
    api.schema = useSchema();
    api.active = useActiveSchema();
    return null;
  }
  render(
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <CursorProvider>
              <SchemaIntakeProvider>
                <Probe />
                <StatusBar />
              </SchemaIntakeProvider>
            </CursorProvider>
          </EditorProvider>
        </WorkspaceProvider>
      </SchemaProvider>
    </ToastProvider>,
  );
  return api;
}

const LITE_DOC = `<?xml-model href="tei_lite.rng" schematypens="http://relaxng.org/ns/structure/1.0"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>x</p></body></text></TEI>`;

describe('status bar verdict', () => {
  it('never says "Valid" when the built-in grammar could not be loaded (limited)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(
      schemaEngine as unknown as { importOfficialGrammar: (id: string) => Promise<string> },
      'importOfficialGrammar',
    ).mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    // (First test of the file: nothing has loaded the official grammar yet.)
    const api = mount();
    await waitFor(() => expect(api.active?.grammarLoadError).toBeDefined());
    // The editor's first lint pass (no editor in this test; v0.7.1 shows
    // "Checking…" until there is one).
    act(() => api.editor.setErrors([]));
    const verdict = screen.getByTestId('statusbar-verdict');
    expect(verdict).not.toHaveTextContent(/^Valid$/);
    expect(verdict).toHaveTextContent('No errors found (limited checking)');
    expect(verdict).toHaveAttribute('data-level', 'limited');
  });

  it('a full check with no problems says "Valid"', async () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(LITE_DOC, 'lite.xml', null, null));
    await waitFor(() => expect(api.active?.grammar).toBeDefined());
    expect(screen.getByTestId('statusbar-verdict')).toHaveTextContent('Checking…');
    // The editor's first lint pass (no editor in this test; v0.7.1 shows
    // "Checking…" until there is one).
    act(() => api.editor.setErrors([]));
    expect(screen.getByTestId('statusbar-verdict')).toHaveTextContent(/^Valid$/);
  });

  it('never says "Valid" for an uploaded schema without a grammar (basic)', async () => {
    const api = mount();
    act(() => api.schema.registerCustomSchema(grammarless()));
    act(() => api.editor.openFileAsTab('<note/>', 'n.xml', null, null));
    act(() => api.editor.setDocumentSchemaId(api.editor.getActiveDocument()!.id, 'custom_modular'));
    await waitFor(() => expect(api.active?.id).toBe('custom_modular'));
    // The editor's first lint pass (no editor in this test; v0.7.1 shows
    // "Checking…" until there is one).
    act(() => api.editor.setErrors([]));
    const verdict = screen.getByTestId('statusbar-verdict');
    expect(verdict).toHaveTextContent('No errors found (basic checking)');
    expect(verdict).toHaveAttribute('data-level', 'basic');
  });
});

function fakeFile(path: string, content: string): FileTreeNode {
  const name = path.split('/').pop()!;
  return {
    name,
    path,
    type: 'file',
    handle: {
      kind: 'file',
      name,
      getFile: async () => ({ text: async () => content }),
    } as unknown as FileSystemHandle,
  };
}

describe('batch validation records the checking level per file', () => {
  it('full / basic / none', async () => {
    const lite = await schemaEngine.loadBuiltin('tei_lite');
    const basic = grammarless('custom_note');
    const tree = [
      fakeFile('a.xml', LITE_DOC),
      fakeFile('b.xml', `<?xml-model href="note.rng"?>\n<note/>`),
      fakeFile('c.xml', `<?xml-model href="missing.rng"?>\n<x/>`),
    ];
    const results = await runBatchValidation(
      tree,
      async (id) => (id === 'tei_lite' ? lite : id === 'custom_note' ? basic : null),
      null,
    );
    expect(results.map((r) => [r.path, r.checkingLevel])).toEqual([
      ['a.xml', 'full'],
      ['b.xml', 'basic'],
      ['c.xml', 'none'],
    ]);
    expect(countCheckingLevels(results)).toEqual({ full: 1, limited: 0, basic: 1, none: 1 });
    // The basic file has no diagnostics at all — only its level tells the truth.
    expect(results[1].errors).toEqual([]);
  });
});

describe('problem report', () => {
  const base = {
    appVersion: '0.6.3',
    browser: 'test',
    language: 'en',
    viewport: { width: 1, height: 1 },
    online: true,
    serviceWorker: false,
    fileSystemAccess: false,
    openTabs: 1,
  };

  it('states the checking level and the grammar load error, never document text', async () => {
    const lite = await schemaEngine.loadBuiltin('tei_lite');
    const text = buildProblemReport({
      ...base,
      schemaId: 'tei_lite',
      schemaSource: 'default',
      schema: {
        ...lite,
        grammar: undefined,
        grammarLoadError: 'Failed to fetch "assets/tei_lite.js"',
      },
      document: { content: '<TEI>secret words</TEI>', errors: [] },
    });
    expect(text).toContain('- Checking level: limited');
    expect(text).toContain('- Grammar load error: Failed to fetch "…"');
    expect(text).toContain('source: default');
    expect(text).not.toContain('secret');
  });

  it('none when no schema is loaded', () => {
    const text = buildProblemReport({
      ...base,
      schemaId: 'custom_x',
      schema: null,
      document: null,
    });
    expect(text).toContain('- Checking level: none');
  });
});

describe('checkingLevel', () => {
  it('full only with a usable grammar', async () => {
    const lite = await schemaEngine.loadBuiltin('tei_lite');
    expect(checkingLevel(lite)).toBe('full');
    expect(checkingLevel({ ...lite, grammarLoadError: 'Failed to fetch' })).toBe('limited');
    expect(checkingLevel(lite, { entitiesNotExpanded: true })).toBe('limited');
    expect(checkingLevel(grammarless())).toBe('basic');
    expect(checkingLevel(null)).toBe('none');
    expect(checkingLevel(undefined, { entitiesNotExpanded: true })).toBe('none');
    expect(checkingLevelForDiagnostics(lite, [{ notice: 'limited' }])).toBe('limited');
    expect(checkingLevelForDiagnostics(lite, [{ notice: 'truncated' }])).toBe('full');
  });
});
