/**
 * File operations using the File System Access API (Chrome/Edge 86+).
 * Falls back to legacy methods when unavailable.
 */

import { hasFileSystemAccess, hasDirectoryPicker } from '../utils/browserCompat';
import type { FileTreeNode } from '../types/workspace';

const XML_FILE_TYPES = [
  {
    description: 'XML Files',
    accept: { 'application/xml': ['.xml', '.tei', '.rng'] },
  },
];

/**
 * True when an open/save rejection came from the user backing out of the
 * picker rather than a real I/O failure. Every picker path (FSA and the
 * legacy <input> fallback) rejects with an AbortError DOMException, so
 * callers can silently ignore these and surface everything else.
 */
export function isUserCancelledError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** File extensions to include in file tree */
const XML_EXTENSIONS = ['.xml', '.tei', '.rng'];

/** Open an XML file using the best available API */
export async function openFile(): Promise<{
  content: string;
  fileName: string;
  fileHandle: FileSystemFileHandle | null;
}> {
  if (hasFileSystemAccess()) {
    return openWithFSA();
  }
  return openWithInput();
}

/** Save content to a file using the best available API */
export async function saveFile(
  content: string,
  fileHandle: FileSystemFileHandle | null,
  fileName: string | null,
): Promise<{
  fileName: string;
  fileHandle: FileSystemFileHandle | null;
  /** True when the save fell back to a browser download (no durable handle). */
  downloaded?: boolean;
}> {
  if (fileHandle && hasFileSystemAccess()) {
    return saveWithFSA(content, fileHandle);
  }
  return saveAsFile(content, fileName);
}

/** Save As — always prompts for new location */
export async function saveAsFile(
  content: string,
  suggestedName: string | null,
): Promise<{
  fileName: string;
  fileHandle: FileSystemFileHandle | null;
  /** True when the save fell back to a browser download (no durable handle). */
  downloaded?: boolean;
}> {
  if (hasFileSystemAccess()) {
    return saveAsWithFSA(content, suggestedName);
  }
  return saveWithDownload(content, suggestedName);
}

// ─── File System Access API implementations ───

async function openWithFSA(): Promise<{
  content: string;
  fileName: string;
  fileHandle: FileSystemFileHandle;
}> {
  const [handle] = await window.showOpenFilePicker({
    types: XML_FILE_TYPES,
    multiple: false,
  });
  const file = await handle.getFile();
  const content = await file.text();
  return { content, fileName: file.name, fileHandle: handle };
}

async function saveWithFSA(
  content: string,
  fileHandle: FileSystemFileHandle,
): Promise<{ fileName: string; fileHandle: FileSystemFileHandle }> {
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
  const file = await fileHandle.getFile();
  return { fileName: file.name, fileHandle };
}

async function saveAsWithFSA(
  content: string,
  suggestedName: string | null,
): Promise<{ fileName: string; fileHandle: FileSystemFileHandle }> {
  const handle = await window.showSaveFilePicker({
    types: XML_FILE_TYPES,
    suggestedName: suggestedName ?? 'document.xml',
  });
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
  const file = await handle.getFile();
  return { fileName: file.name, fileHandle: handle };
}

// ─── Legacy fallback implementations ───

function openWithInput(): Promise<{
  content: string;
  fileName: string;
  fileHandle: null;
}> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.xml,.tei,.rng,application/xml';

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        reject(new DOMException('No file selected', 'AbortError'));
        return;
      }
      const content = await file.text();
      resolve({ content, fileName: file.name, fileHandle: null });
    };

    input.oncancel = () => reject(new DOMException('File selection cancelled', 'AbortError'));
    input.click();
  });
}

