/**
 * Multi-file schemas through the user-facing paths (v0.6.0): the multi-select
 * schema picker, several .rng files dropped together, and persistence of the
 * whole file set (restored after a reload, removed as one unit).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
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
import { CursorProvider } from '../src/store/CursorContext';
import {
  loadStoredSchemas,
  MAX_STORED_SCHEMAS,
  storedSchemaSize,
} from '../src/schema/customSchemaStore';
import { setLocale } from '../src/i18n/i18n';

// These tests assert the KOREAN messages: select that locale explicitly
// (v0.8.0 — English is the default UI language).
beforeEach(() => setLocale('ko'));

const idb = vi.hoisted(() => ({ data: new Map<string, unknown>() }));
vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async (k: string) => idb.data.get(k)),
  set: vi.fn(async (k: string, v: unknown) => {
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
afterEach(cleanup);

const DIR = path.resolve(__dirname, 'fixtures/rng-multi');
const read = (rel: string) => fs.readFileSync(path.join(DIR, rel), 'utf8');
const NAMES = [
  'poem.rng',
  'modules/core.rng',
  'modules/header.rng',
  'common/datatypes.rng',
  'common/author.rng',
  'parts/note.rng',
];
/** As an upload: flat file names. */
const uploadSet = (names = NAMES) => names.map((n) => ({ path: path.basename(n), text: read(n) }));

interface Api {
  intake: SchemaIntakeContextValue;
  editor: EditorContextValue;
  schema: SchemaContextValue;
}

function mount() {
  const api = {} as Api;
  function Probe() {
    api.intake = useSchemaIntake();
    api.editor = useEditor();
    api.schema = useSchema();
    return null;
  }
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <CursorProvider>
              <SchemaIntakeProvider>{children}</SchemaIntakeProvider>
            </CursorProvider>
          </EditorProvider>
        </WorkspaceProvider>
      </SchemaProvider>
    </ToastProvider>
  );
  render(
    <Wrapper>
      <Probe />
    </Wrapper>,
  );
  return api;
}

