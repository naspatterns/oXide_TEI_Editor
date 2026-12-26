/**
 * Schema intake — the user-facing upload paths (v0.3.2).
 *
 * Drives the real provider stack (Schema + Workspace + Editor + Toast +
 * SchemaIntake) through the same calls the toolbar button, drag & drop,
 * File › Open and the file tree make.
 */
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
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
import { useActiveSchema } from '../src/hooks/useActiveSchema';
import { StatusBar } from '../src/components/Layout/StatusBar';
import { CursorProvider } from '../src/store/CursorContext';
import type { SchemaInfo } from '../src/types/schema';
import { setLocale } from '../src/i18n/i18n';

// These tests assert the KOREAN messages: select that locale explicitly
// (v0.8.0 — English is the default UI language).
beforeEach(() => setLocale('ko'));

// No IndexedDB in jsdom — persistence is covered by the pure list tests.
vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => undefined),
}));

afterEach(cleanup);

const RNG = 'http://relaxng.org/ns/structure/1.0';
const POEM_RNG = `<grammar xmlns="${RNG}">
  <start><ref name="poem"/></start>
  <define name="poem"><element name="poem"><oneOrMore><ref name="line"/></oneOrMore></element></define>
  <define name="line"><element name="line"><text/></element></define>
</grammar>`;
const poemDoc = (n: number) =>
  `<?xml-model href="../schema/poem.rng" type="application/xml" schematypens="${RNG}"?>\n<poem><line>${n}</line></poem>`;
