/**
 * Grammar-based RELAX NG validation of a (well-formed) XML document.
 *
 * Walks the document once, feeding start tags, attributes, text and end
 * tags to the derivative engine. Unlike the heuristic validator this checks
 * the real content model: order, repetition, required content, stray text,
 * attribute values and datatypes.
 *
 * IDs (v0.6.0, RELAX NG DTD compatibility as libxml2 applies it): values of
 * attributes typed xsd:ID (and xml:id) must be unique; IDREF/IDREFS attribute
 * values must name one of them. An attribute counts as ID-typed only when
 * every declaration that can match it says so — otherwise it is not checked.
 * ID-typed ELEMENT content is not checked (libxml2 does not either).
 *
 * After each reported error the validator RECOVERS and carries on, so one
 * mistake does not hide the rest of the document:
 * - element not allowed here → try skipping required content of the parent;
 *   failing that, validate the element against its own declaration(s) and
 *   leave the parent where it was;
 * - bad attribute → ignored; missing attribute → treated as present;
 * - stray text → ignored; incomplete element → treated as complete.
 */

import type { ValidationError } from '../../types/schema';
import type { Grammar } from './compile';
import { Derivatives } from './derivative';
import type { Pattern } from './pattern';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const MAX_ERRORS = 1000;

interface Frame {
  name: string;
  /** Offset of the element name in the start tag. */
  nameOffset: number;
  /** Pattern to return to when this element ends; undefined = normal flow. */
  restore?: Pattern | null;
  hadChild: boolean;
  text: string;
  /** Offset of the first non-whitespace character of the pending text. */
  textOffset: number;
  /** Prefix → namespace bindings declared on this element. */
  ns: Map<string, string> | null;
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[\w.-]+);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    return ENTITIES[body] ?? whole; // unknown (DTD-declared) entity: keep, counts as text
  });
}

const isWhitespace = (s: string): boolean => /^[ \t\n\r]*$/.test(s);

function list(names: string[], limit = 8): string {
  const shown = names.slice(0, limit).map((n) => (n === '*' ? 'any element' : `<${n}>`));
  return shown.join(', ') + (names.length > limit ? `, … (${names.length - limit} more)` : '');
}