function saveWithDownload(
  content: string,
  suggestedName: string | null,
): Promise<{ fileName: string; fileHandle: null; downloaded: true }> {
  const fileName = suggestedName ?? 'document.xml';
  const blob = new Blob([content], { type: 'application/xml' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();

  // Revoke AFTER the browser has grabbed the blob for the download. Revoking
  // synchronously in the same task races the queued download navigation and
  // intermittently produces an empty / no-op download.
  setTimeout(() => URL.revokeObjectURL(url), 10000);

  // A browser download is best-effort: a.click() cannot report whether the
  // file actually reached disk (it may be blocked, or the user may cancel a
  // "save as" prompt). Flag it as `downloaded` so the caller keeps the
  // document dirty instead of claiming a durable save (audit #14).
  return Promise.resolve({ fileName, fileHandle: null, downloaded: true });
}

// ─── Directory operations ───

/** Check if directory picker is supported */
export function supportsDirectoryPicker(): boolean {
  return hasDirectoryPicker();
}

/** Error thrown when directory picker is not supported */
export class DirectoryPickerNotSupportedError extends Error {
  constructor() {
    super(
      'Folder opening requires Chrome or Edge browser. ' +
      'In Firefox or Safari, you can still open individual XML files.'
    );
    this.name = 'DirectoryPickerNotSupportedError';
  }
}

/** Open a directory using the Directory Picker API */
export async function openDirectory(): Promise<{
  handle: FileSystemDirectoryHandle;
  name: string;
}> {
  if (!hasDirectoryPicker()) {
    throw new DirectoryPickerNotSupportedError();
  }

  const handle = await window.showDirectoryPicker({
    mode: 'readwrite',
  });

  return { handle, name: handle.name };
}

/** Folders a tree scan could not show completely (v0.6.2). */
export interface FileTreeScanReport {
  /** Paths ('' = the root) whose listing failed. */
  unreadable: string[];
  /** Paths of folders below the depth limit, which were not scanned. */
  tooDeep: string[];
}

/** One user-facing sentence about folders the tree could not show (or null). */
export function describeTreeScanProblems(report: FileTreeScanReport): string | null {
  const parts: string[] = [];
  if (report.unreadable.length > 0) {
    const names = report.unreadable.slice(0, 3).join(', ');
    parts.push(
      `${report.unreadable.length} folder${report.unreadable.length === 1 ? '' : 's'} could not be read (${names}${report.unreadable.length > 3 ? ', …' : ''})`,
    );
  }
  if (report.tooDeep.length > 0) {
    parts.push(
      `${report.tooDeep.length} folder${report.tooDeep.length === 1 ? ' is' : 's are'} nested too deeply to scan (${report.tooDeep[0]}${report.tooDeep.length > 1 ? ', …' : ''})`,
    );
  }
  return parts.length > 0
    ? `The file tree is incomplete: ${parts.join('; ')}. Files there are not shown and not validated.`
    : null;
}

/**
 * Build a file tree from a directory handle.
 * Only includes XML files and directories containing XML files.
 *
 * @param dirHandle - The directory handle to scan
 * @param basePath - Base path for relative paths (empty for root)
 * @param maxDepth - Maximum depth to scan (default 10)
 * @param report - Collects the folders that could not be read or were too
 *   deep, so the caller can say the tree is incomplete instead of silently
 *   showing part of it.
 */
export async function buildFileTree(
  dirHandle: FileSystemDirectoryHandle,
  basePath: string = '',
  maxDepth: number = 10,
  report?: FileTreeScanReport,
): Promise<FileTreeNode[]> {
  if (maxDepth <= 0) {
    report?.tooDeep.push(basePath || dirHandle.name);
    return [];
  }

  const nodes: FileTreeNode[] = [];

  try {
    for await (const [name, handle] of dirHandle.entries()) {
      // Skip hidden files/folders (starting with .)
      if (name.startsWith('.')) continue;

      const path = basePath ? `${basePath}/${name}` : name;

      if (handle.kind === 'directory') {
        // Recursively scan subdirectory
        const children = await buildFileTree(
          handle as FileSystemDirectoryHandle,
          path,
          maxDepth - 1,
          report,
        );

        // Only include directories that have XML files (directly or nested)
        if (children.length > 0) {
          nodes.push({
            name,
            path,
            type: 'directory',
            handle,
            children,
            isExpanded: false,
          });
        }
      } else {
        // Check if it's an XML file
        const ext = name.toLowerCase().slice(name.lastIndexOf('.'));
        if (XML_EXTENSIONS.includes(ext)) {
          nodes.push({
            name,
            path,
            type: 'file',
            handle,
          });
        }
      }
    }
  } catch (error) {
    console.warn('Error scanning directory:', error);
    report?.unreadable.push(basePath || dirHandle.name);
  }

  // Sort: directories first, then files, both alphabetically
  return nodes.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'directory' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

/**
 * Read file content from a file handle.
 */
export async function readFileContent(
  handle: FileSystemFileHandle,
): Promise<string> {
  const file = await handle.getFile();
  return file.text();
}

/**
 * Save content to a file handle within a workspace.
 */
export async function saveToHandle(
  handle: FileSystemFileHandle,
  content: string,
): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

/**
 * Create a new file in a directory.
 */
export async function createFileInDirectory(
  dirHandle: FileSystemDirectoryHandle,
  fileName: string,
  content: string,
): Promise<FileSystemFileHandle> {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  await saveToHandle(fileHandle, content);
  return fileHandle;
}
