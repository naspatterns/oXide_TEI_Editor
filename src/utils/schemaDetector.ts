/**
 * Detect schema declarations in XML content and validate availability.
 * Supports:
 * - <?xml-model href="..."> processing instructions
 * - <!DOCTYPE ... SYSTEM "..."> declarations
 */

import { t } from '../i18n/translate';

export interface SchemaDeclaration {
  type: 'xml-model' | 'doctype';
  href: string;
  format: 'rng' | 'dtd' | 'xsd' | 'rnc' | 'unknown';
  isLocal: boolean;
  originalDeclaration: string;
  /** Offsets of the whole declaration in the scanned text (v0.6.3). */
  from: number;
  to: number;
}

/** Namespace URI of RELAX NG (xml-model `schematypens`). */
export const RELAX_NG_NS = 'http://relaxng.org/ns/structure/1.0';

/** One markup item of the prolog: a PI, a comment or the DOCTYPE. */
interface PrologItem {
  kind: 'pi' | 'comment' | 'doctype';
  from: number;
  to: number;
}

/**
 * The markup before the document element (v0.6.3). Schema declarations can
 * only appear there, so detection reads the prolog and nothing else — cheap
 * enough to repeat on every edit, and a `<?xml-model?>` inside a comment (or
 * anywhere in the body) is not mistaken for a declaration.
 *
 * Stops at the first character that is not whitespace, a PI, a comment or a
 * DOCTYPE (normally the root start tag); an unterminated item ends the scan.
 */
function scanProlog(xml: string): PrologItem[] {
  const items: PrologItem[] = [];
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = xml.length;
  while (i < n) {
    const c = xml.charCodeAt(i);
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) {
      i++;
      continue;
    }
    if (xml.startsWith('<?', i)) {
      const end = xml.indexOf('?>', i + 2);
      if (end < 0) break;
      items.push({ kind: 'pi', from: i, to: end + 2 });
      i = end + 2;
    } else if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4);
      if (end < 0) break;
      items.push({ kind: 'comment', from: i, to: end + 3 });
      i = end + 3;
    } else if (xml.startsWith('<!DOCTYPE', i)) {
      // Quote- and internal-subset-aware: '>' may occur inside either.
      let j = i + 9;
      let depth = 0;
      let quote = 0;
      for (; j < n; j++) {
        const d = xml.charCodeAt(j);
        if (quote) {
          if (d === quote) quote = 0;
        } else if (d === 0x22 || d === 0x27) quote = d;
        else if (d === 0x5b) depth++;
        else if (d === 0x5d) depth--;
        else if (d === 0x3e && depth <= 0) break;
      }
      if (j >= n) break;
      items.push({ kind: 'doctype', from: i, to: j + 1 });
      i = j + 1;
    } else {
      break;
    }
  }
  return items;
}

