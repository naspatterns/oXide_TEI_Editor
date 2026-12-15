/**
 * Datatypes for the RELAX NG validator: the built-in library (string, token)
 * and the commonly used part of W3C XML Schema Datatypes.
 *
 * SOUNDNESS: anything this module does not fully understand (an unknown
 * library or type, a facet it cannot evaluate, a regular expression it
 * cannot translate) is ACCEPTED. A missed error is tolerable; a false error
 * on a valid document is not.
 */

import type { DataParam } from './pattern';
import { XSD_CATEGORY_RANGES, XSD_DIGIT_RANGES, XSD_NOT_WORD_RANGES } from './xsdCategories';

export const XSD_LIBRARY = 'http://www.w3.org/2001/XMLSchema-datatypes';

const collapse = (s: string): string => s.replace(/[ \t\n\r]+/g, ' ').replace(/^ | $/g, '');

// XML 1.0 (5th edition) name characters, as code-point ranges.
const NAME_START_RANGES = [
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
  [0xc0, 0xd6],
  [0xd8, 0xf6],
  [0xf8, 0x2ff],
  [0x370, 0x37d],
  [0x37f, 0x1fff],
  [0x200c, 0x200d],
  [0x2070, 0x218f],
  [0x2c00, 0x2fef],
  [0x3001, 0xd7ff],
  [0xf900, 0xfdcf],
  [0xfdf0, 0xfffd],
  [0x10000, 0xeffff],
];
const NAME_EXTRA_RANGES = [
  [0x2d, 0x2e],
  [0x30, 0x39],
  [0xb7, 0xb7],
  [0x300, 0x36f],
  [0x203f, 0x2040],
];
const COLON = 0x3a;

const inRanges = (ranges: number[][], cp: number): boolean =>
  ranges.some(([lo, hi]) => cp >= lo && cp <= hi);

/** XML Name / NCName / Nmtoken test. */
function isXmlName(v: string, allowColon: boolean, nmtoken = false): boolean {
  if (v === '') return false;
  let first = !nmtoken;
  for (const ch of v) {
    const cp = ch.codePointAt(0) as number;
    const start = inRanges(NAME_START_RANGES, cp) || (allowColon && cp === COLON);
    if (!start && (first || !inRanges(NAME_EXTRA_RANGES, cp))) return false;
    first = false;
  }
  return true;
}

const NCNAME = { test: (v: string) => isXmlName(v, false) };
const NAME = { test: (v: string) => isXmlName(v, true) };
const NMTOKEN = { test: (v: string) => isXmlName(v, true, true) };

const TZ = '(?:Z|[+-](?:(?:0\\d|1[0-3]):[0-5]\\d|14:00))?';
const YEAR = '-?(?:[1-9]\\d{4,}|\\d{4})';
const MONTH = '(?:0[1-9]|1[0-2])';
const DAY = '(?:0[1-9]|[12]\\d|3[01])';
const TIME = '(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?|24:00:00(?:\\.0+)?)';

const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
// libxml2 DEVIATION (accepted): it takes an exponent without digits ("1e",
// "1e+"), which XSD does not allow. Accepting keeps "xmllint accepts ⇒ no
// diagnostic" true.
const FLOATING = /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d*)?|-?INF|NaN)$/;

/**
 * XSD 1.0 date constraints the lexical patterns cannot express (v0.6.0):
 * year 0000 does not exist, and the day must exist in its month (29 February
 * only in leap years). Negative years are not checked for leap days (XSD 1.0
 * leaves BCE leap years unclear) — accepted.
 */
function validDate(year: string | null, month: string, day: string): boolean {
  if (year !== null && /^-?0+$/.test(year)) return false;
  const m = Number(month);
  const d = Number(day);
  if (m === 2) {
    if (d > 29) return false;
    if (d === 29 && year !== null && !year.startsWith('-')) {
      const y = BigInt(year);
      const leap = y % 4n === 0n && (y % 100n !== 0n || y % 400n === 0n);
      if (!leap) return false;
    }
    return true;
  }
  return d <= ([4, 6, 9, 11].includes(m) ? 30 : 31);
}
const DATE_PARTS = /^(-?\d+)-(\d\d)-(\d\d)/;
const notYearZero = (v: string) => !/^-?0+(?:$|[-+Z])/.test(v);

