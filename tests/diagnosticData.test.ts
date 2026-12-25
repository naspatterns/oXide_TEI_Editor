// @vitest-environment node
/**
 * v0.12.0: diagnostics as data — a stable `code`, the names involved and the
 * complete lists the messages shorten. Through the Node library, so what a
 * program receives is what is checked. docs/diagnostics.md is the reference.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  loadBuiltinSchema,
  loadRelaxNgSchema,
  loadSchematron,
  validateDocument,
  validateFiles,
  type Diagnostic,
  type Schema,
  type ValidateOptions,
} from '../src/lib/index';
import { validateXml } from '../src/schema/xmlValidator';
import { parseRng } from '../src/schema/rngParser';
import { RngGrammar } from '../src/schema/relaxng';
import { setExpectationReader } from '../src/schema/relaxng/validate';
import { createExpectationReader } from '../src/schema/relaxng/expectations';
import type { ValidationError } from '../src/types/schema';
import { ID_SCHEMA } from './fixtures/engineFixCases';
import { MUTATIONS, RICH_ALL_DOC, RICH_LITE_DOC } from './accuracy/fixtures';

const RNG = 'http://relaxng.org/ns/structure/1.0';
const XSD = 'http://www.w3.org/2001/XMLSchema-datatypes';
const TEI = 'http://www.tei-c.org/ns/1.0';

/** `start` is the content of <start>; `defs` further definitions. */
const rng = (start: string, defs = '', attrs = '') =>
  `<grammar xmlns="${RNG}" datatypeLibrary="${XSD}" ${attrs}><start>${start}</start>${defs}</grammar>`;

async function check(xml: string, schema: string | Schema | null, options: ValidateOptions = {}) {
  const loaded = typeof schema === 'string' ? await loadRelaxNgSchema(schema) : schema;
  return (await validateDocument(xml, { schema: loaded, ...options })).diagnostics;
}
/** The data of a diagnostic, without its text and position. */
function dataOf(d: Diagnostic | undefined) {
  const {
    severity: _s,
    source: _o,
    message: _m,
    line: _l,
    column: _c,
    endLine: _el,
    endColumn: _ec,
    ...data
  } = d!;
  return data;
}
const only = (list: Diagnostic[]) => {
  expect(list.map((d) => d.message)).toHaveLength(1);
  return list[0]!;
};

// ─── a small schema with every kind of content ───

const SMALL = rng(
  `<element name="doc">
     <optional><attribute name="kind"><choice><value>a</value><value>b</value></choice></attribute></optional>
     <optional><attribute name="lang"/></optional>
     <element name="head"><text/></element>
     <choice><element name="p"><text/></element><element name="ab"><text/></element></choice>
     <zeroOrMore><element name="note">
       <attribute name="n"/>
       <choice><attribute name="who"/><attribute name="resp"/></choice>
       <zeroOrMore><element name="p"><text/></element></zeroOrMore>
     </element></zeroOrMore>
     <optional><element name="size"><choice><value>small</value><value>big</value><data type="integer"/></choice></element></optional>
   </element>`,
);

