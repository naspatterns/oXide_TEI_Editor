// @vitest-environment node
/**
 * The storage register (v0.12.1). The origin is shared with other apps, so
 * every storage name has to be ours, and nothing may be deleted by
 * enumeration. This scan reads the syntax tree of every source file:
 *
 *  - a storage API may be named only in the modules listed in ALLOWED;
 *  - idb-keyval is imported by records.ts only, never `clear`, and every call
 *    names our store;
 *  - no `clear()`, `deleteDatabase()`, `databases()`, no walk over
 *    localStorage;
 *  - the names in names.ts and sw.js and those in docs/storage.md are the same.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as names from '../src/storage/names';

const ROOT = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** Where each storage API may be named. A new use has to be added on purpose. */
const ALLOWED: Record<string, string[]> = {
  localStorage: ['src/storage/settings.ts'],
  sessionStorage: [],
  indexedDB: ['src/storage/legacyStore.ts'],
  caches: ['public/sw.js'],
  BroadcastChannel: ['src/file/autoSave.ts'],
  SharedWorker: [],
  cookieStore: [],
  webkitStorageInfo: [],
};
/** The same for properties: navigator.locks, navigator.storage, document.cookie, … */
const ALLOWED_PROPERTIES: Record<string, string[]> = {
  locks: ['src/file/autoSave.ts', 'src/storage/legacyStore.ts'],
  storage: ['src/App.tsx'], // navigator.storage.persist()
  serviceWorker: [
    'src/pwa/serviceWorkerUpdates.ts',
    'src/components/ProblemReport/ProblemReportDialog.tsx', // whether one is active
    'src/utils/problemReport.ts',
  ],
  cookie: [],
  getDirectory: [], // origin private file system
  deleteDatabase: [],
  databases: [],
  deleteObjectStore: [],
  ...ALLOWED,
};
const IDB_CALLS: Record<string, number> = {
  // function → number of arguments when the store is given
  get: 2,
  set: 3,
  del: 2,
  keys: 1,
  update: 3,
};

interface Source {
  file: string;
  text: string;
}

function sources(): Source[] {
  const out: Source[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const file = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(file);
      // The generated TEI tables are data only, and large.
      else if (/\.tsx?$/.test(entry.name) && !/Generated\.ts$/.test(entry.name))
        out.push({ file, text: read(file) });
    }
  };
  walk('src');
  out.push({ file: 'public/sw.js', text: read('public/sw.js') });
  return out;
}

/** Everything the rules above object to in one file. */
function violations({ file, text }: Source): string[] {
  const out: string[] = [];
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const at = (node: ts.Node) =>
    `${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const imported = new Set<string>();

  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return; // `BroadcastChannel | null` stores nothing
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier?.getText().slice(1, -1) === 'idb-keyval'
    ) {
      if (file !== 'src/storage/records.ts') out.push(`${at(node)} imports idb-keyval`);
      const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : undefined;
      if (!bindings || !ts.isNamedImports(bindings)) out.push(`${at(node)} imports it unnamed`);
      else
        for (const el of bindings.elements) {
          if (el.isTypeOnly) continue;
          const name = (el.propertyName ?? el.name).text;
          if (name !== 'createStore' && !(name in IDB_CALLS))
            out.push(`${at(el)} imports ${name} from idb-keyval`);
          if (el.propertyName) out.push(`${at(el)} renames ${name}`);
          imported.add(name);
        }
      return;
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword && /idb-keyval/.test(node.getText()))
        out.push(`${at(node)} imports idb-keyval`);
      if (ts.isIdentifier(callee) && imported.has(callee.text)) {
        if (callee.text === 'createStore') {
          if (node.arguments.map((a) => a.getText()).join() !== 'OWN_DATABASE,OWN_OBJECT_STORE')
            out.push(`${at(node)} createStore with other names`);
        } else if (
          node.arguments.length !== IDB_CALLS[callee.text] ||
          node.arguments[node.arguments.length - 1].getText() !== 'ownStore()'
        ) {
          out.push(`${at(node)} ${callee.text}() without our store`);
        }
      }
      if (ts.isPropertyAccessExpression(callee)) {
        const object = callee.expression.getText();
        // Map/Set.clear() is fine; a store's is not.
        if (callee.name.text === 'clear' && /stor|caches|record|legacy|target|source/i.test(object))
          out.push(`${at(node)} ${object}.clear()`);
        if (object === 'indexedDB' && callee.name.text === 'open') {
          const name = node.arguments[0]?.getText();
          if (name !== 'LEGACY_DATABASE' && name !== 'OWN_DATABASE')
            out.push(`${at(node)} opens ${name}`);
        }
        // Deleting a cache: only the one being installed, or what
        // cachesToDelete() picked among our own.
        if (object === 'caches' && callee.name.text === 'delete') {
          const name = node.arguments[0]?.getText();
          if (name !== 'CACHE_NAME' && name !== 'k') out.push(`${at(node)} deletes cache ${name}`);
        }
      }
    }
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const isProperty = ts.isPropertyAccessExpression(parent) && parent.name === node;
      const allowed = isProperty ? ALLOWED_PROPERTIES : ALLOWED;
      const list = Object.hasOwn(allowed, node.text) ? allowed[node.text] : undefined;
      if (list && !list.includes(file)) out.push(`${at(node)} uses ${node.text}`);
      // localStorage: by name only — no key(), no length, no Object.keys().
      if (node.text === 'localStorage' && list?.includes(file)) {
        const method =
          ts.isPropertyAccessExpression(parent) && parent.expression === node
            ? parent.name.text
            : 'as a value';
        if (!['getItem', 'setItem', 'removeItem'].includes(method))
          out.push(`${at(node)} localStorage ${method}`);
        else if (ts.isCallExpression(parent.parent)) {
          const key = parent.parent.arguments[0].getText();
          if (!['key', 'formerKey', 'JOURNAL_KEY', 'SETTINGS[setting].key'].includes(key))
            out.push(`${at(node)} localStorage key ${key}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return out;
}

