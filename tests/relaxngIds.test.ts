/**
 * ID / IDREF / IDREFS (v0.6.0). Ground truth: xmllint --relaxng
 * tests/fixtures/rng-idref/ids.rng (libxml2 2.9.13) — each case below states
 * what xmllint reports for it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RngGrammar } from '../src/schema/relaxng';

const DIR = path.resolve(__dirname, 'fixtures/rng-idref');
const g = new RngGrammar(fs.readFileSync(path.join(DIR, 'ids.rng'), 'utf8'));
const errs = (xml: string) => g.validate(xml);
const msgs = (xml: string) => errs(xml).map((e) => e.message);

describe('ID / IDREF (verdicts = xmllint)', () => {
  it('the valid fixture validates (xmllint: validates)', () => {
    expect(msgs(fs.readFileSync(path.join(DIR, 'valid.xml'), 'utf8'))).toEqual([]);
  });

  it('duplicate value of an attribute typed ID (xmllint: "ID a redefined")', () => {
    const found = errs('<doc><person id="a">x</person>\n<person id="a">y</person></doc>');
    expect(found.map((e) => e.message)).toEqual([
      'Duplicate ID "a" — an ID must be unique in the document',
    ]);
    // anchored on the second attribute's name
    expect(found[0]).toMatchObject({ line: 2, column: 9, endColumn: 11 });
  });

  it('xml:id and an ID-typed attribute share one ID space (xmllint: redefined)', () => {
    expect(msgs('<doc xml:id="a"><person id="a">x</person></doc>')).toEqual([
      'Duplicate ID "a" — an ID must be unique in the document',
    ]);
  });

  it('duplicate xml:id is still reported', () => {
    expect(msgs('<doc xml:id="a"><place xml:id="a" key="k">x</place></doc>')).toEqual([
      'Duplicate xml:id "a" — an ID must be unique in the document',
    ]);
  });

  it('IDREF to nothing (xmllint: references an unknown ID)', () => {
    const found = errs('<doc>\n  <mention target="zz">x</mention></doc>');
    expect(found.map((e) => e.message)).toEqual([
      '"zz" in attribute "target" on <mention> does not refer to any ID in the document',
    ]);
    expect(found[0]).toMatchObject({ line: 2, column: 12 });
  });

  it('IDREFS: each token must refer to an ID (xmllint: unknown ID "zz")', () => {
    expect(msgs('<doc><person id="a">x</person><group members="a  zz"/></doc>')).toEqual([
      '"zz" in attribute "members" on <group> does not refer to any ID in the document',
    ]);
  });

  it('forward references are fine (xmllint: validates)', () => {
    expect(msgs('<doc><mention target="p">x</mention><person id="p">y</person></doc>')).toEqual([]);
  });

  it('ID values are whitespace-normalized (xmllint: validates)', () => {
    expect(msgs('<doc><person id=" p ">y</person><mention target="p">x</mention></doc>')).toEqual(
      [],
    );
  });

  it('an xml:id is a target even where the schema types it otherwise', () => {
    expect(msgs('<doc xml:id="top"><mention target="top">x</mention></doc>')).toEqual([]);
  });

  it('a non-ID attribute is no target (xmllint: unknown ID "k")', () => {
    expect(msgs('<doc><place key="k">x</place><mention target="k">y</mention></doc>')).toEqual([
      '"k" in attribute "target" on <mention> does not refer to any ID in the document',
    ]);
  });

  it('errors come out in document order', () => {
    const found = errs(
      '<doc><mention target="zz">x</mention><person id="a">x</person><person id="a">y</person></doc>',
    );
    expect(found.map((e) => e.column)).toEqual(
      [...found.map((e) => e.column)].sort((a, b) => a - b),
    );
    expect(found).toHaveLength(2);
  });
});

describe('ID / IDREF: accepted where not certain', () => {
  it('attribute ID-typed in only one branch: duplicates not reported (xmllint: validates)', () => {
    expect(msgs('<doc><either code="c1"/><either code="c1"/></doc>')).toEqual([]);
  });

  it('…but its value is a valid IDREF target (xmllint: validates)', () => {
    expect(msgs('<doc><either code="c1"/><mention target="c1">y</mention></doc>')).toEqual([]);
  });

  it('IDREF mixed with a <value>: not an ID-typed attribute, not checked', () => {
    // libxml2 DEVIATION: xmllint reports `IDREF … references an unknown ID
    // "none"` although "none" matches the <value> branch. Under RELAX NG DTD
    // compatibility the attribute is not ID-typed at all; we accept.
    expect(msgs('<doc><link to="none"/></doc>')).toEqual([]);
    expect(msgs('<doc><link to="nobody"/></doc>')).toEqual([]);
  });

  it('attributes of an unknown element may be IDs: no dangling-IDREF error for them', () => {
    const found = msgs('<doc><foo id="q"/><mention target="q">y</mention></doc>');
    expect(found).toEqual(['Unknown element <foo>']);
  });

  it('ID-typed element content is not an ID (libxml2 ignores it too)', () => {
    const elem =
      new RngGrammar(`<element name="r" xmlns="http://relaxng.org/ns/structure/1.0" datatypeLibrary="http://www.w3.org/2001/XMLSchema-datatypes">
      <zeroOrMore><element name="e"><data type="ID"/></element></zeroOrMore>
      <zeroOrMore><element name="f"><data type="IDREF"/></element></zeroOrMore></element>`);
    expect(elem.validate('<r><e>x</e><e>x</e><f>nope</f></r>')).toEqual([]);
  });

  it('the DTD-compatibility datatype library counts too', () => {
    const compat =
      new RngGrammar(`<element name="r" xmlns="http://relaxng.org/ns/structure/1.0" datatypeLibrary="http://relaxng.org/ns/compatibility/datatypes/1.0">
      <zeroOrMore><element name="e"><attribute name="id"><data type="ID"/></attribute></element></zeroOrMore>
      <zeroOrMore><element name="f"><attribute name="to"><data type="IDREF"/></attribute></element></zeroOrMore></element>`);
    expect(compat.validate('<r><e id="a"/><f to="a"/></r>')).toEqual([]);
    expect(
      compat.validate('<r><e id="a"/><e id="a"/><f to="b"/></r>').map((e) => e.message),
    ).toEqual([
      'Duplicate ID "a" — an ID must be unique in the document',
      '"b" in attribute "to" on <f> does not refer to any ID in the document',
    ]);
  });
});
