/**
 * Carrying records over from the shared default database (v0.12.1).
 *
 * Until v0.12.0 the app kept its records in `keyval-store`, the default
 * database of idb-keyval. Another app of the same origin that uses the
 * library shares it, so this module is careful:
 *
 *  - it never creates that database (looking for it aborts the creation),
 *    never deletes it, and closes its connection at once;
 *  - it asks for OUR keys only, by name or by key range. Other keys are not
 *    even listed. A value under one of our keys that does not look like ours
 *    stays where it is.
 *
 * Each record is copied, the copy is read back and compared, and only then is
 * the original removed — in one transaction that first checks that the
 * original is still the one that was copied (an open v0.12.0 tab may have
 * written meanwhile; then the record is carried over again). Interrupted
 * anywhere, the next start finds the original, or a complete copy, or both;
 * merging the same record twice changes nothing.
 *
 * This runs at every start, not once: tabs of v0.12.0 can stay open for days
 * and keep writing to the old place. Snapshots of a tab that is still ALIVE
 * are not moved — it rewrites or deletes them itself.
 *
 * docs/storage.md describes what this means for a user.
 */
import { errorMessage } from '../utils/errorMessage';
import {
  AUTOSAVE_KEY,
  AUTOSAVE_KEY_PREFIX,
  LEGACY_DATABASE,
  LEGACY_OBJECT_STORE,
  MOVE_LOCK,
  OWN_DATABASE,
  OWN_OBJECT_STORE,
  SCHEMAS_KEY,
  SNIPPETS_KEY,
  isAutosaveKey,
  type AutosaveKey,
  type ListKey,
  type RecordKey,
} from './names';

/** A start-up never waits longer than this for the old database. */
const MOVE_TIMEOUT_MS = 10_000;
/** …nor longer than this for another tab that is moving records. */
const LOCK_TIMEOUT_MS = 3_000;
const ATTEMPTS = 3;

// ─── Raw IndexedDB ───

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

/** The old database when it exists and has the library's store; else null. */
function openLegacy(): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LEGACY_DATABASE);
    let absent = false;
    request.onupgradeneeded = () => {
      // Only asked for when there is no such database: undo its creation.
      absent = true;
      request.transaction?.abort();
    };
    request.onerror = (event) => {
      if (!absent) return reject(request.error);
      event.preventDefault();
      resolve(null);
    };
    request.onsuccess = () => {
      const db = request.result;
      // Never stand in the way of another app's upgrade or deletion.
      db.onversionchange = () => db.close();
      if (db.objectStoreNames.contains(LEGACY_OBJECT_STORE)) return resolve(db);
      db.close();
      resolve(null);
    };
  });
}

function openOwn(): Promise<IDBDatabase> {
  // The same shape createStore() gives it (records.ts), whoever comes first.
  const request = indexedDB.open(OWN_DATABASE);
  request.onupgradeneeded = () => request.result.createObjectStore(OWN_OBJECT_STORE);
  return result(request);
}

const legacyRecords = (db: IDBDatabase, mode: IDBTransactionMode) =>
  db.transaction(LEGACY_OBJECT_STORE, mode).objectStore(LEGACY_OBJECT_STORE);

// ─── What a record of ours looks like, and how two copies become one ───

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function looksLikeOurs(key: RecordKey, value: unknown): boolean {
  if (!isAutosaveKey(key)) return Array.isArray(value);
  return isObject(value) && (Array.isArray(value.documents) || typeof value.content === 'string');
}

/** Plain data only (strings, numbers, lists, objects), so JSON compares it. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const numberOf = (value: unknown, field: string): number => {
  const n = isObject(value) ? value[field] : undefined;
  return typeof n === 'number' ? n : 0;
};

/**
 * Both lists as one. An item in both (same id) is taken from the side that
 * saved it last; nothing is dropped, not even above the limits of the stores
 * (they apply, with their usual message, at the next save).
 */
