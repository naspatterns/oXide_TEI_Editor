/**
 * The XML platform the validation core runs on (v0.9.0).
 *
 * Everything in `src/schema/**` that needs a DOM — parsing documents, RELAX NG
 * and Schematron files, serializing a merged multi-file schema, evaluating
 * XPath 1.0 natively — goes through this one seam instead of touching browser
 * globals. In the web app nothing is installed and the default below simply
 * wraps the browser's own `DOMParser`, `XMLSerializer` and `Document.evaluate`
 * (the code paths are the same as before the seam existed; no dependency is
 * added to the web bundle). Outside a browser a host installs another
 * platform with `setXmlPlatform` — the Node one (`src/lib/nodePlatform.ts`)
 * uses jsdom for the DOM, the `xpath` package for XPath 1.0 and gives
 * fontoxpath a caching DOM facade.
 *
 * The contract is deliberately small:
 * - `parseXml` behaves like `new DOMParser().parseFromString(text,
 *   'application/xml')`: it never throws, and a document that is not
 *   well-formed comes back with a `parsererror` element (as browsers and
 *   jsdom produce it; find it with `parseErrorElement`).
 * - `evaluateXPath1` behaves like `Document.evaluate` with the given result
 *   type (XPATH_RESULT below) and returns an object with the XPathResult
 *   fields the core reads. Errors are thrown, as natively.
 * - `compilesXPath1` answers whether the XPath 1.0 engine accepts an
 *   expression; `null` means "cannot tell" (the static analysis then decides).
 */

/** XPathResult type constants (the DOM Level 3 XPath numbers). */
export const XPATH_RESULT = {
  ANY_TYPE: 0,
  NUMBER_TYPE: 1,
  STRING_TYPE: 2,
  BOOLEAN_TYPE: 3,
  ORDERED_NODE_SNAPSHOT_TYPE: 7,
} as const;

/** Node type constants (the DOM numbers; `Node` itself is a browser global). */
export const NODE_TYPE = {
  ELEMENT_NODE: 1,
  ATTRIBUTE_NODE: 2,
  TEXT_NODE: 3,
  CDATA_SECTION_NODE: 4,
  DOCUMENT_NODE: 9,
} as const;

/** `Node.DOCUMENT_POSITION_FOLLOWING`. */
export const DOCUMENT_POSITION_FOLLOWING = 4;

export type NamespaceResolver = (prefix: string | null) => string | null;

/** The part of XPathResult the core reads. */
export interface XPath1Result {
  resultType: number;
  numberValue: number;
  stringValue: string;
  booleanValue: boolean;
  snapshotLength: number;
  snapshotItem(index: number): Node | null;
}

export interface XmlPlatform {
  /** Short name for diagnostics and tests ('browser', 'node', …). */
  readonly name: string;
  /** `DOMParser.parseFromString(text, 'application/xml')`. Never throws. */
  parseXml(text: string): Document;
  /** `XMLSerializer.serializeToString(node)`. */
  serializeXml(node: Node): string;
  /** Native XPath 1.0 evaluation (`Document.evaluate`). */
  evaluateXPath1(
    doc: Document,
    expression: string,
    contextNode: Node,
    resolver: NamespaceResolver,
    resultType: number,
  ): XPath1Result;
  /**
   * Whether the XPath 1.0 engine accepts `expression`; null when it cannot
   * tell (jsdom's engine, for one, rejects valid prefixed steps).
   */
  compilesXPath1(expression: string, resolver: NamespaceResolver): boolean | null;
  /**
   * The DOM facade fontoxpath should use for one validation run (it may
   * cache what it reads: the document does not change during a run), or
   * null to let fontoxpath read the DOM directly.
   */
  createXPath2DomFacade(): unknown;
}

/** The browser platform: the globals, exactly as the core used them before v0.9.0. */
export function createBrowserPlatform(): XmlPlatform {
  let compileProbe: boolean | undefined;
  return {
    name: 'browser',
    parseXml: (text) => new DOMParser().parseFromString(text, 'application/xml'),
    serializeXml: (node) => new XMLSerializer().serializeToString(node),
    evaluateXPath1: (doc, expression, contextNode, resolver, resultType) =>
      doc.evaluate(expression, contextNode, resolver, resultType, null),
    compilesXPath1(expression, resolver) {
      if (typeof document === 'undefined' || typeof document.createExpression !== 'function')
        return null;
      const compiles = (expr: string, r: NamespaceResolver): boolean => {
        try {
          document.createExpression(expr, r);
          return true;
        } catch {
          return false;
        }
      };
      // An engine that cannot even compile a trivial prefixed step (jsdom)
      // tells us nothing — then the static analysis alone decides.
      if (compileProbe === undefined) {
        const probe: NamespaceResolver = (p) =>
          p === 'tei' ? 'http://www.tei-c.org/ns/1.0' : null;
        compileProbe = compiles('tei:a[@b]', probe) && !compiles('a b', probe);
      }
      return compileProbe ? compiles(expression, resolver) : null;
    },
    createXPath2DomFacade: () => null,
  };
}

let current: XmlPlatform | null = null;

/** The platform in use (the browser one unless another was installed). */
export function getXmlPlatform(): XmlPlatform {
  if (!current) current = createBrowserPlatform();
  return current;
}

/**
 * Install the platform the core runs on; null restores the browser default.
 * Returns the previous one (tests restore it).
 */
export function setXmlPlatform(platform: XmlPlatform | null): XmlPlatform | null {
  const previous = current;
  current = platform;
  return previous;
}

/** Shorthand: parse XML text with the current platform. */
export function parseXml(text: string): Document {
  return getXmlPlatform().parseXml(text);
}

/**
 * The parser's error element when the text was not well-formed, else null:
 * what `doc.querySelector('parsererror')` finds (the first element named
 * parsererror, any namespace, document order) without a selector engine —
 * jsdom's (nwsapi) keeps every document it has queried alive, ~135 MB for a
 * 20,000-paragraph TEI file, so a CLI run over a corpus would grow without
 * bound.
 */
export function parseErrorElement(doc: Document): Element | null {
  return doc.getElementsByTagNameNS('*', 'parsererror')[0] ?? null;
}
