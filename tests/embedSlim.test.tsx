/**
 * The slim embed build (v0.11.1) has no built-in TEI schemas. Without a
 * host schema a document is checked for well-formedness only and every
 * surface says so: no load, no failure toast, no "loading" for ever, never
 * the previous document's schema; a host asking for a built-in schema gets
 * `schema-error`. (The build itself: tests/embedBuild.test.ts, e2e
 * embedPolish.spec.ts.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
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
import {
  __setBuiltinSchemasIncludedForTests,
  builtinSchemasIncluded,
  IS_EMBED_SLIM,
  notInThisBuild,
} from '../src/schema/buildFlags';
import { loadHostDocumentWith, type HostDocumentDeps } from '../src/embed/hostDocument';
import { HostLoadError } from '../src/components/SchemaIntake/useSchemaIntake';
import { isBuiltinSchemaId } from '../src/utils/schemaDetector';
import type { SchemaInfo } from '../src/types/schema';

vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => undefined),
}));

beforeEach(() => __setBuiltinSchemasIncludedForTests(false));
afterEach(() => {
  cleanup();
  __setBuiltinSchemasIncludedForTests(true);
  vi.restoreAllMocks();
});

const RNG =
  '<grammar xmlns="http://relaxng.org/ns/structure/1.0"><start><element name="a"><empty/></element></start></grammar>';

interface Api {
  editor: EditorContextValue;
  schema: SchemaContextValue;
  active: SchemaInfo | null;
}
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

describe('build flags', () => {
  it('not slim outside the slim build; the test switch', () => {
    expect(IS_EMBED_SLIM).toBe(false);
    expect(builtinSchemasIncluded()).toBe(false); // switched in beforeEach
    expect(notInThisBuild('X').message).toBe('X is not part of this build (slim embed build)');
    expect(isBuiltinSchemaId('tei_lite')).toBe(true);
    expect(isBuiltinSchemaId('tei_all')).toBe(true);
    expect(isBuiltinSchemaId('custom_x')).toBe(false);
    expect(isBuiltinSchemaId('toString')).toBe(false);
    expect(isBuiltinSchemaId(undefined)).toBe(false);
  });
});

describe('slim: a document without a host schema', () => {
  it('nothing is loaded, nothing failed; well-formedness only, said so', async () => {
    const load = vi.spyOn(schemaEngine, 'loadBuiltin');
    const api = mount();
    expect(await act(() => api.schema.ensureSchema('tei_lite'))).toBeNull();
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(load).not.toHaveBeenCalled();
    expect(api.schema.schemaLoadErrors).toEqual({});
    expect(api.active).toBeNull();
    expect(screen.getByTestId('statusbar-not-in-build')).toHaveTextContent(
      'TEI Lite is not in this build',
    );
    // Not "Loading schema…" for ever; after the first lint pass (no editor
    // here): well-formed, not checked against a schema.
    expect(screen.getByTestId('statusbar-verdict')).not.toHaveAttribute('data-level', 'pending');
    act(() => api.editor.setErrors([]));
    await waitFor(() =>
      expect(screen.getByTestId('statusbar-verdict')).toHaveAttribute('data-level', 'none'),
    );
    // No error toast ("could not be loaded") either.
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it('never the previous document’s schema', async () => {
    const api = mount();
    const custom = await schemaEngine.loadCustomRng(RNG, 'mine', 'mine.rng');
    act(() => api.schema.registerCustomSchema(custom));
    let first = '';
    act(() => {
      first = api.editor.openFileAsTab('<a/>', 'a.xml');
      api.editor.setDocumentSchemaId(first, custom.id, 'host');
    });
    await waitFor(() => expect(api.active?.id).toBe(custom.id));
    act(() => {
      api.editor.openFileAsTab('<TEI xmlns="http://www.tei-c.org/ns/1.0"/>', 'b.xml');
    });
    expect(api.active).toBeNull();
    expect(screen.getByTestId('statusbar-not-in-build')).toBeInTheDocument();
  });
});

describe('slim: host documents', () => {
  const deps = (): HostDocumentDeps => ({
    loadSchematron: vi.fn() as never,
    clearSchematron: vi.fn(),
    registerCustomSchema: vi.fn() as never,
    ensureSchema: vi.fn(async () => null) as never,
    openFileAsTab: vi.fn(() => 'doc1') as never,
    setDocumentSchemaId: vi.fn() as never,
  });

  it('a built-in schema is refused (schema-error), nothing changes', async () => {
    const d = deps();
    const p = loadHostDocumentWith(
      { text: '<a/>', name: 'a.xml', schema: { builtin: 'tei_lite' } },
      d,
    );
    await expect(p).rejects.toBeInstanceOf(HostLoadError);
    await expect(p).rejects.toMatchObject({ kind: 'schema', message: /not part of this build/ });
    expect(d.openFileAsTab).not.toHaveBeenCalled();
    expect(d.clearSchematron).not.toHaveBeenCalled();
  });

  it('its own RELAX NG schema works as in the default build', async () => {
    const d = deps();
    const r = await loadHostDocumentWith(
      { text: '<a/>', name: 'a.xml', schema: { relaxng: { text: RNG, fileName: 'mine.rng' } } },
      d,
    );
    expect(r.schemaId).toBe('custom_mine');
    expect(d.setDocumentSchemaId).toHaveBeenCalledWith('doc1', 'custom_mine', 'host');
  });
});
