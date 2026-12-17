/**
 * Durable intent for small IndexedDB writes (v0.10.1, item 3).
 *
 * The problem: an IndexedDB write that has not committed when the page is
 * closed or reloaded is aborted. The UI had already shown the change (the
 * schema gone from the list, the snippet saved), so the user was misled:
 * after the reload, the removed schema was back (reproduced: e2e
 * storageDurability.spec — a reload right after "Remove").
 *
 * The fix: before the IndexedDB write starts, the operation is written to
 * this journal in localStorage — a synchronous write that survives the
 * reload. When the IndexedDB write has committed, the entry is dropped. On
 * the next start, the stores replay whatever is still in the journal before
 * they read (customSchemaStore.loadStoredSchemas, snippetStore.loadSnippets).
 * Every operation is idempotent (remove an id; put a record by id), so a
 * replay of an operation that did commit — or that another tab is still
 * running — changes nothing.
 *
 * Only small operations go here (a schema id; one snippet, at most ~100 KB).
 * Adding a schema can be megabytes: that one is not journalled — the UI
 * shows it as pending and the page asks before closing (pendingWrites.ts).
 *
 * Never throws: without localStorage (private mode, embed mode) the journal
 * is simply not kept, and the writes behave as before.
 */
import { storageAllowed } from '../embed/embedMode';

export const JOURNAL_KEY = 'oxide-storage-journal';

export interface JournalSnippet {
  id: string;
  name: string;
  body: string;
  savedAt?: number;
}

export type JournalOp =
  | { kind: 'schema-remove'; schemaId: string }
  | { kind: 'snippet-put'; snippet: JournalSnippet; create: boolean }
  | { kind: 'snippet-delete'; snippetId: string };

export type JournalEntry = JournalOp & { entry: string };

function isEntry(v: unknown): v is JournalEntry {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  if (typeof r.entry !== 'string') return false;
  switch (r.kind) {
    case 'schema-remove':
      return typeof r.schemaId === 'string';
    case 'snippet-delete':
      return typeof r.snippetId === 'string';
    case 'snippet-put': {
      const s = r.snippet as Record<string, unknown> | undefined;
      return (
        !!s &&
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        typeof s.body === 'string' &&
        typeof r.create === 'boolean'
      );
    }
    default:
      return false;
  }
}

function read(): JournalEntry[] {
  if (!storageAllowed()) return [];
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(JOURNAL_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isEntry) : [];
  } catch {
    return [];
  }
}

function write(entries: JournalEntry[]): boolean {
  if (!storageAllowed()) return false;
  try {
    if (entries.length === 0) localStorage.removeItem(JOURNAL_KEY);
    else localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

let counter = 0;

/**
 * Record an operation before its IndexedDB write starts. Returns the entry
 * id to pass to `journalDone`, or null when it could not be recorded.
 */
export function journalBegin(op: JournalOp): string | null {
  const entry = `${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  return write([...read(), { ...op, entry }]) ? entry : null;
}

/** The IndexedDB write committed (or failed for good): forget the entry. */
export function journalDone(entry: string | null): void {
  if (entry === null) return;
  const entries = read();
  if (entries.some((e) => e.entry === entry)) write(entries.filter((e) => e.entry !== entry));
}

/** Entries still waiting, oldest first. */
export function journalEntries(): JournalEntry[] {
  return read();
}

/** Drop entries a newer intent replaces (e.g. a schema uploaded again after its removal). */
export function journalDiscard(match: (op: JournalOp) => boolean): void {
  const entries = read();
  const kept = entries.filter((e) => !match(e));
  if (kept.length !== entries.length) write(kept);
}
