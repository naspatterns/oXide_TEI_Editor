/**
 * Persistence of uploaded schemas (v0.3.2).
 *
 * Custom schemas used to live in memory only: after a reload the schema was
 * gone and the user had to find and upload the .rng again. The SOURCE text is
 * kept in IndexedDB (same database as autosave, src/storage/) and re-parsed on
 * start, so a parser fix reaches stored schemas too.
 *
 * Every function swallows storage errors (Private Mode, quota) — losing
 * persistence must never break loading a schema for the current session.
 */

import type { RngFile } from './relaxng';
import { storageAllowed } from '../embed/embedMode';
import { SCHEMAS_KEY } from '../storage/names';
import { readList, updateList } from '../storage/records';
import { journalBegin, journalDiscard, journalDone, journalEntries } from '../file/storageJournal';
import { trackPendingWrite } from '../file/pendingWrites';

/** Keep the most recently used schemas only. */
export const MAX_STORED_SCHEMAS = 8;
/** Do not persist absurdly large sources (characters, all files of a schema). */
const MAX_SOURCE_LENGTH = 12_000_000;

export interface StoredSchema {
  /** Registry id (`custom_<name>`). */
  id: string;
  /** Display name. */
  name: string;
  /** Original file name. */
  fileName: string;
  /** RELAX NG source text (the main file). */
  rngXml: string;
  /**
   * The other files of a multi-file schema (v0.6.0). Stored and removed with
   * the main file as ONE record, so the set is restored whole or not at all.
   */
  companions?: RngFile[];
  /** Path of the main file relative to the companions' root. */
  mainPath?: string;
  savedAt: number;
}

/** Characters of all files of a record. */
export function storedSchemaSize(record: Pick<StoredSchema, 'rngXml' | 'companions'>): number {
  return (
    record.rngXml.length +
    (record.companions ?? []).reduce((sum, f) => sum + f.path.length + f.text.length, 0)
  );
}

function isStoredSchema(v: unknown): v is StoredSchema {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.name === 'string' &&
    typeof r.rngXml === 'string' &&
    (r.companions === undefined ||
      (Array.isArray(r.companions) &&
        r.companions.every(
          (f: unknown) =>
            !!f &&
            typeof (f as RngFile).path === 'string' &&
            typeof (f as RngFile).text === 'string',
        )))
  );
}

/** Insert/replace a record, newest first, bounded to MAX_STORED_SCHEMAS. */
export function upsertStoredSchema(list: StoredSchema[], record: StoredSchema): StoredSchema[] {
  return [record, ...list.filter((s) => s.id !== record.id)].slice(0, MAX_STORED_SCHEMAS);
}

/** All stored schemas, newest first. Empty on any storage failure. */
export async function loadStoredSchemas(): Promise<StoredSchema[]> {
  // Embed mode (v0.10.0): schemas uploaded in normal sessions stay private.
  if (!storageAllowed()) return [];
  // v0.10.1: removals that had not committed when the page went away.
  await replayRemovals();
  try {
    const raw = await readList(SCHEMAS_KEY);
    return Array.isArray(raw) ? raw.filter(isStoredSchema) : [];
  } catch {
    return [];
  }
}

/** Identity of a stored record, for messages (no source text). */
export interface StoredSchemaRef {
  id: string;
  name: string;
  fileName: string;
}

export type SaveStoredSchemaResult =
  | {
      stored: true;
      /** Records dropped to stay within MAX_STORED_SCHEMAS. */
      evicted: StoredSchemaRef[];
    }
  | { stored: false; reason: 'too-large' | 'storage' | 'disabled'; evicted: [] };

function refOf(record: StoredSchema): StoredSchemaRef {
  return { id: record.id, name: record.name, fileName: record.fileName };
}

/** The stored list as written, tolerating anything unexpected in the slot. */
function asList(raw: unknown): StoredSchema[] {
  return Array.isArray(raw) ? raw.filter(isStoredSchema) : [];
}

// Within ONE page, writes still run one at a time (a removal right after an
// upload is applied after it). ACROSS tabs, each write is a single IndexedDB
// readwrite transaction (`update`), so two tabs storing schemas at the same
// time cannot overwrite each other's record (v0.6.3: they used to — read in
// tab A, read in tab B, write A, write B → A's schema lost).
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueueWrite<T>(write: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(write, write);
  writeQueue = run.catch(() => undefined);
  return run;
}

/**
 * Remember a schema across reloads. Never throws: the result says whether it
 * was stored, and which older schemas were dropped to make room — the caller
 * tells the user (v0.6.3; both used to be silent).
 */
export async function saveStoredSchema(
  record: Omit<StoredSchema, 'savedAt'>,
): Promise<SaveStoredSchemaResult> {
  // Embed mode: kept for this page only, deliberately (not a failure).
  if (!storageAllowed()) return { stored: false, reason: 'disabled', evicted: [] };
  if (storedSchemaSize(record) > MAX_SOURCE_LENGTH)
    return { stored: false, reason: 'too-large', evicted: [] };
  // Uploaded again after a removal: that removal must not be replayed.
  journalDiscard((op) => op.kind === 'schema-remove' && op.schemaId === record.id);
  // Not journalled (it can be megabytes): tracked as pending instead, so the
  // page asks before closing while it is still being written (v0.10.1).
  return trackPendingWrite(
    enqueueWrite(async (): Promise<SaveStoredSchemaResult> => {
      let evicted: StoredSchemaRef[] = [];
      try {
        await updateList(SCHEMAS_KEY, (raw) => {
          const list = asList(raw);
          const next = upsertStoredSchema(list, { ...record, savedAt: Date.now() });
          const kept = new Set(next.map((s) => s.id));
          evicted = list.filter((s) => !kept.has(s.id)).map(refOf);
          return next;
        });
        return { stored: true, evicted };
      } catch {
        return { stored: false, reason: 'storage', evicted: [] };
      }
    }),
  );
}

/**
 * Forget a stored schema. The intent is journalled first (synchronously, in
 * localStorage), so a reload before the IndexedDB write commits cannot bring
 * the schema back (v0.10.1): the next start replays it.
 */
export async function removeStoredSchema(id: string): Promise<void> {
  if (!storageAllowed()) return;
  const entry = journalBegin({ kind: 'schema-remove', schemaId: id });
  return enqueueWrite(async () => {
    try {
      await updateList(SCHEMAS_KEY, (raw) => asList(raw).filter((s) => s.id !== id));
      journalDone(entry);
    } catch {
      // storage unavailable — nothing to forget (the entry stays for the next start)
    }
  });
}

/** Apply journalled removals that never committed (see storageJournal.ts). */
async function replayRemovals(): Promise<void> {
  const removals = journalEntries().filter((e) => e.kind === 'schema-remove');
  if (removals.length === 0) return;
  const ids = new Set(removals.map((e) => (e.kind === 'schema-remove' ? e.schemaId : '')));
  await enqueueWrite(async () => {
    try {
      await updateList(SCHEMAS_KEY, (raw) => asList(raw).filter((s) => !ids.has(s.id)));
      for (const e of removals) journalDone(e.entry);
    } catch {
      // storage unavailable: try again next time
    }
  });
}
