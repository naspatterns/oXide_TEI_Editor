/**
 * Stored custom schemas say what happened to them (v0.6.3, plan R3 item 2).
 *
 * Bugs reproduced first:
 *  - a stored schema that failed to restore (e.g. a v0.5.x copy of a
 *    multi-file schema, now rejected as needs-includes) was invisible but kept
 *    one of the 8 storage slots;
 *  - storing a 9th schema evicted the oldest silently;
 *  - a failed save was ignored (the schema was gone after a reload);
 *  - two tabs storing at the same time lost one schema (get / get / set / set);
 *  - a stored copy beat a CHANGED workspace file of the same name (editor
 *    open path and batch validation);
 *  - "X.rng not loaded" flashed before the stored schemas were restored.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  render,
  screen,
  cleanup,
  act,
  waitFor,
  fireEvent,
  renderHook,
} from '@testing-library/react';
import { SchemaProvider } from '../src/store/SchemaContext';
import { EditorProvider } from '../src/store/EditorContext';
import { CursorProvider } from '../src/store/CursorContext';
import { ToastProvider } from '../src/components/Toast/Toast';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import {
  useSchemaIntake,
  type SchemaIntakeContextValue,
} from '../src/components/SchemaIntake/useSchemaIntake';
import { StatusBar } from '../src/components/Layout/StatusBar';
import { SchemaSelector } from '../src/components/Toolbar/SchemaSelector';
import { useEditor, type EditorContextValue } from '../src/store/useEditor';
import { useSchema, type SchemaContextValue } from '../src/store/useSchema';
import { useActiveSchema } from '../src/hooks/useActiveSchema';
import {
  loadStoredSchemas,
  MAX_STORED_SCHEMAS,
  type StoredSchema,
} from '../src/schema/customSchemaStore';
import { schemaEngine } from '../src/schema/SchemaEngine';
import { schemaSourceFingerprint } from '../src/utils/contentFingerprint';
import type { SchemaInfo } from '../src/types/schema';
import type { FileTreeNode } from '../src/types/workspace';

// In-memory IndexedDB stand-in. `update` is one atomic read-modify-write,
// like the readwrite transaction idb-keyval runs; `get`/`set` yield between
// read and write, which is what let two tabs overwrite each other.
const idb = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  failWrites: false,
  holdGet: null as Promise<void> | null,
}));
vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async (k: string) => {
    if (idb.holdGet) await idb.holdGet;
    await new Promise((r) => setTimeout(r, 0));
    return idb.data.get(k);
  }),
  set: vi.fn(async (k: string, v: unknown) => {
    await new Promise((r) => setTimeout(r, 0));
    if (idb.failWrites) throw new DOMException('QuotaExceededError');
    idb.data.set(k, JSON.parse(JSON.stringify(v)));
  }),
  del: vi.fn(async (k: string) => {
    idb.data.delete(k);
  }),
  keys: vi.fn(async () => [...idb.data.keys()]),
  update: vi.fn(async (k: string, updater: (old: unknown) => unknown) => {
    await new Promise((r) => setTimeout(r, 0));
    if (idb.failWrites) throw new DOMException('QuotaExceededError');
    idb.data.set(k, JSON.parse(JSON.stringify(updater(idb.data.get(k)))));
  }),
}));

// The open folder (SchemaIntake reads only `state.fileTree`).
const ws = vi.hoisted(() => ({ state: { fileTree: [] as unknown[] } }));
vi.mock('../src/store/useWorkspace', () => ({ useWorkspace: () => ws }));

const STORE_KEY = 'tei-editor-custom-schemas';

beforeEach(() => {
  idb.data.clear();
  idb.failWrites = false;
  idb.holdGet = null;
  ws.state.fileTree = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RNG = 'http://relaxng.org/ns/structure/1.0';
const noteRng = (el: string) =>
  `<grammar xmlns="${RNG}"><start><element name="${el}"><text/></element></start></grammar>`;
const POEM_V1 = `<grammar xmlns="${RNG}"><start><element name="poem"><oneOrMore><element name="line"><text/></element></oneOrMore></element></start></grammar>`;
const POEM_V2 = `<grammar xmlns="${RNG}"><start><element name="poem"><oneOrMore><element name="stanza"><text/></element></oneOrMore></element></start></grammar>`;
const MODULAR = `<grammar xmlns="${RNG}"><include href="parts.rng"/><start><ref name="x"/></start></grammar>`;
const poemDoc = `<?xml-model href="poem.rng" type="application/xml" schematypens="${RNG}"?>\n<poem><stanza>1</stanza></poem>`;

function record(id: string, rngXml: string, savedAt = 1): StoredSchema {
  const name = id.replace(/^custom_/, '');
  return { id, name, fileName: `${name}.rng`, rngXml, savedAt };
}

interface Api {
  intake: SchemaIntakeContextValue;
  editor: EditorContextValue;
  schema: SchemaContextValue;
  active: SchemaInfo | null;
}

function mount() {
  const api = {} as Api;
  function Probe() {
    api.intake = useSchemaIntake();
    api.editor = useEditor();
    api.schema = useSchema();
    api.active = useActiveSchema();
    return null;
  }
  render(
    <ToastProvider>
      <SchemaProvider>
        <EditorProvider>
          <CursorProvider>
            <SchemaIntakeProvider>
              <Probe />
              <SchemaSelector />
              <StatusBar />
            </SchemaIntakeProvider>
          </CursorProvider>
        </EditorProvider>
      </SchemaProvider>
    </ToastProvider>,
  );
  return api;
}

describe('a stored schema that cannot be restored', () => {
  it('is listed with its reason and can be removed (frees its slot)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    idb.data.set(STORE_KEY, [
      record('custom_modular', MODULAR),
      record('custom_note', noteRng('note')),
    ]);
    const api = mount();
    await waitFor(() => expect(api.schema.customSchemasRestored).toBe(true));
    expect(api.schema.schemasById['custom_note']).toBeDefined();
    expect(api.schema.unrestoredSchemas.map((s) => s.id)).toEqual(['custom_modular']);

    // Counted and listed in the manager.
    fireEvent.click(screen.getByRole('button', { name: 'Manage uploaded schemas (2)' }));
    const item = screen.getByTestId('unrestored-schema');
    expect(item).toHaveTextContent('could not be restored');
    expect(item).toHaveTextContent(/includes other files that were not stored/);

    fireEvent.click(screen.getByRole('button', { name: 'Remove schema modular' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(async () =>
      expect((await loadStoredSchemas()).map((s) => s.id)).toEqual(['custom_note']),
    );
    expect(api.schema.unrestoredSchemas).toEqual([]);
  });
});

describe('saving a schema reports the outcome', () => {
  it('the 9th schema names the one that was dropped', async () => {
    const stored = Array.from({ length: MAX_STORED_SCHEMAS }, (_, i) =>
      record(`custom_s${i}`, noteRng(`s${i}`), 100 - i),
    );
    idb.data.set(STORE_KEY, stored); // newest first: s0 … s7 (oldest)
    const api = mount();
    await waitFor(() => expect(api.schema.customSchemasRestored).toBe(true));
    await act(async () => {
      await api.intake.loadSchemaText(noteRng('ninth'), 'ninth.rng', { assign: 'none' });
    });
    expect(
      await screen.findByText(/s7 \(s7\.rng\) was removed from this browser's storage/),
    ).toBeInTheDocument();
    const ids = (await loadStoredSchemas()).map((s) => s.id);
    expect(ids).toHaveLength(MAX_STORED_SCHEMAS);
    expect(ids[0]).toBe('custom_ninth');
    expect(ids).not.toContain('custom_s7');
  });

  it('a failed save says the schema will be gone after a reload', async () => {
    const api = mount();
    await waitFor(() => expect(api.schema.customSchemasRestored).toBe(true));
    idb.failWrites = true;
    await act(async () => {
      await api.intake.loadSchemaText(noteRng('note'), 'note.rng', { assign: 'none' });
    });
    expect(
      await screen.findByText(/could not be saved in this browser's storage/),
    ).toBeInTheDocument();
    expect(api.schema.schemasById['custom_note']).toBeDefined(); // still usable now
  });
});

describe('two tabs storing schemas at the same time', () => {
  it('keeps both (one atomic read-modify-write per save)', async () => {
    // Two page instances = two copies of the module, each with its own queue.
    vi.resetModules();
    const tabA = await import('../src/schema/customSchemaStore');
    vi.resetModules();
    const tabB = await import('../src/schema/customSchemaStore');
    expect(tabA).not.toBe(tabB);
    await Promise.all([
      tabA.saveStoredSchema({ id: 'custom_a', name: 'a', fileName: 'a.rng', rngXml: noteRng('a') }),
      tabB.saveStoredSchema({ id: 'custom_b', name: 'b', fileName: 'b.rng', rngXml: noteRng('b') }),
    ]);
    expect((await loadStoredSchemas()).map((s) => s.id).sort()).toEqual(['custom_a', 'custom_b']);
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

describe('a changed workspace file beats the stored copy of the same name', () => {
  it('editor open path: the folder file is loaded when its content differs', async () => {
    idb.data.set(STORE_KEY, [record('custom_poem', POEM_V1)]);
    ws.state.fileTree = [fakeFile('poem.rng', POEM_V2), fakeFile('a.xml', poemDoc)];
    const api = mount();
    await waitFor(() => expect(api.schema.schemasById['custom_poem']).toBeDefined());
    expect(api.schema.schemasById['custom_poem'].sourceFingerprint).toBe(
      schemaSourceFingerprint(POEM_V1),
    );

    act(() => {
      api.intake.openDocument(poemDoc, 'a.xml', null, 'a.xml');
    });
    await waitFor(() =>
      expect(api.schema.schemasById['custom_poem'].sourceFingerprint).toBe(
        schemaSourceFingerprint(POEM_V2),
      ),
    );
    expect(api.active?.elementMap.has('stanza')).toBe(true);
  });

  it('an identical workspace file does not reload anything', async () => {
    idb.data.set(STORE_KEY, [record('custom_poem', POEM_V2)]);
    ws.state.fileTree = [fakeFile('poem.rng', POEM_V2), fakeFile('a.xml', poemDoc)];
    const api = mount();
    await waitFor(() => expect(api.schema.schemasById['custom_poem']).toBeDefined());
    const before = api.schema.schemasById['custom_poem'];
    const spy = vi.spyOn(schemaEngine, 'loadCustomRng');
    act(() => {
      api.intake.openDocument(poemDoc, 'a.xml', null, 'a.xml');
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(spy).not.toHaveBeenCalled();
    expect(api.schema.schemasById['custom_poem']).toBe(before);
  });
});

describe('no "not loaded" flash while stored schemas are restoring', () => {
  it('says "Restoring stored schemas…" until the restore has finished', async () => {
    let release!: () => void;
    idb.holdGet = new Promise<void>((r) => (release = r));
    idb.data.set(STORE_KEY, [record('custom_poem', POEM_V2)]);
    const api = mount();
    act(() => {
      api.intake.openDocument(poemDoc, 'a.xml', null, null);
    });
    expect(screen.getByTestId('statusbar-verdict')).toHaveTextContent('Restoring stored schemas…');
    expect(screen.queryByText(/not loaded/)).toBeNull();
    await act(async () => {
      release();
    });
    await waitFor(() => expect(api.active?.id).toBe('custom_poem'));
    expect(screen.queryByText(/not loaded/)).toBeNull();
  });
});

// ─── batch validation (the other place the stored copy used to win) ───

describe('batch validation uses the changed workspace schema', () => {
  it('re-loads the folder file when the registered copy differs', async () => {
    const stale = await schemaEngine.loadCustomRng(POEM_V1, 'poem', 'poem.rng');
    const register = vi.fn();
    vi.resetModules();
    vi.doMock('../src/store/useWorkspace', () => ({
      useWorkspace: () => ({
        state: { fileTree: [fakeFile('poem.rng', POEM_V2), fakeFile('a.xml', poemDoc)] },
        batch: { running: false },
        startBatch: () => ({ token: 1, signal: new AbortController().signal }),
        reportBatchProgress: vi.fn(),
        finishBatch: finish,
      }),
    }));
    vi.doMock('../src/store/useSchema', () => ({
      useSchema: () => ({
        ensureSchema: vi.fn(async () => null),
        resolveSchema: (id: string) => (id === 'custom_poem' ? stale : null),
        registerCustomSchema: register,
        schematron: null,
      }),
    }));
    const finish = vi.fn();
    const { useBatchValidation } = await import('../src/hooks/useBatchValidation');
    const { result } = renderHook(() => useBatchValidation());
    await act(async () => {
      await result.current();
    });
    const [, results] = finish.mock.calls[0];
    // Validated against V2 (stanza): no errors. Against the stale V1 it would
    // report the unexpected <stanza>.
    expect(results).toHaveLength(1);
    expect(results[0].errors).toEqual([]);
    expect(results[0].checkingLevel).toBe('full');
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0][0].sourceFingerprint).toBe(schemaSourceFingerprint(POEM_V2));
    vi.doUnmock('../src/store/useWorkspace');
    vi.doUnmock('../src/store/useSchema');
  });
});