describe('the grammar engine', () => {
  it('misplaced element: names, parent and what is allowed there', async () => {
    const d = only(await check('<doc><head/><p/><note n="1" who="x"><head/></note></doc>', SMALL));
    expect(d.message).toBe('<head> is not allowed here in <note>; expected <p>');
    expect(dataOf(d)).toEqual({
      code: 'element-not-allowed',
      element: 'head',
      parent: 'note',
      expectedElements: ['p'],
    });
  });

  it('an element that comes too early', async () => {
    const d = (await check('<doc><p/></doc>', SMALL))[0]!;
    expect(d.message).toContain('is not allowed here yet');
    expect(dataOf(d)).toEqual({
      code: 'element-not-allowed-yet',
      element: 'p',
      parent: 'doc',
      expectedElements: ['head'],
    });
  });

  it('nothing allowed: an empty list, not a missing one', async () => {
    const d = only(await check('<doc><head/><p/><size>big</size><note n="" who=""/></doc>', SMALL));
    expect(dataOf(d)).toMatchObject({ code: 'element-not-allowed', expectedElements: [] });
  });

  it('unknown element; its parent is the element around it, the document element has none', async () => {
    expect(dataOf(only(await check('<doc><head/><p/><zz/></doc>', SMALL)))).toEqual({
      code: 'unknown-element',
      element: 'zz',
      parent: 'doc',
      expectedElements: ['note', 'size'],
    });
    const root = (await check('<zz/>', SMALL))[0]!;
    expect(dataOf(root)).toEqual({
      code: 'unknown-element',
      element: 'zz',
      expectedElements: ['doc'],
    });
    // Below an unknown element the schema expects nothing in particular.
    const below = (await check('<doc><head/><p/><zz><yy/></zz></doc>', SMALL))[1]!;
    expect(dataOf(below)).toEqual({ code: 'unknown-element', element: 'yy', parent: 'zz' });
  });

  it('wrong document element', async () => {
    const d = (await check('<note n="1" who="x"/>', SMALL))[0]!;
    expect(dataOf(d)).toEqual({
      code: 'root-not-allowed',
      element: 'note',
      expectedElements: ['doc'],
    });
  });

  it('incomplete: one requirement at a time, its alternatives together', async () => {
    const d = only(await check('<doc><head/></doc>', SMALL));
    expect(d.message).toBe('<doc> is incomplete: missing <p>, <ab>');
    expect(dataOf(d)).toMatchObject({
      code: 'incomplete-content',
      element: 'doc',
      missingElements: [['p', 'ab']],
      expectedElements: ['p', 'ab'],
    });
    // Of a sequence only what comes next is listed.
    expect(only(await check('<doc/>', SMALL)).missingElements).toEqual([['head']]);
  });

  it('requirements in any order are separate entries', async () => {
    const schema = rng(
      `<element name="r"><interleave><element name="a"><empty/></element><element name="b"><empty/></element>
       <optional><element name="c"><empty/></element></optional></interleave></element>`,
    );
    const d = only(await check('<r/>', schema));
    expect(d.missingElements).toEqual([['a'], ['b']]);
    expect([...d.expectedElements!].sort()).toEqual(['a', 'b', 'c']);
  });

  it('nothing is certain when an alternative needs none', async () => {
    const elements = rng(
      '<element name="r"><choice><element name="a"><empty/></element><data type="integer"/></choice></element>',
    );
    const d = only(await check('<r/>', elements));
    expect(dataOf(d)).toEqual({
      code: 'incomplete-content',
      element: 'r',
      missingElements: [],
      expectedElements: ['a'],
    });
    const attributes = rng(
      '<element name="r"><attribute name="n"/><choice><attribute name="k"/><element name="a"><empty/></element></choice></element>',
    );
    expect((await check('<r><a/></r>', attributes))[0]!.missingAttributes).toEqual([['n']]);
  });

  it('text where none is allowed, and a wrong text value', async () => {
    const text = only(await check('<doc>\n  stray   text\n<head/><p/></doc>', SMALL));
    expect(dataOf(text)).toEqual({
      code: 'text-not-allowed',
      element: 'doc',
      value: 'stray text',
      expectedElements: ['head'],
    });
    const long = `x${'y'.repeat(80)}`;
    const value = only(await check(`<doc><head/><p/><size>${long}</size></doc>`, SMALL));
    expect(value.message).toContain('…');
    expect(dataOf(value)).toEqual({
      code: 'invalid-text',
      element: 'size',
      parent: 'doc',
      value: long,
      allowedValues: ['small', 'big'],
      allowedValuesOpen: true,
    });
  });

  it('attributes: not allowed, wrong value, missing', async () => {
    const extra = only(await check('<doc lang="x" bogus="1"><head/><p/></doc>', SMALL));
    expect(dataOf(extra)).toEqual({
      code: 'attribute-not-allowed',
      element: 'doc',
      attribute: 'bogus',
      value: '1',
      expectedAttributes: ['kind'], // lang is already there
    });
    const before = only(await check('<doc bogus="1" lang="x"><head/><p/></doc>', SMALL));
    expect(before.expectedAttributes).toEqual(['kind']); // also when it comes later
    const wrong = only(await check('<doc kind="c"><head/><p/></doc>', SMALL));
    expect(dataOf(wrong)).toEqual({
      code: 'invalid-attribute-value',
      element: 'doc',
      attribute: 'kind',
      value: 'c',
      allowedValues: ['a', 'b'],
    });
    const missing = only(await check('<doc><head/><p/><note/></doc>', SMALL));
    expect(dataOf(missing)).toEqual({
      code: 'missing-attribute',
      element: 'note',
      parent: 'doc',
      missingAttributes: [['n'], ['who', 'resp']],
    });
  });

  it('allowed values: (empty) is "", list tokens, none listed', async () => {
    const schema = (content: string) =>
      rng(`<element name="r"><attribute name="v">${content}</attribute></element>`);
    const at = async (content: string) => only(await check('<r v="?"/>', schema(content)));
    const empty = await at('<choice><value/><value>x</value></choice>');
    expect(empty.message).toContain('(empty)');
    expect(empty.allowedValues).toEqual(['', 'x']);
    const tokens = await at(
      '<list><oneOrMore><choice><value>x</value><value>y</value></choice></oneOrMore></list>',
    );
    expect(tokens.allowedValues).toEqual(['x', 'y']);
    expect(tokens).not.toHaveProperty('allowedValuesOpen');
    const typed = await at('<data type="integer"/>');
    expect(dataOf(typed)).toEqual({
      code: 'invalid-attribute-value',
      element: 'r',
      attribute: 'v',
      value: '?',
    });
  });

  it('lists are complete where the message stops', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `e${i}`);
    const schema = rng(
      `<element name="r"><optional><attribute name="v"><choice>${many.map((m) => `<value>${m}</value>`).join('')}</choice></attribute></optional>
       <zeroOrMore><choice>${many.map((m) => `<element name="${m}"><empty/></element>`).join('')}</choice></zeroOrMore></element>`,
    );
    const [attribute, element] = await check('<r v="?"><zz/><r/></r>', schema).then((l) => [
      l.find((d) => d.code === 'invalid-attribute-value')!,
      l.find((d) => d.code === 'element-not-allowed')!,
    ]);
    expect(attribute.message).toContain('…');
    expect(attribute.allowedValues).toEqual(many);
    expect(element.message).toMatch(/…|more/);
    expect(new Set(element.expectedElements)).toEqual(new Set(many));
    expect(element.expectedElements).toHaveLength(60);
  });

  it('IDs and references', async () => {
    const ids = await check(
      '<doc><a xml:id="x"/><a xml:id="x"/><ref to="nowhere"/></doc>',
      ID_SCHEMA,
    );
    expect(ids.map(dataOf)).toEqual([
      { code: 'duplicate-id', element: 'a', parent: 'doc', attribute: 'xml:id', value: 'x' },
      { code: 'dangling-idref', element: 'ref', parent: 'doc', attribute: 'to', value: 'nowhere' },
    ]);
    const uri = rng(
      '<element name="r"><zeroOrMore><element name="ptr"><attribute name="t"><data type="anyURI"/></attribute></element></zeroOrMore></element>',
    );
    const refs = await check('<r><ptr t="#no"/><ptr t="a%zz"/><ptr t="a#b#c"/></r>', uri);
    const on = { element: 'ptr', parent: 'r', attribute: 't' };
    expect(refs.map(dataOf)).toEqual([
      { code: 'dangling-pointer', ...on, value: '#no' },
      { code: 'malformed-uri-escape', ...on, value: 'a%zz' },
      { code: 'multiple-fragments', ...on, value: 'a#b#c' },
    ]);
  });

  it('notes about the check: too many problems, entities', async () => {
    const many = await check(`<doc>${'<zz/>'.repeat(1100)}</doc>`, SMALL);
    expect(dataOf(many.at(-1))).toEqual({ code: 'too-many-problems', notice: 'truncated' });
    const entities = await check('<!DOCTYPE doc [<!ENTITY e "<p/>">]><doc><head/>&e;</doc>', SMALL);
    expect(dataOf(only(entities))).toEqual({ code: 'entities-not-expanded', notice: 'limited' });
  });
});

