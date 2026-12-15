/**
 * Persistence of uploaded schemas (v0.3.2).
 *
 * Custom schemas used to live in memory only: after a reload the schema was
 * gone and the user had to find and upload the .rng again. The SOURCE text is
 * kept in IndexedDB (same idb-keyval store as autosave) and re-parsed on
 * start, so a parser fix reaches stored schemas too.
 *
 * Every function swallows storage errors (Private Mode, quota) — losing
 * persistence must never break loading a schema for the current session.
 */

import { get, set } from 'idb-keyval';
import type { RngFile } from './relaxng';

const STORE_KEY = 'tei-editor-custom-schemas';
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
  try {
    const raw = await get<unknown>(STORE_KEY);
    return Array.isArray(raw) ? raw.filter(isStoredSchema) : [];
  } catch {
    return [];
  }
}

// Writes are read-modify-write of one list: run them one at a time, so a
// removal right after an upload (or two quick uploads) cannot overwrite each
// other's result.
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueueWrite<T>(write: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(write, write);
  writeQueue = run.catch(() => undefined);
  return run;
}

/** Remember a schema across reloads. Resolves false when it was not stored. */
export async function saveStoredSchema(record: Omit<StoredSchema, 'savedAt'>): Promise<boolean> {
  if (storedSchemaSize(record) > MAX_SOURCE_LENGTH) return false;
  return enqueueWrite(async () => {
    try {
      const list = await loadStoredSchemas();
      await set(STORE_KEY, upsertStoredSchema(list, { ...record, savedAt: Date.now() }));
      return true;
    } catch {
      return false;
    }
  });
}

/** Forget a stored schema. */
export async function removeStoredSchema(id: string): Promise<void> {
  return enqueueWrite(async () => {
    try {
      const list = await loadStoredSchemas();
      if (!list.some((s) => s.id === id)) return;
      await set(
        STORE_KEY,
        list.filter((s) => s.id !== id),
      );
    } catch {
      // storage unavailable — nothing to forget
    }
  });
}