/** Pseudo-attributes of a PI body, in any order (`href` need not be first). */
function pseudoAttributes(body: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    if (!attrs.has(m[1])) attrs.set(m[1], m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/**
 * Parse XML content to find schema declarations (in the prolog only).
 */
export function detectSchemaDeclarations(xmlContent: string): SchemaDeclaration[] {
  const declarations: SchemaDeclaration[] = [];

  for (const item of scanProlog(xmlContent)) {
    const text = xmlContent.slice(item.from, item.to);
    if (item.kind === 'pi') {
      const m = /^<\?xml-model(?=[\s?])([\s\S]*)\?>$/.exec(text);
      if (!m) continue;
      const attrs = pseudoAttributes(m[1]);
      const href = attrs.get('href');
      if (!href) continue;
      let format = getSchemaFormat(href);
      // No telling extension: the declared schema language decides.
      if (format === 'unknown') {
        const ns = attrs.get('schematypens');
        const type = attrs.get('type') ?? '';
        if (ns === RELAX_NG_NS) format = /compact/i.test(type) ? 'rnc' : 'rng';
        else if (ns === 'http://www.w3.org/2001/XMLSchema') format = 'xsd';
      }
      declarations.push({
        type: 'xml-model',
        href,
        format,
        isLocal: isLocalPath(href),
        originalDeclaration: text,
        from: item.from,
        to: item.to,
      });
    } else if (item.kind === 'doctype') {
      const m = /^<!DOCTYPE\s+\w+\s+SYSTEM\s+["']([^"']+)["']\s*>$/i.exec(text);
      if (!m) continue;
      // The SYSTEM literal is a URI reference; decode percent-escapes for
      // cleaner matching, but fall back to the raw literal if it contains a
      // bare '%' (e.g. "100%.dtd") — decodeURIComponent throws URIError on
      // that, which without this guard propagated out of every open/recovery/
      // batch path and made such a document impossible to open (audit #11).
      let href = m[1];
      try {
        href = decodeURIComponent(href);
      } catch {
        // keep the raw literal
      }
      declarations.push({
        type: 'doctype',
        href,
        format: getSchemaFormat(href),
        isLocal: isLocalPath(href),
        originalDeclaration: text,
        from: item.from,
        to: item.to,
      });
    }
  }

  return declarations;
}

/**
 * Determine schema format from file extension
 */
function getSchemaFormat(href: string): SchemaDeclaration['format'] {
  // Ignore a query string / fragment ("schema.rng?v=2").
  const lower = href.toLowerCase().split(/[?#]/)[0];
  if (lower.endsWith('.rng')) return 'rng';
  if (lower.endsWith('.dtd')) return 'dtd';
  if (lower.endsWith('.xsd')) return 'xsd';
  if (lower.endsWith('.rnc')) return 'rnc';
  return 'unknown';
}

/**
 * Check if path is local (not a URL)
 */
function isLocalPath(href: string): boolean {
  return !href.startsWith('http://') && !href.startsWith('https://');
}

/** Prefix of every uploaded (non-built-in) schema id. */
export const CUSTOM_SCHEMA_PREFIX = 'custom_';

/** True for the id of an uploaded schema (as opposed to a built-in one). */
export function isCustomSchemaId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(CUSTOM_SCHEMA_PREFIX);
}

const BUILTIN_SCHEMA_NAMES: Record<string, string> = { tei_lite: 'TEI Lite', tei_all: 'TEI All' };

/** True for 'tei_lite' and 'tei_all' (v0.11.1). */
export function isBuiltinSchemaId(id: string | null | undefined): boolean {
  return !!id && Object.prototype.hasOwnProperty.call(BUILTIN_SCHEMA_NAMES, id);
}

/** Display name of a built-in schema id ("tei_all" → "TEI All"); the id itself otherwise. */
export function builtinSchemaName(id: string): string {
  return BUILTIN_SCHEMA_NAMES[id] ?? id;
}

/**
 * Display name of a schema file: the last path segment without its query,
 * fragment and .rng/.xml extension ("../schema/My%20Schema.rng" → "My Schema").
 */
export function schemaNameFromFileName(fileNameOrHref: string): string {
  let base = fileNameOrHref.split(/[?#]/)[0].split(/[\\/]/).pop() ?? '';
  try {
    base = decodeURIComponent(base);
  } catch {
    // keep the raw segment (bare '%')
  }
  return base.replace(/\.(rng|xml)$/i, '');
}

/**
 * The registry id an uploaded schema file gets. A document that declares
 * `<?xml-model href=".../X.rng"?>` is stamped with the SAME id, so loading
 * X.rng — now, earlier in the session, or in a previous session — attaches
 * it to every such document without any further step.
 */
export function customSchemaIdForFileName(fileNameOrHref: string): string {
  return CUSTOM_SCHEMA_PREFIX + schemaNameFromFileName(fileNameOrHref);
}

/** Official TEI customizations that are strict subsets of TEI All. */
const TEI_ALL_SUBSETS = /(^|\/)tei_(ms|drama|corpus|speech|linguistics|simpleprint|jtei)\.rng$/;

/**
 * Map a document's schema declarations to a schema id.
 *
 * Pure — usable from EditorContext without importing SchemaContext (keeps
 * the providers decoupled). Returns null when no RELAX NG schema is declared
 * (the caller falls back to the default schema).
 *
 * A reference to any other .rng (the project's own schema) yields the id
 * that file would get when loaded — see customSchemaIdForFileName. Until the
 * file is loaded the id resolves to no schema, so the document is checked
 * for well-formedness only instead of being measured against TEI Lite, which
 * used to bury such documents in false errors.
 */
export function resolveSchemaIdFromDeclarations(declarations: SchemaDeclaration[]): string | null {
  for (const decl of declarations) {
    if (decl.format !== 'rng') continue;
    const href = decl.href.toLowerCase().split(/[?#]/)[0];
    if (/tei_all/.test(href)) return 'tei_all';
    if (/tei_lite|tei_minimal|tei_bare|teilite/.test(href)) return 'tei_lite';
    if (TEI_ALL_SUBSETS.test(href)) return 'tei_all';
    const name = schemaNameFromFileName(decl.href);
    if (name) return CUSTOM_SCHEMA_PREFIX + name;
  }
  return null;
}

/** The first declared RELAX NG schema that is not a built-in one, if any. */
export function findCustomSchemaDeclaration(
  declarations: SchemaDeclaration[],
): SchemaDeclaration | null {
  const id = resolveSchemaIdFromDeclarations(declarations);
  if (!isCustomSchemaId(id)) return null;
  return (
    declarations.find((d) => d.format === 'rng' && customSchemaIdForFileName(d.href) === id) ?? null
  );
}

/** Convenience: detect + resolve in one call from raw document content. */
export function detectSchemaIdFromContent(xmlContent: string): string | null {
  return resolveSchemaIdFromDeclarations(detectSchemaDeclarations(xmlContent));
}

/**
 * Analyze schema declarations and return user-friendly messages
 */
export function analyzeSchemaDeclarations(declarations: SchemaDeclaration[]): {
  warnings: string[];
  suggestions: string[];
  hasUnsupportedFormat: boolean;
  hasLocalSchema: boolean;
  localSchemas: SchemaDeclaration[];
} {
  const warnings: string[] = [];
  const suggestions: string[] = [];
  let hasUnsupportedFormat = false;
  let hasLocalSchema = false;
  const localSchemas: SchemaDeclaration[] = [];

  for (const decl of declarations) {
    if (decl.isLocal) {
      hasLocalSchema = true;
      localSchemas.push(decl);
    }

    if (decl.format === 'dtd') {
      hasUnsupportedFormat = true;
      warnings.push(t('declared.dtd', decl.href));
      suggestions.push(t('declared.dtdHint'));
    } else if (decl.format === 'xsd') {
      hasUnsupportedFormat = true;
      warnings.push(t('declared.xsd', decl.href));
      suggestions.push(t('declared.xsdHint'));
    } else if (decl.format === 'rnc') {
      hasUnsupportedFormat = true;
      warnings.push(t('declared.rnc', decl.href));
      suggestions.push(t('declared.rncHint'));
    }
  }

  return {
    warnings,
    suggestions,
    hasUnsupportedFormat,
    hasLocalSchema,
    localSchemas,
  };
}

/**
 * Build a user-friendly alert message for schema issues
 */
export function buildSchemaAlertMessage(
  analysis: ReturnType<typeof analyzeSchemaDeclarations>,
): string | null {
  // A local/custom .rng reference is not a problem to warn about here — the
  // schema intake resolves it (workspace lookup, or a "load it" prompt).
  if (analysis.warnings.length === 0) {
    return null;
  }

  const parts: string[] = [];

  if (analysis.warnings.length > 0) {
    parts.push(t('declared.warnings'));
    parts.push(analysis.warnings.join('\n'));
    parts.push('\n\n');
  }

  if (analysis.hasUnsupportedFormat) {
    // Primary recommendation: TEI Roma
    parts.push(t('declared.recommended'));
    parts.push(t('declared.roma'));

    // Secondary option: conversion tools
    if (analysis.suggestions.length > 0) {
      parts.push(t('declared.or'));
      parts.push(analysis.suggestions[0]);
    }
  }

  return parts.length > 0 ? parts.join('') : null;
}

/** The `href` written for a built-in schema (the official TEI release URLs). */
export const BUILTIN_SCHEMA_HREFS: Record<string, string> = {
  tei_lite: 'http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_lite.rng',
  tei_all: 'http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_all.rng',
};

/**
 * Relative reference from a document to another file of the same workspace
 * ("texts/a.xml" → "schema/p.rng" gives "../schema/p.rng"). Segments are
 * percent-encoded where a URI reference needs it.
 */
export function relativeWorkspaceHref(fromDocPath: string, toPath: string): string {
  const from = fromDocPath.split('/').slice(0, -1);
  const to = toPath.split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  const up = from.slice(common).map(() => '..');
  return [...up, ...to.slice(common)]
    .map((seg) => (seg === '..' ? seg : encodeURIComponent(seg)))
    .join('/');
}

function escapePseudoAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * The edit that declares `href` as the document's RELAX NG schema (v0.6.3,
 * "Write to document"): the first RELAX NG `<?xml-model?>` in the prolog is
 * replaced; without one, a new declaration goes right after the XML
 * declaration (or at the very start). One minimal change, so the editor can
 * apply it as a single undoable step.
 */
export function xmlModelDeclarationEdit(
  content: string,
  href: string,
): { from: number; to: number; insert: string } {
  const pi = `<?xml-model href="${escapePseudoAttribute(href)}" type="application/xml" schematypens="${RELAX_NG_NS}"?>`;
  const existing = detectSchemaDeclarations(content).find(
    (d) => d.type === 'xml-model' && d.format === 'rng',
  );
  if (existing) return { from: existing.from, to: existing.to, insert: pi };
  const start = content.charCodeAt(0) === 0xfeff ? 1 : 0;
  const xmlDecl = /^<\?xml\s[^?]*\?>/.exec(content.slice(start));
  if (xmlDecl) {
    const at = start + xmlDecl[0].length;
    return { from: at, to: at, insert: `\n${pi}` };
  }
  return { from: start, to: start, insert: `${pi}\n` };
}

/**
 * Schema id + where it came from, for a document's text (v0.6.3): a declared
 * RELAX NG schema, or TEI Lite ASSUMED because nothing is declared.
 */
export function detectSchemaAssignment(xmlContent: string): {
  schemaId: string;
  schemaSource: 'declared' | 'default';
} {
  const id = detectSchemaIdFromContent(xmlContent);
  return id
    ? { schemaId: id, schemaSource: 'declared' }
    : { schemaId: 'tei_lite', schemaSource: 'default' };
}

/**
 * The `href` that declares `schemaId` in a document (v0.6.3, "Write to
 * document"): the official URL for a built-in schema; for an uploaded one the
 * path from the document to the schema file when both are in the open
 * folder, else the schema's file name (which this editor resolves by name).
 */
export function schemaHrefForDocument(
  schemaId: string,
  schema: { name: string; sourceFileName?: string; workspacePath?: string } | null,
  docPath: string | null,
): string | null {
  if (BUILTIN_SCHEMA_HREFS[schemaId]) return BUILTIN_SCHEMA_HREFS[schemaId];
  if (!schema) return null;
  if (docPath && schema.workspacePath) return relativeWorkspaceHref(docPath, schema.workspacePath);
  return encodeURIComponent(schema.sourceFileName ?? `${schema.name}.rng`);
}
