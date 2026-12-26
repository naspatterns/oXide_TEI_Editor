/**
 * The app's records in IndexedDB (v0.12.1): autosave snapshots, uploaded
 * schemas, user snippets — in a database of our own, not in the default one
 * of idb-keyval, which other apps of the origin may share.
 *
 * The only module that imports idb-keyval. EVERY call names our store: a call
 * without it would silently use the shared default (tests/storageNames.test.ts
 * checks). Records stored by v0.12.0 or earlier are carried over by
 * legacyStore.ts: the two lists before their first use here, the autosave
 * snapshots before recovery looks for them (autoSave.ts).
 *
 * Callers check `storageAllowed()` first: embed mode never gets here.
 */
import { createStore, del, get, keys, set, update, type UseStore } from 'idb-keyval';
import { mergeLists, moveListsOnce, readLegacyRecord } from './legacyStore';
import {
  OWN_DATABASE,
  OWN_OBJECT_STORE,
  isAutosaveKey,
  type AutosaveKey,
  type ListKey,
} from './names';

let store: UseStore | undefined;
/** Opened on first use, so that nothing is created just by loading the app. */
const ownStore = (): UseStore => (store ??= createStore(OWN_DATABASE, OWN_OBJECT_STORE));

// ─── Autosave snapshots ───

/** Keys of the autosave snapshots in OUR database. */
export async function autosaveKeys(): Promise<AutosaveKey[]> {
  return (await keys(ownStore())).filter(isAutosaveKey);
}
export const readAutosave = (key: AutosaveKey): Promise<unknown> => get<unknown>(key, ownStore());
export const writeAutosave = (key: AutosaveKey, value: unknown): Promise<void> =>
  set(key, value, ownStore());
export const deleteAutosave = (key: AutosaveKey): Promise<void> => del(key, ownStore());

// ─── Lists (one record each) ───

/** The stored list as written, or undefined. */
export async function readList(key: ListKey): Promise<unknown> {
  const moved = await moveListsOnce();
  const own = await get<unknown>(key, ownStore());
  if (moved) return own;
  // The old list could not be carried over (e.g. no space for the copy): it
  // is still where it was. Show it from there; the next access tries again.
  const old = await readLegacyRecord(key);
  return Array.isArray(old) ? mergeLists(key, own, old) : own;
}

/** One atomic read-modify-write of a list. */
export async function updateList(key: ListKey, updater: (raw: unknown) => unknown): Promise<void> {
  await moveListsOnce();
  await update<unknown>(key, updater, ownStore());
}
