/**
 * v0.11.1: in embed mode nothing loads a built-in schema at start-up — not
 * the provider's mount, not the start-up document. The web app is unchanged.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { EditorProvider } from '../src/store/EditorContext';
import { SchemaProvider } from '../src/store/SchemaContext';
import { useEditor } from '../src/store/useEditor';
import { useSchema } from '../src/store/useSchema';
import { useActiveSchema } from '../src/hooks/useActiveSchema';
import { schemaEngine } from '../src/schema/SchemaEngine';
import { __setEmbedModeForTests } from '../src/embed/embedMode';
import {
  DEFAULT_CONTENT,
  INITIAL_DOCUMENT,
  isUntouchedStartDocument,
} from '../src/store/initialDocument';

afterEach(() => {
  cleanup();
  __setEmbedModeForTests(false);
  vi.restoreAllMocks();
});

function setup() {
  return renderHook(
    () => ({ editor: useEditor(), schema: useSchema(), active: useActiveSchema() }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SchemaProvider>
          <EditorProvider>{children}</EditorProvider>
        </SchemaProvider>
      ),
    },
  );
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));

describe('start-up schema loading', () => {
  it('web app: TEI Lite is loaded at start-up, as before', async () => {
    const load = vi.spyOn(schemaEngine, 'loadBuiltin');
    const { result } = setup();
    await waitFor(() => expect(result.current.active?.id).toBe('tei_lite'));
    expect(load).toHaveBeenCalledWith('tei_lite');
  });

  it('embed mode: nothing is loaded for the start-up document', async () => {
    __setEmbedModeForTests(true);
    const load = vi.spyOn(schemaEngine, 'loadBuiltin');
    const { result } = setup();
    await settle();
    expect(load).not.toHaveBeenCalled();
    expect(result.current.active).toBeNull();
    expect(result.current.schema.schemasById).toEqual({});
  });

  it('embed mode: once typed in, the start-up document gets its schema', async () => {
    __setEmbedModeForTests(true);
    const load = vi.spyOn(schemaEngine, 'loadBuiltin');
    const { result } = setup();
    await settle();
    act(() => result.current.editor.setContent(DEFAULT_CONTENT.replace('Start', 'Begin')));
    await waitFor(() => expect(result.current.active?.id).toBe('tei_lite'));
    expect(load).toHaveBeenCalledWith('tei_lite');
  });

  it('embed mode: another document gets its schema', async () => {
    __setEmbedModeForTests(true);
    const { result } = setup();
    await settle();
    act(() => {
      result.current.editor.openFileAsTab('<TEI xmlns="http://www.tei-c.org/ns/1.0"/>', 'a.xml');
    });
    await waitFor(() => expect(result.current.active?.id).toBe('tei_lite'));
  });
});

describe('isUntouchedStartDocument', () => {
  it('only the start-up document with its start-up text', () => {
    expect(isUntouchedStartDocument(INITIAL_DOCUMENT)).toBe(true);
    expect(isUntouchedStartDocument({ ...INITIAL_DOCUMENT, content: 'x' })).toBe(false);
    expect(isUntouchedStartDocument({ ...INITIAL_DOCUMENT, id: 'other' })).toBe(false);
    expect(isUntouchedStartDocument(undefined)).toBe(false);
  });
});
