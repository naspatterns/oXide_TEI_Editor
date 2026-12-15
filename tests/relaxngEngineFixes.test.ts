/**
 * v0.6.1 engine correctness (plan R1). Cases with an xmllint verdict live in
 * tests/fixtures/engineFixCases.ts; the rest pin diagnostic quality.
 */
import { describe, expect, it } from 'vitest';
import { RngGrammar } from '../src/schema/relaxng';
import { MAX_ERRORS } from '../src/schema/relaxng/validate';
import { validateXml } from '../src/schema/xmlValidator';
import type { SchemaInfo } from '../src/types/schema';
import { ENGINE_CASES, ENTITY_SCHEMA, ID_SCHEMA } from './fixtures/engineFixCases';

const RNG = 'http://relaxng.org/ns/structure/1.0';
const XSD = 'http://www.w3.org/2001/XMLSchema-datatypes';
const grammar = (body: string) =>
  new RngGrammar(`<grammar xmlns="${RNG}" datatypeLibrary="${XSD}">${body}</grammar>`);
const problems = (g: RngGrammar, xml: string) => g.validate(xml).filter((e) => !e.notice);
const messages = (g: RngGrammar, xml: string) => problems(g, xml).map((e) => e.message);

describe('engine vs xmllint (recorded verdicts)', () => {
  for (const c of ENGINE_CASES) {
    it(`${c.name} — xmllint: ${c.xmllint}${c.accepted ? ' (accepted)' : ''}`, () => {
      const found = problems(new RngGrammar(c.rng), c.xml);
      if (c.xmllint === 'valid' || c.accepted) expect(found.map((e) => e.message)).toEqual([]);
      else expect(found.length).toBeGreaterThan(0);
    });
  }
});

describe('IDs (libxml2 semantics, established by experiment)', () => {
  const g = new RngGrammar(ID_SCHEMA);

  it('a duplicate is reported on the attribute that libxml2 rejects', () => {
    expect(g.validate('<doc><a xml:id="c"/>\n<a xml:id="c"/></doc>')).toMatchObject([
      {
        message: 'Duplicate xml:id "c" — an ID must be unique in the document',
        line: 2,
        column: 4,
      },
    ]);
    // the typed id comes FIRST but the parser registered the later xml:id
    expect(g.validate('<doc><i id="c"/><t xml:id="c"/></doc>')).toMatchObject([
      { message: 'Duplicate ID "c" — an ID must be unique in the document', column: 9 },
    ]);
  });

  it('IDREF resolution uses the raw xml:id and the stripped typed id', () => {
    expect(messages(g, '<doc><a xml:id="c "/><ref to="c"/></doc>')).toEqual([
      '"c" in attribute "to" on <ref> does not refer to any ID in the document',
    ]);
    expect(messages(g, '<doc><i id=" c"/><ref to="c"/></doc>')).toEqual([]);
  });
});

describe('entities declared in the DOCTYPE', () => {
  const g = new RngGrammar(ENTITY_SCHEMA);

  it('expands simple entities — no notice, real errors still found', () => {
    expect(
      g.validate('<!DOCTYPE doc [<!ENTITY sp " ">]><doc><e>&sp;</e><t>a&sp;b</t></doc>'),
    ).toEqual([]);
    expect(g.validate('<!DOCTYPE doc [<!ENTITY f "1x">]><doc><n>&f;</n></doc>')).toHaveLength(1);
  });

  it('does not guess: an entity it cannot expand gives ONE "limited" notice, nothing else', () => {
    for (const xml of [
      '<!DOCTYPE doc [<!ENTITY f "<n>x</n>">]><doc>&f;<bogus/></doc>',
      '<!DOCTYPE doc SYSTEM "absent.dtd"><doc><e>&f;</e></doc>',
      '<!DOCTYPE doc [<!ENTITY % p "x">%p;<!ENTITY f "1">]><doc><n>&f;</n></doc>',
      '<!DOCTYPE doc [<!ENTITY f SYSTEM "f.txt">]><doc><n>&f;</n></doc>',
    ]) {
      const found = g.validate(xml);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ notice: 'limited', severity: 'warning', line: 1 });
      expect(found[0].message).toMatch(/^Limited checking: the entity &(f|p);/);
    }
  });

  it('the heuristic fallback (no grammar) never judges entity references either', () => {
    const schema = {
      id: 'x',
      name: 'x',
      elements: [{ name: 'doc', children: [], attributes: [] }],
      elementMap: new Map(),
    } as unknown as SchemaInfo;
    const found = validateXml('<!DOCTYPE doc [<!ENTITY f "x">]><doc>&f;</doc>', schema);
    expect(found.every((e) => e.notice === 'limited')).toBe(true);
  });
});

