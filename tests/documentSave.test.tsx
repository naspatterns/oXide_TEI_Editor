/**
 * Save and tab integrity (v0.6.2, R2 items 1–3).
 *
 * Drives the real provider stack and the real fileSystemAccess save path with
 * in-memory file handles (tests/fakeFileSystem.ts):
 *  1. Save keeps the tab's workspace path; Save As sets it (inside the open
 *     folder) or clears it (outside).
 *  2. The same file is never opened in two tabs (path OR isSameEntry), and a
 *     file changed on disk is never overwritten without asking.
 *  3. The save result lands on the document that was saved, and a tab is
 *     clean only if its text still equals what was written.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { SchemaProvider } from '../src/store/SchemaContext';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { EditorProvider } from '../src/store/EditorContext';
import { ToastProvider } from '../src/components/Toast/Toast';
import { useToast, type ToastContextValue } from '../src/components/Toast/useToast';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import {
  useSchemaIntake,
  type SchemaIntakeContextValue,
} from '../src/components/SchemaIntake/useSchemaIntake';
import { useEditor, type EditorContextValue } from '../src/store/useEditor';
import { useWorkspace, type WorkspaceContextValue } from '../src/store/useWorkspace';
import { useDocumentSave, type DocumentSave } from '../src/hooks/useDocumentSave';
import { asHandle, deferred, fakeEntry, FakeFileHandle, fakeRoot } from './fakeFileSystem';

vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => undefined),
}));

interface Api {
  intake: SchemaIntakeContextValue;
  editor: EditorContextValue;
  workspace: WorkspaceContextValue;
  saver: DocumentSave;
  toast: ToastContextValue;
}

function mount(): Api {
  const api = {} as Api;
  function Probe() {
    api.intake = useSchemaIntake();
    api.editor = useEditor();
    api.workspace = useWorkspace();
    api.saver = useDocumentSave();
    api.toast = useToast();
    return null;
  }
  render(
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <SchemaIntakeProvider>
              <Probe />
            </SchemaIntakeProvider>
          </EditorProvider>
        </WorkspaceProvider>
      </SchemaProvider>
    </ToastProvider>,
  );
  return api;
}

const doc = (api: Api, id?: string) => {
  const docs = api.editor.multiTabState.openDocuments;
  return id ? docs.find((d) => d.id === id)! : api.editor.getActiveDocument()!;
};
const messages = (api: Api) => api.toast.toasts.map((t) => t.message);

const w = window as unknown as Record<string, unknown>;
beforeEach(() => {
  // The File System Access API is "available": saves go through the handle.
  w.showOpenFilePicker = vi.fn();
  w.showSaveFilePicker = vi.fn();
});
afterEach(() => {
  cleanup();
  delete w.showOpenFilePicker;
  delete w.showSaveFilePicker;
  delete w.showDirectoryPicker;
});

async function openFromTree(api: Api, handle: FakeFileHandle, path: string) {
  await act(async () => {
    await api.intake.openFileHandle(asHandle(handle), { filePath: path });
  });
}

async function type(api: Api, text: string) {
  await act(async () => api.editor.setContent(text));
}

describe('1. Save keeps the workspace path', () => {
  it('plain Save keeps filePath, so the explorer finds the same tab afterwards', async () => {
    const api = mount();
    const entry = fakeEntry('a.xml', '<a/>');
    await openFromTree(api, new FakeFileHandle(entry), 'dir/a.xml');
    await type(api, '<a>1</a>');
    await act(() => api.saver.save());
    expect(doc(api).filePath).toBe('dir/a.xml');
    expect(doc(api).isDirty).toBe(false);
    expect(entry.text).toBe('<a>1</a>');

    // Clicking the same file in the tree again: no second tab.
    const tabs = api.editor.multiTabState.openDocuments.length;
    await openFromTree(api, new FakeFileHandle(entry), 'dir/a.xml');
    expect(api.editor.multiTabState.openDocuments).toHaveLength(tabs);
  });

  it('Save As inside the open folder sets the new path; outside it clears it', async () => {
    const api = mount();
    const inside = fakeEntry('copy.xml', '');
    const outside = fakeEntry('elsewhere.xml', '');
    w.showDirectoryPicker = vi.fn(async () => fakeRoot(new Map([[inside, 'sub/copy.xml']])));
    await act(() => api.workspace.openWorkspace());

    await openFromTree(api, new FakeFileHandle(fakeEntry('a.xml', '<a/>')), 'a.xml');
    (w.showSaveFilePicker as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new FakeFileHandle(inside),
    );
    await act(() => api.saver.saveAs());
    expect(doc(api).filePath).toBe('sub/copy.xml');
    expect(doc(api).fileName).toBe('copy.xml');

    (w.showSaveFilePicker as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new FakeFileHandle(outside),
    );
    await act(() => api.saver.saveAs());
    expect(doc(api).filePath).toBeNull();
    expect(outside.text).toBe('<a/>');
  });
});

describe('2. One tab per file; no silent overwrite', () => {
  it('a file picked twice (two handle objects) opens one tab; its unsaved text is kept', async () => {
    const api = mount();
    const entry = fakeEntry('a.xml', '<a/>');
    await act(async () => {
      await api.intake.openFileHandle(asHandle(new FakeFileHandle(entry)));
    });
    await type(api, '<a>unsaved</a>');
    const before = api.editor.multiTabState.openDocuments.length;
    let outcome = '';
    await act(async () => {
      outcome = await api.intake.openFileHandle(asHandle(new FakeFileHandle(entry)), {
        content: '<a/>',
      });
    });
    expect(outcome).toBe('activated');
    expect(api.editor.multiTabState.openDocuments).toHaveLength(before);
    expect(doc(api).content).toBe('<a>unsaved</a>');
  });

  it('tree + picker on one file share one tab (isSameEntry, no path on the picker side)', async () => {
    const api = mount();
    const entry = fakeEntry('a.xml', '<a/>');
    await openFromTree(api, new FakeFileHandle(entry), 'dir/a.xml');
    const id = doc(api).id;
    await act(async () => api.editor.createNewTab());
    await act(async () => {
      await api.intake.openFileHandle(asHandle(new FakeFileHandle(entry)));
    });
    expect(doc(api).id).toBe(id);
  });

  it('asks before overwriting a file another program changed, and writes only on "Overwrite"', async () => {
    const api = mount();
    const entry = fakeEntry('a.xml', '<a/>');
    const handle = new FakeFileHandle(entry);
    await openFromTree(api, handle, 'a.xml');
    await type(api, '<a>mine</a>');
    entry.text = '<a>theirs</a>'; // another program saved the file

    await act(() => api.saver.save());
    expect(api.saver.conflict).toEqual({ docId: doc(api).id, fileName: 'a.xml' });
    expect(entry.text).toBe('<a>theirs</a>');
    expect(doc(api).isDirty).toBe(true);

    await act(async () => api.saver.cancelConflict());
    expect(api.saver.conflict).toBeNull();
    expect(entry.text).toBe('<a>theirs</a>');

    await act(() => api.saver.save());
    await act(async () => api.saver.overwrite());
    await waitFor(() => expect(entry.text).toBe('<a>mine</a>'));
    expect(doc(api).isDirty).toBe(false);
  });

  it('two tabs on one file (Save As onto an open file): the second save asks instead of clobbering', async () => {
    const api = mount();
    const entry = fakeEntry('a.xml', '<a/>');
    await openFromTree(api, new FakeFileHandle(entry), 'a.xml');
    const first = doc(api).id;
    // A second tab saved AS the same file (the save picker allows it).
    await act(async () => api.editor.createNewTab('<b/>', 'b.xml'));
    (w.showSaveFilePicker as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new FakeFileHandle(entry),
    );
    await act(() => api.saver.saveAs());
    expect(entry.text).toBe('<b/>');

    await act(async () => api.editor.setActiveTab(first));
    await type(api, '<a>1</a>');
    await act(() => api.saver.save());
    expect(api.saver.conflict?.docId).toBe(first);
    expect(entry.text).toBe('<b/>');
  });

  it('no question when the file on disk is what this tab last saved', async () => {
    const api = mount();
    const entry = fakeEntry('a.xml', '<a/>');
    await openFromTree(api, new FakeFileHandle(entry), 'a.xml');
    await type(api, '<a>1</a>');
    await act(() => api.saver.save());
    await type(api, '<a>2</a>');
    await act(() => api.saver.save());
    expect(api.saver.conflict).toBeNull();
    expect(entry.text).toBe('<a>2</a>');
  });
});

describe('3. The save result goes to the document that was saved', () => {
  it('switching tabs during a slow write marks the SAVED tab clean, not the active one', async () => {
    const api = mount();
    const handleA = new FakeFileHandle(fakeEntry('a.xml', '<a/>'));
    await openFromTree(api, handleA, 'a.xml');
    await type(api, '<a>1</a>');
    const a = doc(api).id;
    await openFromTree(api, new FakeFileHandle(fakeEntry('b.xml', '<b/>')), 'b.xml');
    await type(api, '<b>dirty</b>');
    const b = doc(api).id;
    await act(async () => api.editor.setActiveTab(a));

    const gate = deferred();
    handleA.gate = gate.promise;
    let saving!: Promise<void>;
    act(() => {
      saving = api.saver.save();
    });
    await act(async () => api.editor.setActiveTab(b)); // user switches tabs
    gate.resolve();
    await act(() => saving);

    expect(doc(api, a).isDirty).toBe(false);
    expect(doc(api, b).isDirty).toBe(true);
    expect(doc(api, b).fileName).toBe('b.xml');
  });

  it('typing during a slow write keeps the tab dirty (the new text is not on disk)', async () => {
    const api = mount();
    const handle = new FakeFileHandle(fakeEntry('a.xml', '<a/>'));
    await openFromTree(api, handle, 'a.xml');
    await type(api, '<a>1</a>');
    const gate = deferred();
    handle.gate = gate.promise;
    let saving!: Promise<void>;
    act(() => {
      saving = api.saver.save();
    });
    await type(api, '<a>12</a>');
    gate.resolve();
    await act(() => saving);
    expect(handle.entry.text).toBe('<a>1</a>');
    expect(doc(api).isDirty).toBe(true);
    expect(messages(api)).toContain('Saved a.xml — edits made while saving are not saved yet');

    // The next save does not ask: the disk holds what this tab wrote.
    handle.gate = null;
    await act(() => api.saver.save());
    expect(api.saver.conflict).toBeNull();
    expect(doc(api).isDirty).toBe(false);
  });

  it('download fallback (no File System Access API): the document stays dirty', async () => {
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
    const createObjectURL = vi.fn(() => 'blob:x');
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const api = mount();
    await type(api, '<x/>');
    await act(() => api.saver.save());
    expect(click).toHaveBeenCalled();
    expect(doc(api).isDirty).toBe(true);
    expect(messages(api)).toContain('Downloaded Untitled.xml — check your Downloads folder');
    click.mockRestore();
  });
});
