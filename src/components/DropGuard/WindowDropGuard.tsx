import { useEffect, useRef } from 'react';
import { useDroppedFiles } from '../../hooks/useDroppedFiles';
import { FILE_DROP_EVENT } from '../Editor/extensions';
import { INTERNAL_DRAG_TYPE } from '../../utils/dragDropUtils';

/** A drag that carries files (from the OS or from the file explorer). */
function carriesFiles(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  const types = Array.from(dt.types ?? []);
  return types.includes('Files') || types.includes(INTERNAL_DRAG_TYPE);
}

/**
 * Window-level drop handling (v0.6.2).
 *
 * Without it, a file dropped anywhere outside the editor — on the preview,
 * the outline, the Problems panel, the explorer — got the browser's default:
 * the tab navigated to the file and the app (with any unsaved work) was gone,
 * guarded only by the leave-page prompt. Now every file drop is taken over
 * and opened by the same handler the editor uses (also in preview-only
 * mode). Drops an inner element already handled (`defaultPrevented`) and
 * plain text drags are left alone.
 *
 * Also receives CodeMirror's re-dispatched drops (FILE_DROP_EVENT).
 */
export function WindowDropGuard({ openFiles = true }: { openFiles?: boolean } = {}) {
  const openDropped = useDroppedFiles();
  const openRef = useRef(openDropped);
  const openFilesRef = useRef(openFiles);
  useEffect(() => {
    openRef.current = openDropped;
    openFilesRef.current = openFiles;
  });

  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.defaultPrevented || !carriesFiles(e.dataTransfer)) return;
      e.preventDefault(); // allow the drop here instead of navigating away
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (e.defaultPrevented || !carriesFiles(e.dataTransfer)) return;
      e.preventDefault();
      // Embed mode (v0.10.0): a drop never navigates away, and opens nothing
      // (the host supplies the document).
      if (!openFilesRef.current) return;
      const dt = e.dataTransfer!;
      const internalDragId = Array.from(dt.types).includes(INTERNAL_DRAG_TYPE)
        ? dt.getData(INTERNAL_DRAG_TYPE)
        : '';
      void openRef.current(
        internalDragId ? { internalDragId } : { files: Array.from(dt.files ?? []) },
      );
    };
    const onEditorDrop = (e: Event) => {
      if (!openFilesRef.current) return;
      const { files, internalDragId } =
        (e as CustomEvent<{ files?: File[]; internalDragId?: string }>).detail ?? {};
      void openRef.current({ files, internalDragId });
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    document.addEventListener(FILE_DROP_EVENT, onEditorDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      document.removeEventListener(FILE_DROP_EVENT, onEditorDrop);
    };
  }, []);

  return null;
}
