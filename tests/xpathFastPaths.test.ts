/**
 * v0.10.1: the faster node-set sorting and attribute axis the Node platform
 * gives the `xpath` package (src/lib/xpathFastPaths.ts). Every answer must
 * be the one the package gives with its own methods.
 */
import { describe, expect, it } from 'vitest';
import xpath from 'xpath';
import { JSDOM } from 'jsdom';
import { createNodePlatform } from '../src/lib/nodePlatform';
import {
  installXPathFastPaths,
  sortInDocumentOrder,
  trackDocument,
  withPackageMethods,
} from '../src/lib/xpathFastPaths';
import { XPATH_RESULT, type NamespaceResolver } from '../src/schema/platform';

const TEI = 'http://www.tei-c.org/ns/1.0';
const resolver: NamespaceResolver = (p) => (p === 'tei' ? TEI : null);

const DOC = `<?xml version="1.0"?>
<?pi first?>
<TEI xmlns="${TEI}" xmlns:x="urn:x" n="root">
  <!-- c1 -->
  <text x:a="1" xml:lang="en">
    <body>
      <p n="1" rend="r"><hi rend="i">a</hi> b <ref target="#p2">c</ref></p>
      <?pi mid?>
      <p n="2" xml:id="p2"><b/><a/><b n="b2"/><a n="a2"/></p>
      <lg><l n="3">x</l><l n="4"><hi>y</hi></l></lg>
      <p n="5"><x:b/><a/></p>
    </body>
  </text>
  <!-- c2 -->
</TEI>`;

/** Every XPath result field the core reads, nodes by identity. */
function answer(
  platform: ReturnType<typeof createNodePlatform>,
  doc: Document,
  expr: string,
  ctx: Node = doc,
) {
  const out: Record<string, unknown> = {};
  for (const [name, type] of [
    ['nodes', XPATH_RESULT.ORDERED_NODE_SNAPSHOT_TYPE],
    ['string', XPATH_RESULT.STRING_TYPE],
    ['number', XPATH_RESULT.NUMBER_TYPE],
    ['boolean', XPATH_RESULT.BOOLEAN_TYPE],
  ] as const) {
    try {
      const r = platform.evaluateXPath1(doc, expr, ctx, resolver, type);
      out[name] =
        name === 'nodes'
          ? Array.from({ length: r.snapshotLength }, (_, i) => r.snapshotItem(i))
          : name === 'string'
            ? r.stringValue
            : name === 'number'
              ? r.numberValue
              : r.booleanValue;
    } catch (err) {
      out[name] = `error: ${(err as Error).message}`;
    }
  }
  return out;
}

const EXPRESSIONS = [
  '//tei:b | //tei:a',
  '(//tei:b | //tei:a)[1]',
  '(//tei:b | //tei:a)[last()]',
  '(//tei:p)[last()]/@n',
  '//tei:l | //tei:p | //tei:hi',
  '(//tei:l | //tei:p | //tei:hi)[3]',
  '//@n | //tei:hi',
  '(//@n | //@rend)[position() > 2]',
  '//@*',
  '//tei:*[@n]',
  '//tei:*[@n][last()]',
  '//node()',
  '(//comment() | //processing-instruction())',
  '//text()[normalize-space()]',
  'string(//tei:hi | //tei:ref)',
  'string((//tei:ref | //tei:hi)[1])',
  'count(//tei:p/@n | //tei:p)',
  // An element and its own attribute: jsdom's compareDocumentPosition gives
  // 0 for that pair, the package drops one of them — kept as it was.
  '//tei:p[1] | //tei:p[1]/@n',
  '(//tei:p | //tei:p/@n)[last()]',
  'name((//tei:p[1]/@rend | //tei:p[1])[1])',
  // Reverse axes, sorted back by the predicate machinery.
  '//tei:hi/ancestor::*',
  '(//tei:hi/ancestor::*)[1]',
  '//tei:l[2]/preceding::*',
  '(//tei:l[2]/preceding::tei:p)[last()]',
  '//tei:b/following-sibling::* | //tei:a/preceding-sibling::*',
  // Namespace nodes are not numbered: the package's own sort.
  '//tei:text/namespace::*',
  '//tei:p[1]/@* | //tei:p[2]/@*',
  '//@x:a',
  '//@xml:lang | //@xml:id',
];

