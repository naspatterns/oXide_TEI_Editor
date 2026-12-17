/**
 * v0.9.0: the XML platform seam (src/schema/platform.ts). The browser
 * default is the globals, exactly as before; another platform installed with
 * setXmlPlatform is what every core module then uses.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBrowserPlatform,
  getXmlPlatform,
  parseXml,
  setXmlPlatform,
  XPATH_RESULT,
  type XmlPlatform,
} from '../src/schema/platform';
import { createNodePlatform } from '../src/lib/nodePlatform';
import { validateXml } from '../src/schema/xmlValidator';
import { RngGrammar } from '../src/schema/relaxng';
import { flattenRng, fileSetResolver } from '../src/schema/relaxng/includes';
import { parseSchematron, prepareSchematron, validateSchematron } from '../src/schema/schematron';
import { checkDocumentText } from '../src/core/corpus';
import { SchemaEngine } from '../src/schema/SchemaEngine';

afterEach(() => {
  setXmlPlatform(null);
});

const RNG = 'http://relaxng.org/ns/structure/1.0';

/** A platform that counts what goes through it (and delegates to `inner`). */
function spyPlatform(inner: XmlPlatform) {
  const calls = { parse: 0, serialize: 0, xpath1: 0, compiles: 0, facade: 0 };
  const platform: XmlPlatform = {
    name: 'spy',
    parseXml: (t) => (calls.parse++, inner.parseXml(t)),
    serializeXml: (n) => (calls.serialize++, inner.serializeXml(n)),
    evaluateXPath1: (...a) => (calls.xpath1++, inner.evaluateXPath1(...a)),
    compilesXPath1: (...a) => (calls.compiles++, inner.compilesXPath1(...a)),
    createXPath2DomFacade: () => (calls.facade++, inner.createXPath2DomFacade()),
  };
  return { platform, calls };
}

