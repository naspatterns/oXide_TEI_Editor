/**
 * Grammar-based RELAX NG validation of a (well-formed) XML document.
 *
 * Walks the document once, feeding start tags, attributes, text and end
 * tags to the derivative engine. Unlike the heuristic validator this checks
 * the real content model: order, repetition, required content, stray text,
 * attribute values and datatypes.
 *
 * IDs (v0.6.0, RELAX NG DTD compatibility as libxml2 applies it; refined in
 * v0.6.1 by experiment against xmllint):
 * - every xml:id value is an ID, registered AS WRITTEN (after attribute-value
 *   normalization) and in document order before validation starts — the
 *   XML parser does that; a repeated xml:id is not registered again, and is
 *   not by itself a validity error;
 * - an attribute certainly typed xsd:ID registers its value with leading /
 *   trailing white space stripped; if that value is already registered it is
 *   a duplicate. An xml:id the parser registered is not registered twice;
 * - IDREF/IDREFS values (stripped) must name a registered ID or a value that
 *   may be an ID (attributes typed ID in some declarations only, or with a
 *   facet, in a choice, …).
 * An attribute counts as ID-typed only when every declaration that can match
 * it says so — otherwise its uniqueness is not checked. ID-typed ELEMENT
 * content is not checked (libxml2 does not either).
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
import type { DiagnosticData } from '../../types/diagnostic';
import type { Grammar } from './compile';
import { Derivatives } from './derivative';
import type { ExpectationReader } from './expectations';
import type { Pattern } from './pattern';
import { documentEntities, unresolvedEntitiesMessage } from '../xmlEntities';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';
/** Problems listed at most; past it a final 'truncated' notice says so. */
export const MAX_ERRORS = 1000;

/** Reads the complete "expected" lists; installed by those who hand them out. */
let newExpectationReader: (() => ExpectationReader) | null = null;

/**
 * v0.12.0: with a reader (`createExpectationReader`, expectations.ts) the
 * errors carry the complete lists of expected names and values; without one
 * (the editor, which shows none of them) only the code and the names involved.
 */
export function setExpectationReader(create: (() => ExpectationReader) | null): void {
  newExpectationReader = create;
}

interface Frame {
  name: string;
  /** Name of the parent element; undefined for the document element. */
  parent: string | undefined;
  /** Offset of the element name in the start tag. */
  nameOffset: number;
  /** Pattern to return to when this element ends; undefined = normal flow. */
  restore?: Pattern | null;
  hadChild: boolean;
  text: string;
  /**
   * Has the pending text any non-whitespace character yet? Kept as a flag so
   * appending a chunk never rescans what came before (v0.6.1: a scan per
   * chunk was quadratic — 200k comments in one element took 1.5 s).
   */
  textSolid: boolean;
  /** Offset of the first non-whitespace character of the pending text. */
  textOffset: number;
  /** Prefix → namespace bindings declared on this element. */
  ns: Map<string, string> | null;
  /** Namespace of the element itself. */
  elementNs: string;
  /**
   * A child was rejected or the text was invalid here (v0.6.1): the
   * "incomplete" report at the end tag is then usually the same mistake
   * seen again, and is only made when more is missing than that mistake
   * explains.
   */
  contentError: boolean;
  /**
   * This element or an ancestor has xml:base (v0.8.0): "#frag" then
   * resolves against that base, possibly another document — not checked.
   */
  based: boolean;
}

/** Options of a validation run (v0.8.0). */
export interface GrammarValidateOptions {
  /**
   * Reference checks — never part of validity, never in the xmllint gate:
   * - a same-document pointer ("#frag") in an attribute the grammar types
   *   xsd:anyURI (or a list of them) whose fragment names no ID → warning;
   * - a "%" not followed by two hex digits, or a second "#", in such a
   *   value → warning.
   * Results carry `advisory: 'reference'`. Default off.
   */
  references?: boolean;
}

const isWhitespace = (s: string): boolean => /^[ \t\n\r]*$/.test(s);