describe('names are written as in the document', () => {
  const NS = rng(
    `<element name="r"><optional><attribute name="xml:id"/></optional><optional><attribute name="k" ns="urn:k"/></optional>
     <element name="a"><empty/></element><optional><element name="b" ns="urn:b"><empty/></element></optional></element>`,
    '',
    'ns="urn:a"',
  );

  it.each([
    ['default namespace', '<r xmlns="urn:a"/>', 'a'],
    ['a prefix', '<t:r xmlns:t="urn:a"/>', 't:a'],
    ['default and prefix: the shorter', '<r xmlns="urn:a" xmlns:t="urn:a"/>', 'a'],
  ])('%s', async (_, xml, name) => {
    expect(only(await check(xml, NS)).missingElements).toEqual([[name]]);
  });

  it('the declaration in force at the place counts, not one further out', async () => {
    const schema = rng(
      `<element name="r"><element name="in"><element name="a"><empty/></element></element></element>`,
      '',
      'ns="urn:a"',
    );
    const xml = '<r xmlns="urn:a"><x:in xmlns:x="urn:a" xmlns="urn:other"/></r>';
    expect(only(await check(xml, schema)).missingElements).toEqual([['x:a']]);
  });

  it('the same mistake under two declarations is named twice, each in its own way', async () => {
    const schema = rng(
      `<element name="w"><zeroOrMore><element name="x"><element name="a"><empty/></element></element></zeroOrMore></element>`,
      '',
      'ns="urn:a"',
    );
    const list = await check('<w xmlns="urn:a"><x/><p:x xmlns:p="urn:a" xmlns=""/></w>', schema);
    expect(list.map((d) => d.missingElements)).toEqual([[['a']], [['p:a']]]);
  });

  it('no prefix for it: {namespace}name', async () => {
    const d = only(await check('<r xmlns="urn:a"><a/><zz/></r>', NS));
    expect(d.expectedElements).toEqual(['{urn:b}b']);
    const attribute = only(await check('<r xmlns="urn:a" zz="1"><a/></r>', NS));
    expect(attribute.expectedAttributes).toEqual(['xml:id', '{urn:k}k']);
    // The default namespace is not one for attributes.
    const other = only(await check('<p:r xmlns:p="urn:a" xmlns="urn:k" zz="1"><p:a/></p:r>', NS));
    expect(other.expectedAttributes).toEqual(['xml:id', '{urn:k}k']);
  });

  it('no namespace at all is plain when nothing hides it, else {}name', async () => {
    const schema = rng('<element name="r"><element name="a"><empty/></element></element>');
    expect(only(await check('<r/>', schema)).missingElements).toEqual([['a']]);
    const hidden = rng(
      '<element name="r" ns="urn:a"><element name="a" ns=""><empty/></element></element>',
    );
    expect(only(await check('<r xmlns="urn:a"/>', hidden)).missingElements).toEqual([['{}a']]);
  });

  it('wildcards: * and {namespace}*', async () => {
    const schema = rng(
      `<element name="r"><choice><element><nsName ns="urn:n"/><empty/></element><element name="a"><empty/></element></choice></element>`,
    );
    expect(only(await check('<r xmlns:n="urn:n"/>', schema)).missingElements).toEqual([
      ['{urn:n}*', 'a'],
    ]);
    const any = rng(`<element name="r"><element><anyName/><empty/></element></element>`);
    expect(only(await check('<r/>', any)).missingElements).toEqual([['*']]);
  });

  it('wrong namespace', async () => {
    const d = (await check('<r xmlns="urn:a"><a xmlns="urn:x"/></r>', NS))[0]!;
    expect(d.message).toContain('wrong namespace');
    expect(d).toMatchObject({ code: 'wrong-namespace', element: 'a', parent: 'r' });
  });
});