const LITE_DOC = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>x</p></body></text></TEI>`;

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
      <StatusBar />
    </Wrapper>,
  );
  return api;
}

describe('loading a schema file', () => {
  it('registers it, assigns it to the active document and says what was loaded', async () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(LITE_DOC, 'doc.xml', null, null));

    let info: SchemaInfo | null = null;
    await act(async () => {
      info = await api.intake.loadSchemaText(POEM_RNG, 'poem.rng');
    });

    expect(info!.id).toBe('custom_poem');
    expect(api.schema.schemasById['custom_poem']).toBeDefined();
    expect(api.editor.getActiveDocument()?.schemaId).toBe('custom_poem');
    expect(await screen.findByText(/스키마를 불러왔습니다: poem — 요소 2개/)).toBeTruthy();
  });

  it('explains a wrong file in a dialog and registers nothing', async () => {
    const api = mount();

    let info: SchemaInfo | null = {} as SchemaInfo;
    await act(async () => {
      info = await api.intake.loadSchemaText(LITE_DOC, 'TSP17.xml');
    });

    expect(info).toBeNull();
    expect(await screen.findByText(/스키마가 아니라 TEI 문서입니다/)).toBeTruthy();
    expect(Object.keys(api.schema.schemasById).some((id) => id.startsWith('custom_'))).toBe(false);
    // The dialog can be dismissed (no native alert()).
    fireEvent.click(screen.getByText('확인')); // the UI language here is Korean
    expect(screen.queryByText(/스키마가 아니라 TEI 문서입니다/)).toBeNull();
  });

  it('the file dialog input accepts any file (content decides)', () => {
    mount();
    const input = screen.getByTestId('schema-file-input') as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.getAttribute('accept')).toBeNull();
  });
});

describe('a document that declares a project schema', () => {
  it('is checked for well-formedness only until the schema is loaded', async () => {
    const api = mount();
    act(() => {
      api.intake.openDocument(poemDoc(1), 'p1.xml', null, null);
    });

    expect(api.editor.getActiveDocument()?.schemaId).toBe('custom_poem');
    // Not TEI Lite (that buried such documents in false errors), not the
    // previous tab's schema: no schema.
    expect(api.active).toBeNull();
    // Once the stored schemas are restored (none here) — never before (v0.6.3).
    expect(await screen.findByText(/poem\.rng 불러오지 않음 — 클릭해서 불러오기/)).toBeTruthy();
    // The editor's first lint pass (no editor in this test; v0.7.1 shows
    // "Checking…" until there is one).
    act(() => api.editor.setErrors([]));
    expect(screen.getByText(/정형 \(스키마 검사 없음\)/)).toBeTruthy(); // Korean UI here
  });

  it('loading the file once attaches it to EVERY open document that declares it', async () => {
    const api = mount();
    act(() => {
      api.intake.openDocument(poemDoc(1), 'p1.xml', null, null);
      api.intake.openDocument(poemDoc(2), 'p2.xml', null, null);
      api.intake.openDocument(LITE_DOC, 'other.xml', null, null);
    });

    await act(async () => {
      await api.intake.loadSchemaText(POEM_RNG, 'poem.rng', { assign: 'auto' });
    });

    const docs = api.editor.multiTabState.openDocuments;
    expect(docs.filter((d) => d.schemaId === 'custom_poem').map((d) => d.fileName)).toEqual([
      'p1.xml',
      'p2.xml',
    ]);
    // 'auto' leaves an unrelated active document alone when others declare it.
    expect(docs.find((d) => d.fileName === 'other.xml')?.schemaId).toBe('tei_lite');
    expect(await screen.findByText(/열린 문서 2개에 적용/)).toBeTruthy();

    act(() => api.editor.setActiveTab(docs.find((d) => d.fileName === 'p2.xml')!.id));
    await waitFor(() => expect(api.active?.id).toBe('custom_poem'));
    expect(screen.queryByText(/not loaded/)).toBeNull();
  });
});

describe('a .rng handed over as a document (File › Open, drop, file tree)', () => {
  it('asks first, and "use as schema" loads it instead of opening a tab', async () => {
    const api = mount();
    const before = api.editor.multiTabState.openDocuments.length;

    let opened = true;
    act(() => {
      opened = api.intake.openDocument(POEM_RNG, 'poem.rng', null, null);
    });
    expect(opened).toBe(false);
    expect(api.editor.multiTabState.openDocuments.length).toBe(before);

    await act(async () => {
      fireEvent.click(screen.getByText('스키마로 사용'));
    });

    await waitFor(() => expect(api.schema.schemasById['custom_poem']).toBeDefined());
    expect(api.editor.multiTabState.openDocuments.length).toBe(before);
  });

  it('"open as document" still lets the schema itself be edited', () => {
    const api = mount();
    const before = api.editor.multiTabState.openDocuments.length;

    act(() => {
      api.intake.openDocument(POEM_RNG, 'poem.rng', null, null);
    });
    act(() => {
      fireEvent.click(screen.getByText('문서로 열기'));
    });

    expect(api.editor.multiTabState.openDocuments.length).toBe(before + 1);
    expect(api.editor.getActiveDocument()?.fileName).toBe('poem.rng');
    expect(api.schema.schemasById['custom_poem']).toBeUndefined();
  });
});

describe('one prompt at a time (v0.6.2 #13)', () => {
  it('a dropped schema plus a document declaring an unusable schema: the notice first, then the question', async () => {
    const api = mount();
    const xsdDoc = `<?xml-model href="doc.xsd" type="application/xml" schematypens="http://www.w3.org/2001/XMLSchema"?>\n<doc/>`;
    act(() => {
      api.intake.openDocument(POEM_RNG, 'poem.rng', null, null); // asks "use as schema?"
      api.intake.openDocument(xsdDoc, 'doc.xml', null, null); // explains the XSD
    });
    await waitFor(() => expect(screen.getAllByRole('alertdialog')).toHaveLength(1));
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('스키마 알림');

    // One Escape answers only the notice — it must not also pick
    // "open as document" for the schema.
    const tabs = api.editor.multiTabState.openDocuments.length;
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.getByRole('alertdialog')).toHaveAccessibleName('RELAX NG 스키마'),
    );
    expect(api.editor.multiTabState.openDocuments).toHaveLength(tabs);
  });
});
