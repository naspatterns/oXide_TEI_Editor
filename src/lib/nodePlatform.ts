/**
 * The XML platform for Node (v0.9.0) — see src/schema/platform.ts for the
 * contract.
 *
 * - DOM: jsdom. Its XML parser (saxes) is the one the unit tests have always
 *   run the core on, so a document gets the same well-formedness verdict and
 *   message here as in the test suite; it is namespace-correct (WHATWG DOM),
 *   maintained, MIT-licensed, and fontoxpath runs on it.
 * - XPath 1.0: the `xpath` package (MIT), a complete XPath 1.0 implementation
 *   over any DOM. jsdom's own `Document.evaluate` cannot evaluate prefixed
 *   name tests or local-name() (why some fixtures are "browserOnly" in
 *   jsdom), so the Schematron rules the browser runs natively run here.
 *   It is called through its parse/evaluate API, never through the DOM-3
 *   `evaluate` shim: that one switches to case-insensitive HTML matching
 *   whenever `implementation.hasFeature('HTML')` is true — always, in jsdom.
 *   Node-set sorting and the attribute axis take the faster paths of
 *   `xpathFastPaths.ts` (one walk per document instead of jsdom's
 *   `compareDocumentPosition` per comparison and its attribute Proxy per
 *   read; same results).
 * - XPath 2.0+: fontoxpath, as in the browser, given a DOM facade that
 *   caches child lists for one validation run: reading `childNodes` from
 *   jsdom on every step made `//x` over 20,000 elements take minutes
 *   (fontoxpath sorts by walking sibling lists); cached, about a second.
 */
import { JSDOM } from 'jsdom';
import xpath from 'xpath';
import {
  NODE_TYPE,
  XPATH_RESULT,
  type NamespaceResolver,
  type XmlPlatform,
  type XPath1Result,
} from '../schema/platform';
import { installXPathFastPaths, trackDocument } from './xpathFastPaths';

installXPathFastPaths();

type XValue = ReturnType<ReturnType<typeof xpath.parse>['evaluate']>;

const isNodeSet = (v: XValue): v is XValue & { nodeset(): { toArray(): Node[] } } =>
  v instanceof (xpath as unknown as { XNodeSet: new () => unknown }).XNodeSet;

function kindOf(v: XValue): number {
  const x = xpath as unknown as Record<string, new () => unknown>;
  if (v instanceof x.XString) return XPATH_RESULT.STRING_TYPE;
  if (v instanceof x.XNumber) return XPATH_RESULT.NUMBER_TYPE;
  if (v instanceof x.XBoolean) return XPATH_RESULT.BOOLEAN_TYPE;
  return XPATH_RESULT.ORDERED_NODE_SNAPSHOT_TYPE;
}

/** Shape an `xpath` value like the DOM XPathResult for the requested type. */
function toResult(v: XValue, requested: number): XPath1Result {
  const type = requested === XPATH_RESULT.ANY_TYPE ? kindOf(v) : requested;
  const result: XPath1Result = {
    resultType: type,
    numberValue: NaN,
    stringValue: '',
    booleanValue: false,
    snapshotLength: 0,
    snapshotItem: () => null,
  };
  if (type === XPATH_RESULT.NUMBER_TYPE) result.numberValue = v.numberValue();
  else if (type === XPATH_RESULT.STRING_TYPE) result.stringValue = v.stringValue();
  else if (type === XPATH_RESULT.BOOLEAN_TYPE) result.booleanValue = v.booleanValue();
  else {
    // As natively: a snapshot of something that is not a node-set is a TypeError.
    if (!isNodeSet(v)) throw new TypeError('The result is not a node-set.');
    const nodes = v.nodeset().toArray();
    result.snapshotLength = nodes.length;
    result.snapshotItem = (i) => nodes[i] ?? null;
  }
  return result;
}

/** fontoxpath's IDomFacade over a DOM that does not change during the run. */
function createCachingDomFacade(): unknown {
  const children = new WeakMap<Node, Node[]>();
  const attributes = new WeakMap<Element, Attr[]>();
  const childrenOf = (n: Node): Node[] => {
    let list = children.get(n);
    if (!list) {
      list = Array.from(n.childNodes);
      children.set(n, list);
    }
    return list;
  };
  return {
    getAllAttributes(n: Element): Attr[] {
      let list = attributes.get(n);
      if (!list) {
        list = Array.from(n.attributes);
        attributes.set(n, list);
      }
      return list;
    },
    getAttribute: (n: Element, name: string) => n.getAttribute(name),
    getChildNodes: (n: Node) => childrenOf(n),
    getData: (n: Attr | CharacterData) =>
      n.nodeType === NODE_TYPE.ATTRIBUTE_NODE ? (n as Attr).value : (n as CharacterData).data,
    getFirstChild: (n: Node) => childrenOf(n)[0] ?? null,
    getLastChild: (n: Node) => {
      const list = childrenOf(n);
      return list[list.length - 1] ?? null;
    },
    getNextSibling: (n: Node) => n.nextSibling,
    getPreviousSibling: (n: Node) => n.previousSibling,
    getParentNode: (n: Node) =>
      n.nodeType === NODE_TYPE.ATTRIBUTE_NODE ? (n as Attr).ownerElement : n.parentNode,
  };
}

/** A Node platform (each call makes its own jsdom window). */
export function createNodePlatform(): XmlPlatform {
  const { window } = new JSDOM('');
  const parser = new window.DOMParser();
  const serializer = new window.XMLSerializer();
  const parsed = new Map<string, ReturnType<typeof xpath.parse>>();
  const compile = (expression: string) => {
    let hit = parsed.get(expression);
    if (!hit) {
      hit = xpath.parse(expression);
      // Bounded: one entry per distinct expression of the loaded rule sets.
      if (parsed.size > 5000) parsed.clear();
      parsed.set(expression, hit);
    }
    return hit;
  };
  return {
    name: 'node',
    parseXml: (text) => parser.parseFromString(text, 'application/xml') as unknown as Document,
    serializeXml: (node) => serializer.serializeToString(node as never),
    evaluateXPath1(_doc, expression, contextNode, resolver: NamespaceResolver, resultType) {
      const doc =
        contextNode.nodeType === NODE_TYPE.DOCUMENT_NODE
          ? (contextNode as Document)
          : contextNode.ownerDocument;
      if (doc) trackDocument(doc, window.MutationObserver);
      const value = compile(expression).evaluate({
        node: contextNode,
        namespaces: (prefix: string) => resolver(prefix),
        isHtml: false,
      });
      return toResult(value, resultType);
    },
    compilesXPath1(expression) {
      try {
        compile(expression);
        return true;
      } catch {
        return false;
      }
    },
    createXPath2DomFacade: createCachingDomFacade,
  };
}
