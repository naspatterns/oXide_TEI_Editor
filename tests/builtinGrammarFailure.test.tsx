/**
 * The official grammar of a built-in schema could not be loaded (v0.5.2).
 *
 * Bug: SchemaEngine.builtinGrammar swallowed a failed `tei_*.rng?raw` import
 * AND cached the failure, so the built-in schema validated with the weaker
 * heuristic checks — silently, until a reload. Now the failure is not cached,
 * the schema carries `grammarLoadError`, the status bar shows a non-alarming
 * "limited checking" notice with a retry, and a successful retry brings the
 * grammar (a new schema identity → the editor re-validates).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import { SchemaEngine, schemaEngine } from '../src/schema/SchemaEngine';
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
import type { SchemaInfo } from '../src/types/schema';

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

type Importer = { importOfficialGrammar: (id: string) => Promise<string> };

class FlakyEngine extends SchemaEngine {
  failing = true;
  attempts = 0;
  protected override importOfficialGrammar(id: string): Promise<string> {
    this.attempts++;
    if (this.failing)
      return Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
    return super.importOfficialGrammar(id);
  }
}

describe('SchemaEngine: official grammar load failure', () => {
  it('records the failure on the schema and does not cache it', async () => {
    const engine = new FlakyEngine();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const first = await engine.loadBuiltin('tei_lite');
    expect(first.grammar).toBeUndefined();
    expect(first.grammarLoadError).toMatch(/Failed to fetch/);
    // Still a usable schema (completion + heuristic validation).
    expect(first.elements.length).toBeGreaterThan(100);

    // Retried on the next load, not answered from a cached failure.
    engine.failing = false;
    const second = await engine.loadBuiltin('tei_lite');
    expect(engine.attempts).toBe(2);
    expect(second.grammar).toBeDefined();
    expect(second.grammarLoadError).toBeUndefined();
    expect(second.embeddedRules).toBeTruthy();

    // A success IS cached (compiled once per session).
    const third = await engine.loadBuiltin('tei_lite');
    expect(engine.attempts).toBe(2);
    expect(third.grammar).toBe(second.grammar);
  });

  it('a synchronously throwing import is handled the same way', async () => {
    const engine = new FlakyEngine();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(engine as unknown as Importer, 'importOfficialGrammar').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const info = await engine.loadBuiltin('tei_lite');
    expect(info.grammarLoadError).toBe('boom');
    engine.failing = false;
    expect((await engine.loadBuiltin('tei_lite')).grammar).toBeDefined();
  });
});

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

const LITE_DOC = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>x</p></body></text></TEI>`;

describe('status bar: limited checking notice', () => {
  it('shows the notice, keeps the schema, and a retry brings the grammar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const spy = vi
      .spyOn(schemaEngine as unknown as Importer, 'importOfficialGrammar')
      .mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    const api = mount();
    act(() => api.editor.openFileAsTab(LITE_DOC, 'lite.xml', null, null));

    const notice = await screen.findByRole('button', {
      name: 'Limited checking — full grammar could not be loaded (retry)',
    });
    // The schema itself is there (not the "could not be loaded" failure state).
    expect(api.active?.id).toBe('tei_lite');
    expect(api.active?.grammar).toBeUndefined();
    // (no schema declared → shown as an assumption since v0.6.3)
    expect(screen.getByText(/^TEI Lite \(140\)/)).toBeTruthy();
    expect(screen.queryByText(/could not be loaded — click to retry/)).toBeNull();
    expect(api.schema.schemaLoadErrors).toEqual({});
    const before = api.active;

    spy.mockRestore();
    await act(async () => {
      fireEvent.click(notice);
    });
    await waitFor(() => expect(api.active?.grammar).toBeDefined());
    // New identity → the editor's linter is reconfigured and re-validates.
    expect(api.active).not.toBe(before);
    expect(api.active?.grammarLoadError).toBeUndefined();
    expect(screen.queryByRole('button', { name: /Limited checking/ })).toBeNull();
  });

  it('an uploaded schema without a grammar gets a neutral hint, not the failure notice', async () => {
    const api = mount();
    const info: SchemaInfo = {
      id: 'custom_modular',
      name: 'modular',
      elements: [{ name: 'note' }],
      elementMap: new Map([['note', { name: 'note' }]]),
      hasSalveGrammar: false,
      sourceFileName: 'modular.rng',
    };
    act(() => api.schema.registerCustomSchema(info));
    act(() => api.editor.openFileAsTab('<note/>', 'n.xml', null, null));
    act(() => api.editor.setDocumentSchemaId(api.editor.getActiveDocument()!.id, 'custom_modular'));

    await waitFor(() => expect(api.active?.id).toBe('custom_modular'));
    expect(screen.getByText('basic checking')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Limited checking/ })).toBeNull();
  });

  it('a built-in with its grammar shows neither', async () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(LITE_DOC, 'lite.xml', null, null));
    await waitFor(() => expect(api.active?.grammar).toBeDefined());
    expect(screen.queryByText('basic checking')).toBeNull();
    expect(screen.queryByRole('button', { name: /Limited checking/ })).toBeNull();
  });
});
