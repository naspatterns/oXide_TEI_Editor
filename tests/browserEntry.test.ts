/**
 * The browser validation entry (v0.11.0), src/lib/browser.ts, on the page's
 * own DOMParser: the same results as the Node API. jsdom's XPath cannot run
 * namespaced Schematron rules, so everything with rules is compared in
 * Chromium against the built files (e2e/browserValidator.spec.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE_SIZE, SchemaLoadError, clearCache, validate } from '../src/lib/browser';
import * as api from '../src/core/api';
import { createBrowserPlatform, setXmlPlatform } from '../src/schema/platform';
import { createNodePlatform } from '../src/lib/nodePlatform';
import { __setXPath2ImporterForTests } from '../src/schema/xpath2Engine';
import { SchemaEngine } from '../src/schema/SchemaEngine';
import {
  ID_MUTATIONS,
  MINIMAL_DOC,
  MULTI_FILE_MUTATIONS,
  MUTATIONS,
  RICH_ALL_DOC,
  RICH_LITE_DOC,
} from './accuracy/fixtures';

const FIX = path.resolve(__dirname, 'fixtures');
const read = (p: string) => fs.readFileSync(path.join(FIX, p), 'utf8');
const files = Object.fromEntries(
  [
    'modules/core.rng',
    'modules/header.rng',
    'common/datatypes.rng',
    'common/author.rng',
    'parts/note.rng',
  ].map((p) => [p, read(`rng-multi/${p}`)]),
);
const POEM = { text: read('rng-multi/poem.rng'), fileName: 'poem.rng', files };
const IDS = read('rng-idref/ids.rng');

beforeEach(() => {
  setXmlPlatform(createBrowserPlatform());
  clearCache();
});
afterEach(() => {
  setXmlPlatform(null);
  __setXPath2ImporterForTests(null);
  vi.restoreAllMocks();
});

describe('same results as the Node API', () => {
  const node = createNodePlatform();
  const compare = async (
    docs: string[],
    schema: Parameters<typeof validate>[1] & object,
    load: () => Promise<api.Schema>,
  ) => {
    setXmlPlatform(node);
    const loaded = await load();
    const expected = [];
    for (const doc of docs)
      expected.push(await api.validateDocument(doc, { schema: loaded, embeddedRules: false }));
    setXmlPlatform(createBrowserPlatform());
    for (const [i, doc] of docs.entries())
      expect(await validate(doc, { ...schema, embeddedRules: false }), `#${i}`).toEqual(
        expected[i],
      );
    return expected;
  };

  it('built-in grammars × accuracy documents', { timeout: 60_000 }, async () => {
    const of = (base: string) =>
      MUTATIONS.filter((m) => (m.base === 'all') === (base === 'all')).map((m) =>
        m.apply(m.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC),
      );
    const all = await compare(
      [MINIMAL_DOC, RICH_ALL_DOC, ...of('all')],
      { schema: 'tei_all' },
      () => api.loadBuiltinSchema('tei_all'),
    );
    expect(all[1]).toMatchObject({ valid: true, checkingLevel: 'full' });
    const lite = await compare([RICH_LITE_DOC, ...of('lite')], { schema: 'tei_lite' }, () =>
      api.loadBuiltinSchema('tei_lite'),
    );
    expect(lite.filter((r) => r.valid)).toHaveLength(1);
  });

  it('project schemas: several files, ids', { timeout: 60_000 }, async () => {
    const docs = fs
      .readdirSync(path.join(FIX, 'rng-multi/docs'))
      .map((f) => read(`rng-multi/docs/${f}`));
    const valid = read('rng-multi/docs/valid.xml');
    const poem = await compare(
      [...docs, ...MULTI_FILE_MUTATIONS.map((m) => m.apply(valid)), '<poem>'],
      { schema: POEM },
      () =>
        api.loadRelaxNgSchema(POEM.text, { path: 'poem.rng', resolve: (p) => files[p] ?? null }),
    );
    expect(poem.at(-1)).toMatchObject({ wellFormed: false });
    const idDoc = read('rng-idref/valid.xml');
    await compare([idDoc, ...ID_MUTATIONS.map((m) => m.apply(idDoc))], { schema: IDS }, () =>
      api.loadRelaxNgSchema(IDS),
    );
  });
});

describe('options', () => {
  it('no schema: well-formedness only, never "valid"', async () => {
    expect(await validate('<a/>')).toMatchObject({
      valid: false,
      wellFormed: true,
      checkingLevel: 'none',
      diagnostics: [],
    });
    expect((await validate('<a>', { schema: null })).wellFormed).toBe(false);
  });

  it('the given schema counts, not the declared one', async () => {
    const doc =
      '<?xml-model href="tei_lite.rng" schematypens="http://relaxng.org/ns/structure/1.0"?><memo/>';
    const memo = `<element name="memo" xmlns="http://relaxng.org/ns/structure/1.0"><empty/></element>`;
    expect((await validate(doc, { schema: memo })).valid).toBe(true);
  });

  it('reference warnings can be turned off', async () => {
    const doc = RICH_ALL_DOC.replace('</body>', '<p><ref target="#nowhere">x</ref></p></body>');
    const on = await validate(doc, { schema: 'tei_all', embeddedRules: false });
    const off = await validate(doc, { schema: 'tei_all', embeddedRules: false, references: false });
    expect(on.referenceWarningCount).toBeGreaterThan(0);
    expect(off.referenceWarningCount).toBe(0);
  });

  it('extra Schematron rules, text or files', async () => {
    const rules = `<schema xmlns="http://purl.oclc.org/dsdl/schematron"><pattern><rule context="a"><assert test="@n">needs n</assert></rule></pattern></schema>`;
    const r = await validate('<a/>', { schematron: rules });
    expect(r.diagnostics).toMatchObject([{ source: 'schematron' }]);
    const main = `<schema xmlns="http://purl.oclc.org/dsdl/schematron"><include href="p.sch"/></schema>`;
    const part = `<pattern xmlns="http://purl.oclc.org/dsdl/schematron"><rule context="a"><assert test="@m">needs m</assert></rule></pattern>`;
    const s = await validate('<a/>', { schematron: { text: main, files: { 'p.sch': part } } });
    expect(s.diagnostics[0]!.message).toContain('needs m');
  });

  it('unusable input rejects with a readable error', async () => {
    await expect(validate('<a/>', { schema: '<oops' })).rejects.toBeInstanceOf(SchemaLoadError);
    await expect(validate('<a/>', { schema: 'tei_huge' })).rejects.toBeInstanceOf(SchemaLoadError);
    await expect(validate('<a/>', { schema: { ...POEM, files: {} } })).rejects.toMatchObject({
      code: 'needs-includes',
    });
    // A file named like an Object method is just a missing file.
    const odd = POEM.text.replace(/href="[^"]*core\.rng"/, 'href="constructor"');
    expect(odd).not.toBe(POEM.text);
    await expect(validate('<a/>', { schema: { ...POEM, text: odd } })).rejects.toMatchObject({
      code: 'needs-includes',
    });
    await expect(validate(3 as never)).rejects.toBeInstanceOf(TypeError);
    await expect(validate('<a/>', { schema: { text: 3 } as never })).rejects.toBeInstanceOf(
      TypeError,
    );
  });
});

describe('compiled once per schema text', () => {
  const schemaText = (n: number) =>
    `<element name="e${n}" xmlns="http://relaxng.org/ns/structure/1.0"><empty/></element>`;

  it('reused, also by calls at the same time; the oldest goes first', async () => {
    const load = vi.spyOn(SchemaEngine.prototype, 'loadCustomRng');
    await Promise.all([1, 1, 1].map((n) => validate(`<e${n}/>`, { schema: schemaText(n) })));
    expect(load).toHaveBeenCalledTimes(1);
    for (let n = 2; n <= CACHE_SIZE; n++) await validate('<x/>', { schema: schemaText(n) });
    await validate('<x/>', { schema: schemaText(1) }); // used again: now the newest
    expect(load).toHaveBeenCalledTimes(CACHE_SIZE);
    await validate('<x/>', { schema: schemaText(99) }); // pushes 2 out
    await validate('<x/>', { schema: schemaText(1) });
    expect(load).toHaveBeenCalledTimes(CACHE_SIZE + 1);
    await validate('<x/>', { schema: schemaText(2) });
    expect(load).toHaveBeenCalledTimes(CACHE_SIZE + 2);
    clearCache();
    await validate('<x/>', { schema: schemaText(2) });
    expect(load).toHaveBeenCalledTimes(CACHE_SIZE + 3);
  });

  it('other companion files are another schema', async () => {
    const doc = read('rng-multi/docs/valid.xml');
    expect((await validate(doc, { schema: POEM })).valid).toBe(true);
    const closed = {
      ...files,
      'parts/note.rng': files['parts/note.rng']!.replace(/name="[^"]+"/, 'name="zz"'),
    };
    const other = await validate(doc, { schema: { ...POEM, files: closed } });
    expect(other.diagnostics.length).toBeGreaterThan(0);
    const load = vi.spyOn(SchemaEngine.prototype, 'loadCustomRng');
    await validate(doc, { schema: { ...POEM, files: { ...closed } } });
    expect(load).not.toHaveBeenCalled();
  });

  it('a failed load is tried again', async () => {
    const load = vi
      .spyOn(SchemaEngine.prototype, 'loadCustomRng')
      .mockRejectedValueOnce(new Error('chunk'));
    await expect(validate('<e5/>', { schema: schemaText(5) })).rejects.toThrow('chunk');
    expect((await validate('<e5/>', { schema: schemaText(5) })).valid).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a built-in whose grammar did not load is not kept', async () => {
    const real = SchemaEngine.prototype.loadBuiltin;
    const load = vi
      .spyOn(SchemaEngine.prototype, 'loadBuiltin')
      .mockImplementationOnce(async function (this: SchemaEngine, id) {
        const info = await real.call(this, id);
        return { ...info, grammar: undefined, grammarLoadError: 'offline' };
      });
    const first = await validate(RICH_LITE_DOC, { schema: 'tei_lite', embeddedRules: false });
    expect(first).toMatchObject({ checkingLevel: 'limited', valid: false });
    const again = await validate(RICH_LITE_DOC, { schema: 'tei_lite', embeddedRules: false });
    expect(again.checkingLevel).toBe('full');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('the XPath 2.0 engine is asked for again after it failed to load', async () => {
    const rules = `<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt2"><pattern><rule context="a"><assert test="matches(@n, '^x')">x</assert></rule></pattern></schema>`;
    let online = false;
    const importer = vi.fn(async () => {
      if (!online) throw new Error('offline');
      return await import('fontoxpath');
    });
    __setXPath2ImporterForTests(importer as never);
    const first = await validate('<a n="y"/>', { schematron: rules });
    expect(first.diagnostics.filter((d) => !d.notice)).toEqual([]);
    online = true;
    const second = await validate('<a n="y"/>', { schematron: rules });
    expect(second.diagnostics).toMatchObject([{ source: 'schematron', severity: 'error' }]);
  });
});
