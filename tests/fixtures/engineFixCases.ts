/**
 * v0.6.1 engine fixes: schema + document cases with the verdict of
 * `xmllint --noout --relaxng` (libxml2 2.9.13) recorded next to each.
 * tests/relaxngEngineFixes.test.ts checks the engine against them; the
 * verdicts can be re-checked with xmllint by writing `rng` and `xml` to
 * files (see tests/accuracy/README.md).
 *
 * `accepted`: xmllint rejects the document but the engine deliberately
 * accepts it (it cannot decide it with certainty) — never the other way.
 */

const XSD = 'http://www.w3.org/2001/XMLSchema-datatypes';
const RNG = 'http://relaxng.org/ns/structure/1.0';

export interface EngineCase {
  name: string;
  rng: string;
  xml: string;
  xmllint: 'valid' | 'invalid';
  /** xmllint: invalid, engine: no diagnostic (by design). */
  accepted?: boolean;
}

/** One attribute `v` typed by `data` (inner pattern). */
const attrSchema = (data: string) =>
  `<element name="r" xmlns="${RNG}" datatypeLibrary="${XSD}"><attribute name="v">${data}</attribute></element>`;

/** ID handling (item 6 + 10). */
export const ID_SCHEMA = `<grammar xmlns="${RNG}" datatypeLibrary="${XSD}"><start><element name="doc"><zeroOrMore><choice>
<element name="a"><optional><attribute name="xml:id"><data type="ID"/></attribute></optional></element>
<element name="t"><optional><attribute name="xml:id"/></optional></element>
<element name="i"><optional><attribute name="id"><data type="ID"/></attribute></optional></element>
<element name="f"><attribute name="id"><data type="ID"><param name="pattern">p[0-9]+</param></data></attribute></element>
<element name="o"><attribute name="id"><choice><data type="ID"/><value>none</value></choice></attribute></element>
<element name="ref"><attribute name="to"><data type="IDREF"/></attribute></element>
<element name="refs"><attribute name="to"><data type="IDREFS"/></attribute></element>
</choice></zeroOrMore></element></start></grammar>`;

/** Entities (item 8). */
export const ENTITY_SCHEMA = `<grammar xmlns="${RNG}" datatypeLibrary="${XSD}"><start><element name="doc"><zeroOrMore><choice>
<element name="e"><empty/></element>
<element name="n"><data type="integer"/></element>
<element name="t"><text/></element>
<element name="a"><attribute name="v"><choice><value>x</value><value>y z</value></choice></attribute></element>
</choice></zeroOrMore></element></start></grammar>`;