describe('well-formedness', () => {
  it.each([
    ['<a><b></a>', 'unclosed-tag', 'b'],
    ['<a></b></a>', 'orphan-closing-tag', 'b'],
  ])('%s', async (xml, code, element) => {
    const list = await check(xml, null);
    expect(list.map((d) => [d.code, d.element])).toContainEqual([code, element]);
  });

  it('every one has a code; the parser’s own message is xml-syntax', async () => {
    const list = await check('<a x="1" x="2"/>', null);
    expect(list.length).toBeGreaterThan(0);
    for (const d of list) expect(d.code).toBe('xml-syntax');
    for (const xml of [
      '<a',
      '<a><b x=></b></a>',
      '<a>&nope;</a>',
      '',
      'text',
      '<1a/>',
      '<a>< b/></a>',
    ])
      for (const d of await check(xml, null)) expect(d.code, `${xml}: ${d.message}`).toBeDefined();
  });
});

describe('Schematron', () => {
  const rules = `<schema xmlns="http://purl.oclc.org/dsdl/schematron"><ns prefix="t" uri="${TEI}"/>
    <pattern><rule context="t:p"><assert test="@n">needs n</assert><report test="@bad">bad</report></rule></pattern>
    <pattern><rule context="t:p/@n"><assert test=". = '1'">not one</assert></rule></pattern>
    <pattern><rule context="t:body"><assert test="foo:bar(.)">custom</assert></rule></pattern></schema>`;

  it('assert, report, attribute contexts and skipped checks', async () => {
    const schematron = await loadSchematron(rules);
    const list = await check(`<x:body xmlns:x="${TEI}"><x:p bad="1"/><x:p n="2"/></x:body>`, null, {
      schematron,
    });
    const p = { element: 'x:p', parent: 'x:body' };
    expect(list.map(dataOf)).toEqual(
      expect.arrayContaining([
        { code: 'schematron-assert', ...p },
        { code: 'schematron-report', ...p },
        { code: 'schematron-assert', ...p, attribute: 'n', value: '2' },
      ]),
    );
    expect(list.find((d) => d.notice === 'skipped')?.code ?? 'schematron-skipped').toBe(
      'schematron-skipped',
    );
    expect(list).toHaveLength(3 + list.filter((d) => d.notice === 'skipped').length);
  });
});