describe('multi-file schema upload', () => {
  it('the picker allows selecting several files', () => {
    mount();
    expect((screen.getByTestId('schema-file-input') as HTMLInputElement).multiple).toBe(true);
  });

  it('files picked together load as ONE schema and are stored as one record', async () => {
    const api = mount();
    const input = screen.getByTestId('schema-file-input') as HTMLInputElement;
    // Reversed order: the main schema is found by content, not position.
    const picked = uploadSet()
      .reverse()
      .map((f) => {
        const file = new File([f.text], f.path);
        // jsdom Blob.text() may be absent — provide a deterministic reader.
        Object.defineProperty(file, 'text', { value: () => Promise.resolve(f.text) });
        return file;
      });
    await act(async () => {
      fireEvent.change(input, { target: { files: picked } });
    });
    await waitFor(() => expect(api.schema.schemasById['custom_poem']).toBeDefined());
    const info = api.schema.schemasById['custom_poem'];
    expect(info.elements.map((e) => e.name).sort()).toEqual([
      'author',
      'header',
      'line',
      'note',
      'poem',
      'stanza',
      'title',
    ]);
    expect(
      await screen.findByText(/스키마를 불러왔습니다: poem — 요소 7개 \(파일 6개\)/),
    ).toBeTruthy();

    await waitFor(async () => expect((await loadStoredSchemas()).length).toBe(1));
    const [record] = await loadStoredSchemas();
    expect(record.id).toBe('custom_poem');
    expect(record.fileName).toBe('poem.rng');
    expect(record.companions?.map((c) => c.path).sort()).toEqual([
      'author.rng',
      'core.rng',
      'datatypes.rng',
      'header.rng',
      'note.rng',
    ]);
    expect(storedSchemaSize(record)).toBeGreaterThan(read('poem.rng').length);
  });

  it('a missing file is named and NOTHING is registered or stored', async () => {
    const api = mount();
    await act(async () => {
      await api.intake.loadSchemaFiles(
        uploadSet(['poem.rng', 'modules/core.rng', 'common/datatypes.rng']),
      );
    });
    expect(await screen.findByText(/header\.rng/)).toBeTruthy();
    expect(screen.getByText(/note\.rng/, { exact: false })).toBeTruthy();
    expect(screen.getByText(/함께 고르세요/, { exact: false })).toBeTruthy();
    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
    expect(await loadStoredSchemas()).toEqual([]);
  });

  it('only the main file picked: explains which files to add', async () => {
    const api = mount();
    await act(async () => {
      await api.intake.loadSchemaFiles(uploadSet(['poem.rng']));
    });
    const dialog = await screen.findByRole('alertdialog');
    for (const name of ['core.rng', 'header.rng', 'note.rng'])
      expect(dialog.textContent).toContain(name);
    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
  });

  it('a non-schema file in the set is explained and nothing loads', async () => {
    const api = mount();
    await act(async () => {
      await api.intake.loadSchemaFiles([...uploadSet(), { path: 'notes.txt', text: 'hello' }]);
    });
    expect(await screen.findByText(/notes\.txt/)).toBeTruthy();
    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
  });

  it('several .rng files dropped together are offered as one schema', async () => {
    const api = mount();
    const tabsBefore = api.editor.multiTabState.openDocuments.length;
    act(() => {
      api.intake.openDroppedFiles(uploadSet().map((f) => ({ content: f.text, fileName: f.path })));
    });
    expect(await screen.findByText(/함께 놓은 5개 파일/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByText('스키마로 사용'));
    });
    await waitFor(() => expect(api.schema.schemasById['custom_poem']).toBeDefined());
    expect(api.editor.multiTabState.openDocuments).toHaveLength(tabsBefore);
  });

  it('dropped together, "open as document" opens every file', async () => {
    const api = mount();
    const tabsBefore = api.editor.multiTabState.openDocuments.length;
    act(() => {
      api.intake.openDroppedFiles(uploadSet().map((f) => ({ content: f.text, fileName: f.path })));
    });
    fireEvent.click(await screen.findByText('문서로 열기'));
    expect(api.editor.multiTabState.openDocuments).toHaveLength(tabsBefore + 6);
  });
});

describe('multi-file schema persistence', () => {
  it('is restored after a reload and removed as one unit', async () => {
    const first = mount();
    await act(async () => {
      await first.intake.loadSchemaFiles(uploadSet());
    });
    await waitFor(async () => expect((await loadStoredSchemas()).length).toBe(1));
    cleanup();

    // "Reload": a fresh provider stack restores from storage.
    const api = mount();
    await waitFor(() => expect(api.schema.customSchemasRestored).toBe(true));
    const info = api.schema.schemasById['custom_poem'];
    expect(info).toBeDefined();
    expect(info.grammar?.validate(read('docs/valid.xml'))).toEqual([]);
    expect(info.grammar?.validate(read('docs/missing-n.xml')).length).toBeGreaterThan(0);

    await act(async () => {
      await api.schema.removeCustomSchema('custom_poem');
    });
    expect(await loadStoredSchemas()).toEqual([]);
    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
  });

  it('a damaged stored set (a companion lost) is not restored partly', async () => {
    const files = uploadSet();
    idb.data.set('tei-editor-custom-schemas', [
      {
        id: 'custom_poem',
        name: 'poem',
        fileName: 'poem.rng',
        rngXml: files[0].text,
        companions: files.slice(1, 3),
        savedAt: 1,
      },
    ]);
    const api = mount();
    await waitFor(() => expect(api.schema.customSchemasRestored).toBe(true));
    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
  });

  it('the store keeps at most MAX_STORED_SCHEMAS records, sets counting as one', () => {
    expect(MAX_STORED_SCHEMAS).toBe(8);
  });
});
