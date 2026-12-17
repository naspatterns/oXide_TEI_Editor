/**
 * XPath evaluation + match line attribution for the XPath toolbar search.
 * Split out of XPathSearch.tsx so the component file only exports a
 * component (Fast Refresh) and the pure logic is unit-testable.
 */
import { createNodeLocator } from '../../schema/xmlTokenizer';
import { rewriteUnprefixedNamesToLocalName } from '../../schema/xpathLocalName';

export interface XPathMatch {
  nodeName: string;
  textContent: string;
  line: number;
  /** 1-based: an element's `<`, an attribute's name (v0.7.1). */
  column: number;
}

/**
 * Convert unprefixed element names to local-name()-based XPath so prefix-less
 * queries match default-namespaced TEI documents. Delegates to the shared
 * scanner (src/schema/xpathLocalName) so this and the Schematron layer stay in
 * sync — the scanner rewrites EVERY name step (not just the last), skips string
 * literals, axes, prefixed names, attributes, and functions.
 *
 * Examples:
 * - //p → //*[local-name()='p']
 * - //div/head → //*[local-name()='div']/*[local-name()='head']
 * - //div[@type] → //*[local-name()='div'][@type]
 * - //tei:p → //tei:p (prefixed name kept as-is)
 */
export function convertToLocalNameXPath(expression: string): string {
  return rewriteUnprefixedNamesToLocalName(expression);
}

/**
 * What kind of error `error` is (v0.10.1): the UI shows its own text for
 * the evaluator's messages ('xml', 'syntax', 'expression'); 'engine' is the
 * browser's message, shown as it is. `error` itself stays English.
 */
export type XPathErrorKind = 'xml' | 'syntax' | 'expression' | 'engine';

export function evaluateXPath(
  xmlContent: string,
  expression: string,
): { matches: XPathMatch[]; error: string | null; errorKind?: XPathErrorKind } {
  if (!expression.trim()) {
    return { matches: [], error: null };
  }

  try {
    // Parse XML content
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlContent, 'application/xml');

    // Check for parse errors
    const parseError = doc.querySelector('parsererror');
    if (parseError) {
      return { matches: [], error: 'Invalid XML document', errorKind: 'xml' };
    }

    // Convert expression to handle namespaces
    const convertedExpression = convertToLocalNameXPath(expression);

    // Create namespace resolver for TEI documents
    const nsResolver = (prefix: string | null): string | null => {
      const namespaces: Record<string, string> = {
        tei: 'http://www.tei-c.org/ns/1.0',
        xml: 'http://www.w3.org/XML/1998/namespace',
      };
      return prefix ? namespaces[prefix] || null : null;
    };

    // Evaluate XPath expression
    const result = doc.evaluate(
      convertedExpression,
      doc,
      nsResolver,
      XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
      null,
    );

    const matches: XPathMatch[] = [];

    // Resolve each matched node's source line DIRECTLY from the DOM element it
    // is (or belongs to). The old code re-scanned raw text for the "nth <tag>"
    // and indexed that by the match's position among matches — which broke on
    // multi-line tags / commented markup AND whenever the query matched a
    // SUBSET of a tag's occurrences (e.g. //rs[@type='view']), since the k-th
    // match is then NOT the k-th <rs> in the file (audit #19/#20).
    // v0.7.1: the node locator (same occurrence technique, same lines) also
    // gives the column — shared with the Outline and Schematron.
    const locate = createNodeLocator(xmlContent, doc);
    const placeOf = (n: Node | null): { line: number; column: number } => {
      const span = n ? locate(n) : null;
      if (!span) return { line: 1, column: 1 };
      // Elements are placed at their `<` (the span covers the name).
      return {
        line: span.line,
        column: n!.nodeType === 2 ? span.column : Math.max(1, span.column - 1),
      };
    };

    for (let i = 0; i < result.snapshotLength; i++) {
      const node = result.snapshotItem(i);
      if (!node) continue;

      let nodeName = '';
      let textContent = '';
      let place = { line: 1, column: 1 };

      if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as Element;
        nodeName = element.localName || element.tagName;
        textContent = (element.textContent || '').slice(0, 60).trim().replace(/\s+/g, ' ');
        place = placeOf(element);
      } else if (node.nodeType === Node.ATTRIBUTE_NODE) {
        const attr = node as Attr;
        nodeName = `@${attr.name}`;
        textContent = attr.value.slice(0, 60);
        // An attribute is placed at its name inside the owner's start tag.
        place = placeOf(attr);
      } else if (node.nodeType === Node.TEXT_NODE) {
        nodeName = '#text';
        textContent = (node.textContent || '').slice(0, 60).trim();
        // Attribute a text node to its containing element.
        place = placeOf(node.parentElement);
      }

      matches.push({
        nodeName,
        textContent,
        line: place.line,
        column: place.column,
      });
    }

    return { matches, error: null };
  } catch (err) {
    if (!(err instanceof Error)) {
      return { matches: [], error: 'Invalid XPath expression', errorKind: 'expression' };
    }
    // Make error messages more user-friendly
    if (err.message.includes('not a valid XPath')) {
      return { matches: [], error: 'Invalid XPath syntax', errorKind: 'syntax' };
    }
    return { matches: [], error: err.message, errorKind: 'engine' };
  }
}