describe('files', () => {
  it('a schema that is not there, a file that cannot be read', async () => {
    const { files } = await validateFiles([
      {
        path: 'a.xml',
        read: async () => '<?xml-model href="gone.rng"?><a/>',
      },
      {
        path: 'b.xml',
        read: async () => {
          throw new Error('no');
        },
      },
    ]);
    expect(files[0]!.diagnostics.map((d) => d.code)).toEqual(['schema-not-loaded']);
    expect(files[1]!.diagnostics.map((d) => d.code)).toEqual(['file-unreadable']);
  });
});

// ─── schemas without a grammar ───

describe('the basic level (no grammar)', () => {
  function heuristic(xml: string, source: string): ValidationError[] {
    const elements = parseRng(source);
    return validateXml(xml, {
      id: 't',
      name: 't',
      elements,
      elementMap: new Map(elements.map((e) => [e.name, e])),
      hasSalveGrammar: false,
    });
  }

  it('names and lists, as far as the tables know them', () => {
    const first = (xml: string, code: string) => {
      const found = heuristic(xml, SMALL).find((e) => e.code === code);
      expect(found, code).toBeDefined();
      return found!;
    };
    expect(first('<doc><zz/></doc>', 'unknown-element')).toMatchObject({
      element: 'zz',
      parent: 'doc',
    });
    const misplaced = first(
      '<doc><head/><p/><note n="1" who=""><head/></note></doc>',
      'element-not-allowed',
    );
    expect(misplaced).toMatchObject({ element: 'head', parent: 'note', expectedElements: ['p'] });
    const extra = first('<doc lang="x" bogus="1"><head/><p/></doc>', 'attribute-not-allowed');
    expect(extra).toMatchObject({ element: 'doc', attribute: 'bogus' });
    expect(extra.expectedAttributes).toEqual(['kind']); // lang is already there
    expect(first('<doc kind="c"><head/><p/></doc>', 'invalid-attribute-value')).toMatchObject({
      attribute: 'kind',
      value: 'c',
      allowedValues: ['a', 'b'],
    });
    expect(first('<doc><head/><p/><note who="x"/></doc>', 'missing-attribute')).toMatchObject({
      element: 'note',
      missingAttributes: [['n']],
    });
    expect(first('<doc><p/></doc>', 'incomplete-content')).toMatchObject({
      element: 'doc',
      missingElements: [['head']],
    });
  });
});

// ─── across the corpus ───