describe('XML platform seam', () => {
  it('defaults to the browser platform over the globals', () => {
    expect(getXmlPlatform().name).toBe('browser');
    const spy = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const doc = parseXml('<a><b/></a>');
    expect(spy).toHaveBeenCalledWith('<a><b/></a>', 'application/xml');
    expect(doc.documentElement.localName).toBe('a');
    spy.mockRestore();
  });

  it('browser platform: XPath 1.0 through document.evaluate, no XPath 2.0 facade', () => {
    const p = createBrowserPlatform();
    const doc = p.parseXml('<a><b/><b/></a>');
    const r = p.evaluateXPath1(doc, '//b', doc, null, XPATH_RESULT.ORDERED_NODE_SNAPSHOT_TYPE);
    expect(r.snapshotLength).toBe(2);
    expect(p.createXPath2DomFacade()).toBeNull();
    expect(p.serializeXml(doc)).toBe('<a><b/><b/></a>');
  });

  it('setXmlPlatform swaps the platform and returns the previous one; null restores the default', () => {
    const { platform } = spyPlatform(createBrowserPlatform());
    const before = setXmlPlatform(platform);
    expect(getXmlPlatform()).toBe(platform);
    expect(setXmlPlatform(before)).toBe(platform);
    setXmlPlatform(null);
    expect(getXmlPlatform().name).toBe('browser');
  });

  it('the validator, the grammar compiler and include flattening parse through the platform', () => {
    const { platform, calls } = spyPlatform(createNodePlatform());
    setXmlPlatform(platform);
    validateXml('<a/>', null);
    expect(calls.parse).toBeGreaterThan(0);

    const before = calls.parse;
    new RngGrammar(`<element name="a" xmlns="${RNG}"><empty/></element>`).validate('<a/>');
    expect(calls.parse).toBeGreaterThan(before);

    const main = `<grammar xmlns="${RNG}"><include href="b.rng"/><start><ref name="b"/></start></grammar>`;
    const b = `<grammar xmlns="${RNG}"><define name="b"><element name="b"><empty/></element></define></grammar>`;
    flattenRng(main, 'main.rng', fileSetResolver([{ path: 'b.rng', text: b }]));
    expect(calls.serialize).toBeGreaterThan(0);
  });

  it('Schematron evaluates through the platform (XPath 1.0 and the XPath 2.0 facade)', async () => {
    const { platform, calls } = spyPlatform(createNodePlatform());
    setXmlPlatform(platform);
    const sch = (binding: string, test: string) =>
      `<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="${binding}">
        <pattern><rule context="p"><assert test="${test}">bad</assert></rule></pattern></schema>`;
    const one = parseSchematron(sch('xslt', '@n'), 'one');
    await prepareSchematron(one);
    expect(validateSchematron('<d><p/></d>', one).filter((e) => !e.notice)).toHaveLength(1);
    expect(calls.xpath1).toBeGreaterThan(0);
    expect(calls.compiles).toBeGreaterThan(0);

    const two = parseSchematron(sch('xslt2', "matches(string(@n), '^[0-9]+$')"), 'two');
    await prepareSchematron(two);
    expect(validateSchematron('<d><p n="x"/></d>', two).filter((e) => !e.notice)).toHaveLength(1);
    expect(calls.facade).toBeGreaterThan(0);
  });

  it('the core never uses querySelector on a parsed document (jsdom keeps every queried document alive)', async () => {
    const inner = createNodePlatform();
    const guarded: XmlPlatform = {
      ...inner,
      name: 'guarded',
      parseXml(text) {
        const doc = inner.parseXml(text);
        const refuse = () => {
          throw new Error('querySelector on a parsed document');
        };
        Object.assign(doc, { querySelector: refuse, querySelectorAll: refuse });
        return doc;
      },
    };
    setXmlPlatform(guarded);
    const lite = await new SchemaEngine().loadBuiltin('tei_lite');
    const doc = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p>x</p></body></text></TEI>`;
    const rules = parseSchematron(
      `<schema xmlns="http://purl.oclc.org/dsdl/schematron"><pattern><rule context="p"><assert test="@n">n</assert></rule></pattern></schema>`,
      'r',
    );
    await prepareSchematron(rules);
    for (const text of [doc, '<TEI><p>x</TEI>']) {
      const r = await checkDocumentText(text, 'tei_lite', lite, [rules], { references: true });
      expect(r.errors.length).toBeGreaterThan(0);
    }
    expect(() => new RngGrammar('<grammar')).toThrow();
  });

  it('Node platform XPath 1.0: XML semantics (case-sensitive names, namespaces), compile check', () => {
    const p = createNodePlatform();
    const doc = p.parseXml('<a xmlns:t="urn:t"><B/><b/><t:c/></a>');
    const count = (expr: string) =>
      p.evaluateXPath1(
        doc,
        expr,
        doc,
        (x) => (x === 't' ? 'urn:t' : null),
        XPATH_RESULT.ORDERED_NODE_SNAPSHOT_TYPE,
      ).snapshotLength;
    expect(count('//b')).toBe(1);
    expect(count('//B')).toBe(1);
    expect(count('//t:c')).toBe(1);
    expect(count("//*[local-name()='c']")).toBe(1);
    expect(
      p.evaluateXPath1(doc, 'count(//*)', doc, () => null, XPATH_RESULT.NUMBER_TYPE).numberValue,
    ).toBe(4);
    expect(p.compilesXPath1('t:a[@b]', () => null)).toBe(true);
    expect(p.compilesXPath1('a b', () => null)).toBe(false);
  });

  it('Node platform XPath 2.0 facade: children, siblings, parents (attributes → owner element)', () => {
    type Facade = Record<string, (...a: unknown[]) => unknown>;
    const facade = createNodePlatform().createXPath2DomFacade() as Facade;
    const doc = createNodePlatform().parseXml('<a x="1"><b/>t<c/></a>');
    const a = doc.documentElement;
    const attr = a.getAttributeNode('x')!;
    expect((facade.getChildNodes(a) as Node[]).map((n) => n.nodeName)).toEqual(['b', '#text', 'c']);
    expect((facade.getFirstChild(a) as Node).nodeName).toBe('b');
    expect((facade.getLastChild(a) as Node).nodeName).toBe('c');
    expect((facade.getNextSibling(a.firstChild) as Node).nodeName).toBe('#text');
    expect((facade.getPreviousSibling(a.lastChild) as Node).nodeName).toBe('#text');
    expect(facade.getParentNode(attr)).toBe(a);
    expect(facade.getParentNode(a)).toBe(doc);
    expect((facade.getAllAttributes(a) as Attr[]).map((n) => n.name)).toEqual(['x']);
    expect(facade.getData(attr)).toBe('1');
    expect(facade.getData(a.childNodes[1])).toBe('t');
    expect(facade.getAttribute(a, 'x')).toBe('1');
  });
});
