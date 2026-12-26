/**
 * useLaunchHandling + SchemaIntake.openLinkedDocument (v0.10.0) on the real
 * provider stack: a linked document opens in a NEW dirty tab and never
 * replaces an open one; parameters apply once; the address is tidied; embed
 * mode ignores document links.
 */
import { deflateRawSync } from 'node:zlib';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { SchemaProvider } from '../src/store/SchemaContext';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { EditorProvider } from '../src/store/EditorContext';
import { CursorProvider } from '../src/store/CursorContext';
import { ToastProvider } from '../src/components/Toast/Toast';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import {
  useSchemaIntake,
  type SchemaIntakeContextValue,
} from '../src/components/SchemaIntake/useSchemaIntake';
import { useEditor, type EditorContextValue } from '../src/store/useEditor';
import { useLaunchHandling, carriesDocument } from '../src/launch/useLaunchHandling';
import { __setEmbedModeForTests } from '../src/embed/embedMode';
import { setLocale } from '../src/i18n/i18n';

vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => undefined),
}));

interface Api {
  editor: EditorContextValue;
  intake: SchemaIntakeContextValue;
  copyLink: () => void;
}

const fragment = (text: string, name: string) =>
  `doc=1.${deflateRawSync(Buffer.from(text)).toString('base64url')}&name=${encodeURIComponent(name)}`;

function mount(before?: (api: Api) => void) {
  const api = {} as Api;
  function Probe() {
    api.editor = useEditor();
    api.intake = useSchemaIntake();
    return null;
  }
  function Launch() {
    api.copyLink = useLaunchHandling().copyLink;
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
  const view = render(
    <Wrapper>
      <Probe />
    </Wrapper>,
  );
  before?.(api);
  view.rerender(
    <Wrapper>
      <Probe />
      <Launch />
    </Wrapper>,
  );
  return api;
}

const docs = (api: Api) => api.editor.multiTabState.openDocuments;
const active = (api: Api) =>
  docs(api).find((d) => d.id === api.editor.multiTabState.activeDocumentId);

beforeEach(() => {
  setLocale('en');
  history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  __setEmbedModeForTests(false);
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('carriesDocument', () => {
  it('matches only a doc= field', () => {
    expect(carriesDocument('#doc=1.x')).toBe(true);
    expect(carriesDocument('#name=a&doc=1.x')).toBe(true);
    expect(carriesDocument('#undoc=1')).toBe(false);
    expect(carriesDocument('')).toBe(false);
  });
});

describe('launch by URL', () => {
  it('a linked document opens in a new dirty tab beside an unsaved one; the URL is cleaned', async () => {
    history.replaceState(
      null,
      '',
      `/?lang=ko&schema=tei_all&line=2&keep=1#${fragment('<TEI/>\n<p/>', 'linked.xml')}`,
    );
    const api = mount((a) => {
      act(() => {
        const id = a.editor.openFileAsTab('<mine/>', 'mine.xml', null, null);
        a.editor.updateTabContent(id, '<mine>unsaved</mine>');
      });
    });
    // Start-up Untitled + mine + the linked one.
    await waitFor(() => expect(active(api)?.fileName).toBe('linked.xml'));
    expect(docs(api)).toHaveLength(3);
    const mine = docs(api).find((d) => d.fileName === 'mine.xml')!;
    expect(mine.content).toBe('<mine>unsaved</mine>');
    expect(mine.isDirty).toBe(true);
    const linked = active(api)!;
    expect(linked.isDirty).toBe(true);
    expect(linked.fileHandle).toBeNull();
    expect(linked.schemaId).toBe('tei_all');
    expect(document.documentElement.lang).toBe('ko');
    expect(localStorage.getItem('oxide-tei:locale')).toBeNull();
    await waitFor(() => expect(location.search).toBe('?keep=1'));
    expect(location.hash).toBe('');
  });

  it('a link pasted later (hashchange) opens another tab', async () => {
    const api = mount((a) => {
      act(() => void a.editor.openFileAsTab('<a/>', 'a.xml', null, null));
    });
    act(() => {
      history.replaceState(null, '', `/#${fragment('<b/>', 'b.xml')}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await waitFor(() =>
      expect(docs(api).map((d) => d.fileName)).toEqual(['Untitled.xml', 'a.xml', 'b.xml']),
    );
    await waitFor(() => expect(location.hash).toBe(''));
  });

  it('without a document: the schema applies only to an untouched start-up document', async () => {
    history.replaceState(null, '', '/?schema=tei_all&view=code');
    const api = mount(); // the start-up Untitled document only
    await waitFor(() => expect(active(api)!.schemaId).toBe('tei_all'));
    expect(api.editor.state.viewMode).toBe('editor');
    expect(location.search).toBe('');

    cleanup();
    history.replaceState(null, '', '/?schema=tei_all');
    const busy = mount((a) => {
      act(() => {
        a.editor.updateTabContent(a.editor.multiTabState.activeDocumentId!, '<a>typed</a>');
      });
    });
    await waitFor(() => expect(location.search).toBe(''));
    expect(active(busy)!.schemaId).not.toBe('tei_all');
  });

  it('a link never opens the preview by itself', async () => {
    history.replaceState(null, '', `/?view=preview#${fragment('<a/>', 'a.xml')}`);
    const api = mount();
    await waitFor(() => expect(location.hash).toBe(''));
    expect(api.editor.state.viewMode).not.toBe('preview');
  });

  it('embed mode: a document link is ignored (the host supplies documents)', async () => {
    __setEmbedModeForTests(true);
    history.replaceState(null, '', `/?embed=1&lang=ko#${fragment('<a/>', 'a.xml')}`);
    const api = mount();
    await waitFor(() => expect(location.hash).toBe(''));
    expect(location.search).toBe('?embed=1');
    expect(docs(api).some((d) => d.fileName === 'a.xml')).toBe(false);
    act(() => {
      history.replaceState(null, '', `/?embed=1#${fragment('<b/>', 'b.xml')}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(docs(api).some((d) => d.fileName === 'b.xml')).toBe(false);
  });

  it('copy link writes a link that carries the active document', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const api = mount((a) => {
      act(() => void a.editor.openFileAsTab('<poem/>', 'poem.xml', null, null));
    });
    act(() => api.copyLink());
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const url = new URL(writeText.mock.calls[0]![0] as string);
    expect(url.hash).toContain('name=poem.xml');
  });

  it('openLinkedDocument offers a RELAX NG schema instead of opening it', () => {
    const api = mount();
    let outcome = '';
    act(() => {
      outcome = api.intake.openLinkedDocument(
        '<grammar xmlns="http://relaxng.org/ns/structure/1.0"><start><empty/></start></grammar>',
        'g.rng',
      );
    });
    expect(outcome).toBe('schema');
    expect(docs(api).some((d) => d.fileName === 'g.rng')).toBe(false);
  });
});
