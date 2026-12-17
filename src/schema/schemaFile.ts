/**
 * Schema FILE triage (v0.3.2).
 *
 * Answers "what did the user just hand us?" before anything is parsed, so
 * that every way a schema load can fail ends in a message that names the
 * cause and the remedy. Before this module a wrong or unsupported file was
 * registered as an EMPTY schema with no warning, and every element of the
 * document then showed up as "Unknown element".
 *
 * Pure (no DOM): the root element is sniffed with a small scanner so it also
 * works on large documents when deciding whether an opened file is a schema.
 */

import { t } from '../i18n/translate';

export const RNG_NS = 'http://relaxng.org/ns/structure/1.0';
const RNG_OLD_NS = 'http://relaxng.org/ns/structure/0.9';
const XSD_NS = 'http://www.w3.org/2001/XMLSchema';
const SCH_NAMESPACES = [
  'http://purl.oclc.org/dsdl/schematron',
  'http://www.ascc.net/xml/schematron',
];
const TEI_NS = 'http://www.tei-c.org/ns/1.0';

export type SchemaFileKind =
  | 'rng'
  | 'rng-old'
  | 'schematron'
  | 'rnc'
  | 'dtd'
  | 'xsd'
  | 'odd'
  | 'tei-document'
  | 'other-xml'
  | 'not-xml';

export type SchemaLoadErrorCode =
  | SchemaFileKind
  | 'not-well-formed'
  | 'no-elements'
  | 'needs-includes'
  | 'include-error'
  | 'ambiguous-set';

/** A schema load failure whose `message` is ready to show to the user. */
export class SchemaLoadError extends Error {
  readonly code: SchemaLoadErrorCode;

  constructor(code: SchemaLoadErrorCode, message: string) {
    super(message);
    this.name = 'SchemaLoadError';
    this.code = code;
  }
}

export interface RootElementInfo {
  /** Local name of the document element. */
  local: string;
  /** Namespace URI bound to the document element ('' when none). */
  ns: string;
}

/**
 * Find the document element without building a DOM: skips the BOM, the XML
 * declaration, processing instructions, comments and a DOCTYPE (with internal
 * subset). Returns null when the text does not start like an XML document.
 */
