/**
 * Which file a document tab is attached to, and whether that file still holds
 * what the tab last read or wrote (v0.6.2 data-integrity release).
 *
 * Pure of React; the File System Access handles are passed in, so the logic is
 * unit-testable with fake handles.
 */
import type { OpenDocument } from '../types/workspace';
import { contentFingerprint } from '../utils/contentFingerprint';

/**
 * The open document already attached to `handle` (same file on disk), or null.
 *
 * Two handles to one file are different objects — a file picked twice, or
 * once from the folder tree and once from the picker — so object identity is
 * not enough: `isSameEntry` asks the browser. A workspace path match is
 * checked first (cheap, and works for handles that cannot be compared).
 */
export async function findDocumentForHandle(
  documents: readonly OpenDocument[],
  handle: FileSystemFileHandle,
  filePath: string | null = null,
): Promise<OpenDocument | null> {
  if (filePath) {
    const byPath = documents.find((d) => d.filePath === filePath);
    if (byPath) return byPath;
  }
  for (const doc of documents) {
    if (!doc.fileHandle) continue;
    if (doc.fileHandle === handle) return doc;
    try {
      if (await doc.fileHandle.isSameEntry(handle)) return doc;
    } catch {
      // Handle no longer valid (file removed, permission gone) — not a match.
    }
  }
  return null;
}

/**
 * Fingerprint of the file's current text, or null when it cannot be read
 * (removed, permission revoked). Null means "unknown", never "changed": the
 * write that follows reports its own error.
 */
export async function readDiskFingerprint(handle: FileSystemFileHandle): Promise<string | null> {
  try {
    const file = await handle.getFile();
    return contentFingerprint(await file.text());
  } catch {
    return null;
  }
}

/**
 * Whether saving `content` over the file would overwrite something this tab
 * never saw: the file's text differs both from what the tab last read/wrote
 * and from what is about to be written.
 */
export async function hasChangedOnDisk(
  handle: FileSystemFileHandle,
  lastKnown: string | null | undefined,
  content: string,
): Promise<boolean> {
  if (!lastKnown) return false;
  const onDisk = await readDiskFingerprint(handle);
  if (onDisk === null) return false;
  return onDisk !== lastKnown && onDisk !== contentFingerprint(content);
}

/**
 * Workspace-relative path ("dir/file.xml", the FileTreeNode.path form) of a
 * file inside the open folder, or null when it is outside it or no folder is
 * open.
 */
export async function workspacePathOf(
  root: FileSystemDirectoryHandle | null,
  handle: FileSystemFileHandle,
): Promise<string | null> {
  if (!root || typeof root.resolve !== 'function') return null;
  try {
    const parts = await root.resolve(handle);
    return parts && parts.length > 0 ? parts.join('/') : null;
  } catch {
    return null;
  }
}
