/**
 * Carrying records over from idb-keyval's shared default database (v0.12.1),
 * against a real IndexedDB implementation (fake-indexeddb). A "page load" is
 * a fresh copy of the app's modules over the same databases.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IDBFactory,
  IDBKeyRange as FakeKeyRange,
  IDBObjectStore as FakeObjectStore,
} from 'fake-indexeddb';

const OLD = { db: 'keyval-store', store: 'keyval' };
const NEW = { db: 'oxide-tei:data', store: 'records' };
const SCHEMAS = 'tei-editor-custom-schemas';
const SNIPPETS = 'oxide-user-snippets';
const JOURNAL = 'oxide-storage-journal';

type Place = typeof OLD;

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

async function put(place: Place, records: Record<string, unknown>) {
  const open = indexedDB.open(place.db);
  open.onupgradeneeded = () => open.result.createObjectStore(place.store);
  const db = await done(open);
  const tx = db.transaction(place.store, 'readwrite');
  for (const [key, value] of Object.entries(records)) tx.objectStore(place.store).put(value, key);
  await new Promise((r) => (tx.oncomplete = r));
  db.close();
}
async function remove(place: Place, key: string) {
  const db = await done(indexedDB.open(place.db));
  await done(db.transaction(place.store, 'readwrite').objectStore(place.store).delete(key));
  db.close();
}
async function dump(place: Place): Promise<Record<string, unknown>> {
  if (!(await databaseNames()).includes(place.db)) return {};
  const db = await done(indexedDB.open(place.db));
  const store = db.transaction(place.store).objectStore(place.store);
  const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
  db.close();
  return Object.fromEntries(keys.map((k, i) => [String(k), values[i]]));
}
const databaseNames = async () => (await indexedDB.databases()).map((d) => d.name);

/** A page load: new modules, so a new instance and nothing remembered. */
async function load() {
  vi.resetModules();
  const [autosave, schemas, snippets, move] = await Promise.all([
    import('../src/file/autoSave'),
    import('../src/schema/customSchemaStore'),
    import('../src/file/snippetStore'),
    import('../src/storage/legacyStore'),
  ]);
  return { autosave, schemas, snippets, move };
}

const snapshot = (instanceId: string, name: string, timestamp = 1000) => ({
  instanceId,
  documents: [{ fileName: name, content: `<TEI>${name}</TEI>` }],
  timestamp,
});
const schema = (id: string, savedAt: number, extra: object = {}) => ({
  id,
  name: id,
  fileName: `${id}.rng`,
  rngXml: `<grammar><!-- ${savedAt} --></grammar>`,
  savedAt,
  ...extra,
});
const snippet = (id: string, savedAt: number, name = id) => ({
  id,
  name,
  body: `<seg>${savedAt}</seg>`,
  savedAt,
});
const ids = (list: unknown) => (list as { id: string }[]).map((x) => x.id);

const FOREIGN = {
  'other-app:notes': { text: 'not ours', list: [1, 2, 3] },
  'tei-editor-autosave;': 'just past our range',
  'tei-editor-autosaved': 'similar, not ours',
  'tei-editor': [0],
  'oxide-user-snippets-2': 'similar, not ours',
};

/** What v0.12.0 leaves behind: two crashed tabs, schemas, snippets. */
const V0120 = {
  'tei-editor-autosave:one': {
    instanceId: 'one',
    documents: [
      { fileName: 'a.xml', content: '<TEI>a</TEI>' },
      { fileName: null, content: '<TEI>b</TEI>', schemaId: 'custom_poem', schemaSource: 'user' },
    ],
    timestamp: 2000,
  },
  'tei-editor-autosave:two': snapshot('two', 'c.xml', 3000),
  [SCHEMAS]: [
    schema('custom_poem', 20, {
      mainPath: 'poem.rng',
      companions: [{ path: 'inc/line.rng', text: '<grammar/>' }],
    }),
    schema('custom_plain', 10),
  ],
  [SNIPPETS]: [snippet('user:2', 2), snippet('user:1', 1)],
};