const scan = (text: string, file = 'src/some/module.ts') => violations({ file, text });

describe('storage: the source keeps to the register', () => {
  it('no storage API outside its module, no enumeration, no clear()', () => {
    const all = sources();
    expect(all.length).toBeGreaterThan(100);
    expect(all.flatMap(violations)).toEqual([]);
  });

  it('a storage name is written in names.ts and sw.js only', () => {
    const known = [
      ...Object.values(names).filter((v): v is string => typeof v === 'string'),
      ...Object.values(names.SETTINGS).flatMap((s) => [s.key, s.formerKey]),
    ].filter((n) => n.length > 7); // 'records', 'keyval' are ordinary words
    const found: string[] = [];
    for (const { file, text } of sources()) {
      if (file === 'src/storage/names.ts' || file === 'public/sw.js') continue;
      const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node): void => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
          if (known.some((n) => node.text === n || node.text.startsWith(`${n}:`)))
            found.push(`${file}: ${node.text}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(tree);
    }
    expect(found).toEqual([]);
  });

  it('the scan sees what it is meant to see (self-check)', () => {
    const records = 'src/storage/records.ts';
    const settings = 'src/storage/settings.ts';
    const bad: [string, string?][] = [
      [`localStorage.setItem('x', '1')`],
      [`window.localStorage.getItem('x')`],
      [`sessionStorage.setItem('x', '1')`],
      [`document.cookie = 'a=b'`],
      [`navigator.storage.getDirectory()`],
      [`new BroadcastChannel('x')`],
      [`indexedDB.databases()`, 'src/storage/legacyStore.ts'],
      [`indexedDB.deleteDatabase(LEGACY_DATABASE)`, 'src/storage/legacyStore.ts'],
      [`indexedDB.open('other')`, 'src/storage/legacyStore.ts'],
      [`legacyRecords(db).clear()`, 'src/storage/legacyStore.ts'],
      [`caches.keys().then((all) => all.map((n) => caches.delete(n)))`, 'public/sw.js'],
      [`import { get } from 'idb-keyval'`],
      [`import { get } from 'idb-keyval'; get('a')`, records],
      [`import { update } from 'idb-keyval'; update('a', f)`, records],
      [`import { clear } from 'idb-keyval'; clear(ownStore())`, records],
      [`import * as idb from 'idb-keyval'`, records],
      [`import { createStore } from 'idb-keyval'; createStore('keyval-store', 'keyval')`, records],
      [`await import('idb-keyval')`],
      [`localStorage.clear()`, settings],
      [`Object.keys(localStorage)`, settings],
      [`for (const k in localStorage) f(k)`, settings],
      [`localStorage.removeItem(localStorage.key(0))`, settings],
      [`localStorage.setItem('another', '1')`, settings],
    ];
    for (const [text, file] of bad) expect(scan(text, file), text).not.toEqual([]);
    expect(scan(`import { get } from 'idb-keyval'; get('a', ownStore())`, records)).toEqual([]);
    expect(scan(`const seen = new Map(); seen.clear()`)).toEqual([]);
  });
});

describe('storage: docs/storage.md', () => {
  const worker = read('public/sw.js');
  const constant = (name: string) => new RegExp(`const ${name} = '([^']+)'`).exec(worker)![1];

  /** Every name in the code, the way the register writes it. */
  const inCode = [
    names.OWN_DATABASE,
    names.LEGACY_DATABASE,
    names.AUTOSAVE_KEY,
    `${names.AUTOSAVE_KEY_PREFIX}<instance>`,
    names.SCHEMAS_KEY,
    names.SNIPPETS_KEY,
    ...Object.values(names.SETTINGS).flatMap((s) => [s.key, s.formerKey]),
    names.JOURNAL_KEY,
    names.LIVENESS_CHANNEL,
    `${names.LIVENESS_LOCK_PREFIX}<instance>`,
    names.MOVE_LOCK,
    `${constant('CACHE_PREFIX')}<version>-<time>`,
    constant('META_CACHE'),
  ];

  it('lists exactly the names in the code', () => {
    const rows = [...read('docs/storage.md').matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]);
    expect(rows.sort()).toEqual([...inCode].sort());
  });

  it('every exported name of names.ts is covered', () => {
    const covered = new Set([
      ...inCode,
      names.AUTOSAVE_KEY_PREFIX,
      names.LIVENESS_LOCK_PREFIX,
      names.OWN_OBJECT_STORE, // in the "Where" column
      names.LEGACY_OBJECT_STORE,
    ]);
    const exported = Object.values(names).filter((v): v is string => typeof v === 'string');
    expect(exported.filter((n) => !covered.has(n))).toEqual([]);
  });

  it('every name carries the app’s own mark; the shared database is the exception', () => {
    const own = inCode.filter((n) => n !== names.LEGACY_DATABASE);
    expect(own.filter((n) => !/^(oxide-|tei-editor-)/.test(n))).toEqual([]);
    // The names other apps could meet from now on: not the generic old ones.
    expect(names.OWN_DATABASE).toMatch(/^oxide-tei:/);
    for (const s of Object.values(names.SETTINGS)) expect(s.key).toMatch(/^oxide-tei:/);
  });
});
