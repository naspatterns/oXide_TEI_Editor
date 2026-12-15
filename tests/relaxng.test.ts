/**
 * Grammar-based RELAX NG engine (src/schema/relaxng) on small hand-written
 * schemas. Agreement with a reference validator on the real TEI schemas is
 * covered by tests/accuracy/.
 */
import { describe, expect, it } from 'vitest';
import { GrammarUnsupportedError, RngGrammar } from '../src/schema/relaxng';
import { compileXsdRegex, datatypeAllows, XSD_LIBRARY } from '../src/schema/relaxng/datatypes';

const RNG = 'http://relaxng.org/ns/structure/1.0';
const XSD = 'http://www.w3.org/2001/XMLSchema-datatypes';

const grammar = (body: string, attrs = '') =>
  new RngGrammar(`<grammar xmlns="${RNG}" datatypeLibrary="${XSD}" ${attrs}>${body}</grammar>`);

const messages = (g: RngGrammar, xml: string) => g.validate(xml).map((e) => e.message);
const valid = (g: RngGrammar, xml: string) => expect(messages(g, xml)).toEqual([]);
const invalid = (g: RngGrammar, xml: string, pattern: RegExp) => {
  const found = messages(g, xml);
  expect(found.length, 'expected at least one error').toBeGreaterThan(0);
  expect(found.join('\n')).toMatch(pattern);
};

describe('relaxng: content models', () => {
  const book = grammar(`
    <start><ref name="book"/></start>
    <define name="book">
      <element name="book">
        <element name="title"><text/></element>
        <optional><element name="subtitle"><text/></element></optional>
        <oneOrMore><ref name="chapter"/></oneOrMore>
        <zeroOrMore><element name="appendix"><empty/></element></zeroOrMore>
      </element>
    </define>
    <define name="chapter">
      <element name="chapter">
        <choice>
          <oneOrMore><element name="p"><ref name="inline"/></element></oneOrMore>
          <element name="pending"><empty/></element>
        </choice>
      </element>
    </define>
    <define name="inline">
      <zeroOrMore><choice><text/><element name="em"><ref name="inline"/></element></choice></zeroOrMore>
    </define>`);

  it('accepts valid documents, with whitespace, comments and PIs between elements', () => {
    valid(book, '<book><title>T</title><chapter><p>a <em>b <em>c</em></em> d</p></chapter></book>');
    valid(
      book,
      `<?xml version="1.0"?>
<!DOCTYPE book [ <!ENTITY x "<y/>"> ]>
<book>
  <!-- note -->
  <title>T</title>
  <subtitle>S</subtitle>
  <?proc x?>
  <chapter>
    <pending/>
  </chapter>
  <chapter><p/><p>x</p></chapter>
  <appendix/><appendix></appendix>
</book>`,
    );
  });

  it('reports elements in the wrong order', () => {
    invalid(
      book,
      '<book><chapter><p/></chapter><title>T</title></book>',
      /<chapter> is not allowed here yet; expected <title>/,
    );
  });

  it('reports a missing required element, naming it', () => {
    invalid(book, '<book><title>T</title></book>', /<book> is incomplete: missing <chapter>/);
    invalid(
      book,
      '<book><title>T</title><chapter/></book>',
      /<chapter> is incomplete: missing <p>, <pending>/,
    );
  });

  it('reports an element repeated beyond its maximum', () => {
    invalid(
      book,
      '<book><title>T</title><title>U</title><chapter><p/></chapter></book>',
      /<title> is not allowed here/,
    );
    invalid(
      book,
      '<book><title>T</title><chapter><pending/><pending/></chapter></book>',
      /<pending> is not allowed here/,
    );
  });

  it('reports mutually exclusive alternatives used together', () => {
    invalid(
      book,
      '<book><title>T</title><chapter><p/><pending/></chapter></book>',
      /<pending> is not allowed here/,
    );
  });

  it('reports text where only elements are allowed, but not whitespace', () => {
    invalid(
      book,
      '<book>oops<title>T</title><chapter><p/></chapter></book>',
      /Text is not allowed in <book>/,
    );
    invalid(
      book,
      '<book><title>T</title><chapter><p/></chapter><appendix>x</appendix></book>',
      /Text is not allowed in <appendix>/,
    );
    invalid(
      book,
      '<book><title>T</title><chapter><p/></chapter><appendix><![CDATA[x]]></appendix></book>',
      /Text is not allowed/,
    );
  });

  it('reports unknown elements and keeps validating after them', () => {
    const found = messages(
      book,
      '<book><title>T</title><nope><p>x<bad/></p></nope><chapter><p/></chapter><chapter/></book>',
    );
    expect(found).toEqual([
      expect.stringMatching(/^Unknown element <nope>/),
      expect.stringMatching(/<bad>/),
      expect.stringMatching(/<chapter> is incomplete/),
    ]);
  });

  it('reports ONE error for one mistake (recovery does not cascade)', () => {
    expect(
      messages(book, '<book><chapter><p/></chapter><chapter><p/></chapter></book>'),
    ).toHaveLength(1);
    expect(
      messages(
        book,
        '<book><title>T</title><chapter><p>a<title>x</title>b<em>c</em></p></chapter></book>',
      ),
    ).toHaveLength(1);
  });

  it('anchors errors on the offending name', () => {
    const [error] = book.validate(
      '<book>\n  <title>T</title>\n  <chapter><p/></chapter>\n  <title>again</title>\n</book>',
    );
    expect(error).toMatchObject({ line: 4, column: 4, endColumn: 9, severity: 'error' });
  });

  it('rejects a wrong document element', () => {
    invalid(
      book,
      '<chapter><p/></chapter>',
      /<chapter> is not allowed here as the document element; expected <book>/,
    );
  });
});

