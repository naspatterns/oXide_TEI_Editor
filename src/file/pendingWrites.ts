/**
 * Browser-storage writes still in flight (v0.10.1, item 3).
 *
 * Small writes are made durable by the journal (storageJournal.ts). The rest
 * — storing an uploaded schema, which can be megabytes — are tracked here so
 * the UI can say "saving…" until the write has committed, and the page asks
 * before it is closed or reloaded meanwhile (a reload aborts an unfinished
 * IndexedDB transaction; the schema would be loaded now but gone after the
 * reload, without a word).
 */
import { useSyncExternalStore } from 'react';

let pending = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Count `write` as pending until it settles; returns it unchanged. */
export function trackPendingWrite<T>(write: Promise<T>): Promise<T> {
  pending++;
  notify();
  const settle = () => {
    pending--;
    notify();
  };
  write.then(settle, settle);
  return write;
}

export function pendingWriteCount(): number {
  return pending;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Number of storage writes in flight; re-renders when it changes. */
export function usePendingWrites(): number {
  return useSyncExternalStore(
    subscribe,
    () => pending,
    () => pending,
  );
}

/**
 * While a write is pending, closing or reloading the page asks first (the
 * browser's own "Leave site?" prompt). Installed once by main.tsx — not in
 * embed mode, where nothing is stored.
 */
export function installPendingWriteGuard(target: Window = window): () => void {
  const handler = (e: BeforeUnloadEvent) => {
    if (pending === 0) return;
    e.preventDefault();
    // Older browsers need returnValue set to show the prompt.
    e.returnValue = '';
  };
  target.addEventListener('beforeunload', handler);
  return () => target.removeEventListener('beforeunload', handler);
}