export function mergeLists(key: ListKey, own: unknown, old: unknown[]): unknown[] {
  if (!Array.isArray(own)) return old;
  const idOf = (item: unknown) => (isObject(item) ? item.id : undefined);
  const added: unknown[] = [];
  const merged = [...(own as unknown[])];
  for (const item of old) {
    const id = idOf(item);
    const at = merged.findIndex((m) => (id === undefined ? same(m, item) : idOf(m) === id));
    if (at < 0) added.push(item);
    else if (numberOf(item, 'savedAt') > numberOf(merged[at], 'savedAt')) merged[at] = item;
  }
  if (added.length === 0) return merged;
  merged.unshift(...added);
  // Schemas are kept newest first: the oldest is the one a later save drops.
  return key === SCHEMAS_KEY
    ? merged.sort((a, b) => numberOf(b, 'savedAt') - numberOf(a, 'savedAt'))
    : merged;
}

function merge(key: RecordKey, own: unknown, old: unknown): unknown {
  if (own === undefined) return old;
  if (!isAutosaveKey(key)) return mergeLists(key, own, old as unknown[]);
  return numberOf(old, 'timestamp') > numberOf(own, 'timestamp') ? old : own;
}

// ─── Moving one record ───

/** True when nothing of ours is left under `key` in the old database. */
async function moveRecord(legacy: IDBDatabase, own: IDBDatabase, key: RecordKey): Promise<boolean> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const original: unknown = await result(legacyRecords(legacy, 'readonly').get(key));
    if (original === undefined) return true;
    if (!looksLikeOurs(key, original)) return true; // not ours to move or remove

    // 1. Copy, flushed to disk before the original goes.
    const tx = own.transaction(OWN_OBJECT_STORE, 'readwrite', { durability: 'strict' });
    const done = committed(tx);
    let copy: unknown;
    const target = tx.objectStore(OWN_OBJECT_STORE);
    const current = target.get(key);
    current.onsuccess = () => {
      copy = merge(key, current.result, original);
      target.put(copy, key);
    };
    await done;

    // 2. Verify: read the copy back.
    const readBack: unknown = await result(
      own.transaction(OWN_OBJECT_STORE).objectStore(OWN_OBJECT_STORE).get(key),
    );
    if (!same(readBack, copy)) continue;

    // 3. Remove the original, unless it changed since it was read.
    const source = legacyRecords(legacy, 'readwrite');
    const removal = committed(source.transaction);
    let removed = false;
    const latest = source.get(key);
    latest.onsuccess = () => {
      removed = same(latest.result, original);
      if (removed) source.delete(key);
    };
    await removal;
    if (removed) return true;
  }
  return false;
}

/** Run `work` on both databases; `absent` when there is no old database. */
async function withDatabases<T>(
  absent: T,
  work: (legacy: IDBDatabase, own: IDBDatabase) => Promise<T>,
): Promise<T> {
  if (typeof indexedDB === 'undefined') return absent;
  const legacy = await openLegacy();
  if (!legacy) return absent;
  try {
    const own = await openOwn();
    try {
      return await work(legacy, own);
    } finally {
      own.close();
    }
  } finally {
    legacy.close();
  }
}

/**
 * One tab at a time. The lock only saves work and rules out odd interleavings;
 * moving is safe without it, so a browser without locks, or a frozen tab that
 * holds it, does not stop anything.
 */
async function takingTurns<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator === 'undefined' || typeof navigator.locks?.request !== 'function')
    return work();
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), LOCK_TIMEOUT_MS);
  let started = false;
  try {
    return await navigator.locks.request(MOVE_LOCK, { signal: waiting.signal }, () => {
      started = true;
      clearTimeout(timer);
      return work();
    });
  } catch (error) {
    if (started) throw error;
    return work();
  } finally {
    clearTimeout(timer);
  }
}

/** `work`, or `late` when it takes too long (it goes on in the background). */
function withTimeout<T>(work: Promise<T>, late: T): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(late), MOVE_TIMEOUT_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

const warn = (error: unknown) =>
  console.warn('Records of an earlier version could not be carried over:', errorMessage(error));

// ─── Entry points ───

let lists: Promise<boolean> | undefined;

/**
 * Carry the uploaded schemas and the snippets over. Once per page load;
 * resolves false when it failed (then the next call tries again). Never
 * rejects.
 */
