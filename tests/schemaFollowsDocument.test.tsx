/**
 * The schema follows the document (v0.6.3, plan R3 item 3).
 *
 * Bugs reproduced first:
 *  - editing the xml-model declaration of an open document changed nothing
 *    (the schema id was detected once, at open);
 *  - a schema chosen in the selector was lost by autosave recovery;
 *  - the detector missed `href` when it was not the first pseudo-attribute,
 *    and took a `<?xml-model?>` inside a comment for a declaration;
 *  - a relative schema reference fell back to ANY same-named file in the
 *    folder (basename only);
 *  - "no schema declared, TEI Lite assumed" was presented as fact.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { SchemaProvider } from '../src/store/SchemaContext';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { EditorProvider } from '../src/store/EditorContext';
import { CursorProvider } from '../src/store/CursorContext';
import { ToastProvider } from '../src/components/Toast/Toast';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import { StatusBar } from '../src/components/Layout/StatusBar';
import { SchemaSelector } from '../src/components/Toolbar/SchemaSelector';
import { useEditor, type EditorContextValue } from '../src/store/useEditor';
import { useSchema, type SchemaContextValue } from '../src/store/useSchema';
import { useActiveSchema } from '../src/hooks/useActiveSchema';
import {
  detectSchemaDeclarations,
  detectSchemaIdFromContent,
  relativeWorkspaceHref,
  schemaHrefForDocument,
  xmlModelDeclarationEdit,
} from '../src/utils/schemaDetector';
import { findSchemaNode } from '../src/file/workspaceSchema';
import { autosavedDocumentOf, recoverDocuments, recoveredDocument } from '../src/file/recovery';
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

const RNG_NS = 'http://relaxng.org/ns/structure/1.0';
const ALL_PI = `<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_all.rng" type="application/xml" schematypens="${RNG_NS}"?>`;
const LITE_PI = `<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_lite.rng" type="application/xml" schematypens="${RNG_NS}"?>`;
const BODY = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>x</p></body></text></TEI>`;

describe('detector', () => {
  it('finds href when it is not the first pseudo-attribute', () => {
    const doc = `<?xml version="1.0"?>\n<?xml-model type="application/xml" schematypens="${RNG_NS}" href="tei_all.rng"?>\n${BODY}`;
    expect(detectSchemaIdFromContent(doc)).toBe('tei_all');
  });

  it('ignores a declaration inside a comment, and one after the root start tag', () => {
    expect(
      detectSchemaIdFromContent(`<!-- <?xml-model href="tei_all.rng"?> -->\n${BODY}`),
    ).toBeNull();
    expect(detectSchemaIdFromContent(`${BODY}\n<?xml-model href="tei_all.rng"?>`)).toBeNull();
    // A real one after a comment still counts.
    expect(
      detectSchemaIdFromContent(
        `<!-- old: tei_lite -->\n<?xml-model href="tei_all.rng"?>\n${BODY}`,
      ),
    ).toBe('tei_all');
  });

  it('an href without .rng counts as RELAX NG when schematypens says so', () => {
    expect(
      detectSchemaIdFromContent(
        `<?xml-model href="schema/project" schematypens="${RNG_NS}"?>${BODY}`,
      ),
    ).toBe('custom_project');
  });

  it('records where each declaration is', () => {
    const doc = `<?xml version="1.0"?>\n${ALL_PI}\n${BODY}`;
    const [d] = detectSchemaDeclarations(doc);
    expect(doc.slice(d.from, d.to)).toBe(ALL_PI);
  });

  it('a relative reference is resolved by path only — no same-name guess', () => {
    const file = (path: string): FileTreeNode => ({
      name: path.split('/').pop()!,
      path,
      type: 'file',
      handle: {} as FileSystemHandle,
    });
    const tree = [file('schema/proj.rng'), file('texts/a.xml')];
    // texts/proj.rng does not exist; schema/proj.rng is a different file.
    expect(findSchemaNode(tree, 'texts/a.xml', 'proj.rng')).toBeNull();
    expect(findSchemaNode(tree, 'texts/a.xml', '../schema/proj.rng')?.path).toBe('schema/proj.rng');
    // A URL (or a document outside the folder) still uses the unique name.
    expect(findSchemaNode(tree, 'texts/a.xml', 'https://example.org/proj.rng')?.path).toBe(
      'schema/proj.rng',
    );
    expect(findSchemaNode(tree, null, 'proj.rng')?.path).toBe('schema/proj.rng');
  });
});

describe('write to document', () => {
  it('replaces the existing RELAX NG declaration', () => {
    const doc = `<?xml version="1.0"?>\n${LITE_PI}\n${BODY}`;
    const edit = xmlModelDeclarationEdit(
      doc,
      'http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_all.rng',
    );
    const next = doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to);
    expect(detectSchemaIdFromContent(next)).toBe('tei_all');
    expect(detectSchemaDeclarations(next)).toHaveLength(1);
  });

  it('inserts after the XML declaration, or at the start', () => {
    for (const doc of [`<?xml version="1.0" encoding="UTF-8"?>\n${BODY}`, BODY]) {
      const edit = xmlModelDeclarationEdit(doc, 'my%20schema.rng');
      expect(edit.from).toBe(edit.to);
      const next = doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to);
      expect(detectSchemaIdFromContent(next)).toBe('custom_my schema');
      expect(next.startsWith('<?xml')).toBe(true);
    }
  });

  it('the href: official URL, path relative to the document, or the file name', () => {
    expect(schemaHrefForDocument('tei_all', null, null)).toMatch(/tei_all\.rng$/);
    expect(relativeWorkspaceHref('texts/vol1/a.xml', 'schema/p.rng')).toBe('../../schema/p.rng');
    expect(relativeWorkspaceHref('a.xml', 'p.rng')).toBe('p.rng');
    expect(
      schemaHrefForDocument(
        'custom_p',
        { name: 'p', sourceFileName: 'p.rng', workspacePath: 'schema/p.rng' },
        'texts/a.xml',
      ),
    ).toBe('../schema/p.rng');
    expect(schemaHrefForDocument('custom_p', { name: 'p', sourceFileName: 'my p.rng' }, null)).toBe(
      'my%20p.rng',
    );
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
                <SchemaSelector />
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

describe('re-detection while editing', () => {
  it('follows an edited xml-model declaration (and its removal)', () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(`${LITE_PI}\n${BODY}`, 'a.xml', null, null));
    expect(api.editor.getActiveDocument()?.schemaId).toBe('tei_lite');
    expect(api.editor.getActiveDocument()?.schemaSource).toBe('declared');

    act(() => api.editor.setContent(`${ALL_PI}\n${BODY}`));
    expect(api.editor.getActiveDocument()?.schemaId).toBe('tei_all');

    act(() => api.editor.setContent(BODY));
    expect(api.editor.getActiveDocument()?.schemaId).toBe('tei_lite');
    expect(api.editor.getActiveDocument()?.schemaSource).toBe('default');

    const id = api.editor.getActiveDocument()!.id;
    act(() => api.editor.updateTabContent(id, `<?xml-model href="poem.rng"?>\n<poem/>`));
    expect(api.editor.getActiveDocument()?.schemaId).toBe('custom_poem');
  });

  it('a schema the user chose is not overwritten by re-detection', () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(`${LITE_PI}\n${BODY}`, 'a.xml', null, null));
    const id = api.editor.getActiveDocument()!.id;
    act(() => api.editor.setDocumentSchemaId(id, 'tei_all'));
    expect(api.editor.getActiveDocument()?.schemaSource).toBe('user');
    act(() => api.editor.setContent(`${LITE_PI}\n${BODY.replace('x', 'xy')}`));
    expect(api.editor.getActiveDocument()?.schemaId).toBe('tei_all');
  });

  it('nothing declared: TEI Lite is shown as an assumption', async () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(BODY, 'a.xml', null, null));
    expect(api.editor.getActiveDocument()?.schemaSource).toBe('default');
    await waitFor(() => expect(api.active?.id).toBe('tei_lite'));
    expect(screen.getByTestId('statusbar-schema')).toHaveTextContent(
      'TEI Lite (140) — assumed, none declared',
    );

    act(() => api.editor.setContent(`${LITE_PI}\n${BODY}`));
    expect(screen.getByTestId('statusbar-schema')).toHaveTextContent(/^TEI Lite \(140\)$/);
  });

  it('"Write to document" declares the chosen schema in the editor text', async () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(`<?xml version="1.0"?>\n${BODY}`, 'a.xml', null, null));
    const doc = api.editor.getActiveDocument()!;
    // A real view stands in for the editor (the button edits through it, so
    // the change is one undoable step).
    const view = new EditorView({
      state: EditorState.create({ doc: doc.content }),
      dispatch: (tr, v) => {
        v.update([tr]);
        if (tr.docChanged) api.editor.setContent(v.state.doc.toString());
      },
    });
    api.editor.editorViewRef.current = view;
    act(() => api.editor.setDocumentSchemaId(doc.id, 'tei_all'));
    const button = await screen.findByTestId('write-schema-declaration');
    act(() => fireEvent.click(button));
    expect(detectSchemaIdFromContent(view.state.doc.toString())).toBe('tei_all');
    expect(api.editor.getActiveDocument()?.schemaId).toBe('tei_all');
    // Declared now: the document follows its declaration again; nothing to write.
    expect(api.editor.getActiveDocument()?.schemaSource).toBe('declared');
    expect(screen.queryByTestId('write-schema-declaration')).toBeNull();
    view.destroy();
  });
});

describe('autosave keeps a schema the user chose', () => {
  it('recovery restores the choice, and re-persists it', async () => {
    const opened: unknown[] = [];
    let persisted: unknown[] = [];
    const saved = {
      fileName: 'a.xml',
      content: BODY,
      schemaId: 'tei_all',
      schemaSource: 'user' as const,
    };
    await recoverDocuments([saved], {
      open: (d) => opened.push(d),
      dirtySnapshot: () => [],
      persist: async (snapshot) => {
        persisted = snapshot;
        return true;
      },
    });
    expect(persisted).toEqual([saved]);
  });

  it('the snapshot carries a user choice only; recovery re-detects the rest', () => {
    expect(
      autosavedDocumentOf({
        fileName: 'a.xml',
        content: BODY,
        schemaId: 'tei_all',
        schemaSource: 'user',
      }),
    ).toEqual({ fileName: 'a.xml', content: BODY, schemaId: 'tei_all', schemaSource: 'user' });
    expect(
      autosavedDocumentOf({
        fileName: 'a.xml',
        content: BODY,
        schemaId: 'tei_lite',
        schemaSource: 'default',
      }),
    ).toEqual({ fileName: 'a.xml', content: BODY });

    const chosen = recoveredDocument({
      fileName: 'a.xml',
      content: BODY,
      schemaId: 'tei_all',
      schemaSource: 'user',
    });
    expect([chosen.schemaId, chosen.schemaSource, chosen.isDirty]).toEqual([
      'tei_all',
      'user',
      true,
    ]);
    const declared = recoveredDocument({ fileName: null, content: `${ALL_PI}\n${BODY}` });
    expect([declared.fileName, declared.schemaId, declared.schemaSource]).toEqual([
      'Recovered.xml',
      'tei_all',
      'declared',
    ]);
    const assumed = recoveredDocument({ fileName: 'b.xml', content: BODY });
    expect([assumed.schemaId, assumed.schemaSource]).toEqual(['tei_lite', 'default']);
  });
});
