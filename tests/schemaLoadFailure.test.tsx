/**
 * A built-in schema that FAILS to load (v0.5.1).
 *
 * Bug: useActiveSchema bridged "not in the registry yet" with the previously
 * resolved schema. When the TEI All load failed (lazy chunk not fetchable
 * offline) that bridge never ended, so a TEI All document was silently
 * validated and completed as TEI Lite. Now the registry records the failure,
 * the document resolves to NO schema (well-formedness only), the status bar
 * says so and offers a retry, and a successful retry resolves TEI All.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { schemaEngine } from '../src/schema/SchemaEngine';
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

const PI = (id: string) =>
  `<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/${id}.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>`;
const doc = (id: string) =>
  `<?xml version="1.0"?>\n${PI(id)}\n<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>x</p></body></text></TEI>`;

interface Api {
  editor: EditorContextValue;
  schema: SchemaContextValue;
  active: SchemaInfo | null;
}

/** Hands the hook values of every render to the test. */
function Probe({ onRender }: { onRender: (values: Api) => void }) {
  const editor = useEditor();
  const schema = useSchema();
  const active = useActiveSchema();
  onRender({ editor, schema, active });
  return null;
}

function mount() {
  const api = {} as Api;
  render(
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <CursorProvider>
              <SchemaIntakeProvider>
                <Probe onRender={(values) => Object.assign(api, values)} />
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

/** Make TEI All fail to load (as an offline chunk miss does); TEI Lite still loads. */
function failTeiAll() {
  const real = schemaEngine.loadBuiltin.bind(schemaEngine);
  return vi.spyOn(schemaEngine, 'loadBuiltin').mockImplementation(async (id: string) => {
    if (id === 'tei_all') throw new TypeError('Failed to fetch dynamically imported module');
    return real(id);
  });
}

describe('built-in schema load failure', () => {
  it('failure → no schema (not TEI Lite) → retry → TEI All', async () => {
    const spy = failTeiAll();
    const api = mount();

    act(() => api.editor.openFileAsTab(doc('tei_lite'), 'lite.xml', null, null));
    await waitFor(() => expect(api.active?.id).toBe('tei_lite'));

    act(() => api.editor.openFileAsTab(doc('tei_all'), 'all.xml', null, null));
    await waitFor(() => expect(api.schema.schemaLoadErrors.tei_all).toMatch(/Failed to fetch/));

    // The TEI All document is NOT validated as TEI Lite.
    expect(api.active).toBeNull();
    // The editor's first lint pass (no editor in this test; v0.7.1 shows
    // "Checking…" until there is one).
    act(() => api.editor.setErrors([]));
    expect(screen.getByText('Well-formed (not checked against a schema)')).toBeTruthy();
    const retry = screen.getByRole('button', {
      name: /TEI All could not be loaded — click to retry/,
    });
    // Exactly one toast, and no automatic retry loop.
    expect(await screen.findAllByText(/The TEI All schema could not be loaded/)).toHaveLength(1);
    const attempts = spy.mock.calls.filter(([id]) => id === 'tei_all').length;
    expect(attempts).toBe(1);

    // A failing retry keeps the failure and does not toast again.
    await act(async () => {
      fireEvent.click(retry);
    });
    await waitFor(() => expect(spy.mock.calls.filter(([id]) => id === 'tei_all')).toHaveLength(2));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /click to retry/ })).not.toBeDisabled(),
    );
    expect(api.active).toBeNull();
    expect(screen.getAllByText(/The TEI All schema could not be loaded/)).toHaveLength(1);

    // The network is back: the retry loads TEI All and clears the failure.
    spy.mockRestore();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /click to retry/ }));
    });
    await waitFor(() => expect(api.active?.id).toBe('tei_all'), { timeout: 15000 });
    expect(api.schema.schemaLoadErrors).toEqual({});
    expect(screen.queryByRole('button', { name: /click to retry/ })).toBeNull();
    expect(screen.getByText(/^TEI All \(\d+\)$/)).toBeTruthy();
  }, 30000);

  it('switching back to a TEI Lite tab still resolves TEI Lite', async () => {
    failTeiAll();
    const api = mount();

    act(() => api.editor.openFileAsTab(doc('tei_lite'), 'lite.xml', null, null));
    const liteTab = api.editor.multiTabState.activeDocumentId!;
    await waitFor(() => expect(api.active?.id).toBe('tei_lite'));
    act(() => api.editor.openFileAsTab(doc('tei_all'), 'all.xml', null, null));
    await waitFor(() => expect(api.schema.schemaLoadErrors.tei_all).toBeDefined());
    expect(api.active).toBeNull();

    act(() => api.editor.setActiveTab(liteTab));
    await waitFor(() => expect(api.active?.id).toBe('tei_lite'));
    expect(screen.queryByRole('button', { name: /click to retry/ })).toBeNull();
  });

  it('ensureSchema reports the failure as null and a later success clears it', async () => {
    const spy = failTeiAll();
    const api = mount();

    let result: SchemaInfo | null = {} as SchemaInfo;
    await act(async () => {
      result = await api.schema.ensureSchema('tei_all');
    });
    expect(result).toBeNull();
    expect(api.schema.schemaLoadErrors.tei_all).toBeDefined();
    expect(api.schema.resolveSchema('tei_all')).toBeNull();

    spy.mockRestore();
    await act(async () => {
      result = await api.schema.ensureSchema('tei_all');
    });
    expect(result!.id).toBe('tei_all');
    expect(api.schema.schemaLoadErrors.tei_all).toBeUndefined();
    expect(api.schema.resolveSchema('tei_all')?.id).toBe('tei_all');
  }, 30000);
});
