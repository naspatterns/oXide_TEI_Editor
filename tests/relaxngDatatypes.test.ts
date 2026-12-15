/**
 * XSD datatypes and facets (v0.6.0). Every verdict here was checked with
 * `xmllint --relaxng` (libxml2 2.9.13) on a one-attribute schema
 * `<attribute name="v"><data type="T">params</data></attribute>`.
 * "accepted" marks values we deliberately do not reject (see comments).
 */
import { describe, expect, it } from 'vitest';
import { compileXsdRegex, datatypeAllows, XSD_LIBRARY } from '../src/schema/relaxng/datatypes';
import type { DataParam } from '../src/schema/relaxng/pattern';

const ok = (type: string, value: string, params: DataParam[] = []) =>
  datatypeAllows(XSD_LIBRARY, type, params, value);
const pattern = (p: string): DataParam[] => [{ name: 'pattern', value: p }];

describe('XSD regex escapes mean what XSD says (were JS semantics → false errors)', () => {
  it('\\S matches a no-break space and U+2028; \\s is only space, tab, CR, LF', () => {
    expect(ok('token', 'a b', pattern('\\S+'))).toBe(true); // xmllint: validates
    expect(ok('string', 'a b', pattern('\\S+'))).toBe(true); // xmllint: validates
    expect(ok('string', 'a b', pattern('\\S+'))).toBe(false); // xmllint: fails
    expect(ok('string', ' ', pattern('\\s'))).toBe(false); // xmllint: fails
    expect(ok('string', '\t', pattern('\\s'))).toBe(true);
  });

  it('\\d is any Unicode decimal digit', () => {
    expect(ok('token', '١٢٣', pattern('[\\d]+(\\.[\\d]+){0,2}'))).toBe(true); // xmllint: validates
    expect(ok('string', '٣', pattern('\\d+'))).toBe(true);
    expect(ok('string', 'x', pattern('\\d+'))).toBe(false);
  });

  it('\\w is everything except punctuation, separators and "other"', () => {
    expect(ok('string', 'é', pattern('\\w+'))).toBe(true); // xmllint: validates
    expect(ok('string', '+1', pattern('\\w+'))).toBe(true); // '+' is a symbol: xmllint validates
    expect(ok('string', 'a-b', pattern('\\w+'))).toBe(false); // xmllint: fails
  });

  it('. matches U+2028 (only \\n and \\r are excluded)', () => {
    expect(ok('string', 'a b', pattern('.+'))).toBe(true); // xmllint: validates
  });

  it('\\- outside a class is a literal hyphen (TEI data.ratio-like pattern)', () => {
    const ratio = pattern('(\\-?[\\d]+/\\-?[\\d]+)');
    expect(ok('token', '-1/2', ratio)).toBe(true); // xmllint: validates
    expect(ok('token', '1/x', ratio)).toBe(false); // xmllint: fails
  });

  it('untranslatable constructs are accepted, never guessed', () => {
    for (const p of ['\\i\\c*', '\\p{IsBasicLatin}+', '[a-z-[aeiou]]+', '[\\w]+', '[\\S]+']) {
      expect(compileXsdRegex(p), p).toBeNull();
    }
  });
});

describe('dates: the day must exist, year 0000 does not', () => {
  it.each([
    ['date', '2020-02-29', true],
    ['date', '2000-02-29', true],
    ['date', '1600-02-29', true],
    ['date', '2019-02-29', false],
    ['date', '1900-02-29', false],
    ['date', '2100-02-29', false],
    ['date', '2020-04-31', false],
    ['date', '2020-02-30', false],
    ['date', '2020-02-29Z', true],
    ['date', '0000-01-01', false],
    ['dateTime', '2020-02-30T10:00:00', false],
    ['dateTime', '0000-01-01T00:00:00', false],
    ['dateTime', '2020-02-29T10:00:00', true],
    ['gMonthDay', '--02-29', true],
    ['gMonthDay', '--02-30', false],
    ['gMonthDay', '--04-31', false],
    ['gYear', '0000', false],
    ['gYear', '-0000', false],
    ['gYear', '-0001', true],
    ['gYearMonth', '0000-01', false],
  ])('%s %s → %s (= xmllint)', (type, value, expected) => {
    expect(ok(type, value)).toBe(expected);
  });

  it('negative years are not checked for leap days (accepted)', () => {
    // xmllint rejects -0001-02-29 (proleptic leap rule); XSD 1.0 is unclear
    // about BCE leap years, so we accept rather than guess.
    expect(ok('date', '-0001-02-29')).toBe(true);
    expect(ok('date', '-0004-02-29')).toBe(true);
  });
});

describe('double/float bounds (TEI: probability 0..1)', () => {
  const unit: DataParam[] = [
    { name: 'minInclusive', value: '0' },
    { name: 'maxInclusive', value: '1' },
  ];
  it.each([
    ['0.5', true],
    ['1E0', true],
    ['-0', true],
    ['INF', false],
    ['-INF', false],
    ['NaN', false],
    ['1.5', false],
  ])('double %s in [0, 1] → %s (= xmllint)', (value, expected) => {
    expect(ok('double', value, unit)).toBe(expected);
    expect(ok('float', value, unit)).toBe(expected);
  });
});

describe('libxml2 deviations we accept (xmllint validates; XSD would not)', () => {
  it('an exponent without digits ("1e", "1e+")', () => {
    expect(ok('double', '1e')).toBe(true);
    expect(ok('float', '1e+')).toBe(true);
    expect(ok('double', 'e1')).toBe(false); // xmllint: fails
  });

  it('an empty IDREFS', () => {
    expect(ok('IDREFS', '')).toBe(true);
  });

  it('base64Binary is not checked (libxml2 is lax in ways we cannot reproduce)', () => {
    expect(ok('base64Binary', '2020-02-29')).toBe(true);
  });
});