describe('xpath fast paths (Node platform)', () => {
  it('installs on the current package', () => {
    expect(installXPathFastPaths()).toBe(true);
  });

  it('returns node-sets in document order when evaluation order is not', () => {
    const p = createNodePlatform();
    const doc = p.parseXml('<r><a/><b/><a/><b/><c><a/></c></r>');
    const got = answer(p, doc, '//b | //a').nodes as Element[];
    const all = Array.from(doc.getElementsByTagName('*'));
    expect(got.map((n) => all.indexOf(n))).toEqual([1, 2, 3, 4, 6]);
    expect((answer(p, doc, '(//a)[last()]').nodes as Node[])[0]).toBe(all[6]);
    expect((answer(p, doc, '(//b | //a)[1]').nodes as Node[])[0]).toBe(all[1]);
    // The reference: jsdom's own compareDocumentPosition.
    const ref = [...got].sort((x, y) =>
      x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    expect(got).toEqual(ref);
  });

  it('gives the answers of the package’s own methods, expression by expression', () => {
    const p = createNodePlatform();
    const doc = p.parseXml(DOC);
    const contexts: Node[] = [doc, ...Array.from(doc.getElementsByTagName('*')).slice(0, 6)];
    let compared = 0;
    for (const expr of EXPRESSIONS) {
      for (const ctx of contexts) {
        const fast = answer(p, doc, expr, ctx);
        const own = withPackageMethods(() => answer(p, doc, expr, ctx));
        expect(fast, `${expr} @ ${(ctx as Element).localName ?? '#doc'}`).toEqual(own);
        compared++;
      }
    }
    expect(compared).toBe(EXPRESSIONS.length * contexts.length);
  });

  it('sorts an element and its attributes the package way (fallback keeps the old answer)', () => {
    const p = createNodePlatform();
    const doc = p.parseXml('<r><e a="1" b="2"/></r>');
    const e = doc.getElementsByTagName('e')[0];
    const fast = answer(p, doc, '. | @*', e).nodes;
    const own = withPackageMethods(() => answer(p, doc, '. | @*', e).nodes);
    expect(fast).toEqual(own);
    // Attributes alone: in attribute-list order.
    const attrs = answer(p, doc, '@b | @a', e).nodes as Attr[];
    expect(attrs.map((a) => a.name)).toEqual(['a', 'b']);
  });

  it('attribute axis: the same Attr objects as element.attributes', () => {
    const p = createNodePlatform();
    const doc = p.parseXml('<r><e z="1" a="2" m="3"/></r>');
    const e = doc.getElementsByTagName('e')[0];
    const got = answer(p, doc, '@*', e).nodes as Attr[];
    expect(got).toHaveLength(3);
    got.forEach((a, i) => expect(a).toBe(e.attributes.item(i)));
  });

  it('follows changes to a document (order and attributes)', () => {
    const p = createNodePlatform();
    const doc = p.parseXml('<r><a n="1"/><b/></r>');
    const r = doc.documentElement;
    expect((answer(p, doc, '//b | //a').nodes as Element[]).map((n) => n.localName)).toEqual([
      'a',
      'b',
    ]);
    // Move b in front of a, add an attribute: the next evaluation sees both.
    r.insertBefore(doc.getElementsByTagName('b')[0], r.firstChild);
    doc.getElementsByTagName('a')[0].setAttribute('m', '2');
    expect((answer(p, doc, '//b | //a').nodes as Element[]).map((n) => n.localName)).toEqual([
      'b',
      'a',
    ]);
    expect((answer(p, doc, '//tei:none | //a/@*').nodes as Attr[]).map((n) => n.name)).toEqual([
      'n',
      'm',
    ]);
    const c = doc.createElement('c');
    r.insertBefore(c, r.firstChild);
    expect((answer(p, doc, '(//b | //c)[1]').nodes as Element[])[0]).toBe(c);
  });

  it('leaves documents it does not track to the package', () => {
    const { window } = new JSDOM('');
    const doc = new window.DOMParser().parseFromString('<r><b/><a/></r>', 'application/xml');
    expect(
      sortInDocumentOrder([doc.documentElement.lastChild!, doc.documentElement.firstChild!]),
    ).toBeNull();
    const fast = xpath.parse('//a | //b').evaluateNodeSet({ node: doc, isHtml: false }).toArray();
    const own = withPackageMethods(() =>
      xpath.parse('//a | //b').evaluateNodeSet({ node: doc, isHtml: false }).toArray(),
    );
    expect(fast).toEqual(own);
    // Once tracked, the fast path answers (and agrees).
    trackDocument(doc, window.MutationObserver);
    const nodes = [doc.documentElement.lastChild!, doc.documentElement.firstChild!];
    expect(sortInDocumentOrder(nodes)).toEqual([nodes[1], nodes[0]]);
  });

  it('nodes from two documents: the package decides', () => {
    const p = createNodePlatform();
    const d1 = p.parseXml('<r><a/></r>');
    const d2 = p.parseXml('<r><b/></r>');
    answer(p, d1, '/r');
    answer(p, d2, '/r');
    expect(sortInDocumentOrder([d1.documentElement, d2.documentElement])).toBeNull();
  });
});