/** Lexical checks, applied to the whitespace-collapsed value. */
const LEXICAL: Record<string, (v: string) => boolean> = {
  boolean: (v) => /^(?:true|false|1|0)$/.test(v),
  decimal: (v) => DECIMAL.test(v),
  integer: (v) => INTEGER.test(v),
  long: (v) => INTEGER.test(v),
  int: (v) => INTEGER.test(v) && inRange(v, -2147483648, 2147483647),
  short: (v) => INTEGER.test(v) && inRange(v, -32768, 32767),
  byte: (v) => INTEGER.test(v) && inRange(v, -128, 127),
  nonNegativeInteger: (v) => /^(?:\+?\d+|-0+)$/.test(v),
  positiveInteger: (v) => /^\+?\d*[1-9]\d*$/.test(v),
  nonPositiveInteger: (v) => /^(?:-\d+|\+?0+)$/.test(v),
  negativeInteger: (v) => /^-\d*[1-9]\d*$/.test(v),
  unsignedLong: (v) => /^\+?\d+$/.test(v),
  unsignedInt: (v) => /^\+?\d+$/.test(v) && inRange(v, 0, 4294967295),
  unsignedShort: (v) => /^\+?\d+$/.test(v) && inRange(v, 0, 65535),
  unsignedByte: (v) => /^\+?\d+$/.test(v) && inRange(v, 0, 255),
  double: (v) => FLOATING.test(v),
  float: (v) => FLOATING.test(v),
  date: (v) => {
    if (!re(`${YEAR}-${MONTH}-${DAY}${TZ}`)(v)) return false;
    const [, y, m, d] = DATE_PARTS.exec(v) as RegExpExecArray;
    return validDate(y, m, d);
  },
  time: re(`${TIME}${TZ}`),
  dateTime: (v) => {
    if (!re(`${YEAR}-${MONTH}-${DAY}T${TIME}${TZ}`)(v)) return false;
    const [, y, m, d] = DATE_PARTS.exec(v) as RegExpExecArray;
    return validDate(y, m, d);
  },
  gYear: (v) => re(`${YEAR}${TZ}`)(v) && notYearZero(v),
  gYearMonth: (v) => re(`${YEAR}-${MONTH}${TZ}`)(v) && notYearZero(v),
  gMonth: re(`--${MONTH}${TZ}`),
  gMonthDay: (v) =>
    re(`--${MONTH}-${DAY}${TZ}`)(v) && validDate(null, v.slice(2, 4), v.slice(5, 7)),
  gDay: re(`---${DAY}${TZ}`),
  // Seconds: "1.", ".5" are allowed (XSD's decimal lexical form; xmllint
  // agrees — v0.6.1, "PT.5S" used to be rejected).
  duration: (v) =>
    /^-?P(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:(?:\d+(?:\.\d*)?|\.\d+)S)?)?$/.test(
      v,
    ) &&
    /\d/.test(v) &&
    !v.endsWith('T'),
  language: (v) => /^[a-zA-Z]{1,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(v),
  NCName: (v) => NCNAME.test(v),
  ID: (v) => NCNAME.test(v),
  IDREF: (v) => NCNAME.test(v),
  ENTITY: (v) => NCNAME.test(v),
  Name: (v) => NAME.test(v),
  QName: (v) => {
    const parts = v.split(':');
    return parts.length <= 2 && parts.every((p) => NCNAME.test(p));
  },
  NMTOKEN: (v) => NMTOKEN.test(v),
  NMTOKENS: (v) => v !== '' && v.split(' ').every((t) => NMTOKEN.test(t)),
  // libxml2 DEVIATION (accepted): an empty IDREFS passes xmllint.
  IDREFS: (v) => v === '' || v.split(' ').every((t) => NCNAME.test(t)),
  ENTITIES: (v) => v !== '' && v.split(' ').every((t) => NCNAME.test(t)),
  hexBinary: (v) => /^(?:[0-9a-fA-F]{2})*$/.test(v),
  // base64Binary: NOT checked — libxml2 accepts strings XSD rejects (and vice
  // versa); no certain answer. anyURI, token, normalizedString, string: any.
};

