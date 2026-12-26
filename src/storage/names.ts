/**
 * Every name under which this app keeps something in the browser (v0.12.1).
 *
 * A browser gives storage to an ORIGIN, not to a path: on
 * `naspatterns.github.io` other apps share IndexedDB, localStorage, Cache
 * Storage, channels and locks with oXide. A name of our own is the only thing
 * that keeps us apart, so no library default is used and nothing is deleted
 * by enumeration.
 *
 * This file and `public/sw.js` (which cannot import) are the only places
 * where such a name is written; docs/storage.md describes each of them.
 * tests/storageNames.test.ts fails when code, register and scan disagree.
 */

// ─── IndexedDB ───

/** This app's own database and its one object store (since v0.12.1). */
export const OWN_DATABASE = 'oxide-tei:data';
export const OWN_OBJECT_STORE = 'records';

/**
 * Where the records were until v0.12.0: the DEFAULT database of the
 * idb-keyval library, which any other app of the origin may use too. Read by
 * legacyStore.ts only, which touches nothing but the record keys below.
 */
export const LEGACY_DATABASE = 'keyval-store';
export const LEGACY_OBJECT_STORE = 'keyval';

/** Record keys. The same in both databases. */
export const AUTOSAVE_KEY = 'tei-editor-autosave'; // single record until v0.2.3
export const AUTOSAVE_KEY_PREFIX = `${AUTOSAVE_KEY}:`; // + instance id
export const SCHEMAS_KEY = 'tei-editor-custom-schemas';
export const SNIPPETS_KEY = 'oxide-user-snippets';

export type AutosaveKey = typeof AUTOSAVE_KEY | `${typeof AUTOSAVE_KEY_PREFIX}${string}`;
export type ListKey = typeof SCHEMAS_KEY | typeof SNIPPETS_KEY;
export type RecordKey = AutosaveKey | ListKey;

export function isAutosaveKey(key: unknown): key is AutosaveKey {
  return typeof key === 'string' && (key === AUTOSAVE_KEY || key.startsWith(AUTOSAVE_KEY_PREFIX));
}

// ─── localStorage ───

/** The keys written, and the name each had until v0.12.0 (read, never written). */
export const SETTINGS = {
  theme: { key: 'oxide-tei:theme', formerKey: 'tei-editor-theme' },
  locale: { key: 'oxide-tei:locale', formerKey: 'oxide-locale' },
  referenceChecks: { key: 'oxide-tei:reference-checks', formerKey: 'oxide-reference-checks' },
  tagUsage: { key: 'oxide-tei:tag-usage', formerKey: 'oxide-tag-usage' },
} as const;
export type Setting = keyof typeof SETTINGS;

/**
 * NOT renamed: a tab of v0.12.0 that is still open writes its journal here,
 * and the entries it leaves behind must be found (see docs/storage.md).
 */
export const JOURNAL_KEY = 'oxide-storage-journal';

// ─── Channels and locks ───

/**
 * NOT renamed: these two tell tabs of the app, whatever their version, which
 * of them are alive. Under another name an open v0.12.0 tab would look
 * crashed and its document would be offered for recovery.
 */
export const LIVENESS_CHANNEL = 'oxide-autosave-liveness';
export const LIVENESS_LOCK_PREFIX = 'oxide-autosave-lock:'; // + instance id

/** Held while records move from the old database, so two tabs take turns. */
export const MOVE_LOCK = 'oxide-tei:move-records';