export const ENGINE_CASES: EngineCase[] = [
  // ─── 5. xsd:duration seconds ───
  {
    name: 'duration PT.5S',
    rng: attrSchema('<data type="duration"/>'),
    xml: '<r v="PT.5S"/>',
    xmllint: 'valid',
  },
  {
    name: 'duration PT1.S',
    rng: attrSchema('<data type="duration"/>'),
    xml: '<r v="PT1.S"/>',
    xmllint: 'valid',
  },
  {
    name: 'duration -PT1H.5S',
    rng: attrSchema('<data type="duration"/>'),
    xml: '<r v="-PT1H.5S"/>',
    xmllint: 'valid',
  },
  {
    name: 'duration PT.S',
    rng: attrSchema('<data type="duration"/>'),
    xml: '<r v="PT.S"/>',
    xmllint: 'invalid',
  },
  {
    name: 'duration P.5Y',
    rng: attrSchema('<data type="duration"/>'),
    xml: '<r v="P.5Y"/>',
    xmllint: 'invalid',
  },

  // ─── 6. IDREF to an ID with a facet / in a choice ───
  {
    name: 'IDREF → ID with pattern facet',
    rng: ID_SCHEMA,
    xml: '<doc><f id="p1"/><ref to="p1"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'IDREF → ID in a choice',
    rng: ID_SCHEMA,
    xml: '<doc><o id="a"/><ref to="a"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'IDREF dangling (facet ID elsewhere)',
    rng: ID_SCHEMA,
    xml: '<doc><f id="p1"/><ref to="p2"/></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'duplicate facet-typed ID (not checked: maybe-ID)',
    rng: ID_SCHEMA,
    xml: '<doc><f id="p1"/><f id="p1"/></doc>',
    xmllint: 'invalid',
    accepted: true,
  },

  // ─── 10. xml:id as libxml2 registers it ───
  {
    name: 'xml:id "c" and "c " are different IDs',
    rng: ID_SCHEMA,
    xml: '<doc><a xml:id="c"/><a xml:id="c "/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'xml:id "c" and " c"',
    rng: ID_SCHEMA,
    xml: '<doc><a xml:id="c"/><a xml:id=" c"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'duplicate ID-typed xml:id',
    rng: ID_SCHEMA,
    xml: '<doc><a xml:id="c"/><a xml:id="c"/></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'duplicate text-typed xml:id',
    rng: ID_SCHEMA,
    xml: '<doc><t xml:id="c"/><t xml:id="c"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'ID-typed then text-typed xml:id',
    rng: ID_SCHEMA,
    xml: '<doc><a xml:id="c"/><t xml:id="c"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'text-typed then ID-typed xml:id',
    rng: ID_SCHEMA,
    xml: '<doc><t xml:id="c"/><a xml:id="c"/></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'typed id, then a LATER xml:id',
    rng: ID_SCHEMA,
    xml: '<doc><i id="c"/><t xml:id="c"/></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'typed id "c" and " c" (stripped)',
    rng: ID_SCHEMA,
    xml: '<doc><i id="c"/><i id=" c"/></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'IDREF "c" → xml:id "c " (raw)',
    rng: ID_SCHEMA,
    xml: '<doc><a xml:id="c "/><ref to="c"/></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'IDREF "c" → text xml:id "c"',
    rng: ID_SCHEMA,
    xml: '<doc><t xml:id="c"/><ref to="c"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'IDREF " c " → typed id " c"',
    rng: ID_SCHEMA,
    xml: '<doc><i id=" c"/><ref to=" c "/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'IDREFS forward',
    rng: ID_SCHEMA,
    xml: '<doc><refs to=" c  d "/><i id="c"/><i id="d"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'xml:id with a char-ref tab',
    rng: ID_SCHEMA,
    xml: '<doc><a xml:id="c&#9;"/><a xml:id="c"/></doc>',
    xmllint: 'valid',
  },

  // ─── 7. Unicode categories as libxml2 has them ───
  {
    name: '[^\\p{C}\\p{Z}]+ with unassigned U+0378',
    rng: attrSchema('<data type="token"><param name="pattern">[^\\p{C}\\p{Z}]+</param></data>'),
    xml: '<r v="a&#x378;"/>',
    xmllint: 'valid',
  },
  {
    name: '[^\\p{C}\\p{Z}]+ with noncharacter U+FDD0',
    rng: attrSchema('<data type="token"><param name="pattern">[^\\p{C}\\p{Z}]+</param></data>'),
    xml: '<r v="&#xFDD0;"/>',
    xmllint: 'valid',
  },
  {
    name: '[^\\p{C}\\p{Z}]+ with U+061C (Cf since Unicode 6.3)',
    rng: attrSchema('<data type="token"><param name="pattern">[^\\p{C}\\p{Z}]+</param></data>'),
    xml: '<r v="a&#x61C;b"/>',
    xmllint: 'valid',
  },
  {
    name: '[^\\p{C}\\p{Z}]+ with soft hyphen (Cf)',
    rng: attrSchema('<data type="token"><param name="pattern">[^\\p{C}\\p{Z}]+</param></data>'),
    xml: '<r v="a&#xAD;b"/>',
    xmllint: 'invalid',
  },
  {
    name: '[^\\p{C}\\p{Z}]+ with a private-use character',
    rng: attrSchema('<data type="token"><param name="pattern">[^\\p{C}\\p{Z}]+</param></data>'),
    xml: '<r v="&#xE000;"/>',
    xmllint: 'invalid',
  },
  {
    name: '\\w+ with U+2E5D (punctuation since Unicode 14)',
    rng: attrSchema('<data type="token"><param name="pattern">\\w+</param></data>'),
    xml: '<r v="&#x2E5D;"/>',
    xmllint: 'valid',
  },
  {
    name: '\\w+ with "!"',
    rng: attrSchema('<data type="token"><param name="pattern">\\w+</param></data>'),
    xml: '<r v="a!"/>',
    xmllint: 'invalid',
  },
  {
    name: '\\p{Lu}+',
    rng: attrSchema('<data type="token"><param name="pattern">\\p{Lu}+</param></data>'),
    xml: '<r v="ABC"/>',
    xmllint: 'valid',
  },
  {
    name: '\\p{Lu}+ lowercase',
    rng: attrSchema('<data type="token"><param name="pattern">\\p{Lu}+</param></data>'),
    xml: '<r v="aBC"/>',
    xmllint: 'invalid',
  },
  // Supplementary planes (code points above U+FFFF).
  {
    name: '\\p{Co} with U+F0000 (first of plane 15)',
    rng: attrSchema('<data type="string"><param name="pattern">\\p{Co}</param></data>'),
    xml: '<r v="&#xF0000;"/>',
    xmllint: 'valid',
  },
  {
    name: '\\p{Co} with U+F0001 (inside a range libxml2 knows only by its ends)',
    rng: attrSchema('<data type="string"><param name="pattern">\\p{Co}</param></data>'),
    xml: '<r v="&#xF0001;"/>',
    xmllint: 'invalid',
  },
  {
    name: '\\d with U+1D7CE (mathematical digit)',
    rng: attrSchema('<data type="string"><param name="pattern">\\d</param></data>'),
    xml: '<r v="&#x1D7CE;"/>',
    xmllint: 'valid',
  },
  {
    name: '\\w with U+1D17B (combining mark)',
    rng: attrSchema('<data type="string"><param name="pattern">\\w</param></data>'),
    xml: '<r v="&#x1D17B;"/>',
    xmllint: 'valid',
  },
  {
    name: '[^\\p{L}]+ with U+20001 (inside a CJK range)',
    rng: attrSchema('<data type="string"><param name="pattern">[^\\p{L}]+</param></data>'),
    xml: '<r v="&#x20001;"/>',
    xmllint: 'valid',
  },
  {
    name: '\\p{L} with U+20000 (first of the CJK range)',
    rng: attrSchema('<data type="string"><param name="pattern">\\p{L}</param></data>'),
    xml: '<r v="&#x20000;"/>',
    xmllint: 'valid',
  },

  // ─── 9. typed <value> in value space ───
  {
    name: 'hexBinary value, other case',
    rng: attrSchema('<value type="hexBinary">AB</value>'),
    xml: '<r v="ab"/>',
    xmllint: 'valid',
  },
  {
    name: 'dateTime value, other time zone',
    rng: attrSchema('<value type="dateTime">2000-01-01T00:00:00Z</value>'),
    xml: '<r v="2000-01-01T01:00:00+01:00"/>',
    xmllint: 'valid',
  },
  {
    name: 'dateTime value, fractional zeros',
    rng: attrSchema('<value type="dateTime">2000-01-01T00:00:00</value>'),
    xml: '<r v="2000-01-01T00:00:00.000"/>',
    xmllint: 'valid',
  },
  {
    name: 'dateTime value, other second',
    rng: attrSchema('<value type="dateTime">2000-01-01T00:00:00</value>'),
    xml: '<r v="2000-01-01T00:00:01"/>',
    xmllint: 'invalid',
  },
  {
    name: 'duration value P1D = PT24H',
    rng: attrSchema('<value type="duration">P1D</value>'),
    xml: '<r v="PT24H"/>',
    xmllint: 'valid',
  },
  {
    name: 'decimal value 1.0 = 01.00',
    rng: attrSchema('<value type="decimal">1.0</value>'),
    xml: '<r v="01.00"/>',
    xmllint: 'valid',
  },
  {
    name: 'integer value beyond 2^53 (equal)',
    rng: attrSchema('<value type="integer">9007199254740993</value>'),
    xml: '<r v="+09007199254740993"/>',
    xmllint: 'valid',
  },
  {
    name: 'integer value beyond 2^53 (different)',
    rng: attrSchema('<value type="integer">9007199254740993</value>'),
    xml: '<r v="9007199254740992"/>',
    xmllint: 'invalid',
  },
  {
    name: 'integer maxInclusive beyond 2^53',
    rng: attrSchema(
      '<data type="integer"><param name="maxInclusive">9007199254740992</param></data>',
    ),
    xml: '<r v="9007199254740993"/>',
    xmllint: 'invalid',
  },
  {
    name: 'decimal maxExclusive, long fraction',
    rng: attrSchema(
      '<data type="decimal"><param name="maxExclusive">0.10000000000000000001</param></data>',
    ),
    xml: '<r v="0.1"/>',
    xmllint: 'valid',
  },

  // ─── 8. internal-subset entities ───
  {
    name: 'entity: space in empty element',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY sp " ">]><doc><e>&sp;</e></doc>',
    xmllint: 'valid',
  },
  {
    name: 'entity: digits in integer content',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "12">]><doc><n>&f;</n></doc>',
    xmllint: 'valid',
  },
  {
    name: 'entity: attribute value',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "x">]><doc><a v="&f;"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'entity: space inside an attribute value',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY sp " ">]><doc><a v="y&sp;z"/></doc>',
    xmllint: 'valid',
  },
  {
    name: 'entity: char ref in the entity value',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "&#x20;">]><doc><e>&f;</e></doc>',
    xmllint: 'valid',
  },
  {
    name: 'entity: text where none is allowed',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "foo">]><doc><e>&f;</e></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'entity: bad integer',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "1x">]><doc><n>&f;</n></doc>',
    xmllint: 'invalid',
  },
  {
    name: 'entity: bad attribute value',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "q">]><doc><a v="&f;"/></doc>',
    xmllint: 'invalid',
  },
  // markup / nested references / external DTD: not expanded → limited notice only
  {
    name: 'entity with markup (not expanded)',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "<e/>">]><doc>&f;</doc>',
    xmllint: 'valid',
  },
  {
    name: 'entity with markup, invalid (not expanded)',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "<n>x</n>">]><doc>&f;</doc>',
    xmllint: 'invalid',
    accepted: true,
  },
  {
    name: 'nested entity reference (not expanded)',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc [<!ENTITY f "x"><!ENTITY g "&f;y">]><doc><e>&g;</e></doc>',
    xmllint: 'invalid',
    accepted: true,
  },
  {
    name: 'entity from an external DTD (not expanded)',
    rng: ENTITY_SCHEMA,
    xml: '<!DOCTYPE doc SYSTEM "absent.dtd"><doc><e>&f;</e></doc>',
    xmllint: 'valid',
  },
];