const NUMERIC = new Set([
  'decimal',
  'integer',
  'long',
  'int',
  'short',
  'byte',
  'nonNegativeInteger',
  'positiveInteger',
  'nonPositiveInteger',
  'negativeInteger',
  'unsignedLong',
  'unsignedInt',
  'unsignedShort',
  'unsignedByte',
  'double',
  'float',
]);
const LIST_TYPES = new Set(['NMTOKENS', 'IDREFS', 'ENTITIES']);
/** Types whose value keeps its whitespace. */
const PRESERVING = new Set(['string']);

function re(source: string): (v: string) => boolean {
  const r = new RegExp(`^${source}$`);
  return (v) => r.test(v);
}

/** Numeric value of a lexical form (INF/-INF for double/float); NaN if unknown. */
function toNumber(type: string, v: string): number {
  if (type === 'double' || type === 'float') {
    if (v === 'INF') return Infinity;
    if (v === '-INF') return -Infinity;
    if (v === 'NaN') return NaN;
  }
  if (!DECIMAL.test(v) && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?\d+$/.test(v)) return NaN;
  return Number(v);
}

function inRange(v: string, min: number, max: number): boolean {
  const n = Number(v);
  return n >= min && n <= max;
}

/**
 * Exact comparison of two decimal lexical forms (v0.6.1: `Number()` lost
 * precision past 2^53, so 9007199254740993 equalled 9007199254740992).
 * null when either is not a plain decimal.
 */
export function compareDecimal(a: string, b: string): number | null {
  const parse = (v: string) => {
    const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(v);
    if (!m || (m[2] === '' && (m[3] ?? '') === '')) return null;
    const int = m[2].replace(/^0+/, '');
    const frac = (m[3] ?? '').replace(/0+$/, '');
    const zero = int === '' && frac === '';
    return { neg: m[1] === '-' && !zero, int, frac };
  };
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return null;
  if (x.neg !== y.neg) return x.neg ? -1 : 1;
  const sign = x.neg ? -1 : 1;
  if (x.int.length !== y.int.length) return sign * (x.int.length < y.int.length ? -1 : 1);
  if (x.int !== y.int) return sign * (x.int < y.int ? -1 : 1);
  const n = Math.max(x.frac.length, y.frac.length);
  const fx = x.frac.padEnd(n, '0');
  const fy = y.frac.padEnd(n, '0');
  return fx === fy ? 0 : sign * (fx < fy ? -1 : 1);
}

// ─── XSD regular expressions ────────────────────────────────────────────────

const regexCache = new Map<string, RegExp | null>();

/** JS class body (no brackets) for base-36 ranges "a-f,1z", cached. */
const classBodies = new Map<string, string>();
function classBody(ranges: string): string {
  let body = classBodies.get(ranges);
  if (body === undefined) {
    const hex = (n: number) => `\\u{${n.toString(16)}}`;
    body = ranges
      .split(',')
      .filter((r) => r !== '')
      .map((r) => {
        const [lo, hi] = r.split('-').map((x) => parseInt(x, 36));
        return hi === undefined ? hex(lo) : `${hex(lo)}-${hex(hi)}`;
      })
      .join('');
    classBodies.set(ranges, body);
  }
  return body;
}

/**
 * Translate an XSD regular expression to a JS RegExp, or null when it uses a
 * construct we cannot express faithfully (the caller then accepts the value).
 *
 * XSD escapes do NOT mean what they mean in JavaScript (v0.6.0 fix — these
 * used to give false errors, e.g. a no-break space in a `\S+` value):
 *   \s = [ \t\n\r] only      \S = everything else (incl. U+00A0, U+2028)
 *   \d = any Unicode digit   \w = anything but punctuation/separators/other
 *   .  = anything but \n \r (incl. U+2028/U+2029)
 * Unicode categories (\p{L}, \P{C}, and \d \w \W built on them) use
 * libxml2's OWN tables (v0.6.1, xsdCategories.ts): JavaScript's `\p{C}`
 * contains every unassigned code point and follows the browser's Unicode
 * version, so `[^\p{C}\p{Z}]+` rejected values xmllint accepts.
 * \i \I \c \C (XML name characters), \p{Is…} Unicode blocks, categories
 * libxml2 has no table for (Cn, Cs), a negated category inside a class and
 * character class subtraction are not translated → null.
 */
