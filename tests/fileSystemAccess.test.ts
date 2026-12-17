/**
 * File open/save entry points (v0.8.1 coverage): which API each path uses and
 * what it hands back. The download fallback has its own suite
 * (saveDownload.test.ts); the tree scan is in fileTreeScan.test.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DirectoryPickerNotSupportedError,
  isUserCancelledError,
  openDirectory,
  openFile,
  readFileContent,
  saveAsFile,
  saveFile,
  supportsDirectoryPicker,
} from '../src/file/fileSystemAccess';

type PickerWindow = Record<
  'showOpenFilePicker' | 'showSaveFilePicker' | 'showDirectoryPicker',
  unknown
>;
const pickers = window as unknown as PickerWindow;

/** jsdom's File has no text(): a stand-in with the two members the code reads. */
const fakeFile = (text: string, name: string) =>
  ({ name, text: async () => text }) as unknown as File;

/** A file handle whose writes are recorded; getFile() returns what was written. */
function fakeHandle(name: string, initial = '') {
  let text = initial;
  const writes: string[] = [];
  const handle = {
    kind: 'file',
    name,
    getFile: async () => fakeFile(text, name),
    createWritable: async () => ({
      write: async (chunk: string) => {
        writes.push(chunk);
      },
      close: async () => {
        text = writes.join('');
      },
    }),
  };
  return { handle: handle as unknown as FileSystemFileHandle, writes };
}

afterEach(() => {
  delete pickers.showOpenFilePicker;
  delete pickers.showSaveFilePicker;
  delete pickers.showDirectoryPicker;
  vi.restoreAllMocks();
});

describe('isUserCancelledError', () => {
  it('is true only for an AbortError DOMException', () => {
    expect(isUserCancelledError(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isUserCancelledError(new DOMException('x', 'NotAllowedError'))).toBe(false);
    expect(isUserCancelledError(new Error('AbortError'))).toBe(false);
    expect(isUserCancelledError('AbortError')).toBe(false);
  });
});

describe('with the File System Access API', () => {
  it('openFile reads the picked file and keeps its handle', async () => {
    const { handle } = fakeHandle('a.xml', '<TEI/>');
    const picker = vi.fn(async () => [handle]);
    pickers.showOpenFilePicker = picker;
    await expect(openFile()).resolves.toEqual({
      content: '<TEI/>',
      fileName: 'a.xml',
      fileHandle: handle,
    });
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ multiple: false }));
  });

  it('saveFile writes through an existing handle without a picker', async () => {
    pickers.showOpenFilePicker = vi.fn();
    const save = vi.fn();
    pickers.showSaveFilePicker = save;
    const { handle, writes } = fakeHandle('b.xml');
    await expect(saveFile('<x/>', handle, 'b.xml')).resolves.toEqual({
      fileName: 'b.xml',
      fileHandle: handle,
    });
    expect(writes).toEqual(['<x/>']);
    expect(save).not.toHaveBeenCalled();
  });

  it('saveFile without a handle is a Save As', async () => {
    pickers.showOpenFilePicker = vi.fn();
    const { handle, writes } = fakeHandle('new.xml');
    const save = vi.fn(async () => handle);
    pickers.showSaveFilePicker = save;
    await expect(saveFile('<y/>', null, null)).resolves.toEqual({
      fileName: 'new.xml',
      fileHandle: handle,
    });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'document.xml' }));
    expect(writes).toEqual(['<y/>']);
  });

  it('saveAsFile suggests the current name', async () => {
    pickers.showOpenFilePicker = vi.fn();
    const { handle } = fakeHandle('kept.xml');
    const save = vi.fn(async () => handle);
    pickers.showSaveFilePicker = save;
    await saveAsFile('<z/>', 'kept.xml');
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'kept.xml' }));
  });

  it('a cancelled picker rejects with an AbortError the caller can ignore', async () => {
    pickers.showOpenFilePicker = vi.fn(async () => {
      throw new DOMException('The user aborted a request.', 'AbortError');
    });
    const err = await openFile().catch((e: unknown) => e);
    expect(isUserCancelledError(err)).toBe(true);
  });
});

describe('without the File System Access API (file input fallback)', () => {
  /** Intercept the hidden <input type=file> the fallback creates and clicks. */
  function interceptInput(onClick: (input: HTMLInputElement) => void) {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
      this: HTMLInputElement,
    ) {
      onClick(this);
    });
  }

  it('openFile resolves with the chosen file and no handle', async () => {
    interceptInput((input) => {
      expect(input.type).toBe('file');
      expect(input.accept).toContain('.xml');
      Object.defineProperty(input, 'files', { value: [fakeFile('<p/>', 'c.xml')] });
      void input.onchange?.(new Event('change'));
    });
    await expect(openFile()).resolves.toEqual({
      content: '<p/>',
      fileName: 'c.xml',
      fileHandle: null,
    });
  });

  it('cancelling the input, or choosing nothing, is an AbortError', async () => {
    interceptInput((input) => input.oncancel?.(new Event('cancel')));
    expect(isUserCancelledError(await openFile().catch((e: unknown) => e))).toBe(true);
    vi.restoreAllMocks();
    interceptInput((input) => {
      Object.defineProperty(input, 'files', { value: [] });
      void input.onchange?.(new Event('change'));
    });
    expect(isUserCancelledError(await openFile().catch((e: unknown) => e))).toBe(true);
  });
});

describe('directories', () => {
  it('openDirectory asks for read/write access and returns the folder name', async () => {
    const dir = { kind: 'directory', name: 'corpus' } as unknown as FileSystemDirectoryHandle;
    const picker = vi.fn(async () => dir);
    pickers.showDirectoryPicker = picker;
    expect(supportsDirectoryPicker()).toBe(true);
    await expect(openDirectory()).resolves.toEqual({ handle: dir, name: 'corpus' });
    expect(picker).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  it('openDirectory explains the browser limit when there is no picker', async () => {
    expect(supportsDirectoryPicker()).toBe(false);
    const err = await openDirectory().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DirectoryPickerNotSupportedError);
    expect((err as Error).name).toBe('DirectoryPickerNotSupportedError');
    expect((err as Error).message).toContain('Chrome or Edge');
  });

  it('readFileContent reads the handle as text', async () => {
    const { handle } = fakeHandle('d.xml', '<TEI>한</TEI>');
    await expect(readFileContent(handle)).resolves.toBe('<TEI>한</TEI>');
  });
});
