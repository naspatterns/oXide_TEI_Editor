import { useCallback } from 'react';
import { useSchemaIntake } from '../components/SchemaIntake/useSchemaIntake';
import { useToast } from '../components/Toast/useToast';
import { isValidXmlFile, getDragData } from '../utils/dragDropUtils';
import { t } from '../i18n/i18n';

/** What was dropped: files from the OS, or a file dragged from the explorer. */
export interface DropPayload {
  files?: File[];
  internalDragId?: string;
}

/**
 * The one handler for dropped files (v0.6.2). The editor area, CodeMirror's
 * drop bridge and the window-level drop guard all route here, so a drop opens
 * documents the same way wherever it lands.
 *
 * - A file dragged from the explorer opens through `openFileHandle` (an
 *   already-open file is switched to, never opened twice).
 * - OS files: non-XML files are skipped with a notice; RELAX NG schemas are
 *   offered as the schema (several as one set); the rest open as documents.
 */
export function useDroppedFiles(): (payload: DropPayload) => Promise<void> {
  const { openFileHandle, openDroppedFiles } = useSchemaIntake();
  const toast = useToast();

  return useCallback(
    async ({ files, internalDragId }: DropPayload) => {
      if (internalDragId) {
        const dragData = getDragData(internalDragId);
        if (!dragData) return;
        try {
          const outcome = await openFileHandle(dragData.fileHandle, {
            filePath: dragData.filePath,
          });
          if (outcome === 'opened') toast.success(t('files.drop.opened', dragData.fileName));
        } catch {
          toast.error(t('files.drop.openFailed', dragData.fileName));
        }
        return;
      }

      if (!files || files.length === 0) return;
      let skippedCount = 0;
      const read: { content: string; fileName: string }[] = [];
      for (const file of files) {
        if (!isValidXmlFile(file.name)) {
          skippedCount++;
          continue;
        }
        try {
          read.push({ content: await file.text(), fileName: file.name });
        } catch {
          toast.error(t('files.drop.openFailed', file.name));
        }
      }
      // A dropped .rng (or several, as one multi-file schema) is offered as
      // the schema instead of becoming a tab.
      const { opened, lastOpened } = openDroppedFiles(read);
      if (opened === 1) toast.success(t('files.drop.opened', lastOpened));
      else if (opened > 1) toast.success(t('files.drop.openedCount', opened));
      if (skippedCount > 0) {
        toast.warning(t('files.drop.skipped', skippedCount));
      }
    },
    [openFileHandle, openDroppedFiles, toast],
  );
}