export function compileXsdRegex(source: string): RegExp | null {
  const cached = regexCache.get(source);
  if (cached !== undefined) return cached;

  const digit = classBody(XSD_DIGIT_RANGES);
  const notWord = classBody(XSD_NOT_WORD_RANGES);
  const OUTSIDE: Record<string, string> = {
    d: `[${digit}]`,
    D: `[^${digit}]`,
    s: '[ \\t\\n\\r]',
    S: '[^ \\t\\n\\r]',
    w: `[^${notWord}]`,
    W: `[${notWord}]`,
  };
  const INSIDE: Record<string, string> = {
    d: digit,
    s: ' \\t\\n\\r',
    W: notWord,
  };

  let out = '';
  let inClass = false;
  let ok = true;
  for (let i = 0; i < source.length && ok; i++) {
    const c = source[i];
    if (c === '\\') {
      const next = source[i + 1] ?? '';
      i++;
      if ('iIcC'.includes(next) && next !== '') {
        ok = false; // XML name-character classes: not translated
      } else if (next === 'p' || next === 'P') {
        const m = /^\{([A-Za-z]+)\}/.exec(source.slice(i + 1));
        const ranges = m ? XSD_CATEGORY_RANGES[m[1]] : undefined;
        if (!m || ranges === undefined || (inClass && next === 'P')) {
          ok = false; // block escape, unknown category, or not expressible
        } else {
          const body = classBody(ranges);
          out += inClass ? body : next === 'p' ? `[${body}]` : `[^${body}]`;
          i += m[0].length;
        }
      } else if (inClass && next in INSIDE) {
        out += INSIDE[next];
      } else if (inClass && 'DSw'.includes(next) && next !== '') {
        ok = false; // a negated set inside a class: not expressible
      } else if (!inClass && next in OUTSIDE) {
        out += OUTSIDE[next];
      } else if (!inClass && next === '-') {
        out += '-'; // '\-' outside a class is a syntax error with the u flag
      } else {
        out += '\\' + next;
      }
    } else if (inClass) {
      if (c === ']') inClass = false;
      else if (c === '[') ok = false; // class subtraction: [a-z-[aeiou]]
      out += c;
    } else if (c === '[') {
      inClass = true;
      out += c;
    } else if (c === '.') {
      out += '[^\\n\\r]';
    } else if (c === '^' || c === '$') {
      out += '\\' + c; // literals in XSD (matching is implicitly anchored)
    } else {
      out += c;
    }
  }

  let compiled: RegExp | null = null;
  if (ok && !inClass) {
    try {
      compiled = new RegExp(`^(?:${out})$`, 'u');
    } catch {
      compiled = null; // not valid as translated: accept rather than guess
    }
  }
  regexCache.set(source, compiled);
  return compiled;
}

// ─── Public API ─────────────────────────────────────────────────────────────

function normalize(lib: string, type: string, value: string): string {
  if (lib === XSD_LIBRARY) {
    if (PRESERVING.has(type)) return value;
    if (type === 'normalizedString') return value.replace(/[\t\n\r]/g, ' ');
    return collapse(value);
  }
  return type === 'string' ? value : collapse(value);
}

