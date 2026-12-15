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
  | 'needs-includes';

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

const ROMA_HINT =
  'TEI Roma(https://roma.tei-c.org/)에서 "RELAX NG schema (XML syntax)"로 내려받은 .rng 파일을 사용하세요.';

/**
 * Explain why a file of the given kind cannot be used as a schema.
 * Returns null for kinds that are loadable ('rng') or handled elsewhere
 * ('schematron').
 */
export function explainUnusableSchemaFile(
  kind: SchemaFileKind,
  fileName: string,
): SchemaLoadError | null {
  const file = fileName || '선택한 파일';
  switch (kind) {
    case 'rng':
    case 'schematron':
      return null;
    case 'rng-old':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: 옛 RELAX NG 0.9 형식입니다.\n\n` +
          '이 편집기는 RELAX NG 1.0(xmlns="http://relaxng.org/ns/structure/1.0")만 읽습니다.\n\n' +
          '💡 해결 방법:\n' +
          '• trang으로 다시 변환: java -jar trang.jar old.rng new.rng\n' +
          `• ${ROMA_HINT}`,
      );
    case 'rnc':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: RELAX NG Compact(.rnc) 형식은 지원하지 않습니다.\n\n` +
          '💡 해결 방법:\n' +
          '• trang으로 XML 문법으로 변환: java -jar trang.jar schema.rnc schema.rng\n' +
          `• ${ROMA_HINT}`,
      );
    case 'dtd':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: DTD는 지원하지 않습니다.\n\n` +
          '💡 해결 방법:\n' +
          '• trang으로 변환: java -jar trang.jar schema.dtd schema.rng\n' +
          `• ${ROMA_HINT}`,
      );
    case 'xsd':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: W3C XML Schema(.xsd)는 지원하지 않습니다.\n\n` +
          '💡 해결 방법:\n' +
          `• ${ROMA_HINT}`,
      );
    case 'odd':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: TEI ODD(스키마 명세) 문서입니다. ODD 자체는 스키마로 쓸 수 없습니다.\n\n` +
          '💡 해결 방법:\n' +
          '• TEI Roma(https://roma.tei-c.org/)에 이 ODD를 올린 뒤 "RELAX NG schema (XML syntax)"로 내려받아 그 .rng 파일을 올리세요.',
      );
    case 'tei-document':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: 스키마가 아니라 TEI 문서입니다.\n\n` +
          '스키마(.rng) 파일을 골라 주세요. 이 파일을 편집하려면 File › Open으로 여세요.',
      );
    case 'other-xml':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: RELAX NG 스키마가 아닙니다.\n\n` +
          '최상위 요소가 RELAX NG의 <grammar>(xmlns="http://relaxng.org/ns/structure/1.0")여야 합니다.\n\n' +
          `💡 ${ROMA_HINT}`,
      );
    case 'not-xml':
      return new SchemaLoadError(
        kind,
        `⚠️ ${file}: XML 파일이 아닙니다.\n\n` +
          'RELAX NG 스키마(XML 문법, .rng) 파일을 골라 주세요.\n\n' +
          `💡 ${ROMA_HINT}`,
      );
  }
}

/** Collect href targets of <include>/<externalRef> in an RNG source. */
export function findExternalRngReferences(rngXml: string): string[] {
  const out: string[] = [];
  const re = /<(?:[\w.-]+:)?(?:include|externalRef)\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rngXml)) !== null) {
    const href = m[1] ?? m[2] ?? '';
    if (href && !out.includes(href)) out.push(href);
  }
  return out;
}

/** Error for a well-formed RNG grammar from which no element could be read. */
export function explainEmptyRng(fileName: string, externalRefs: string[]): SchemaLoadError {
  const file = fileName || '선택한 파일';
  if (externalRefs.length > 0) {
    const shown = externalRefs
      .slice(0, 5)
      .map((h) => `• ${h}`)
      .join('\n');
    const more = externalRefs.length > 5 ? `\n• … 외 ${externalRefs.length - 5}개` : '';
    return new SchemaLoadError(
      'needs-includes',
      `⚠️ ${file}: 여러 파일로 나뉜 스키마입니다.\n\n` +
        '이 파일은 요소 정의를 직접 담지 않고 다른 파일을 불러옵니다:\n' +
        `${shown}${more}\n\n` +
        '브라우저는 그 파일들을 읽을 수 없어서 요소를 하나도 찾지 못했습니다.\n\n' +
        '💡 해결 방법:\n' +
        '• 하나로 합친 스키마를 올리세요: java -jar jing.jar -s schema.rng > flat.rng\n' +
        `• ${ROMA_HINT}`,
    );
  }
  return new SchemaLoadError(
    'no-elements',
    `⚠️ ${file}: 스키마에서 요소 정의(<element>)를 하나도 찾지 못했습니다.\n\n` +
      '파일이 비어 있거나 RELAX NG 문법이 아닌 것 같습니다.\n\n' +
      `💡 ${ROMA_HINT}`,
  );
}

/** Error for a file that is not well-formed XML. */
export function explainNotWellFormed(fileName: string, detail: string): SchemaLoadError {
  const file = fileName || '선택한 파일';
  const short = detail.replace(/\s+/g, ' ').trim().slice(0, 240);
  return new SchemaLoadError(
    'not-well-formed',
    `⚠️ ${file}: XML 형식 오류가 있어 읽을 수 없습니다.\n\n` +
      (short ? `${short}\n\n` : '') +
      '파일이 손상되었거나 내려받기가 중간에 끊겼을 수 있습니다. 스키마 파일을 다시 받아 보세요.',
  );
}
