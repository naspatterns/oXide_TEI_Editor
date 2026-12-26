import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

/**
 * Another app's data on the same origin, and the profile v0.12.0 leaves
 * behind (docs/storage.md). Everything runs in a blank page of the origin.
 */

/** A page of the app's origin that does not run the app. */
export const BLANK = './manifest.json';

export interface OldProfile {
  records: Record<string, unknown>;
  settings: Record<string, string>;
}

/** Put records into idb-keyval's shared default database, where v0.12.0 wrote. */
export const putOldRecords = (page: Page, records: Record<string, unknown>) =>
  page.evaluate(async (all) => {
    const open = indexedDB.open('keyval-store');
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      open.onupgradeneeded = () => open.result.createObjectStore('keyval');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = db.transaction('keyval', 'readwrite');
    for (const [key, value] of Object.entries(all)) tx.objectStore('keyval').put(value, key);
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  }, records);

/** Keys of one database, or null when there is no such database. */
export const keysIn = (page: Page, database: string, store: string) =>
  page.evaluate(
    async ([name, storeName]) => {
      if (!(await indexedDB.databases()).some((d) => d.name === name)) return null;
      const open = indexedDB.open(name);
      await new Promise((r) => (open.onsuccess = r));
      const request = open.result.transaction(storeName).objectStore(storeName).getAllKeys();
      await new Promise((r) => (request.onsuccess = r));
      open.result.close();
      return request.result.map(String).sort();
    },
    [database, store],
  );
export const oldKeys = (page: Page) => keysIn(page, 'keyval-store', 'keyval');
export const ownKeys = (page: Page) => keysIn(page, 'oxide-tei:data', 'records');

/** What another app of the origin might have: every kind, with confusing names. */
export async function seedForeign(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const write = async (name: string, version: number, stores: Record<string, unknown[][]>) => {
      const open = indexedDB.open(name, version);
      open.onupgradeneeded = () => {
        for (const s of Object.keys(stores))
          if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s);
      };
      await new Promise((resolve, reject) => {
        open.onsuccess = resolve;
        open.onerror = () => reject(open.error);
      });
      for (const [s, rows] of Object.entries(stores)) {
        const tx = open.result.transaction(s, 'readwrite');
        for (const [key, value] of rows) tx.objectStore(s).put(value, key as IDBValidKey);
        await new Promise((r) => (tx.oncomplete = r));
      }
      open.result.close();
    };
    // The same library with its default names, and keys close to ours.
    await write('keyval-store', 1, {
      keyval: [
        ['drafts', { text: '다른 앱의 원고', bytes: new Uint8Array([0, 1, 254, 255]) }],
        ['tei-editor-autosaved', 'similar'],
        ['tei-editor-autosave;', 'just past our keys'],
        ['oxide-user-snippets:mine', [1, 2]],
        [7, 'a number as key'],
      ],
    });
    await write('oxide-tei', 3, { a: [['k', 'v']], b: [[1, new Date(0)]] });
    await write('dogear:works', 1, { works: [['w1', { title: '글' }]] });
    const settings = {
      'dogear:settings': '{"nickname":"가"}',
      'oxide-for-students:drafts': '<TEI/>',
      'oxide-tei': 'similar',
      'oxide-tei:themes': 'similar',
      'tei-editor': 'similar',
      theme: 'dark',
    };
    for (const [k, v] of Object.entries(settings)) localStorage.setItem(k, v);
    sessionStorage.setItem('other-app', 'session');
    document.cookie = 'other_app=cookie; path=/';
    for (const name of [
      'dogear:offline:/dogear/:1',
      'oxide-for-students-1',
      'oxide-tei-viewer-1',
    ]) {
      const cache = await caches.open(name);
      await cache.put(
        '/other/app.js',
        new Response(new Uint8Array([1, 2, 3, 200]), { headers: { 'X-App': name } }),
      );
    }
  });
}