describe('relaxng: interleave and mixed', () => {
  const g = grammar(`
    <start>
      <element name="r">
        <interleave>
          <element name="a"><empty/></element>
          <optional><element name="b"><empty/></element></optional>
          <zeroOrMore><element name="c"><empty/></element></zeroOrMore>
        </interleave>
        <element name="m"><mixed><zeroOrMore><element name="i"><empty/></element></zeroOrMore></mixed></element>
      </element>
    </start>`);

  it('accepts any order inside an interleave', () => {
    valid(g, '<r><c/><b/><c/><a/><m>x<i/>y<i/></m></r>');
    valid(g, '<r><a/><m/></r>');
  });

  it('still enforces cardinality and what follows', () => {
    invalid(g, '<r><a/><a/><m/></r>', /<a> is not allowed here/);
    invalid(g, '<r><b/><m/></r>', /<m> is not allowed here yet; expected .*<a>/);
    invalid(g, '<r><a/><m/><c/></r>', /<c> is not allowed here/);
  });
});

describe('relaxng: attributes', () => {
  const g = grammar(`
    <start>
      <element name="e">
        <attribute name="id"><data type="ID"/></attribute>
        <optional><attribute name="kind"><choice><value>a</value><value>b</value></choice></attribute></optional>
        <optional><attribute name="n"><data type="nonNegativeInteger"/></attribute></optional>
        <optional><attribute name="refs"><list><oneOrMore><data type="anyURI"><param name="pattern">#\\S+</param></data></oneOrMore></list></attribute></optional>
        <optional><attribute name="xml:lang"><data type="language"/></attribute></optional>
        <optional><attribute name="when"><choice><data type="date"/><data type="gYear"/></choice></attribute></optional>
        <choice>
          <attribute name="x"/>
          <attribute name="y"/>
        </choice>
        <zeroOrMore><attribute><anyName><except><nsName ns=""/><nsName ns="http://www.w3.org/XML/1998/namespace"/></except></anyName></attribute></zeroOrMore>
        <empty/>
      </element>
    </start>`);

  it('accepts valid attributes, including foreign-namespace ones', () => {
    valid(
      g,
      '<e id="a1" kind="b" n="12" refs="#a  #b" xml:lang="sa-Latn" when="2024-02-29" x="1" xmlns:o="urn:o" o:any="z"/>',
    );
    valid(g, `<e id='a1' y=' ' when=" 1850 "/>`);
  });

  it('distinguishes an unknown attribute from a bad value', () => {
    invalid(g, '<e id="a" x="" bogus="1"/>', /Attribute "bogus" is not allowed on <e>/);
    invalid(
      g,
      '<e id="a" x="" kind="c"/>',
      /Invalid value "c" for attribute "kind" on <e>\. Allowed: a, b/,
    );
    invalid(g, '<e id="a" x="" n="-3"/>', /Invalid value "-3" for attribute "n"/);
    invalid(g, '<e id="a" x="" refs="#a b"/>', /Invalid value "#a b" for attribute "refs"/);
    invalid(g, '<e id="a" x="" when="2024-13-01"/>', /Invalid value/);
    invalid(g, '<e id="1a" x=""/>', /Invalid value "1a" for attribute "id"/);
  });

  it('reports missing required attributes by name, including "one of"', () => {
    invalid(g, '<e x=""/>', /<e> is missing required attribute: id/);
    invalid(g, '<e id="a"/>', /<e> is missing required attribute: x \| y/);
    invalid(g, '<e id="a" x="" y=""/>', /Attribute "y" is not allowed/);
  });

  it('anchors attribute errors on the attribute name', () => {
    const [error] = g.validate('<e id="a" x=""\n   bogus="1"/>');
    expect(error).toMatchObject({ line: 2, column: 4, endColumn: 9 });
  });

  it('reports duplicate xml:id values', () => {
    const ids = grammar(
      `<start><element name="r"><zeroOrMore><element name="i"><attribute name="xml:id"><data type="ID"/></attribute></element></zeroOrMore></element></start>`,
    );
    valid(ids, '<r><i xml:id="a"/><i xml:id="b"/></r>');
    invalid(ids, '<r><i xml:id="a"/><i xml:id="a"/></r>', /Duplicate xml:id "a"/);
  });
});