function list(names: string[], limit = 8): string {
  const shown = names.slice(0, limit).map((n) => (n === '*' ? 'any element' : `<${n}>`));
  return shown.join(', ') + (names.length > limit ? `, … (${names.length - limit} more)` : '');
}

export function validateWithGrammar(
  xml: string,
  grammar: Grammar,
  options: GrammarValidateOptions = {},
): ValidationError[] {
  const checkReferences = options.references === true;
  const errors: ValidationError[] = [];
  /** Offset of each entry of `errors` (same index). */
  const errorOffsets: number[] = [];
  const b = grammar.builder;
  const d = new Derivatives(b);
  const lists = newExpectationReader?.();
  // Entities declared in the DOCTYPE are expanded when that is certain (v0.6.1).
  const entities = documentEntities(xml);

  // ─── positions ───
  const lineStarts: number[] = [0];
  for (let i = 0; i < xml.length; i++) if (xml.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const position = (offset: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - lineStarts[lo] + 1 };
  };
  /**
   * Where the scan stopped listing problems (the cap was reached), or -1.
   * Problems found later (IDs, resolved at the end) are only listed when
   * they come BEFORE this point, so the list stays "the first N problems".
   */
  let cutoff = -1;
  type Data = () => DiagnosticData;
  const add = (offset: number, length: number, message: string, data: Data) => {
    const { line, column } = position(offset);
    errors.push({
      message,
      line,
      column,
      endColumn: column + Math.max(1, length),
      severity: 'error',
      ...data(),
    });
    errorOffsets.push(offset);
  };
  const report = (offset: number, length: number, message: string, data: Data) => {
    if (cutoff !== -1) return;
    if (errors.length >= MAX_ERRORS) {
      cutoff = offset;
      return;
    }
    add(offset, length, message, data);
  };
  /** Report from the end-of-document phase (see `cutoff`). */
  const reportLate = (offset: number, length: number, message: string, data: Data) => {
    if (cutoff === -1 || offset < cutoff) add(offset, length, message, data);
  };

  // ─── state ───
  /** Current pattern; null = inside an element the schema does not know. */
  let cur: Pattern | null = grammar.start;
  const frames: Frame[] = [];
  // ─── ID / IDREF (RELAX NG DTD compatibility, as libxml2 checks it) ───
  // Resolved once the document is read (the parser registers every xml:id
  // before validation, and IDREFs may point forward).
  /** xml:id values in document order, as written. */
  const xmlIds: {
    value: string;
    offset: number;
    qname: string;
    certain: boolean;
    frame: Frame;
  }[] = [];
  /** Values of other attributes certainly typed ID, in document order. */
  const typedIds: {
    value: string;
    offset: number;
    qname: string;
    xmlIdIndex: number;
    frame: Frame;
  }[] = [];
  /**
   * Values that MAY be IDs for another validator (attributes of unknown
   * elements, attributes typed ID in only some declarations): never reported
   * as duplicates, but an IDREF to one of them is not reported either.
   */
  const maybeIds = new Set<string>();
  /** IDREF(S) values, checked against the IDs once the document is read. */
  const idrefs: { token: string; qname: string; offset: number; frame: Frame }[] = [];
  /** anyURI attribute values, for the opt-in reference checks (v0.8.0). */
  const uriRefs: {
    value: string;
    list: boolean;
    qname: string;
    offset: number;
    frame: Frame;
  }[] = [];
  /**
   * Values of every attribute named "id" (any namespace, any element) —
   * possible pointer targets in vocabularies the grammar does not type
   * (SVG, MathML, …). Only used by the reference checks.
   */
  const looseIds = new Set<string>();
  const tokens = (v: string) => v.split(/[ \t\n\r]+/).filter((t) => t !== '');
  const strip = (v: string) => v.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '');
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

  const placeOf = (frame: Frame): DiagnosticData => ({
    element: frame.name,
    ...(frame.parent === undefined ? {} : { parent: frame.parent }),
  });
  /** The open elements down to `frame`, also when it was just closed. */
  const scopeOf = (frame: Frame) => (top() === frame ? frames : [...frames, frame]);

  const flushText = (frame: Frame, atEnd: boolean) => {
    const s = frame.text;
    frame.text = '';
    frame.textSolid = false;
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
          frame.contentError = true;
          const shown = s.trim().replace(/\s+/g, ' ');
          const here = cur;
          report(
            frame.textOffset,
            Math.min(shown.length, 40),
            `"${shown.length > 40 ? shown.slice(0, 40) + '…' : shown}" is not a valid value for <${frame.name}>`,
            () => ({
              code: 'invalid-text',
              ...placeOf(frame),
              value: shown,
              ...lists?.textValues(here),
            }),
          );
        }
      } else {
        cur = next;
      }
      return;
    }
    if (blank) return;
    const here = cur;
    const next = d.mixedText(here);
    if (next.t === 'notAllowed') {
      frame.contentError = true;
      report(
        frame.textOffset,
        Math.min(s.trim().length, 40),
        `Text is not allowed in <${frame.name}>`,
        () => ({
          code: 'text-not-allowed',
          ...placeOf(frame),
          value: s.trim().replace(/\s+/g, ' '),
          ...lists?.expectedElements(here, scopeOf(frame)),
        }),
      );
    } else {
      cur = next;
    }
  };

  /**
   * After a rejected child / invalid text in an element, is its being
   * incomplete just that mistake again? Yes when nothing but data/text is
   * missing (the invalid text was it), or when ONE more element — the one
   * the mistake stood in for — would complete it. A second missing element
   * is still reported.
   */
  const explainedByEarlierError = (p: Pattern, missing: string[], ns: string): boolean => {
    if (missing.length === 0) return true;
    for (const name of missing) {
      if (name === '*') continue;
      const opened = d.startTagOpen(p, ns, name);
      if (opened.t === 'notAllowed') continue;
      const closed = d.endTag(d.startTagClose(opened, true), true);
      if (closed.t !== 'notAllowed' && d.endTag(closed).t !== 'notAllowed') return true;
    }
    return false;
  };

  const endElement = () => {
    const frame = frames.pop() as Frame;
    flushText(frame, true);
    let after: Pattern | null = null;
    if (cur !== null) {
      const here = cur;
      after = d.endTag(cur);
      if (after.t === 'notAllowed') {
        const missing = d.requiredElements(cur);
        if (!(frame.contentError && explainedByEarlierError(cur, missing, frame.elementNs))) {
          report(
            frame.nameOffset,
            frame.name.length,
            missing.length > 0
              ? `<${frame.name}> is incomplete: missing ${list(missing)}`
              : `<${frame.name}> is incomplete: required content is missing`,
            () => ({
              code: 'incomplete-content',
              ...placeOf(frame),
              ...lists?.missingElements(here, scopeOf(frame)),
              ...lists?.expectedElements(here, scopeOf(frame)),
            }),
          );
        }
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
        if (!frame.textSolid) {
          const lead = raw.search(/[^ \t\n\r]/);
          if (lead !== -1) frame.textSolid = true;
          if (lead !== -1 || frame.text === '') frame.textOffset = i + (lead === -1 ? 0 : lead);
        }
        frame.text += entities.decode(raw);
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
        if (!frame.textSolid) {
          frame.textOffset = i + 9;
          if (!isWhitespace(raw)) frame.textSolid = true;
        }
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
      const value = entities.decode(xml.slice(j + 1, valueEnd).replace(/[\t\n\r]/g, ' '), true);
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
      parent: parent?.name,
      nameOffset,
      hadChild: false,
      text: '',
      textSolid: false,
      textOffset: 0,
      ns: bindings,
      elementNs: '',
      contentError: false,
      based: (parent?.based ?? false) || attrs.some((a) => a.qname === 'xml:base'),
    };
    frames.push(frame);

    const colon = qname.indexOf(':');
    const local = colon === -1 ? qname : qname.slice(colon + 1);
    const ns = lookupNs(colon === -1 ? '' : qname.slice(0, colon));
    frame.elementNs = ns;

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
        report(nameOffset, qname.length, `Unknown element <${qname}>`, () => ({
          code: 'unknown-element',
          ...placeOf(frame),
        }));
      }
    } else {
      const here: Pattern = cur;
      let opened = d.startTagOpen(here, ns, local);
      if (opened.t === 'notAllowed') {
        if (parent) parent.contentError = true;
        const expected = d.expectedElements(here);
        const hint = expected.length > 0 ? `; expected ${list(expected)}` : '';
        const about = (code: DiagnosticData['code']) => () => ({
          code,
          ...placeOf(frame),
          ...lists?.expectedElements(here, frames),
        });
        opened = d.startTagOpen(here, ns, local, true);
        if (opened.t !== 'notAllowed') {
          report(
            nameOffset,
            qname.length,
            `<${qname}> is not allowed here yet${hint}`,
            about('element-not-allowed-yet'),
          );
          cur = opened;
        } else if (enterByDeclaration(here)) {
          const where = parent ? ` in <${parent.name}>` : ' as the document element';
          report(
            nameOffset,
            qname.length,
            `<${qname}> is not allowed here${where}${hint}`,
            about(parent ? 'element-not-allowed' : 'root-not-allowed'),
          );
        } else if (grammar.elementsNamed(local).length > 0) {
          report(
            nameOffset,
            qname.length,
            `<${qname}> is in the wrong namespace for this schema`,
            about('wrong-namespace'),
          );
        } else {
          report(nameOffset, qname.length, `Unknown element <${qname}>`, about('unknown-element'));
        }
      } else {
        cur = opened;
      }
    }

    // ID-types are read from the pattern BEFORE the attributes are consumed.
    const idKinds = attrs.map((attr) => {
      if (cur === null) return 'maybeID'; // unknown element: cannot tell
      const c = attr.qname.indexOf(':');
      return d.attributeIdKind(
        cur,
        c === -1 ? '' : lookupNs(attr.qname.slice(0, c)),
        c === -1 ? attr.qname : attr.qname.slice(c + 1),
      );
    });
    if (checkReferences) {
      attrs.forEach((attr) => {
        const c = attr.qname.indexOf(':');
        const attrLocal = c === -1 ? attr.qname : attr.qname.slice(c + 1);
        if (attrLocal === 'id') looseIds.add(strip(attr.value));
        if (cur === null) return; // unknown element: its attributes are not typed
        const kind = d.attributeUriKind(
          cur,
          c === -1 ? '' : lookupNs(attr.qname.slice(0, c)),
          attrLocal,
        );
        if (kind === 'none') return;
        uriRefs.push({
          value: attr.value,
          list: kind === 'uris',
          qname: attr.qname,
          offset: attr.offset,
          frame,
        });
      });
    }
    attrs.forEach((attr, k) => {
      const kind = idKinds[k];
      if (attr.qname === 'xml:id') {
        // An ID whatever the schema says (the parser registers it).
        xmlIds.push({
          value: attr.value,
          offset: attr.offset,
          qname: attr.qname,
          certain: kind === 'ID',
          frame,
        });
        if (kind === 'maybeID') maybeIds.add(strip(attr.value));
      } else if (kind === 'ID') {
        typedIds.push({
          value: strip(attr.value),
          offset: attr.offset,
          qname: attr.qname,
          xmlIdIndex: xmlIds.length,
          frame,
        });
      } else if (kind === 'maybeID') {
        maybeIds.add(strip(attr.value));
        maybeIds.add(attr.value);
      } else if (kind === 'IDREF' || kind === 'IDREFS') {
        for (const token of tokens(attr.value))
          idrefs.push({ token, qname: attr.qname, offset: attr.offset, frame });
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
            () => ({
              code: 'attribute-not-allowed',
              ...placeOf(frame),
              attribute: attr.qname,
              value: attr.value,
              ...lists?.expectedAttributes(
                here,
                frames,
                attrs.map((a) => a.qname),
              ),
            }),
          );
        } else {
          const values = d
            .attributeValues(here, attrNs, attrLocal)
            .map((v) => (v === '' ? '(empty)' : v));
          const hint =
            values.length > 0
              ? ` Allowed: ${values.slice(0, 12).join(', ')}${values.length > 12 ? ', …' : ''}`
              : '';
          report(
            attr.offset,
            attr.qname.length,
            `Invalid value "${attr.value}" for attribute "${attr.qname}" on <${qname}>.${hint}`,
            () => ({
              code: 'invalid-attribute-value',
              ...placeOf(frame),
              attribute: attr.qname,
              value: attr.value,
              ...lists?.attributeValues(here, attrNs, attrLocal),
            }),
          );
          // The attribute IS there (with a wrong value): carry on as if its
          // value were right, so it is not also reported as missing (v0.6.1).
          cur = d.attribute(here, attrNs, attrLocal, null);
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
          () => ({
            code: 'missing-attribute',
            ...placeOf(frame),
            ...lists?.missingAttributes(here, frames),
          }),
        );
        closed = d.startTagClose(here, true);
      }
      cur = closed.t === 'notAllowed' ? null : closed;
    }

    if (selfClosing) endElement();
  }

  // An entity that cannot be expanded with certainty: the content checked
  // above is not the document xmllint would check — report nothing but that.
  if (entities.unresolved) {
    return [
      {
        message: unresolvedEntitiesMessage(entities.unresolvedNames),
        line: 1,
        column: 1,
        severity: 'warning',
        notice: 'limited',
        code: 'entities-not-expanded',
      },
    ];
  }

  // IDs and IDREFs are resolved at the end; their errors are then put back
  // into document order.
  const before = errors.length;
  const ids = new Set<string>();
  const advisories: ValidationError[] = [];
  const advisoryOffsets: number[] = [];
  /** Did the parser register this xml:id (the first of its value)? */
  const registered = xmlIds.map((x) => {
    if (ids.has(x.value)) return false;
    ids.add(x.value);
    return true;
  });
  const duplicate = (
    { offset, qname, frame }: (typeof xmlIds)[0] | (typeof typedIds)[0],
    id: string,
  ) =>
    reportLate(
      offset,
      qname.length,
      `Duplicate ${qname === 'xml:id' ? 'xml:id' : 'ID'} "${id}" — an ID must be unique in the document`,
      () => ({ code: 'duplicate-id', ...placeOf(frame), attribute: qname, value: id }),
    );
  // Validation-time registrations, in document order: typed IDs and the
  // certainly-ID-typed xml:ids the parser did not register.
  let t = 0;
  const registerTyped = (upTo: number) => {
    for (; t < typedIds.length && typedIds[t].xmlIdIndex <= upTo; t++) {
      const x = typedIds[t];
      if (ids.has(x.value)) duplicate(x, x.value);
      else ids.add(x.value);
    }
  };
  xmlIds.forEach((x, k) => {
    registerTyped(k);
    if (!x.certain || registered[k]) return;
    const id = strip(x.value);
    if (ids.has(id)) duplicate(x, id);
    else ids.add(id);
  });
  registerTyped(Infinity);
  for (const ref of idrefs) {
    if (ids.has(ref.token) || maybeIds.has(ref.token)) continue;
    reportLate(
      ref.offset,
      ref.qname.length,
      `"${ref.token}" in attribute "${ref.qname}" on <${ref.frame.name}> does not refer to any ID in the document`,
      () => ({
        code: 'dangling-idref',
        ...placeOf(ref.frame),
        attribute: ref.qname,
        value: ref.token,
      }),
    );
  }
  // Reference warnings (v0.8.0, opt-in): after every ID is known.
  if (checkReferences) {
    // looseIds holds every attribute named "id" in any namespace, xml:id too.
    const isTarget = (id: string) => ids.has(id) || maybeIds.has(id) || looseIds.has(id);
    for (const ref of uriRefs) {
      const stripped = strip(ref.value);
      // A single anyURI with white space in it is not certainly one URI.
      if (!ref.list && /[ \t\n\r]/.test(stripped)) continue;
      for (const token of ref.list ? tokens(ref.value) : stripped === '' ? [] : [stripped]) {
        const problem = referenceProblem(token, ref.frame.based, isTarget);
        if (problem === null) continue;
        if (cutoff !== -1 && ref.offset >= cutoff) continue;
        const { line, column } = position(ref.offset);
        const where = `in attribute "${ref.qname}" on <${ref.frame.name}>`;
        advisories.push({
          message:
            problem === 'percent'
              ? `"${token}" ${where} has a "%" that is not followed by two hexadecimal digits`
              : problem === 'hash'
                ? `"${token}" ${where} has more than one "#"`
                : `"${token}" ${where} points to no xml:id in this document`,
          line,
          column,
          endColumn: column + Math.max(1, ref.qname.length),
          severity: 'warning',
          advisory: 'reference',
          code:
            problem === 'percent'
              ? 'malformed-uri-escape'
              : problem === 'hash'
                ? 'multiple-fragments'
                : 'dangling-pointer',
          ...placeOf(ref.frame),
          attribute: ref.qname,
          value: token,
        });
        advisoryOffsets.push(ref.offset);
      }
    }
  }

  let listed = errors;
  if (errors.length > before) {
    const order = errors
      .map((_, k) => k)
      .sort((x, y) => errorOffsets[x] - errorOffsets[y] || x - y);
    listed = order.map((k) => errors[k]);
  }
  if (listed.length > MAX_ERRORS) {
    // Late (ID) problems before the cutoff push the last scan problems out.
    cutoff = [...errorOffsets].sort((x, y) => x - y)[MAX_ERRORS];
    listed = listed.slice(0, MAX_ERRORS);
  }
  if (cutoff !== -1) {
    // Never a silent cap (v0.6.1): say that the list stops here.
    const { line, column } = position(cutoff);
    listed.push({
      message: `Only the first ${MAX_ERRORS} problems are listed — the document has more from here on. Fix these and the rest will show.`,
      line,
      column,
      severity: 'warning',
      notice: 'truncated',
      code: 'too-many-problems',
    });
  }
  if (advisories.length === 0) return listed;
  // Reference warnings come after the validity problems and never count
  // towards the cap of those (they are capped on their own).
  const order = advisories
    .map((_, k) => k)
    .sort((x, y) => advisoryOffsets[x] - advisoryOffsets[y] || x - y);
  return listed.concat(order.slice(0, MAX_ERRORS).map((k) => advisories[k]));
}

/**
 * What is certainly wrong with one URI reference (v0.8.0), or null:
 * 'percent' — "%" not followed by two hex digits (RFC 3986 pct-encoded);
 * 'hash' — a second "#" (a fragment may not contain one);
 * 'target' — a same-document reference "#frag" whose fragment names no ID.
 * Pointer schemes ("#xpointer(…)", TEI "#range(…)"), an empty fragment,
 * anything with a path, scheme or prefix ("ed:x") and references under an
 * xml:base are left alone.
 */
export function referenceProblem(
  token: string,
  underBase: boolean,
  isTarget: (id: string) => boolean,
): 'percent' | 'hash' | 'target' | null {
  if (/%(?![0-9A-Fa-f]{2})/.test(token)) return 'percent';
  const hash = token.indexOf('#');
  if (hash !== -1 && token.indexOf('#', hash + 1) !== -1) return 'hash';
  if (hash !== 0 || underBase) return null;
  const fragment = token.slice(1);
  if (fragment === '' || fragment.includes('(')) return null;
  if (isTarget(fragment)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    return null;
  }
  return isTarget(decoded) ? null : 'target';
}