/** Every foreign item but sessionStorage (one tab's own), value for value. */
export const foreignState = (page: Page) =>
  page.evaluate(async () => {
    const plain = (value: unknown): unknown =>
      value instanceof Uint8Array
        ? { bytes: [...value] }
        : value instanceof Date
          ? { date: value.getTime() }
          : Array.isArray(value)
            ? value.map(plain)
            : value && typeof value === 'object'
              ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
              : value;
    const out: unknown[] = [];
    for (const name of ['keyval-store', 'oxide-tei', 'dogear:works']) {
      const open = indexedDB.open(name);
      await new Promise((r) => (open.onsuccess = r));
      const db = open.result;
      out.push([name, db.version, [...db.objectStoreNames]]);
      for (const s of db.objectStoreNames) {
        const store = db.transaction(s).objectStore(s);
        const [keys, values] = [store.getAllKeys(), store.getAll()];
        await new Promise((r) => (values.onsuccess = r));
        out.push(keys.result, plain(values.result));
      }
      db.close();
    }
    // Ours: the settings, their former names (read, left in place), the journal.
    const ours =
      /^(oxide-tei:(theme|locale|reference-checks|tag-usage)|tei-editor-theme|oxide-(locale|reference-checks|tag-usage|storage-journal))$/;
    out.push(
      Object.entries(localStorage)
        .filter(([k]) => !ours.test(k))
        .sort(),
    );
    out.push(document.cookie);
    for (const name of (await caches.keys()).sort()) {
      if (/^oxide-tei-(v\d|meta$)/.test(name)) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = (await cache.match(request))!;
        const body = [...new Uint8Array(await response.arrayBuffer())];
        out.push([name, new URL(request.url).pathname, [...response.headers], body]);
      }
    }
    return JSON.stringify(out, null, 1);
  });

const doc = (text: string) => `<TEI xmlns="http://www.tei-c.org/ns/1.0">${text}</TEI>`;
const RNG = 'tests/fixtures/rng-multi';

/** Two crashed tabs, schemas (one of several files), snippets, a journal, settings. */
export function oldProfile(): OldProfile {
  const schema = (id: string, savedAt: number, rngXml: string, more: object = {}) => ({
    id: `custom_${id}`,
    name: id,
    fileName: `${id}.rng`,
    rngXml,
    savedAt,
    ...more,
  });
  const small = (el: string) =>
    `<element name="${el}" xmlns="http://relaxng.org/ns/structure/1.0"><text/></element>`;
  const included = [
    'modules/core.rng',
    'modules/header.rng',
    'common/datatypes.rng',
    'common/author.rng',
    'parts/note.rng',
  ];
  return {
    records: {
      'tei-editor-autosave:tab-one': {
        instanceId: 'tab-one',
        documents: [
          { fileName: 'first.xml', content: doc('first') },
          { fileName: 'second.xml', content: doc('second') },
        ],
        timestamp: Date.now() - 60_000,
      },
      'tei-editor-autosave:tab-two': {
        instanceId: 'tab-two',
        documents: [{ fileName: 'third.xml', content: doc('third') }],
        timestamp: Date.now() - 30_000,
      },
      'tei-editor-custom-schemas': [
        schema('poem', 3, readFileSync(`${RNG}/poem.rng`, 'utf8'), {
          mainPath: 'poem.rng',
          companions: included.map((path) => ({
            path,
            text: readFileSync(`${RNG}/${path}`, 'utf8'),
          })),
        }),
        schema('memo', 2, small('memo')),
        schema('removed', 1, small('removed')),
      ],
      'oxide-user-snippets': [
        { id: 'user:b', name: 'snippet-b', body: '<seg>b</seg>', savedAt: 2 },
        { id: 'user:a', name: 'snippet-a', body: '<seg>a</seg>', savedAt: 1 },
      ],
    },
    settings: {
      'tei-editor-theme': 'dark',
      'oxide-reference-checks': 'false',
      'oxide-tag-usage': '{"hi":{"count":3,"lastUsed":1}}',
      // Removed and added just before the browser went away.
      'oxide-storage-journal': JSON.stringify([
        { kind: 'schema-remove', schemaId: 'custom_removed', entry: 'j1' },
        {
          kind: 'snippet-put',
          snippet: { id: 'user:c', name: 'snippet-c', body: '<seg>c</seg>', savedAt: 3 },
          create: true,
          entry: 'j2',
        },
      ]),
    },
  };
}

export async function seedOldProfile(page: Page, profile = oldProfile()): Promise<void> {
  await putOldRecords(page, profile.records);
  await page.evaluate((settings) => {
    for (const [k, v] of Object.entries(settings)) localStorage.setItem(k, v);
  }, profile.settings);
}