/** Does `value` belong to the datatype (with the given facets)? */
export function datatypeAllows(
  lib: string,
  type: string,
  params: DataParam[],
  value: string,
): boolean {
  if (lib !== XSD_LIBRARY) return true; // built-in string/token accept everything; unknown libraries too
  const v = normalize(lib, type, value);

  const lexical = LEXICAL[type];
  if (lexical && !lexical(v)) return false;

  for (const param of params) {
    switch (param.name) {
      case 'pattern': {
        const r = compileXsdRegex(param.value);
        if (r && !r.test(v)) return false;
        break;
      }
      case 'length':
      case 'minLength':
      case 'maxLength': {
        const limit = Number(param.value);
        if (!Number.isFinite(limit) || type === 'hexBinary' || type === 'base64Binary') break;
        const length = LIST_TYPES.has(type)
          ? v === ''
            ? 0
            : v.split(' ').length
          : Array.from(v).length;
        if (param.name === 'length' && length !== limit) return false;
        if (param.name === 'minLength' && length < limit) return false;
        if (param.name === 'maxLength' && length > limit) return false;
        break;
      }
      case 'minInclusive':
      case 'maxInclusive':
      case 'minExclusive':
      case 'maxExclusive': {
        if (!NUMERIC.has(type)) break; // date/time comparison: not evaluated
        if (type !== 'double' && type !== 'float') {
          // Exact for decimal and the integer types (no float rounding).
          const c = compareDecimal(v, collapse(param.value));
          if (c === null) break;
          if (param.name === 'minInclusive' && c < 0) return false;
          if (param.name === 'maxInclusive' && c > 0) return false;
          if (param.name === 'minExclusive' && c <= 0) return false;
          if (param.name === 'maxExclusive' && c >= 0) return false;
          break;
        }
        const n = toNumber(type, v);
        const limit = toNumber(type, collapse(param.value));
        // double/float: NaN is incomparable, so it fails every bound (XSD;
        // xmllint agrees); INF/-INF compare as infinities.
        if (Number.isNaN(limit)) break;
        if ((type === 'double' || type === 'float') && v === 'NaN') return false;
        if (Number.isNaN(n)) break;
        if (param.name === 'minInclusive' && n < limit) return false;
        if (param.name === 'maxInclusive' && n > limit) return false;
        if (param.name === 'minExclusive' && n <= limit) return false;
        if (param.name === 'maxExclusive' && n >= limit) return false;
        break;
      }
      default:
        break; // totalDigits, fractionDigits, whiteSpace, …: not evaluated
    }
  }
  return true;
}

const DATE_TIME_TYPES = new Set([
  'dateTime',
  'date',
  'time',
  'gYear',
  'gYearMonth',
  'gMonth',
  'gMonthDay',
  'gDay',
]);
const HAS_TZ = /(?:Z|[+-]\d\d:\d\d)$/;

/**
 * Are the two lexical values equal under the datatype (<value>)?
 *
 * XSD values are compared in VALUE space (v0.6.1; was lexical for most
 * types): 01.0 = 1, AB = ab (hexBinary), 00:00:00.0Z = 01:00:00+01:00, …
 * Where value-space equality is not implemented (time-zoned date/times,
 * durations, QNames — which need the namespace context) two lexically valid
 * values are ACCEPTED as equal: never a false error.
 */
export function datatypeEqual(
  lib: string,
  type: string,
  schemaValue: string,
  value: string,
): boolean {
  const a = normalize(lib, type, schemaValue);
  const b = normalize(lib, type, value);
  if (a === b) return true;
  if (lib !== XSD_LIBRARY) return false;
  const lexical = LEXICAL[type];
  const valid = (v: string) => (lexical ? lexical(v) : true);
  if (type === 'double' || type === 'float') {
    if (!valid(a) || !valid(b)) return false;
    if (a === 'NaN' || b === 'NaN') return a === b;
    return toNumber(type, a) === toNumber(type, b);
  }
  if (NUMERIC.has(type)) return valid(a) && valid(b) && compareDecimal(a, b) === 0;
  if (type === 'boolean') {
    const truthy = (s: string) => s === 'true' || s === '1';
    return valid(a) && valid(b) && truthy(a) === truthy(b);
  }
  if (type === 'hexBinary') return valid(a) && valid(b) && a.toUpperCase() === b.toUpperCase();
  if (type === 'base64Binary') return a.replace(/[ \t\n\r]/g, '') === b.replace(/[ \t\n\r]/g, '');
  if (DATE_TIME_TYPES.has(type)) {
    if (!valid(a) || !valid(b)) return false;
    if (HAS_TZ.test(a) || HAS_TZ.test(b) || /(?:^|T)24:/.test(a) || /(?:^|T)24:/.test(b))
      return true; // not evaluated
    // No time zone on either side: equal when equal after dropping trailing
    // zeros of the fractional seconds.
    const canon = (v: string) => v.replace(/\.(\d*?)0*$/, (_, f: string) => (f ? `.${f}` : ''));
    return canon(a) === canon(b);
  }
  if (type === 'duration' || type === 'QName' || type === 'NOTATION') {
    return valid(a) && valid(b); // not evaluated
  }
  return false;
}
