/**
 * The shared drop handler (v0.6.2 #14) — what useFileDrop, CodeMirror's drop
 * bridge and the window guard all call (it replaced two copies of the same
 * ~45 lines in useFileDrop and XmlEditor).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDroppedFiles } from '../src/hooks/useDroppedFiles';
import { setDragData } from '../src/utils/dragDropUtils';

const intake = vi.hoisted(() => ({
  openFileHandle: vi.fn(),
  openDroppedFiles: vi.fn(() => ({ opened: 0, lastOpened: '' })),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock('../src/components/SchemaIntake/useSchemaIntake', () => ({
  useSchemaIntake: () => intake,
}));
vi.mock('../src/components/Toast/useToast', () => ({ useToast: () => toast }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useDroppedFiles', () => {
  it('opens XML files, skips others with a notice', async () => {
    intake.openDroppedFiles.mockReturnValue({ opened: 1, lastOpened: 'a.xml' });
    const { result } = renderHook(() => useDroppedFiles());
    // jsdom's File has no text(): stand-ins with the same surface
    const file = (name: string, text: string) =>
      ({ name, text: async () => text }) as unknown as File;
    await result.current({ files: [file('a.xml', '<a/>'), file('notes.txt', 'x')] });
    expect(intake.openDroppedFiles).toHaveBeenCalledWith([{ content: '<a/>', fileName: 'a.xml' }]);
    expect(toast.success).toHaveBeenCalledWith('Opened a.xml');
    expect(toast.warning).toHaveBeenCalledWith('Skipped 1 non-XML file');
  });

  it('a file dragged from the explorer opens through openFileHandle (deduped by identity)', async () => {
    intake.openFileHandle.mockResolvedValue('activated');
    const handle = { name: 'b.xml' } as unknown as FileSystemFileHandle;
    const id = setDragData({ filePath: 'dir/b.xml', fileHandle: handle, fileName: 'b.xml' });
    const { result } = renderHook(() => useDroppedFiles());
    await result.current({ internalDragId: id });
    expect(intake.openFileHandle).toHaveBeenCalledWith(handle, { filePath: 'dir/b.xml' });
    expect(toast.success).not.toHaveBeenCalled(); // switched to the open tab
  });
});