export function moveListsOnce(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(true);
  lists ??= withTimeout(
    takingTurns(() =>
      withDatabases(true, async (legacy, own) => {
        let complete = true;
        for (const key of [SCHEMAS_KEY, SNIPPETS_KEY] as const) {
          try {
            complete = (await moveRecord(legacy, own, key)) && complete;
          } catch (error) {
            warn(error); // the other list is moved all the same
            complete = false;
          }
        }
        return complete;
      }),
    ),
    true,
  )
    .catch((error: unknown) => {
      warn(error);
      return false;
    })
    .then((moved) => {
      if (!moved) lists = undefined;
      return moved;
    });
  return lists;
}

/** One record of ours that is still in the old database; undefined if none. */
export async function readLegacyRecord(key: RecordKey): Promise<unknown> {
  try {
    if (typeof indexedDB === 'undefined') return undefined;
    const legacy = await openLegacy();
    if (!legacy) return undefined;
    try {
      return await result(legacyRecords(legacy, 'readonly').get(key));
    } finally {
      legacy.close();
    }
  } catch {
    return undefined;
  }
}

/** Instance that wrote a snapshot; null for the single record of old versions. */
export function snapshotOwner(key: AutosaveKey, value: unknown): string | null {
  if (key === AUTOSAVE_KEY) return null;
  const id = isObject(value) ? value.instanceId : undefined;
  return typeof id === 'string' ? id : key.slice(AUTOSAVE_KEY_PREFIX.length);
}

/**
 * Carry over the autosave snapshots of tabs that are gone. `liveAmong` tells
 * which of the given instances are alive: their snapshots stay, because a
 * v0.12.0 tab keeps rewriting its own in the old place, and removes it there
 * when everything is saved — a copy here would then be offered for nothing.
 *
 * Returns the snapshots that could not be moved, so that they are offered for
 * recovery from where they are. Never rejects.
 */
export async function moveAutosaves(
  liveAmong: (instanceIds: string[]) => Promise<Set<string>>,
): Promise<Map<AutosaveKey, unknown>> {
  const left = new Map<AutosaveKey, unknown>();
  if (typeof indexedDB === 'undefined') return left;
  try {
    await withTimeout(
      takingTurns(() =>
        withDatabases(undefined, async (legacy, own) => {
          const store = legacyRecords(legacy, 'readonly');
          // ';' follows ':' — the range holds exactly the keys with our prefix.
          const ours = IDBKeyRange.bound(AUTOSAVE_KEY_PREFIX, `${AUTOSAVE_KEY};`, false, true);
          const [named, single] = await Promise.all([
            result(store.getAllKeys(ours)),
            result(store.getAllKeys(AUTOSAVE_KEY)),
          ]);
          const found: { key: AutosaveKey; value: unknown; owner: string | null }[] = [];
          for (const key of [...single, ...named].filter(isAutosaveKey)) {
            const value: unknown = await result(legacyRecords(legacy, 'readonly').get(key));
            if (looksLikeOurs(key, value))
              found.push({ key, value, owner: snapshotOwner(key, value) });
          }
          const owners = found.flatMap((f) => (f.owner === null ? [] : [f.owner]));
          const live = owners.length > 0 ? await liveAmong(owners) : new Set<string>();
          for (const { key, value, owner } of found) {
            if (owner !== null && live.has(owner)) continue;
            left.set(key, value);
            try {
              if (await moveRecord(legacy, own, key)) left.delete(key);
            } catch (error) {
              warn(error);
            }
          }
        }),
      ),
      undefined,
    );
  } catch (error) {
    warn(error);
  }
  return left;
}

/**
 * Remove one snapshot from the old database as well, after the user recovered
 * or discarded it: normally nothing is left there, but a snapshot that could
 * not be moved must not be offered for ever.
 */
export async function forgetLegacyAutosave(key: AutosaveKey): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const legacy = await openLegacy();
  if (!legacy) return;
  try {
    const store = legacyRecords(legacy, 'readwrite');
    const done = committed(store.transaction);
    const current = store.get(key);
    current.onsuccess = () => {
      if (current.result !== undefined && looksLikeOurs(key, current.result)) store.delete(key);
    };
    await done;
  } finally {
    legacy.close();
  }
}
