/**
 * Reference checks (v0.8.0, plan R6 items 1–2): opt-in, advisory warnings
 * for same-document pointers that name no ID and for certainly-malformed
 * URIs, in attributes the GRAMMAR types xsd:anyURI (or a list of them).
 * Off by default: validity results must not change.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { RngGrammar, referenceProblem } from '../src/schema/relaxng';
import { SchemaEngine } from '../src/schema/SchemaEngine';
import { validateXml } from '../src/schema/xmlValidator';
import type { SchemaInfo, ValidationError } from '../src/types/schema';

const TEI = (body: string, header = '') => `<?xml version="1.0"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
<teiHeader><fileDesc><titleStmt><title>t</title></titleStmt><publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc>${header}</teiHeader>
<text><body>
${body}
</body></text>
</TEI>`;

let lite: SchemaInfo;
let all: SchemaInfo;
beforeAll(async () => {
  const engine = new SchemaEngine();
  lite = await engine.loadBuiltin('tei_lite');
  all = await engine.loadBuiltin('tei_all');
});

const on = (xml: string, s: SchemaInfo = lite) => validateXml(xml, s, { references: true });
const advisories = (errs: ValidationError[]) => errs.filter((e) => e.advisory === 'reference');

describe('pointer targets (TEI built-ins, grammar-typed)', () => {
  it('a #fragment that names no xml:id gets ONE warning, never an error', () => {
    const doc = TEI('<p xml:id="p1">a <ref target="#p12">x</ref></p>');
    const found = on(doc);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: 'warning', advisory: 'reference', line: 5 });
    expect(found[0].message).toBe(
      '"#p12" in attribute "target" on <ref> points to no xml:id in this document',
    );
    // the same document, option off (the default): no diagnostics at all
    expect(validateXml(doc, lite)).toEqual([]);
    expect(lite.grammar!.validate(doc)).toEqual([]);
  });

  it('existing ids, forward references and both built-ins resolve', () => {
    const doc = TEI(
      '<p><ref target="#later">x</ref> <ptr target="#p1"/></p><p xml:id="later">b</p>',
      '',
    ).replace('<text>', '<text xml:id="p1">');
    expect(on(doc)).toEqual([]);
    expect(on(doc, all)).toEqual([]);
  });

  it('lists (teidata.pointer+) are checked per item', () => {
    const doc = TEI('<p xml:id="a">x <ref target="#a #b  #c">y</ref></p>');
    expect(advisories(on(doc)).map((e) => e.message)).toEqual([
      '"#b" in attribute "target" on <ref> points to no xml:id in this document',
      '"#c" in attribute "target" on <ref> points to no xml:id in this document',
    ]);
  });

  it('only same-document references are checked', () => {
    const doc = TEI(
      [
        '<p xml:id="a">',
        '<ref target="other.xml#nope">1</ref>',
        '<ref target="http://example.org/x#nope">2</ref>',
        '<ref target="ed:nope">3</ref>',
        '<ref target="#xpointer(id(\'nope\'))">4</ref>',
        '<ref target="#range(a,b)">5</ref>',
        '<ref target="#">6</ref>',
        '<ref target="nope">7</ref>',
        '</p>',
      ].join('\n'),
    );
    expect(on(doc)).toEqual([]);
  });

  it('percent-escaped fragments are decoded before the lookup', () => {
    const doc = TEI('<p xml:id="café">x <ref target="#caf%C3%A9">y</ref></p>');
    expect(on(doc)).toEqual([]);
  });

  it('under xml:base a #fragment may name another document: not checked', () => {
    const doc = TEI(
      '<div xml:base="http://example.org/other.xml"><p><ref target="#nope">x</ref></p></div>',
    );
    expect(advisories(on(doc, all))).toEqual([]);
  });

  it('attributes the grammar does not type anyURI are never checked (no name list)', () => {
    // @n and @rend are not anyURI: "#nope" there is just text
    const doc = TEI('<p n="#nope" rend="#nope">x</p>');
    expect(on(doc)).toEqual([]);
  });

  it('pointers to an "id" of a foreign vocabulary are accepted', () => {
    const doc = TEI('<p>x <ref target="#svgshape">y</ref></p>').replace(
      '<TEI ',
      '<TEI xmlns:svg="http://www.w3.org/2000/svg" ',
    );
    // the target is only an id in an embedded foreign element (no TEI xml:id)
    const withSvg = doc.replace('</body>', '<figure><svg:svg id="svgshape"/></figure></body>');
    expect(advisories(on(withSvg, all))).toEqual([]);
  });

  it('a document with only reference warnings has NO error diagnostics', () => {
    const doc = TEI('<p><ref target="#a">x</ref><ref target="#b">y</ref></p>');
    expect(on(doc).every((e) => e.severity === 'warning' && e.advisory === 'reference')).toBe(true);
  });
});

describe('conservative anyURI checks', () => {
  it('a % not followed by two hex digits', () => {
    const doc = TEI(
      '<p xml:id="a"><ref target="page%2.xml">x</ref><ref target="ok%20name.xml">y</ref></p>',
    );
    expect(advisories(on(doc)).map((e) => e.message)).toEqual([
      '"page%2.xml" in attribute "target" on <ref> has a "%" that is not followed by two hexadecimal digits',
    ]);
  });

  it('a second #', () => {
    const doc = TEI('<p xml:id="a"><ref target="doc.xml#a#b">x</ref></p>');
    expect(advisories(on(doc)).map((e) => e.message)).toEqual([
      '"doc.xml#a#b" in attribute "target" on <ref> has more than one "#"',
    ]);
  });

  it('per item in a list', () => {
    const doc = TEI('<p xml:id="a"><ref target="#a x%zz #a#b">x</ref></p>');
    expect(advisories(on(doc)).map((e) => e.message.split(' in ')[0])).toEqual([
      '"x%zz"',
      '"#a#b"',
    ]);
  });

  it('nothing else is judged (spaces encoded, unusual schemes, IRIs)', () => {
    const doc = TEI(
      '<p xml:id="a"><ref target="urn:x-y:z">1</ref><ref target="mailto:a@b">2</ref><ref target="한글.xml">3</ref><ref target="?q=1">4</ref></p>',
    );
    expect(on(doc)).toEqual([]);
  });

  it('referenceProblem (pure)', () => {
    const none = () => false;
    expect(referenceProblem('#a', false, none)).toBe('target');
    expect(referenceProblem('#a', true, none)).toBeNull();
    expect(referenceProblem('#a', false, (id) => id === 'a')).toBeNull();
    expect(referenceProblem('%', false, none)).toBe('percent');
    expect(referenceProblem('%4', false, none)).toBe('percent');
    expect(referenceProblem('%4g', false, none)).toBe('percent');
    expect(referenceProblem('%4F', false, none)).toBeNull();
    expect(referenceProblem('a#b#c', false, none)).toBe('hash');
    expect(referenceProblem('#%ZZ', false, none)).toBe('percent');
    expect(referenceProblem('#%E0%A4', false, none)).toBeNull(); // not decodable: cannot tell
  });
});

describe('URI kind comes from the grammar (custom schemas)', () => {
  const rng = (
    attr: string,
  ) => `<grammar xmlns="http://relaxng.org/ns/structure/1.0" datatypeLibrary="http://www.w3.org/2001/XMLSchema-datatypes">
  <start><element name="doc"><zeroOrMore><element name="e">
    <optional><attribute name="id"><data type="ID"/></attribute></optional>
    ${attr}
    <text/></element></zeroOrMore></element></start></grammar>`;
  const run = (attr: string, doc: string) =>
    new RngGrammar(rng(attr)).validate(doc, { references: true }).map((e) => e.message);

  it('single anyURI', () => {
    expect(
      run(
        '<optional><attribute name="to"><data type="anyURI"/></attribute></optional>',
        '<doc><e id="a" to="#b">x</e></doc>',
      ),
    ).toEqual(['"#b" in attribute "to" on <e> points to no xml:id in this document']);
  });

  it('a list of anyURI', () => {
    expect(
      run(
        '<optional><attribute name="to"><list><oneOrMore><data type="anyURI"/></oneOrMore></list></attribute></optional>',
        '<doc><e id="a" to="#a #b">x</e></doc>',
      ),
    ).toEqual(['"#b" in attribute "to" on <e> points to no xml:id in this document']);
  });

  it('an ID-typed attribute also counts as a target', () => {
    expect(
      run(
        '<optional><attribute name="to"><data type="anyURI"/></attribute></optional>',
        '<doc><e id="a" to="#a">x</e></doc>',
      ),
    ).toEqual([]);
  });

  it('string / token / choice with other values: not a URI attribute', () => {
    expect(
      run(
        '<optional><attribute name="to"><data type="string"/></attribute></optional>',
        '<doc><e to="#b">x</e></doc>',
      ),
    ).toEqual([]);
    expect(
      run(
        '<optional><attribute name="to"><choice><data type="anyURI"/><value>none</value></choice></attribute></optional>',
        '<doc><e to="#b">x</e></doc>',
      ),
    ).toEqual([]);
    expect(
      run(
        '<optional><attribute name="to"><list><data type="anyURI"/><data type="token"/></list></attribute></optional>',
        '<doc><e to="#b c">x</e></doc>',
      ),
    ).toEqual([]);
  });

  it('targets also include ids the schema does not type as ID (an untyped "id", xml:id as text)', () => {
    const untyped = `<grammar xmlns="http://relaxng.org/ns/structure/1.0" xmlns:a="x" datatypeLibrary="http://www.w3.org/2001/XMLSchema-datatypes">
  <start><element name="doc"><zeroOrMore><element name="e">
    <optional><attribute name="id"><text/></attribute></optional>
    <optional><attribute name="xml:id" ns="http://www.w3.org/XML/1998/namespace"><text/></attribute></optional>
    <optional><attribute name="to"><data type="anyURI"/></attribute></optional>
    <text/></element></zeroOrMore></element></start></grammar>`;
    const g = new RngGrammar(untyped);
    const msgs = (doc: string) => g.validate(doc, { references: true }).map((e) => e.message);
    expect(msgs('<doc><e id="a">1</e><e to="#a">2</e></doc>')).toEqual([]);
    expect(msgs('<doc><e xml:id="b">1</e><e to="#b">2</e></doc>')).toEqual([]);
    expect(msgs('<doc><e id="a">1</e><e to="#c">2</e></doc>')).toEqual([
      '"#c" in attribute "to" on <e> points to no xml:id in this document',
    ]);
  });

  it('a single anyURI with white space inside is not certainly one URI: not checked', () => {
    expect(
      run(
        '<optional><attribute name="to"><data type="anyURI"/></attribute></optional>',
        '<doc><e to="#a b">x</e></doc>',
      ),
    ).toEqual([]);
    // leading/trailing white space is stripped, then checked
    expect(
      run(
        '<optional><attribute name="to"><data type="anyURI"/></attribute></optional>',
        '<doc><e to=" #b ">x</e></doc>',
      ),
    ).toEqual(['"#b" in attribute "to" on <e> points to no xml:id in this document']);
  });

  it('option off: results are exactly the validity results', () => {
    const g = new RngGrammar(
      rng('<optional><attribute name="to"><data type="anyURI"/></attribute></optional>'),
    );
    expect(g.validate('<doc><e to="#b">x</e></doc>')).toEqual([]);
    expect(g.validate('<doc><e to="#b">x</e></doc>', { references: false })).toEqual([]);
  });
});
