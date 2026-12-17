/**
 * Outline line/column attribution (v0.7.1, plan R5 item 4).
 *
 * Bug reproduced first: the DOM path guessed each element's line by scanning
 * forward for the first source line containing `<name` from "the line after
 * the previous sibling", so a second sibling on the SAME line (inline
 * markup: <hi>, <persName>…) was put on a later line — or on the line of an
 * unrelated later element of that name. Outline, XPath search and Schematron
 * now share one resolver (xmlTokenizer.createNodeLocator).
 */
import { describe, it, expect } from 'vitest';
import {
  parseXmlToTreeTolerant,
  parseXmlWithRegex,
  type XmlNode,
} from '../src/components/Outline/outlineModel';
import { createNodeLocator } from '../src/schema/xmlTokenizer';

function flat(node: XmlNode | null, out: Array<[string, number, number]> = []) {
  if (!node) return out;
  out.push([node.name, node.line, node.column]);
  for (const c of node.children) flat(c, out);
  return out;
}

const DOC = `<TEI xmlns="http://www.tei-c.org/ns/1.0">
<p>One <hi>a</hi> and <hi>b</hi> and <persName>X</persName>.</p>
<p>Two <hi>c</hi></p>
  <!-- <hi>not an element</hi> -->
<p
   n="3">Three<hi
   rend="i">d</hi></p>
<tei:note xmlns:tei="http://www.tei-c.org/ns/1.0"><tei:hi>e</tei:hi></tei:note>
</TEI>`;

const EXPECTED: Array<[string, number, number]> = [
  ['TEI', 1, 1],
  ['p', 2, 1],
  ['hi', 2, 8],
  ['hi', 2, 23],
  ['persName', 2, 38],
  ['p', 3, 1],
  ['hi', 3, 8],
  ['p', 5, 1],
  ['hi', 6, 15],
  ['tei:note', 8, 1],
  ['tei:hi', 8, 51],
];

describe('outline line/column', () => {
  it('DOM path: inline siblings, comments, multi-line tags, prefixes', () => {
    expect(flat(parseXmlToTreeTolerant(DOC).root)).toEqual(EXPECTED);
  });

  it('regex fallback (malformed document) gives the same places', () => {
    const broken = DOC.replace('</TEI>', '');
    expect(flat(parseXmlWithRegex(broken).root)).toEqual(EXPECTED);
  });

  it('agrees with the locator Schematron and XPath search use', () => {
    const doc = new DOMParser().parseFromString(DOC, 'application/xml');
    const locate = createNodeLocator(DOC, doc);
    const fromLocator = Array.from(doc.getElementsByTagName('*')).map((el) => {
      const span = locate(el)!;
      return [el.tagName, span.line, span.column - 1];
    });
    expect(fromLocator).toEqual(EXPECTED);
  });
});