describe('one mistake, one diagnostic', () => {
  const g = grammar(`<start><element name="r">
    <attribute name="a"><choice><value>1</value><value>2</value></choice></attribute>
    <optional><attribute name="o"><choice><value></value><value>x</value></choice></attribute></optional>
    <element name="n"><data type="integer"/></element>
    <element name="m"><empty/></element>
    <optional><element name="k"><empty/></element></optional>
  </element></start>`);

  it('invalid value of a required attribute: not also "missing"', () => {
    expect(messages(g, '<r a="q"><n>1</n><m/></r>')).toEqual([
      'Invalid value "q" for attribute "a" on <r>. Allowed: 1, 2',
    ]);
  });

  it('invalid data: not also "incomplete"', () => {
    expect(messages(g, '<r a="1"><n>abc</n><m/></r>')).toEqual([
      '"abc" is not a valid value for <n>',
    ]);
  });

  it('a wrong element where a required one belongs: not also "incomplete"', () => {
    expect(messages(g, '<r a="1"><n>1</n><bogus/></r>')).toEqual(['Unknown element <bogus>']);
  });

  it('a genuinely missing second thing is still reported', () => {
    expect(messages(g, '<r><n>1</n><m/></r>')).toEqual(['<r> is missing required attribute: a']);
    expect(messages(g, '<r a="1"><bogus/></r>')).toEqual([
      'Unknown element <bogus>',
      '<r> is incomplete: missing <n>',
    ]);
    expect(messages(g, '<r a="1"/>')).toEqual(['<r> is incomplete: missing <n>']);
  });

  it('an allowed empty value is shown as (empty), not as a blank', () => {
    expect(messages(g, '<r a="1" o="z"><n>1</n><m/></r>')).toEqual([
      'Invalid value "z" for attribute "o" on <r>. Allowed: (empty), x',
    ]);
  });
});

describe('the 1,000-problem cap is never silent', () => {
  const g = grammar(`<start><element name="r"><zeroOrMore><choice>
    <element name="a"><empty/></element>
    <element name="i"><attribute name="id"><data type="ID"/></attribute></element>
    <element name="ref"><attribute name="to"><data type="IDREF"/></attribute></element>
  </choice></zeroOrMore></element></start>`);

  it('lists the first 1,000 problems, then a final "truncated" notice', () => {
    const found = g.validate(`<r>\n${'<zz/>\n'.repeat(5000)}</r>`);
    expect(found).toHaveLength(MAX_ERRORS + 1);
    expect(found.slice(0, MAX_ERRORS).every((e) => !e.notice)).toBe(true);
    expect(found[MAX_ERRORS]).toMatchObject({
      notice: 'truncated',
      severity: 'warning',
      line: MAX_ERRORS + 2,
    });
    expect(found[MAX_ERRORS].message).toMatch(/^Only the first 1000 problems are listed/);
  });

  it('ID problems found at the end are listed only before the cut, in document order', () => {
    const xml = `<r>\n<ref to="nowhere"/>\n${'<zz/>\n'.repeat(1500)}<ref to="later"/></r>`;
    const found = g.validate(xml);
    expect(found).toHaveLength(MAX_ERRORS + 1);
    expect(found[0].message).toMatch(/"nowhere"/);
    expect(found.some((e) => /"later"/.test(e.message))).toBe(false);
    const lines = found.map((e) => e.line);
    expect([...lines].sort((x, y) => x - y)).toEqual(lines);
    expect(found[MAX_ERRORS].notice).toBe('truncated');
  });

  it('below the cap: no notice', () => {
    expect(g.validate(`<r>${'<zz/>'.repeat(999)}</r>`).some((e) => e.notice)).toBe(false);
  });
});