describe('relaxng: data in element content', () => {
  const g = grammar(`
    <start>
      <element name="r">
        <element name="n"><data type="integer"/></element>
        <element name="flag"><choice><value>yes</value><value>no</value></choice></element>
        <element name="opt"><optional><data type="NCName"/></optional></element>
        <element name="s"><data type="string"><param name="minLength">1</param></data></element>
      </element>
    </start>`);

  it('validates typed element content, ignoring surrounding whitespace', () => {
    valid(g, '<r><n> 42 </n><flag>yes</flag><opt/><s>x</s></r>');
    valid(g, '<r><n>-7</n><flag>\n no \n</flag><opt>abc</opt><s> </s></r>');
  });

  it('reports invalid values and empty required data', () => {
    invalid(
      g,
      '<r><n>4.2</n><flag>yes</flag><opt/><s>x</s></r>',
      /"4\.2" is not a valid value for <n>/,
    );
    invalid(
      g,
      '<r><n>1</n><flag>maybe</flag><opt/><s>x</s></r>',
      /"maybe" is not a valid value for <flag>/,
    );
    invalid(g, '<r><n/><flag>yes</flag><opt/><s>x</s></r>', /<n> is incomplete/);
    invalid(g, '<r><n>1</n><flag>yes</flag><opt/><s></s></r>', /<s> is incomplete/);
  });
});

describe('relaxng: namespaces', () => {
  const g = grammar(
    `<start><element name="TEI"><optional><attribute name="n"/></optional><zeroOrMore><element name="p"><text/></element></zeroOrMore>
       <zeroOrMore><element><anyName><except><nsName/></except></anyName><zeroOrMore><attribute><anyName/></attribute></zeroOrMore><text/></element></zeroOrMore>
     </element></start>`,
    'ns="http://www.tei-c.org/ns/1.0"',
  );

  it('matches elements by namespace, whatever the prefix', () => {
    valid(g, '<TEI xmlns="http://www.tei-c.org/ns/1.0" n="1"><p>x</p></TEI>');
    valid(
      g,
      '<t:TEI xmlns:t="http://www.tei-c.org/ns/1.0"><t:p>x</t:p><x:other xmlns:x="urn:x" a="1">y</x:other></t:TEI>',
    );
  });

  it('says so when the namespace is wrong', () => {
    invalid(g, '<TEI><p>x</p></TEI>', /<TEI> is in the wrong namespace for this schema/);
  });

  it('keeps unprefixed attributes in no namespace', () => {
    invalid(
      g,
      '<t:TEI xmlns:t="http://www.tei-c.org/ns/1.0" t:n="1"/>',
      /Attribute "t:n" is not allowed/,
    );
  });
});

