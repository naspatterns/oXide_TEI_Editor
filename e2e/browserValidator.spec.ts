import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import type * as Browser from '../src/lib/browser';
import type * as Node from '../src/lib/index';
import { MINIMAL_DOC, MUTATIONS, RICH_ALL_DOC, RICH_LITE_DOC } from '../tests/accuracy/fixtures';
import { HOST } from './embedHost';

/**
 * v0.11.0: the BUILT validator entry (dist-lib/browser.js) in Chromium gives
 * exactly what the BUILT Node library gives — grammar, embedded and separate
 * Schematron rules (XPath 1.0 and 2.0), reference warnings.
 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const FIX = join(ROOT, 'tests/fixtures');
const read = (p: string) => readFileSync(join(FIX, p), 'utf8');
type Options = NonNullable<Parameters<typeof Browser.validate>[1]>;
interface Case {
  label: string;
  doc: string;
  options: Options;
}

const companions = [
  'modules/core.rng',
  'modules/header.rng',
  'common/datatypes.rng',
  'common/author.rng',
  'parts/note.rng',
];
const cases: Case[] = [];
for (const [label, doc] of [
  ['minimal', MINIMAL_DOC],
  ['rich lite', RICH_LITE_DOC],
  ['rich all', RICH_ALL_DOC],
  ...MUTATIONS.map((m) => [m.label, m.apply(m.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC)]),
] as [string, string][])
  for (const schema of ['tei_all', 'tei_lite'])
    cases.push({ label: `${label} × ${schema}`, doc, options: { schema } });
const poem = {
  text: read('rng-multi/poem.rng'),
  fileName: 'poem.rng',
  files: Object.fromEntries(companions.map((p) => [p, read(`rng-multi/${p}`)])),
};
for (const f of readdirSync(join(FIX, 'rng-multi/docs')))
  cases.push({
    label: `rng-multi/${f}`,
    doc: read(`rng-multi/docs/${f}`),
    options: { schema: poem },
  });
cases.push({
  label: 'rng-idref',
  doc: read('rng-idref/valid.xml'),
  options: { schema: read('rng-idref/ids.rng') },
});
for (const dir of readdirSync(join(FIX, 'schematron')).filter((d) =>
  existsSync(join(FIX, 'schematron', d, 'rules.sch')),
)) {
  const rules = {
    text: read(`schematron/${dir}/rules.sch`),
    fileName: 'rules.sch',
    files: Object.fromEntries(
      readdirSync(join(FIX, 'schematron', dir))
        .filter((f) => f.endsWith('.sch') && f !== 'rules.sch')
        .map((f) => [f, read(`schematron/${dir}/${f}`)]),
    ),
  };
  for (const which of ['valid', 'invalid'])
    cases.push({
      label: `schematron/${dir}/${which}`,
      doc: read(`schematron/${dir}/${which}.xml`),
      options: { schematron: rules },
    });
}

test('the built browser entry gives the results of the built Node library', async ({ page }) => {
  test.setTimeout(90_000);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(`${HOST}validate.html`);
  await page.waitForFunction(() => 'validator' in window);
  // Nothing but the entry itself so far: grammars and XPath 2.0 are lazy.
  expect(requests.filter((u) => u.includes('browser-chunks'))).toEqual([]);

  const inBrowser = await page.evaluate(async (list) => {
    const { validate } = (window as unknown as { validator: typeof Browser }).validator;
    const out = [];
    for (const c of list) out.push(await validate(c.doc, c.options));
    return out;
  }, cases);

  const node = (await import(pathToFileURL(join(ROOT, 'dist-lib/index.js')).href)) as typeof Node;
  const builtins = {
    tei_all: await node.loadBuiltinSchema('tei_all'),
    tei_lite: await node.loadBuiltinSchema('tei_lite'),
  };
  let problems = 0;
  let schematron = 0;
  for (const [i, { label, doc, options }] of cases.entries()) {
    const { schema, schematron: rules } = options;
    const files = (s: { files?: Readonly<Record<string, string>> }) => (p: string) =>
      s.files?.[p] ?? null;
    const loaded =
      schema === 'tei_all' || schema === 'tei_lite'
        ? builtins[schema]
        : typeof schema === 'string'
          ? await node.loadRelaxNgSchema(schema)
          : schema
            ? await node.loadRelaxNgSchema(schema.text, {
                path: schema.fileName,
                resolve: files(schema),
              })
            : null;
    const extra =
      rules && typeof rules === 'object'
        ? await node.loadSchematron(rules.text, { path: rules.fileName, resolve: files(rules) })
        : undefined;
    const expected = await node.validateDocument(doc, { schema: loaded, schematron: extra });
    expect(inBrowser[i], label).toEqual(expected);
    problems += expected.diagnostics.length;
    schematron += expected.diagnostics.filter((d) => d.source === 'schematron').length;
  }
  // The comparison is not empty.
  expect(cases.length).toBeGreaterThan(80);
  expect(problems).toBeGreaterThan(80);
  expect(schematron).toBeGreaterThan(20);
  for (const u of requests) expect(u.startsWith(HOST), u).toBe(true);
});

test('the example page: valid, then not', async ({ page }) => {
  await page.goto(`${HOST}validate.html`);
  await page.click('#run');
  await expect(page.locator('#result')).toHaveText('valid');
  const xml = page.locator('#xml');
  await xml.fill((await xml.inputValue()).replace('xml:id="letter-1"', 'xml:id="one"'));
  await page.click('#run');
  await expect(page.locator('#problems')).toContainText('[schematron]');
  expect(
    await page.evaluate(async () => {
      return { local: localStorage.length, dbs: (await indexedDB.databases()).length };
    }),
  ).toEqual({ local: 0, dbs: 0 });
});