export function validateWithGrammar(xml: string, grammar: Grammar): ValidationError[] {
  const errors: ValidationError[] = [];
  const b = grammar.builder;
  const d = new Derivatives(b);

  // ─── positions ───
  const lineStarts: number[] = [0];
  for (let i = 0; i < xml.length; i++) if (xml.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const report = (offset: number, length: number, message: string) => {
    if (errors.length >= MAX_ERRORS) return;
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    const column = offset - lineStarts[lo] + 1;
    errors.push({
      message,
      line: lo + 1,
      column,
      endColumn: column + Math.max(1, length),
      severity: 'error',
    });
  };

  // ─── state ───
  /** Current pattern; null = inside an element the schema does not know. */
  let cur: Pattern | null = grammar.start;
  const frames: Frame[] = [];
  // ─── ID / IDREF (RELAX NG DTD compatibility, as libxml2 checks it) ───
  /** IDs so far: xml:id values and values of attributes certainly typed ID. */
  const ids = new Set<string>();
  /**
   * Values that MAY be IDs for another validator (attributes of unknown
   * elements, attributes typed ID in only some declarations): never reported
   * as duplicates, but an IDREF to one of them is not reported either.
   */
  const maybeIds = new Set<string>();
  /** IDREF(S) values, checked against the IDs once the document is read. */
  const idrefs: { token: string; qname: string; offset: number; element: string }[] = [];
  const tokens = (v: string) => v.split(/[ \t\n\r]+/).filter((t) => t !== '');
  /** Text before the root / between documents is never validated. */
  const top = (): Frame | undefined => frames[frames.length - 1];

  const lookupNs = (prefix: string): string => {
    if (prefix === 'xml') return XML_NS;
    for (let i = frames.length - 1; i >= 0; i--) {
      const ns = frames[i].ns?.get(prefix);
      if (ns !== undefined) return ns;
    }
    return '';
  };

  const flushText = (frame: Frame, atEnd: boolean) => {
    const s = frame.text;
    frame.text = '';
    if (cur === null) return;

    if (s === '') {
      // <a></a>: an element with no children at all matches data as "".
      if (atEnd && !frame.hadChild && d.dataPossible(cur)) cur = b.choice(cur, d.text(cur, ''));
      return;
    }
    const blank = isWhitespace(s);
    if (d.dataPossible(cur)) {
      const next = d.text(cur, s);
      if (blank) {
        cur = b.choice(cur, next);
      } else if (next.t === 'notAllowed') {
        const mixed = d.mixedText(cur);
        if (mixed.t !== 'notAllowed') {
          cur = mixed;
        } else {
          const shown = s.trim().replace(/\s+/g, ' ');
          report(
            frame.textOffset,
            Math.min(shown.length, 40),
            `"${shown.length > 40 ? shown.slice(0, 40) + '…' : shown}" is not a valid value for <${frame.name}>`,
          );
        }
      } else {
        cur = next;
      }
      return;
    }
    if (blank) return;
    const next = d.mixedText(cur);
    if (next.t === 'notAllowed') {
      report(
        frame.textOffset,
        Math.min(s.trim().length, 40),
        `Text is not allowed in <${frame.name}>`,
      );
    } else {
      cur = next;
    }
  };

  const endElement = () => {
    const frame = frames.pop() as Frame;
    flushText(frame, true);
    let after: Pattern | null = null;
    if (cur !== null) {
      after = d.endTag(cur);
      if (after.t === 'notAllowed') {
        const missing = d.requiredElements(cur);
        report(
          frame.nameOffset,
          frame.name.length,
          missing.length > 0
            ? `<${frame.name}> is incomplete: missing ${list(missing)}`
            : `<${frame.name}> is incomplete: required content is missing`,
        );
        after = d.endTag(cur, true);
      }
    }
    cur = frame.restore !== undefined ? frame.restore : after;
  };

  // ─── scan ───
  const n = xml.length;
  let i = 0;
  while (i < n) {
    const lt = xml.indexOf('<', i);
    const textEnd = lt === -1 ? n : lt;
    if (textEnd > i) {
      const frame = top();
      if (frame) {
        const raw = xml.slice(i, textEnd);
        if (frame.text === '' || isWhitespace(frame.text)) {
          const lead = raw.search(/[^ \t\n\r]/);
          frame.textOffset = i + (lead === -1 ? 0 : lead);
        }
        frame.text += decodeEntities(raw);
      }
    }
    if (lt === -1) break;
    i = lt;

    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', i)) {
      const end = xml.indexOf(']]>', i + 9);
      const frame = top();
      if (frame) {
        const raw = xml.slice(i + 9, end === -1 ? n : end);
        if (frame.text === '' || isWhitespace(frame.text)) frame.textOffset = i + 9;
        frame.text += raw;
      }
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (xml.startsWith('<?', i)) {
      const end = xml.indexOf('?>', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (xml.startsWith('<!', i)) {
      // DOCTYPE, possibly with an internal subset.
      let depth = 0;
      let j = i + 2;
      for (; j < n; j++) {
        const c = xml[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      i = j + 1;
      continue;
    }
    if (xml[i + 1] === '/') {
      const end = xml.indexOf('>', i);
      if (frames.length > 0) endElement();
      i = end === -1 ? n : end + 1;
      continue;
    }

    // ─── start tag ───
    let j = i + 1;
    while (j < n && !/[\s/>]/.test(xml[j])) j++;
    const qname = xml.slice(i + 1, j);
    const nameOffset = i + 1;

    const attrs: { qname: string; value: string; offset: number }[] = [];
    let bindings: Map<string, string> | null = null;
    let selfClosing = false;
    for (;;) {
      while (j < n && /\s/.test(xml[j])) j++;
      if (j >= n) break;
      if (xml[j] === '>') {
        j++;
        break;
      }
      if (xml[j] === '/') {
        selfClosing = true;
        j = xml.indexOf('>', j);
        j = j === -1 ? n : j + 1;
        break;
      }
      const attrStart = j;
      while (j < n && !/[\s=/>]/.test(xml[j])) j++;
      const attrName = xml.slice(attrStart, j);
      while (j < n && /\s/.test(xml[j])) j++;
      if (xml[j] !== '=') continue; // not well-formed; the caller filters those out
      j++;
      while (j < n && /\s/.test(xml[j])) j++;
      const quote = xml[j];
      const valueEnd = xml.indexOf(quote, j + 1);
      if ((quote !== '"' && quote !== "'") || valueEnd === -1) {
        j = n;
        break;
      }
      // Attribute-value normalization: literal white space becomes a space.
      const value = decodeEntities(xml.slice(j + 1, valueEnd).replace(/[\t\n\r]/g, ' '));
      j = valueEnd + 1;
      if (attrName === 'xmlns') (bindings ??= new Map()).set('', value);
      else if (attrName.startsWith('xmlns:'))
        (bindings ??= new Map()).set(attrName.slice(6), value);
      else attrs.push({ qname: attrName, value, offset: attrStart });
    }
    i = j;

    const parent = top();
    if (parent) {
      flushText(parent, false);
      parent.hadChild = true;
    }

    const frame: Frame = {
      name: qname,
      nameOffset,
      hadChild: false,
      text: '',
      textOffset: 0,
      ns: bindings,
    };
    frames.push(frame);

    const colon = qname.indexOf(':');
    const local = colon === -1 ? qname : qname.slice(colon + 1);
    const ns = lookupNs(colon === -1 ? '' : qname.slice(0, colon));

    // Fall back to the element's own declaration(s), leaving the parent as is.
    const enterByDeclaration = (resume: Pattern | null): boolean => {
      const candidates = grammar.elementsNamed(local);
      frame.restore = resume;
      if (candidates.length === 0) {
        cur = null;
        return false;
      }
      const opened = d.startTagOpen(b.choiceOf(candidates), ns, local);
      cur = opened.t === 'notAllowed' ? null : opened;
      return cur !== null;
    };

    if (cur === null) {
      // Below an unknown element: children are checked on their own terms.
      if (!enterByDeclaration(null) && grammar.elementsNamed(local).length === 0) {
        report(nameOffset, qname.length, `Unknown element <${qname}>`);
      }
    } else {
      const here: Pattern = cur;
      let opened = d.startTagOpen(here, ns, local);
      if (opened.t === 'notAllowed') {
        const expected = d.expectedElements(here);
        const hint = expected.length > 0 ? `; expected ${list(expected)}` : '';
        opened = d.startTagOpen(here, ns, local, true);
        if (opened.t !== 'notAllowed') {
          report(nameOffset, qname.length, `<${qname}> is not allowed here yet${hint}`);
          cur = opened;
        } else if (enterByDeclaration(here)) {
          const where = parent ? ` in <${parent.name}>` : ' as the document element';
          report(nameOffset, qname.length, `<${qname}> is not allowed here${where}${hint}`);
        } else if (grammar.elementsNamed(local).length > 0) {
          report(nameOffset, qname.length, `<${qname}> is in the wrong namespace for this schema`);
        } else {
          report(nameOffset, qname.length, `Unknown element <${qname}>`);
        }
      } else {
        cur = opened;
      }
    }

    // ID-types are read from the pattern BEFORE the attributes are consumed.
    const idKinds = attrs.map((attr) => {
      if (attr.qname === 'xml:id') return 'ID'; // an ID whatever the schema says (xml:id spec)
      if (cur === null) return 'maybeID'; // unknown element: cannot tell
      const c = attr.qname.indexOf(':');
      return d.attributeIdKind(
        cur,
        c === -1 ? '' : lookupNs(attr.qname.slice(0, c)),
        c === -1 ? attr.qname : attr.qname.slice(c + 1),
      );
    });
    attrs.forEach((attr, k) => {
      const kind = idKinds[k];
      if (kind === 'ID') {
        const id = tokens(attr.value).join(' ');
        if (ids.has(id))
          report(
            attr.offset,
            attr.qname.length,
            `Duplicate ${attr.qname === 'xml:id' ? 'xml:id' : 'ID'} "${id}" — an ID must be unique in the document`,
          );
        else ids.add(id);
      } else if (kind === 'maybeID') {
        maybeIds.add(tokens(attr.value).join(' '));
      } else if (kind === 'IDREF' || kind === 'IDREFS') {
        for (const token of tokens(attr.value))
          idrefs.push({ token, qname: attr.qname, offset: attr.offset, element: qname });
      }
    });

    if (cur !== null) {
      for (const attr of attrs) {
        const c = attr.qname.indexOf(':');
        const attrLocal = c === -1 ? attr.qname : attr.qname.slice(c + 1);
        const attrNs = c === -1 ? '' : lookupNs(attr.qname.slice(0, c));
        const here: Pattern = cur;
        const next = d.attribute(here, attrNs, attrLocal, attr.value);
        if (next.t !== 'notAllowed') {
          cur = next;
        } else if (d.attribute(here, attrNs, attrLocal, null).t === 'notAllowed') {
          report(
            attr.offset,
            attr.qname.length,
            `Attribute "${attr.qname}" is not allowed on <${qname}>`,
          );
        } else {
          const values = d.attributeValues(here, attrNs, attrLocal);
          const hint =
            values.length > 0
              ? ` Allowed: ${values.slice(0, 12).join(', ')}${values.length > 12 ? ', …' : ''}`
              : '';
          report(
            attr.offset,
            attr.qname.length,
            `Invalid value "${attr.value}" for attribute "${attr.qname}" on <${qname}>.${hint}`,
          );
        }
      }

      const here: Pattern = cur;
      let closed = d.startTagClose(here);
      if (closed.t === 'notAllowed') {
        const missing = d.requiredAttributes(here);
        report(
          nameOffset,
          qname.length,
          `<${qname}> is missing required attribute${missing.length === 1 ? '' : 's'}: ${missing.join(', ') || '?'}`,
        );
        closed = d.startTagClose(here, true);
      }
      cur = closed.t === 'notAllowed' ? null : closed;
    }

    if (selfClosing) endElement();
  }

  // IDREFs may point forward, so they are resolved at the end; their errors
  // are then put back into document order.
  const before = errors.length;
  for (const ref of idrefs) {
    if (ids.has(ref.token) || maybeIds.has(ref.token)) continue;
    report(
      ref.offset,
      ref.qname.length,
      `"${ref.token}" in attribute "${ref.qname}" on <${ref.element}> does not refer to any ID in the document`,
    );
  }
  if (errors.length > before) errors.sort((a, b) => a.line - b.line || a.column - b.column);

  return errors;
}
