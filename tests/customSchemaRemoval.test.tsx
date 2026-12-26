/**
 * Removing an uploaded schema (v0.5.2).
 *
 * `removeCustomSchema` existed but nothing called it, so a wrong or outdated
 * schema could never be got rid of. Now the schema selector lists uploaded
 * schemas with a Remove control (confirmed); removal drops the registry entry
 * (with its grammar + embedded Schematron), the engine's parse cache and the
 * IndexedDB copy, and a document that used it falls into "not loaded" — never
 * onto another schema.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent, within } from '@testing-library/react';
import { SchemaProvider } from '../src/store/SchemaContext';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { EditorProvider } from '../src/store/EditorContext';
import { ToastProvider } from '../src/components/Toast/Toast';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import {
  useSchemaIntake,
  type SchemaIntakeContextValue,
} from '../src/components/SchemaIntake/useSchemaIntake';
import { useEditor, type EditorContextValue } from '../src/store/useEditor';
import { useSchema, type SchemaContextValue } from '../src/store/useSchema';
import { useActiveSchema } from '../src/hooks/useActiveSchema';
import { StatusBar } from '../src/components/Layout/StatusBar';
import { SchemaSelector } from '../src/components/Toolbar/SchemaSelector';
import { CursorProvider } from '../src/store/CursorContext';
import { schemaEngine } from '../src/schema/SchemaEngine';
import {
  loadStoredSchemas,
  removeStoredSchema,
  saveStoredSchema,
} from '../src/schema/customSchemaStore';
import type { SchemaInfo } from '../src/types/schema';

// In-memory IndexedDB stand-in (shared by the provider and the assertions).
const idb = vi.hoisted(() => ({ data: new Map<string, unknown>() }));
vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async (k: string) => idb.data.get(k)),
  set: vi.fn(async (k: string, v: unknown) => {
    // Structured-clone-ish: the store must not see later mutations.
    idb.data.set(k, JSON.parse(JSON.stringify(v)));
  }),
  del: vi.fn(async (k: string) => {
    idb.data.delete(k);
  }),
  keys: vi.fn(async () => [...idb.data.keys()]),
  // One atomic read-modify-write, like an IndexedDB readwrite transaction.
  update: vi.fn(async (k: string, updater: (old: unknown) => unknown) => {
    idb.data.set(k, JSON.parse(JSON.stringify(updater(idb.data.get(k)))));
  }),
}));

beforeEach(() => idb.data.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RNG = 'http://relaxng.org/ns/structure/1.0';
const SCH = 'http://purl.oclc.org/dsdl/schematron';
const POEM_RNG = `<grammar xmlns="${RNG}" xmlns:sch="${SCH}">
  <start><ref name="poem"/></start>
  <define name="poem"><element name="poem">
    <sch:pattern><sch:rule context="poem"><sch:assert test="line">A poem needs a line.</sch:assert></sch:rule></sch:pattern>
    <oneOrMore><ref name="line"/></oneOrMore></element></define>
  <define name="line"><element name="line"><text/></element></define>
</grammar>`;
const NOTE_RNG = `<grammar xmlns="${RNG}">
  <start><element name="note"><text/></element></start>
</grammar>`;
const poemDoc = `<?xml-model href="poem.rng" type="application/xml" schematypens="${RNG}"?>\n<poem><line>1</line></poem>`;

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
  const result = render(
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <CursorProvider>
              <SchemaIntakeProvider>
                <Probe />
                <SchemaSelector />
                <StatusBar />
              </SchemaIntakeProvider>
            </CursorProvider>
          </EditorProvider>
        </WorkspaceProvider>
      </SchemaProvider>
    </ToastProvider>,
  );
  return { api, unmount: result.unmount };
}

async function loadPoemSchema(api: Api) {
  await act(async () => {
    await api.intake.loadSchemaText(POEM_RNG, 'poem.rng');
  });
  await waitFor(async () =>
    expect((await loadStoredSchemas()).map((s) => s.id)).toContain('custom_poem'),
  );
}

describe('removing an uploaded schema from the schema selector', () => {
  it('confirms, then removes it from the registry and storage; the document falls to "not loaded"', async () => {
    const { api } = mount();
    act(() => {
      api.intake.openDocument(poemDoc, 'p.xml', null, null);
    });
    await loadPoemSchema(api);
    await waitFor(() => expect(api.active?.id).toBe('custom_poem'));
    expect(api.active?.grammar).toBeDefined();
    expect(api.active?.embeddedRules).toBeTruthy();

    // Keyboard/SR-reachable entry point, labelled with the count.
    fireEvent.click(screen.getByRole('button', { name: 'Manage uploaded schemas (1)' }));
    const list = screen.getByRole('dialog', { name: 'Uploaded schemas' });
    expect(within(list).getByText(/used by 1 open document/)).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: 'Remove schema poem' }));

    // Danger confirmation naming the schema; the list dialog is closed meanwhile.
    const confirm = screen.getByRole('alertdialog', { name: 'Remove schema?' });
    expect(confirm.textContent).toMatch(/Remove "poem" \(poem\.rng\)/);
    expect(confirm.textContent).toMatch(/1 open document uses it/);
    expect(screen.queryByRole('dialog', { name: 'Uploaded schemas' })).toBeNull();
    const removeBtn = within(confirm).getByRole('button', { name: 'Remove' });
    expect(removeBtn.className).toMatch(/dialog-danger/);

    const forget = vi.spyOn(schemaEngine, 'forgetCustom');
    await act(async () => {
      fireEvent.click(removeBtn);
    });

    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
    expect(forget).toHaveBeenCalledWith('custom_poem');
    await waitFor(async () => expect(await loadStoredSchemas()).toEqual([]));
    // The document keeps its declared schema id → well-formedness only.
    expect(api.editor.getActiveDocument()?.schemaId).toBe('custom_poem');
    expect(api.active).toBeNull();
    expect(screen.getByText(/poem\.rng not loaded — click to load/)).toBeTruthy();
    // Last one removed: the manager button and both dialogs are gone.
    expect(screen.queryByRole('button', { name: /Manage uploaded schemas/ })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Cancel keeps the schema and returns to the list', async () => {
    const { api } = mount();
    await loadPoemSchema(api);
    fireEvent.click(screen.getByRole('button', { name: /Manage uploaded schemas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove schema poem' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('dialog', { name: 'Uploaded schemas' })).toBeTruthy();
    expect(api.schema.schemasById['custom_poem']).toBeDefined();
    expect((await loadStoredSchemas()).map((s) => s.id)).toEqual(['custom_poem']);
  });

  it('stays removed after a reload (a fresh provider restores only what is stored)', async () => {
    const first = mount();
    await loadPoemSchema(first.api);
    await act(async () => {
      await first.api.intake.loadSchemaText(NOTE_RNG, 'note.rng');
    });
    await waitFor(async () => expect(await loadStoredSchemas()).toHaveLength(2));
    await act(async () => {
      await first.api.schema.removeCustomSchema('custom_poem');
    });
    first.unmount();

    const second = mount();
    await waitFor(() => expect(second.api.schema.customSchemasRestored).toBe(true));
    expect(second.api.schema.schemasById['custom_note']).toBeDefined();
    expect(second.api.schema.schemasById['custom_poem']).toBeUndefined();
  });

  it('a restore still running on start does not bring a just-removed schema back', async () => {
    await saveStoredSchema({
      id: 'custom_poem',
      name: 'poem',
      fileName: 'poem.rng',
      rngXml: POEM_RNG,
    });
    // Hold the restore's parse until the removal has happened.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = schemaEngine.loadCustomRng.bind(schemaEngine);
    vi.spyOn(schemaEngine, 'loadCustomRng').mockImplementation(async (...args) => {
      await gate;
      return real(...args);
    });

    const { api } = mount();
    await act(async () => {
      await api.schema.removeCustomSchema('custom_poem');
    });
    await act(async () => {
      release();
    });
    await waitFor(() => expect(api.schema.customSchemasRestored).toBe(true));
    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
    expect(await loadStoredSchemas()).toEqual([]);
  });

  it('re-uploading after a removal works again', async () => {
    const { api } = mount();
    await loadPoemSchema(api);
    await act(async () => {
      await api.schema.removeCustomSchema('custom_poem');
    });
    await loadPoemSchema(api);
    expect(api.schema.schemasById['custom_poem']?.grammar).toBeDefined();
  });

  it('built-in schemas cannot be removed', async () => {
    const { api } = mount();
    await waitFor(() => expect(api.schema.schemasById['tei_lite']).toBeDefined());
    await act(async () => {
      await api.schema.removeCustomSchema('tei_lite');
    });
    expect(api.schema.schemasById['tei_lite']).toBeDefined();
    // No manager entry point at all when nothing was uploaded.
    expect(screen.queryByRole('button', { name: /Manage uploaded schemas/ })).toBeNull();
  });

  it('Escape on the list closes it without removing anything', async () => {
    const { api } = mount();
    await loadPoemSchema(api);
    fireEvent.click(screen.getByRole('button', { name: /Manage uploaded schemas/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Uploaded schemas' })).toBeNull();
    expect(api.schema.schemasById['custom_poem']).toBeDefined();
  });
});

describe('schema store and engine cache', () => {
  it('a removal right after a save is not undone by the save (writes are serialized)', async () => {
    const save = saveStoredSchema({
      id: 'custom_a',
      name: 'a',
      fileName: 'a.rng',
      rngXml: NOTE_RNG,
    });
    const remove = removeStoredSchema('custom_a');
    await Promise.all([save, remove]);
    expect(await loadStoredSchemas()).toEqual([]);
  });

  it('forgetCustom drops the cached parse (and its grammar) for that id only', async () => {
    const a1 = await schemaEngine.loadCustomRng(NOTE_RNG, 'note');
    const b1 = await schemaEngine.loadCustomRng(POEM_RNG, 'poem');
    schemaEngine.forgetCustom('custom_note');
    expect(await schemaEngine.loadCustomRng(NOTE_RNG, 'note')).not.toBe(a1);
    expect(await schemaEngine.loadCustomRng(POEM_RNG, 'poem')).toBe(b1);
  });
});
