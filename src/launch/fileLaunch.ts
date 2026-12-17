/**
 * OS integration (v0.10.0): files opened with the installed app ("Open with
 * oXide", double-click on a .xml/.tei/.rng/.sch file once oXide is the
 * handler). The manifest declares `file_handlers`; Chromium then delivers
 * the files through `window.launchQueue` as FileSystemFileHandles.
 *
 * Every handle goes through SchemaIntake.openFileHandle, exactly like a file
 * picked in the app: a file already open is switched to (never a second tab),
 * a RELAX NG schema gets the "use as schema?" question, the tab can be saved
 * in place. The manifest's `launch_handler` is `focus-existing`: a launch
 * while the app is open reuses that window (its tabs and unsaved work stay)
 * and the consumer below receives the new files there.
 *
 * Browsers without `launchQueue` (everything but Chromium, and Chromium when
 * the app is not installed) get nothing: `installFileLaunchConsumer` returns
 * false and does nothing.
 */

/** The bits of a LaunchParams object we use. */
export interface LaunchParamsLike {
  files?: readonly unknown[];
}
export interface LaunchQueueLike {
  setConsumer(consumer: (params: LaunchParamsLike) => void): void;
}

/** At most this many files are opened from one launch. */
export const MAX_LAUNCH_FILES = 50;

/** A file handle (not a directory; something we can read). */
export function isFileHandle(h: unknown): h is FileSystemFileHandle {
  return (
    !!h &&
    typeof h === 'object' &&
    (h as FileSystemHandle).kind === 'file' &&
    typeof (h as FileSystemFileHandle).getFile === 'function' &&
    typeof (h as FileSystemHandle).name === 'string'
  );
}

export interface FileLaunchCallbacks {
  /** Open one file (SchemaIntake.openFileHandle). */
  open: (handle: FileSystemFileHandle) => Promise<unknown>;
  /** A file that could not be opened. */
  failed: (name: string, error: unknown) => void;
  /** More files than MAX_LAUNCH_FILES were passed; how many were skipped. */
  skipped?: (count: number) => void;
}

/** Open the files of one launch, one after another. Never throws. */
export async function openLaunchedFiles(
  params: LaunchParamsLike | null | undefined,
  callbacks: FileLaunchCallbacks,
): Promise<number> {
  const handles = Array.isArray(params?.files) ? params.files.filter(isFileHandle) : [];
  const take = handles.slice(0, MAX_LAUNCH_FILES);
  if (handles.length > take.length) callbacks.skipped?.(handles.length - take.length);
  let opened = 0;
  for (const handle of take) {
    try {
      await callbacks.open(handle);
      opened++;
    } catch (error) {
      callbacks.failed(handle.name, error);
    }
  }
  return opened;
}

/** The browser's launch queue, if it has one. */
export function browserLaunchQueue(): LaunchQueueLike | null {
  const queue = (globalThis as { launchQueue?: unknown }).launchQueue;
  return queue && typeof (queue as LaunchQueueLike).setConsumer === 'function'
    ? (queue as LaunchQueueLike)
    : null;
}

/**
 * Receive launched files. Launches are handled one at a time, in order.
 * Returns false (and does nothing) without a launch queue.
 */
export function installFileLaunchConsumer(
  queue: LaunchQueueLike | null,
  callbacks: FileLaunchCallbacks,
): boolean {
  if (!queue) return false;
  let chain: Promise<unknown> = Promise.resolve();
  try {
    queue.setConsumer((params) => {
      chain = chain.then(() => openLaunchedFiles(params, callbacks));
    });
    return true;
  } catch {
    return false;
  }
}
