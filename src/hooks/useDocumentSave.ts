import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor } from '../store/useEditor';
import { useWorkspace } from '../store/useWorkspace';
import { useToast } from '../components/Toast/useToast';
import { saveFile, saveAsFile, isUserCancelledError } from '../file/fileSystemAccess';
import { hasChangedOnDisk, workspacePathOf } from '../file/fileIdentity';
import { hasFileSystemAccess } from '../utils/browserCompat';
import { t } from '../i18n/i18n';

/** A save that was held back because the file changed on disk. */
export interface SaveConflict {
  docId: string;
  fileName: string;
}

export interface DocumentSave {
  /** Save the document `id` (default: the active one) to its file. */
  save: (id?: string) => Promise<void>;
  /** Save the document `id` (default: the active one) under a new name. */
  saveAs: (id?: string) => Promise<void>;
  /** Non-null while the "file changed on disk — overwrite?" question is open. */
  conflict: SaveConflict | null;
  /** Answer to the conflict question: write anyway. */
  overwrite: () => void;
  /** Answer to the conflict question: do not write. */
  cancelConflict: () => void;
}

/**
 * Save / Save As for document tabs (v0.6.2).
 *
 * - The save is bound to the document it started for (by id): switching tabs
 *   or typing during a slow write can no longer mark the wrong tab clean, and
 *   a tab is clean afterwards only if its text still equals what was written.
 * - Plain Save keeps the tab's workspace path; Save As sets it to the new
 *   file's path inside the open folder, or clears it when outside.
 * - Before writing over an existing file, its current text is compared with
 *   what this tab last read or wrote. If another program or another tab
 *   changed it, nothing is written until the user answers `conflict`.
 * - The download fallback (no File System Access API) keeps the tab dirty.
 */
export function useDocumentSave(): DocumentSave {
  const { multiTabState, applySaveResult } = useEditor();
  const { state: workspace } = useWorkspace();
  const toast = useToast();
  const [conflict, setConflict] = useState<SaveConflict | null>(null);

  // Latest state for the async code below (a save outlives the render that
  // started it).
  const latest = useRef({ tabs: multiTabState, root: workspace.rootHandle });
  useEffect(() => {
    latest.current = { tabs: multiTabState, root: workspace.rootHandle };
  });

  const findDoc = useCallback((id: string | undefined) => {
    const { tabs } = latest.current;
    const docId = id ?? tabs.activeDocumentId;
    return docId ? (tabs.openDocuments.find((d) => d.id === docId) ?? null) : null;
  }, []);

  const report = useCallback(
    (
      docId: string,
      fileName: string,
      written: string,
      downloaded: boolean | undefined,
      as: 'save' | 'saveAs',
    ) => {
      if (downloaded) {
        // No File System Access API (Firefox/Safari): the only save is a
        // best-effort download that cannot be confirmed (audit #14).
        toast.success(t('files.save.downloaded', fileName));
        return;
      }
      const now = latest.current.tabs.openDocuments.find((d) => d.id === docId);
      if (now && now.content !== written) {
        toast.success(
          as === 'save'
            ? t('files.save.savedPending', fileName)
            : t('files.save.savedAsPending', fileName),
        );
      } else {
        toast.success(
          as === 'save' ? t('files.save.saved', fileName) : t('files.save.savedAs', fileName),
        );
      }
    },
    [toast],
  );

  const reportError = useCallback(
    (error: unknown) => {
      if (!isUserCancelledError(error)) {
        // Real failure (revoked permission, locked/removed file, disk full):
        // the document stays dirty.
        toast.error(
          t('files.save.failed', error instanceof Error ? error.message : t('intake.unknownError')),
          8000,
        );
      }
    },
    [toast],
  );

  const runSave = useCallback(
    async (id: string | undefined, force: boolean) => {
      const doc = findDoc(id);
      if (!doc) return;
      const content = doc.content;
      try {
        if (!force && doc.fileHandle && hasFileSystemAccess()) {
          if (await hasChangedOnDisk(doc.fileHandle, doc.diskFingerprint, content)) {
            setConflict({ docId: doc.id, fileName: doc.fileName });
            return;
          }
        }
        const result = await saveFile(content, doc.fileHandle, doc.fileName);
        // A first save of an untitled tab goes through the save picker and
        // returns a NEW handle: give it the matching workspace path.
        const filePath =
          result.fileHandle && result.fileHandle !== doc.fileHandle
            ? await workspacePathOf(latest.current.root, result.fileHandle)
            : undefined;
        applySaveResult(doc.id, { ...result, filePath, savedContent: content });
        report(doc.id, result.fileName, content, result.downloaded, 'save');
      } catch (error) {
        reportError(error);
      }
    },
    [findDoc, applySaveResult, report, reportError],
  );

  const save = useCallback((id?: string) => runSave(id, false), [runSave]);

  const saveAs = useCallback(
    async (id?: string) => {
      const doc = findDoc(id);
      if (!doc) return;
      const content = doc.content;
      try {
        const result = await saveAsFile(content, doc.fileName);
        const filePath = result.fileHandle
          ? await workspacePathOf(latest.current.root, result.fileHandle)
          : undefined;
        applySaveResult(doc.id, { ...result, filePath, savedContent: content });
        report(doc.id, result.fileName, content, result.downloaded, 'saveAs');
      } catch (error) {
        reportError(error);
      }
    },
    [findDoc, applySaveResult, report, reportError],
  );

  const overwrite = useCallback(() => {
    const pending = conflict;
    setConflict(null);
    if (pending) void runSave(pending.docId, true);
  }, [conflict, runSave]);

  const cancelConflict = useCallback(() => setConflict(null), []);

  return { save, saveAs, conflict, overwrite, cancelConflict };
}