describe('relaxng: grammar constructs', () => {
  it('combines multiple definitions (choice / interleave) and <div>', () => {
    const g = grammar(`
      <start><element name="r"><oneOrMore><ref name="item"/></oneOrMore><ref name="atts"/></element></start>
      <div>
        <define name="item"><element name="a"><empty/></element></define>
        <define name="item" combine="choice"><element name="b"><empty/></element></define>
      </div>
      <define name="atts" combine="interleave"><optional><attribute name="x"/></optional></define>
      <define name="atts" combine="interleave"><attribute name="y"/></define>`);
    valid(g, '<r y="1" x="2"><b/><a/></r>');
    invalid(g, '<r x="2"><a/></r>', /missing required attribute: y/);
  });

  it('supports nested grammars with <parentRef>', () => {
    const g = grammar(`
      <start><element name="r"><grammar><start><oneOrMore><ref name="x"/></oneOrMore></start>
        <define name="x"><choice><element name="in"><empty/></element><parentRef name="x"/></choice></define></grammar></element></start>
      <define name="x"><element name="out"><empty/></element></define>`);
    valid(g, '<r><in/><out/></r>');
    invalid(g, '<r><other/></r>', /Unknown element <other>/);
  });

  it('accepts a schema whose root is a pattern, with <element><name>', () => {
    const g = new RngGrammar(
      `<element xmlns="${RNG}"><name>r</name><element><choice><name>a</name><name>b</name></choice><text/></element></element>`,
    );
    valid(g, '<r><b>x</b></r>');
    invalid(g, '<r><c/></r>', /Unknown element <c>/);
  });

  it('refuses what it cannot resolve instead of validating against half a grammar', () => {
    expect(() => grammar('<include href="other.rng"/><start><ref name="x"/></start>')).toThrow(
      GrammarUnsupportedError,
    );
    expect(() => grammar('<start><ref name="missing"/></start>')).toThrow(GrammarUnsupportedError);
    expect(() => new RngGrammar('<schema xmlns="http://www.w3.org/2001/XMLSchema"/>')).toThrow(
      GrammarUnsupportedError,
    );
  });

  it('handles deeply recursive content and long sibling runs', () => {
    const g = grammar(`<start><ref name="d"/></start>
      <define name="d"><element name="d"><zeroOrMore><choice><ref name="d"/><element name="p"><text/></element></choice></zeroOrMore></element></define>`);
    const deep = '<d>'.repeat(3000) + '</d>'.repeat(3000);
    valid(g, deep);
    valid(g, `<d>${'<p>x</p>'.repeat(20000)}</d>`);
  });

  it('caps the number of reported errors', () => {
    const g = grammar(
      `<start><element name="r"><zeroOrMore><element name="a"><empty/></element></zeroOrMore></element></start>`,
    );
    // 1,000 problems + the final "only the first 1,000" notice (v0.6.1)
    const found = g.validate(`<r>${'<zz/>'.repeat(5000)}</r>`);
    expect(found.length).toBe(1001);
    expect(found[1000].notice).toBe('truncated');
  });
});

describe('relaxng: datatypes', () => {
  const ok = (type: string, value: string, params: { name: string; value: string }[] = []) =>
    datatypeAllows(XSD_LIBRARY, type, params, value);

  it('checks common XSD lexical forms', () => {
    expect(ok('date', '2024-02-29')).toBe(true);
    expect(ok('date', '2024-2-29')).toBe(false);
    expect(ok('dateTime', '2024-01-01T10:00:00Z')).toBe(true);
    expect(ok('gYearMonth', '-0044-03')).toBe(true);
    expect(ok('duration', 'P1Y2M3DT4H')).toBe(true);
    expect(ok('duration', 'P')).toBe(false);
    expect(ok('boolean', 'TRUE')).toBe(false);
    expect(ok('decimal', '1.5e3')).toBe(false);
    expect(ok('double', '1.5e3')).toBe(true);
    expect(ok('NCName', 'a:b')).toBe(false);
    expect(ok('Name', '한글_이름')).toBe(true);
    expect(ok('language', 'sa-Latn-x-iast')).toBe(true);
    expect(ok('positiveInteger', '0')).toBe(false);
    expect(ok('anyURI', 'anything at all')).toBe(true);
  });

  it('applies facets', () => {
    expect(ok('token', 'abc', [{ name: 'pattern', value: '[a-c]+' }])).toBe(true);
    expect(ok('token', 'abcd', [{ name: 'pattern', value: '[a-c]+' }])).toBe(false);
    expect(ok('token', 'x^y', [{ name: 'pattern', value: 'x^y' }])).toBe(true);
    expect(ok('token', 'élan', [{ name: 'pattern', value: '\\i\\c*' }])).toBe(true);
    expect(ok('integer', '11', [{ name: 'maxInclusive', value: '10' }])).toBe(false);
    expect(ok('string', 'ab', [{ name: 'minLength', value: '3' }])).toBe(false);
  });

  it('accepts what it cannot evaluate (unknown type, untranslatable regex)', () => {
    expect(ok('futureType', 'whatever')).toBe(true);
    expect(compileXsdRegex('[a-z-[aeiou]]+')).toBeNull();
    expect(ok('token', 'zzz', [{ name: 'pattern', value: '[a-z-[aeiou]]+' }])).toBe(true);
    expect(datatypeAllows('urn:other-library', 'thing', [], 'x')).toBe(true);
  });
});