/** Web Locks: enough of it to say which instances live. */
function stubLocks(held: Set<string>) {
  vi.stubGlobal('navigator', {
    ...navigator,
    locks: {
      request: async (name: string, options: object, callback?: (lock: unknown) => unknown) => {
        const run = callback ?? (options as unknown as (lock: unknown) => unknown);
        if (held.has(name)) return run(null);
        return run({ name });
      },
    },
  });
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', FakeKeyRange);
  stubLocks(new Set());
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('carrying a v0.12.0 profile over', () => {
  it('everything of ours arrives; the old database keeps exactly what is foreign', async () => {
    await put(OLD, { ...V0120, ...FOREIGN });
    const app = await load();
    expect(await app.schemas.loadStoredSchemas()).toEqual(V0120[SCHEMAS]);
    expect((await app.snippets.loadSnippets()).snippets).toEqual(V0120[SNIPPETS]);
    const offered = await app.autosave.loadRecoverableSnapshots();
    expect(offered.map((s) => s.sourceKey)).toEqual([
      'tei-editor-autosave:two',
      'tei-editor-autosave:one',
    ]);
    expect(offered[1].documents).toEqual(V0120['tei-editor-autosave:one'].documents);
    expect(await dump(OLD)).toEqual(FOREIGN);
    expect(await dump(NEW)).toEqual(V0120);
  });

  it('both formats of the single autosave record are found', async () => {
    for (const record of [
      { documents: [{ fileName: 'x.xml', content: 'X' }], timestamp: 5 },
      { fileName: 'x.xml', content: 'X', timestamp: 5 },
    ]) {
      vi.stubGlobal('indexedDB', new IDBFactory());
      await put(OLD, { 'tei-editor-autosave': record });
      const app = await load();
      const offered = await app.autosave.loadRecoverableSnapshots();
      expect(offered).toEqual([
        {
          documents: [{ fileName: 'x.xml', content: 'X' }],
          timestamp: 5,
          instanceId: null,
          sourceKey: 'tei-editor-autosave',
        },
      ]);
      expect(await dump(OLD)).toEqual({});
    }
  });

  it('a pending journal entry is applied after the move, not lost and not undone', async () => {
    await put(OLD, V0120);
    localStorage.setItem(
      JOURNAL,
      JSON.stringify([
        { kind: 'schema-remove', schemaId: 'custom_plain', entry: 'e1' },
        { kind: 'snippet-put', snippet: snippet('user:3', 3), create: true, entry: 'e2' },
        { kind: 'snippet-delete', snippetId: 'user:1', entry: 'e3' },
      ]),
    );
    const app = await load();
    expect(ids(await app.schemas.loadStoredSchemas())).toEqual(['custom_poem']);
    expect(ids((await app.snippets.loadSnippets()).snippets)).toEqual(['user:3', 'user:2']);
    expect(localStorage.getItem(JOURNAL)).toBeNull();
    const again = await load();
    expect(ids(await again.schemas.loadStoredSchemas())).toEqual(['custom_poem']);
  });

  it('a second start changes nothing', async () => {
    await put(OLD, { ...V0120, ...FOREIGN });
    let app = await load();
    await app.schemas.loadStoredSchemas();
    await app.autosave.loadRecoverableSnapshots();
    const before = await dump(NEW);
    app = await load();
    await app.schemas.loadStoredSchemas();
    await app.autosave.loadRecoverableSnapshots();
    expect(await dump(NEW)).toEqual(before);
    expect(await dump(OLD)).toEqual(FOREIGN);
  });
});

describe('the old database is not ours', () => {
  it('is not created by looking for it', async () => {
    const app = await load();
    await app.schemas.loadStoredSchemas();
    await app.autosave.loadRecoverableSnapshots();
    await app.autosave.clearSnapshotByKey('tei-editor-autosave:x');
    expect(await databaseNames()).not.toContain(OLD.db);
  });

  it('of another shape is left as it is', async () => {
    const other = { db: OLD.db, store: 'their-store' };
    await put(other, { [SCHEMAS]: [schema('custom_theirs', 1)] });
    const app = await load();
    expect(await app.schemas.loadStoredSchemas()).toEqual([]);
    expect(await app.autosave.loadRecoverableSnapshots()).toEqual([]);
    expect(await dump(other)).toEqual({ [SCHEMAS]: [schema('custom_theirs', 1)] });
  });

  it('a value under our key that is not our data stays there', async () => {
    const odd = { [SCHEMAS]: 'a string', 'tei-editor-autosave:z': 42, [SNIPPETS]: { a: 1 } };
    await put(OLD, odd);
    const app = await load();
    expect(await app.schemas.loadStoredSchemas()).toEqual([]);
    expect(await app.autosave.loadRecoverableSnapshots()).toEqual([]);
    await app.autosave.clearSnapshotByKey('tei-editor-autosave:z');
    expect(await dump(OLD)).toEqual(odd);
  });

  it('no foreign key is even asked for', async () => {
    await put(OLD, { ...V0120, ...FOREIGN });
    const asked: unknown[] = [];
    for (const name of ['get', 'getAllKeys', 'getAll', 'put', 'delete', 'openCursor'] as const) {
      const original = FakeObjectStore.prototype[name] as (...a: unknown[]) => unknown;
      vi.spyOn(FakeObjectStore.prototype, name).mockImplementation(function (
        this: IDBObjectStore,
        ...args: unknown[]
      ) {
        if (this.transaction.db.name === OLD.db)
          asked.push(name === 'put' ? args[1] : (args[0] ?? 'EVERYTHING'));
        return original.apply(this, args) as never;
      } as never);
    }
    const app = await load();
    await app.schemas.loadStoredSchemas();
    await app.autosave.loadRecoverableSnapshots();
    vi.restoreAllMocks();
    expect(asked.length).toBeGreaterThan(0);
    for (const key of asked) {
      if (typeof key === 'string') {
        expect(Object.keys(FOREIGN)).not.toContain(key);
        expect(key).not.toBe('EVERYTHING');
      } else
        for (const foreign of Object.keys(FOREIGN))
          expect((key as IDBKeyRange).includes(foreign), foreign).toBe(false);
    }
  });
});

describe('interrupted, or failing', () => {
  /** Make `method` fail in one of the databases until restored. */
  function failing(place: Place, method: 'put' | 'delete') {
    const original = FakeObjectStore.prototype[method] as (...a: unknown[]) => unknown;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    return vi.spyOn(FakeObjectStore.prototype, method).mockImplementation(function (
      this: IDBObjectStore,
      ...args: unknown[]
    ) {
      if (this.transaction.db.name === place.db) {
        this.transaction.abort();
        throw new DOMException('no space', 'QuotaExceededError');
      }
      return original.apply(this, args) as never;
    } as never);
  }

  it('the copy cannot be written: the originals stay, and are shown from there', async () => {
    await put(OLD, { ...V0120, ...FOREIGN });
    const spy = failing(NEW, 'put');
    let app = await load();
    expect(ids(await app.schemas.loadStoredSchemas())).toEqual(['custom_poem', 'custom_plain']);
    expect(ids((await app.snippets.loadSnippets()).snippets)).toEqual(['user:2', 'user:1']);
    const offered = await app.autosave.loadRecoverableSnapshots();
    expect(offered.map((s) => s.instanceId)).toEqual(['two', 'one']);
    expect(await dump(OLD)).toEqual({ ...V0120, ...FOREIGN });
    // Discarding one that could not be moved works, and only for that one.
    await app.autosave.clearSnapshotByKey(offered[0].sourceKey);
    expect(Object.keys(await dump(OLD))).not.toContain('tei-editor-autosave:two');
    expect(Object.keys(await dump(OLD))).toContain('tei-editor-autosave:one');
    spy.mockRestore();

    app = await load();
    expect(await app.schemas.loadStoredSchemas()).toEqual(V0120[SCHEMAS]);
    expect((await app.autosave.loadRecoverableSnapshots()).map((s) => s.instanceId)).toEqual([
      'one',
    ]);
    expect(await dump(OLD)).toEqual(FOREIGN);
  });

  it('stopped between copy and removal: found in both places, offered once', async () => {
    await put(OLD, V0120);
    const spy = failing(OLD, 'delete');
    let app = await load();
    await app.schemas.loadStoredSchemas();
    expect(await app.autosave.loadRecoverableSnapshots()).toHaveLength(2);
    expect(await dump(OLD)).toEqual(V0120);
    expect(await dump(NEW)).toEqual(V0120);
    spy.mockRestore();
    app = await load();
    expect(await app.schemas.loadStoredSchemas()).toEqual(V0120[SCHEMAS]);
    expect(await app.autosave.loadRecoverableSnapshots()).toHaveLength(2);
    expect(await dump(OLD)).toEqual({});
  });

  it('a copy that does not read back the same never costs the original', async () => {
    await put(OLD, V0120);
    const original = FakeObjectStore.prototype.put as (...a: unknown[]) => unknown;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key: unknown,
    ) {
      const damaged = this.transaction.db.name === NEW.db ? [] : value;
      return original.call(this, damaged, key) as never;
    } as never);
    const app = await load();
    await app.schemas.loadStoredSchemas();
    await app.autosave.loadRecoverableSnapshots();
    expect(await dump(OLD)).toEqual(V0120);
  });

  it('an old database that never answers does not hold the app up', async () => {
    await put(OLD, V0120);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const real = indexedDB;
      vi.stubGlobal('indexedDB', {
        open: (name: string) => (name === OLD.db ? {} : real.open(name)),
      });
      const app = await load();
      const schemas = app.schemas.loadStoredSchemas();
      const offered = app.autosave.loadRecoverableSnapshots();
      await vi.advanceTimersByTimeAsync(10_000);
      vi.useRealTimers();
      expect(await schemas).toEqual([]);
      expect(await offered).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('next to a tab of the old version', () => {
  it('a living tab keeps its snapshot; it is found once the tab is gone', async () => {
    const held = new Set(['oxide-autosave-lock:old-tab']);
    stubLocks(held);
    await put(OLD, { 'tei-editor-autosave:old-tab': snapshot('old-tab', 'v1.xml', 1) });
    let app = await load();
    expect(await app.autosave.loadRecoverableSnapshots()).toEqual([]);
    expect(await dump(NEW)).toEqual({});
    // It goes on writing where it always did, then crashes.
    await put(OLD, { 'tei-editor-autosave:old-tab': snapshot('old-tab', 'v2.xml', 2) });
    held.clear();
    app = await load();
    const offered = await app.autosave.loadRecoverableSnapshots();
    expect(offered.map((s) => s.documents[0].fileName)).toEqual(['v2.xml']);
    expect(await dump(OLD)).toEqual({});
  });

  it('a living tab that saves everything leaves nothing to offer', async () => {
    const held = new Set(['oxide-autosave-lock:old-tab']);
    stubLocks(held);
    await put(OLD, { 'tei-editor-autosave:old-tab': snapshot('old-tab', 'v1.xml', 1) });
    await (await load()).autosave.loadRecoverableSnapshots();
    await remove(OLD, 'tei-editor-autosave:old-tab');
    held.clear();
    expect(await (await load()).autosave.loadRecoverableSnapshots()).toEqual([]);
  });

  it('what it writes between copy and removal is carried over too', async () => {
    await put(OLD, { [SNIPPETS]: [snippet('user:1', 1)] });
    const original = FakeObjectStore.prototype.put as (...a: unknown[]) => unknown;
    let late: Promise<void> | undefined;
    vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: unknown[]
    ) {
      // As the copy is made, the old tab edits one snippet and adds another.
      if (this.transaction.db.name === NEW.db && !late)
        late = put(OLD, { [SNIPPETS]: [snippet('user:2', 6), snippet('user:1', 5)] });
      return original.apply(this, args) as never;
    } as never);
    const app = await load();
    const { snippets } = await app.snippets.loadSnippets();
    await late;
    // Whatever the order of the two tabs' transactions: now, or next start.
    const later = await load();
    expect((await later.snippets.loadSnippets()).snippets).toEqual([
      snippet('user:2', 6),
      snippet('user:1', 5),
    ]);
    expect(snippets.length).toBeGreaterThan(0);
    expect(await dump(OLD)).toEqual({});
  });

  it('lists it added to later are united; the later save of an item counts', async () => {
    await put(OLD, { [SCHEMAS]: [schema('a', 1)], [SNIPPETS]: [snippet('s', 9, 'old tab')] });
    await put(NEW, {
      [SCHEMAS]: [schema('b', 3), schema('a', 2)],
      [SNIPPETS]: [snippet('s', 8, 'new tab'), snippet('t', 1)],
    });
    let app = await load();
    expect(await app.schemas.loadStoredSchemas()).toEqual([schema('b', 3), schema('a', 2)]);
    expect((await app.snippets.loadSnippets()).snippets).toEqual([
      snippet('s', 9, 'old tab'),
      snippet('t', 1),
    ]);
    // More than the limit of 8: none is dropped by the move.
    const many = Array.from({ length: 8 }, (_, i) => schema(`m${i}`, 100 - i));
    await put(OLD, { [SCHEMAS]: many });
    app = await load();
    expect(ids(await app.schemas.loadStoredSchemas())).toEqual([...ids(many), 'b', 'a']);
  });

  it('of two snapshots of one tab the later one counts, in either place', async () => {
    const key = 'tei-editor-autosave:t';
    for (const [older, newer] of [
      [OLD, NEW],
      [NEW, OLD],
    ]) {
      vi.stubGlobal('indexedDB', new IDBFactory());
      await put(older, { [key]: snapshot('t', 'early.xml', 1) });
      await put(newer, { [key]: snapshot('t', 'late.xml', 2) });
      const offered = await (await load()).autosave.loadRecoverableSnapshots();
      expect(offered.map((s) => s.documents[0].fileName)).toEqual(['late.xml']);
      expect(await dump(OLD)).toEqual({});
    }
  });

  it('two new tabs moving at once lose and duplicate nothing (no locks)', async () => {
    vi.stubGlobal('navigator', { ...navigator, locks: undefined });
    vi.stubGlobal('BroadcastChannel', undefined);
    await put(OLD, { ...V0120, ...FOREIGN });
    const first = await load();
    const second = await load();
    await Promise.all([
      first.schemas.loadStoredSchemas(),
      second.schemas.loadStoredSchemas(),
      first.autosave.loadRecoverableSnapshots(),
      second.autosave.loadRecoverableSnapshots(),
    ]);
    expect(await dump(OLD)).toEqual(FOREIGN);
    expect(await dump(NEW)).toEqual(V0120);
  });
});

describe('settings', () => {
  const OLD_SETTINGS = {
    'tei-editor-theme': 'dark',
    'oxide-locale': 'ko',
    'oxide-reference-checks': 'false',
    'oxide-tag-usage': '{"p":{"count":2,"lastUsed":1}}',
    'other-app': 'theirs',
  };
  it('are read under their former names, written under the new ones; nothing is removed', async () => {
    for (const [k, v] of Object.entries(OLD_SETTINGS)) localStorage.setItem(k, v);
    vi.resetModules();
    const { getPreference, setPreference } = await import('../src/settings/preferences');
    const { readSetting } = await import('../src/storage/settings');
    expect(getPreference('locale')).toBe('ko');
    expect(getPreference('referenceChecks')).toBe(false);
    expect(readSetting('theme')).toBe('dark');
    expect(readSetting('tagUsage')).toContain('"count":2');
    setPreference('locale', 'en');
    expect(localStorage.getItem('oxide-tei:locale')).toBe('en');
    // An old tab changing its own key does not override the choice made here.
    localStorage.setItem('oxide-locale', 'ko');
    expect(readSetting('locale')).toBe('en');
    for (const [k, v] of Object.entries(OLD_SETTINGS)) expect(localStorage.getItem(k)).toBe(v);
  });
});
