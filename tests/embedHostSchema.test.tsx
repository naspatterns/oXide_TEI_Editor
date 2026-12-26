/**
 * The host's schema wins (v0.11.0): over the document's own xml-model, also
 * after edits to it; shown as host-supplied; no schema controls offered.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { loadHostDocumentWith } from '../src/embed/hostDocument';
import type { SchemaInfo } from '../src/types/schema';

vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => undefined),
}));
afterEach(cleanup);

const LITE = 'http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_lite.rng';
const pi = (href: string) =>
  `<?xml-model href="${href}" schematypens="http://relaxng.org/ns/structure/1.0"?>\n`;
const RNG = `<element name="memo" xmlns="http://relaxng.org/ns/structure/1.0"><text/></element>`;

function mount() {
  const api = {} as {
    editor: EditorContextValue;
    schema: SchemaContextValue;
    active: SchemaInfo | null;
  };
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
  const activeDoc = () => {
    const { openDocuments, activeDocumentId } = api.editor.multiTabState;
    return openDocuments.find((d) => d.id === activeDocumentId)!;
  };
  const load = (text: string, schema?: 'rng' | 'tei_all') =>
    act(
      async () =>
        void (await loadHostDocumentWith(
          {
            text,
            name: 'memo.xml',
            ...(schema === 'rng'
              ? { schema: { relaxng: { text: RNG, fileName: 'memo.rng' } } }
              : schema
                ? { schema: { builtin: schema } }
                : {}),
          },
          { ...api.schema, ...api.editor },
        )),
    );
  return { api, activeDoc, load };
}

describe('a schema supplied by the host', () => {
  it('beats the declared TEI Lite, before and after edits to the declaration', async () => {
    const { api, activeDoc, load } = mount();
    await load(`${pi(LITE)}<memo>hi</memo>`, 'rng');
    await waitFor(() => expect(api.active?.id).toBe('custom_memo'));
    expect(activeDoc()).toMatchObject({ schemaId: 'custom_memo', schemaSource: 'host' });

    for (const text of [
      `${pi(LITE.replace('lite', 'all'))}<memo>hi</memo>`,
      `${pi('other-project.rng')}<memo>hi</memo>`,
      '<memo>no declaration</memo>',
    ]) {
      act(() => api.editor.setContent(text));
      expect(activeDoc()).toMatchObject({ schemaId: 'custom_memo', schemaSource: 'host' });
      expect(api.active?.id).toBe('custom_memo');
    }
    // Discarding the edits keeps it too.
    act(() => api.editor.resetTabContent(activeDoc().id, `${pi(LITE)}<memo>hi</memo>`));
    expect(activeDoc()).toMatchObject({
      schemaId: 'custom_memo',
      schemaSource: 'host',
      isDirty: false,
    });
  });

  it('is shown as host-supplied, with no "assumed" / "not loaded" and no schema controls', async () => {
    const { load } = mount();
    await load('<memo>nothing declared</memo>', 'rng');
    const chip = await screen.findByTestId('statusbar-schema');
    await waitFor(() => expect(chip).toHaveAttribute('data-source', 'host'));
    expect(chip).toHaveTextContent('memo (1)');
    expect(chip).toHaveTextContent('from the embedding page');
    expect(chip.className).not.toContain('assumed');
    expect(document.body.textContent).not.toMatch(/assumed|not loaded/i);
    expect(screen.getByTestId('host-schema')).toHaveTextContent('memo');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Load|Write to document|Uploaded/ })).toBeNull();
  });

  it('without one, the document decides as before', async () => {
    const { activeDoc, load } = mount();
    await load(`${pi(LITE)}<memo/>`);
    expect(activeDoc()).toMatchObject({ schemaId: 'tei_lite', schemaSource: 'declared' });
    expect(screen.queryByTestId('host-schema')).toBeNull();
    await load('<memo/>', 'tei_all');
    expect(activeDoc()).toMatchObject({ schemaId: 'tei_all', schemaSource: 'host' });
  });
});
