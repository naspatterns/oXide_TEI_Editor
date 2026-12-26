/**
 * Embed mode (v0.10.0) never reads or writes persistent storage: an embedding
 * page must not get autosave records, stored schemas, snippets or
 * preferences of other sessions, and the embedded editor leaves nothing
 * behind. The e2e suite proves the same in a real browser
 * (e2e/embedding.spec.ts, "storage isolation").
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const idb = vi.hoisted(() => ({
  createStore: vi.fn(() => 'own store'),
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => ['tei-editor-autosave:other']),
  update: vi.fn(async () => undefined),
}));
vi.mock('idb-keyval', () => idb);

import {
  LOCKED_STORAGE_APIS,
  __setEmbedModeForTests,
  isEmbedMode,
  lockDownStorage,
  storageAllowed,
} from '../src/embed/embedMode';
import {
  clearSnapshotByKey,
  collectSnapshots,
  initAutosaveLiveness,
  keepSnapshotDocuments,
  saveSnapshotToIDB,
  startAutoSave,
  stopAutoSave,
} from '../src/file/autoSave';
import {
  loadStoredSchemas,
  removeStoredSchema,
  saveStoredSchema,
} from '../src/schema/customSchemaStore';
import { deleteSnippet, loadSnippets, saveSnippet } from '../src/file/snippetStore';
import { getPreference, reloadPreferences, setPreference } from '../src/settings/preferences';

const doc = { id: 'd', fileName: 'a.xml', content: '<a/>' } as never;

describe('embed mode: no persistent storage', () => {
  let getItem: ReturnType<typeof vi.spyOn>;
  let setItem: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    __setEmbedModeForTests(true);
    for (const f of Object.values(idb)) f.mockClear();
    getItem = vi.spyOn(Storage.prototype, 'getItem');
    setItem = vi.spyOn(Storage.prototype, 'setItem');
  });
  afterEach(() => {
    __setEmbedModeForTests(false);
    vi.restoreAllMocks();
    stopAutoSave();
  });

  it('the flags', () => {
    expect(isEmbedMode()).toBe(true);
    expect(storageAllowed()).toBe(false);
  });

  it('autosave: no timer, no record, no other session read, nothing deleted', async () => {
    vi.useFakeTimers();
    try {
      startAutoSave(() => [doc]);
      vi.advanceTimersByTime(10 * 60_000);
    } finally {
      vi.useRealTimers();
    }
    expect(await saveSnapshotToIDB([doc])).toBe(false);
    expect(await collectSnapshots()).toEqual([]);
    await keepSnapshotDocuments(
      { sourceKey: 'k', instanceId: 'i', documents: [], timestamp: 0 } as never,
      [doc],
    );
    await clearSnapshotByKey('tei-editor-autosave:other');
    initAutosaveLiveness();
    for (const f of Object.values(idb)) expect(f).not.toHaveBeenCalled();
  });

  it('stored schemas are neither listed nor written', async () => {
    expect(await loadStoredSchemas()).toEqual([]);
    expect(
      await saveStoredSchema({ id: 'custom_x', name: 'x', fileName: 'x.rng', rngXml: '<g/>' }),
    ).toEqual({ stored: false, reason: 'disabled', evicted: [] });
    await removeStoredSchema('custom_x');
    for (const f of Object.values(idb)) expect(f).not.toHaveBeenCalled();
  });

  it('snippets live in the page only', async () => {
    const before = await loadSnippets();
    const saved = await saveSnippet({ name: 'mine', body: '<x/>' });
    expect(saved).toMatchObject({ ok: true });
    const after = await loadSnippets();
    expect(after.snippets.length).toBe(before.snippets.length + 1);
    const mine = after.snippets.find((s) => s.name === 'mine')!;
    await deleteSnippet(mine.id);
    expect((await loadSnippets()).snippets.length).toBe(before.snippets.length);
    for (const f of Object.values(idb)) expect(f).not.toHaveBeenCalled();
  });

  it('preferences are not read from or written to localStorage', () => {
    reloadPreferences();
    setPreference('locale', 'ko');
    expect(getPreference('locale')).toBe('ko');
    setPreference('locale', 'en');
    window.dispatchEvent(new StorageEvent('storage', { key: 'oxide-tei:locale', newValue: 'ko' }));
    expect(getPreference('locale')).toBe('en');
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe('outside embed mode a link can still choose not to persist', () => {
  afterEach(() => vi.restoreAllMocks());
  it('setPreference(…, {persist: false}) leaves localStorage alone', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    setPreference('locale', 'ko', { persist: false });
    expect(getPreference('locale')).toBe('ko');
    expect(setItem).not.toHaveBeenCalled();
    setPreference('locale', 'en');
    expect(setItem).toHaveBeenCalledWith('oxide-tei:locale', 'en');
  });
});

describe('lockDownStorage', () => {
  it('makes the storage APIs throw and cannot be undone', () => {
    const target = { localStorage: 1, sessionStorage: 2, indexedDB: 3 };
    expect(lockDownStorage(target)).toEqual([...LOCKED_STORAGE_APIS]);
    for (const name of LOCKED_STORAGE_APIS) {
      expect(() => (target as Record<string, unknown>)[name]).toThrow(/embed mode/);
      expect(() =>
        Object.defineProperty(target, name, { value: 'back', configurable: true }),
      ).toThrow(TypeError);
    }
  });

  it('never throws; reports only what it could lock', () => {
    const target = {};
    Object.defineProperty(target, 'indexedDB', { value: 1, configurable: false });
    expect(lockDownStorage(target)).toEqual(['localStorage', 'sessionStorage']);
    expect(lockDownStorage(Object.freeze({}))).toEqual([]);
  });
});