describe('on real schemas', () => {
  let lite: Schema;
  let all: Schema;
  beforeAll(async () => {
    lite = await loadBuiltinSchema('tei_lite');
    all = await loadBuiltinSchema('tei_all');
  }, 60_000);

  /** The names a message shows after `lead`, e.g. "<p>, <ab> or <lg>". */
  const shown = (message: string, lead: string) => {
    const at = message.indexOf(lead);
    return at === -1 ? [] : [...message.slice(at).matchAll(/<([^<>]+)>/g)].map((m) => m[1]!);
  };

  it('every diagnostic has a code, and the lists contain what the message shows', async () => {
    let lists = 0;
    for (const m of MUTATIONS) {
      const xml = m.apply(m.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC);
      for (const schema of [lite, all])
        for (const d of await check(xml, schema)) {
          expect(d.code, d.message).toBeDefined();
          const local = (names: readonly string[]) => names.map((n) => n.replace(/^\{.*\}/, ''));
          for (const name of shown(d.message, '; expected ')) {
            expect(local(d.expectedElements!), d.message).toContain(name);
            lists++;
          }
          const required = shown(d.message, ': missing ');
          for (const name of required) expect(local(d.missingElements!.flat())).toContain(name);
        }
    }
    expect(lists).toBeGreaterThan(20);
  });

  it('a misplaced TEI element: the whole list, as the grammar has it', async () => {
    const xml = RICH_ALL_DOC.replace(/<p>/, '<p><div/>');
    const d = (await check(xml, all)).find((x) => x.element === 'div')!;
    expect(d.code).toBe('element-not-allowed');
    expect(d.parent).toBe('p');
    expect(d.expectedElements!.length).toBeGreaterThan(150);
    expect(d.expectedElements).toEqual(expect.arrayContaining(['persName', 'q', 'lb']));
    expect(d.expectedElements).not.toContain('div');
    // Taking any of them instead gives no "not allowed" at that place.
    for (const name of d.expectedElements!.slice(0, 40)) {
      const again = await check(RICH_ALL_DOC.replace(/<p>/, `<p><${name}/>`), all);
      expect(
        again.filter((x) => x.element === name && /^element-not|^unknown/.test(x.code!)),
        name,
      ).toEqual([]);
    }
  });

  it('lists are shared and cannot be changed by a caller', async () => {
    const xml = RICH_ALL_DOC.replace(/<p>/, '<p><div/><div/>');
    const [one, two] = (await check(xml, all)).filter((x) => x.element === 'div');
    expect(two!.expectedElements).toBe(one!.expectedElements);
    expect(Object.isFrozen(one!.expectedElements)).toBe(true);
    const missing = only(await check('<doc><head/><p/><note/></doc>', SMALL));
    expect(Object.isFrozen(missing.missingAttributes![0])).toBe(true);
  });
});

it('without the reader (the editor) there are codes and names but no lists', () => {
  setExpectationReader(null);
  try {
    const found = new RngGrammar(SMALL).validate('<doc kind="c"><zz/></doc>');
    expect(found.map((e) => e.code)).toEqual([
      'invalid-attribute-value',
      'unknown-element',
      'incomplete-content',
    ]);
    for (const e of found)
      for (const key of ['expectedElements', 'missingElements', 'allowedValues'])
        expect(e).not.toHaveProperty(key);
  } finally {
    setExpectationReader(createExpectationReader);
  }
});

it('docs/diagnostics.md describes every code and every field', () => {
  const root = path.resolve(__dirname, '..');
  const source = fs.readFileSync(path.join(root, 'src/types/diagnostic.ts'), 'utf8');
  const docs = fs.readFileSync(path.join(root, 'docs/diagnostics.md'), 'utf8');
  const codes = [...source.matchAll(/\| '([a-z-]+)'/g)].map((m) => m[1]!);
  expect(codes).toHaveLength(30);
  const fields = [...source.matchAll(/^ {2}(\w+)\?:/gm)].map((m) => m[1]!);
  expect(fields).toHaveLength(12);
  for (const word of [...codes, ...fields]) expect(docs, word).toContain(`\`${word}\``);
  const schema = JSON.parse(
    fs.readFileSync(path.join(root, 'schemas/oxide-validate-report-1.schema.json'), 'utf8'),
  );
  expect(Object.keys(schema.$defs.diagnostic.properties)).toEqual(expect.arrayContaining(fields));
});