export function sniffRootElement(text: string): RootElementInfo | null {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;

  for (;;) {
    while (i < n && /\s/.test(text[i])) i++;
    if (i >= n || text[i] !== '<') return null;

    if (text.startsWith('<?', i)) {
      const end = text.indexOf('?>', i + 2);
      if (end === -1) return null;
      i = end + 2;
    } else if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      if (end === -1) return null;
      i = end + 3;
    } else if (text.startsWith('<!', i)) {
      // DOCTYPE, possibly with an [internal subset] holding '>' characters.
      let depth = 0;
      let j = i + 2;
      for (; j < n; j++) {
        const c = text[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      if (j >= n) return null;
      i = j + 1;
    } else {
      break;
    }
  }

  // Start tag: read up to the first '>' outside a quoted attribute value.
  let j = i + 1;
  let quote = '';
  const limit = Math.min(n, i + 100_000);
  for (; j < limit; j++) {
    const c = text[j];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '>') {
      break;
    }
  }
  const tag = text.slice(i + 1, j);
  const nameMatch = /^([^\s/>]+)/.exec(tag);
  if (!nameMatch) return null;

  const qname = nameMatch[1];
  const colon = qname.indexOf(':');
  const prefix = colon === -1 ? '' : qname.slice(0, colon);
  const local = colon === -1 ? qname : qname.slice(colon + 1);
  if (!/^[A-Za-z_][\w.-]*$/.test(local)) return null;

  const nsAttr = prefix ? `xmlns:${prefix}` : 'xmlns';
  const nsMatch = new RegExp(`(?:^|\\s)${nsAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return { local, ns: nsMatch ? (nsMatch[1] ?? nsMatch[2] ?? '') : '' };
}

/** Classify a file the user offered as a schema (or opened as a document). */
export function classifySchemaFile(text: string, fileName = ''): SchemaFileKind {
  const lower = fileName.toLowerCase();
  const head = (
    text.charCodeAt(0) === 0xfeff ? text.slice(1, 4001) : text.slice(0, 4000)
  ).trimStart();

  if (lower.endsWith('.dtd') || /^<!(ELEMENT|ATTLIST|ENTITY)\b/.test(head)) return 'dtd';

  if (!head.startsWith('<')) {
    if (
      lower.endsWith('.rnc') ||
      /^\s*(default\s+namespace|namespace|datatypes)\s+[\w.-]*\s*=|^\s*start\s*=|^\s*element\s+[\w:.-]+\s*\{/m.test(
        head,
      )
    ) {
      return 'rnc';
    }
    return 'not-xml';
  }

  const root = sniffRootElement(text);
  if (!root) return lower.endsWith('.rnc') ? 'rnc' : 'not-xml';

  if (root.ns === RNG_NS) return 'rng';
  if (root.ns === RNG_OLD_NS) return 'rng-old';
  if (root.ns === XSD_NS && root.local === 'schema') return 'xsd';
  if (SCH_NAMESPACES.includes(root.ns) && root.local === 'schema') return 'schematron';
  if (root.local === 'TEI' || root.local === 'teiCorpus' || root.ns === TEI_NS) {
    return /<(?:[\w.-]+:)?schemaSpec\b/.test(text) ? 'odd' : 'tei-document';
  }
  return 'other-xml';
}

/** True when the text is a RELAX NG schema in XML syntax (any version). */
export function isRelaxNgSchema(text: string, fileName = ''): boolean {
  const kind = classifySchemaFile(text, fileName);
  return kind === 'rng' || kind === 'rng-old';
}

/**
 * Explain why a file of the given kind cannot be used as a schema.
 * Returns null for kinds that are loadable ('rng') or handled elsewhere
 * ('schematron'). Messages come from the message table in the current UI
 * language (v0.8.0).
 */
export function explainUnusableSchemaFile(
  kind: SchemaFileKind,
  fileName: string,
): SchemaLoadError | null {
  const file = fileName || t('schema.selectedFile');
  switch (kind) {
    case 'rng':
    case 'schematron':
      return null;
    case 'rng-old':
      return new SchemaLoadError(kind, t('schema.rngOld', file));
    case 'rnc':
      return new SchemaLoadError(kind, t('schema.rnc', file));
    case 'dtd':
      return new SchemaLoadError(kind, t('schema.dtd', file));
    case 'xsd':
      return new SchemaLoadError(kind, t('schema.xsd', file));
    case 'odd':
      return new SchemaLoadError(kind, t('schema.odd', file));
    case 'tei-document':
      return new SchemaLoadError(kind, t('schema.teiDocument', file));
    case 'other-xml':
      return new SchemaLoadError(kind, t('schema.otherXml', file));
    case 'not-xml':
      return new SchemaLoadError(kind, t('schema.notXml', file));
  }
}

/** Error for a well-formed RNG grammar from which no element could be read. */
export function explainEmptyRng(fileName: string): SchemaLoadError {
  return new SchemaLoadError(
    'no-elements',
    t('schema.noElements', fileName || t('schema.selectedFile')),
  );
}

/** Display form of a referenced path: the name, plus the path when it differs. */
function describeReferencedFile(path: string): string {
  const name =
    path
      .split(/[?#]/)[0]
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() || path;
  return name === path ? name : `${name}  (${path})`;
}

/**
 * Multi-file schema (v0.6.0) whose referenced files were not supplied: names
 * EVERY missing file and says how to supply them.
 */
export function explainMissingIncludes(fileName: string, missing: string[]): SchemaLoadError {
  const file = fileName || t('schema.selectedFile');
  const shown = missing
    .slice(0, 12)
    .map((p) => `• ${describeReferencedFile(p)}`)
    .join('\n');
  const more = missing.length > 12 ? `\n• ${t('schema.moreFiles', missing.length - 12)}` : '';
  return new SchemaLoadError(
    'needs-includes',
    t('schema.needsIncludes', file, missing.length, `${shown}${more}`),
  );
}

/** Multi-file schema that is broken in itself (cycle, bad override, …). */
export function explainIncludeProblem(fileName: string, detail: string): SchemaLoadError {
  return new SchemaLoadError(
    'include-error',
    t('schema.includeError', fileName || t('schema.selectedFile'), detail),
  );
}

/** Several schema files picked at once without one clear main schema. */
export function explainAmbiguousSchemaSet(candidates: string[]): SchemaLoadError {
  return new SchemaLoadError(
    'ambiguous-set',
    t('schema.ambiguousSet', candidates.map((c) => `• ${c}`).join('\n')),
  );
}

/** Error for a file that is not well-formed XML. */
export function explainNotWellFormed(fileName: string, detail: string): SchemaLoadError {
  const short = detail.replace(/\s+/g, ' ').trim().slice(0, 240);
  return new SchemaLoadError(
    'not-well-formed',
    t('schema.notWellFormed', fileName || t('schema.selectedFile'), short),
  );
}
