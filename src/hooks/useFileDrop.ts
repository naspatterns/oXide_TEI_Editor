import { useCallback, useRef, useState } from 'react';
import { INTERNAL_DRAG_TYPE } from '../utils/dragDropUtils';
import { useDroppedFiles } from './useDroppedFiles';

/**
 * Custom hook for file drag-and-drop functionality.
 * Handles both external (OS) and internal (FileExplorer) drops.
 */
export function useFileDrop() {
  const openDropped = useDroppedFiles();

  const [isDragOver, setIsDragOver] = useState(false);
  const dragCounterRef = useRef(0);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (
      e.dataTransfer.types.includes('Files') ||
      e.dataTransfer.types.includes(INTERNAL_DRAG_TYPE)
    ) {
      setIsDragOver(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragOver(false);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounterRef.current = 0;
      setIsDragOver(false);
      const internalDragId = e.dataTransfer.getData(INTERNAL_DRAG_TYPE);
      await openDropped(
        internalDragId ? { internalDragId } : { files: Array.from(e.dataTransfer.files) },
      );
    },
    [openDropped],
  );

  // Reset drag state manually (used when CodeMirror intercepts the drop)
  const resetDragState = useCallback(() => {
    dragCounterRef.current = 0;
    setIsDragOver(false);
  }, []);

  return {
    isDragOver,
    resetDragState,
    dragProps: {
      onDragEnter: handleDragEnter,
      onDragLeave: handleDragLeave,
      onDragOver: handleDragOver,
      onDrop: handleDrop,
    },
  };
}
