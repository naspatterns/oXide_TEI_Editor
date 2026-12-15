/**
 * Detect schema declarations in XML content and validate availability.
 * Supports:
 * - <?xml-model href="..."> processing instructions
 * - <!DOCTYPE ... SYSTEM "..."> declarations
 */

export interface SchemaDeclaration {
  type: 'xml-model' | 'doctype';
  href: string;
  format: 'rng' | 'dtd' | 'xsd' | 'rnc' | 'unknown';
  isLocal: boolean;
  originalDeclaration: string;
}

/**
 * Parse XML content to find schema declarations
 */
export function detectSchemaDeclarations(xmlContent: string): SchemaDeclaration[] {
  const declarations: SchemaDeclaration[] = [];

  // Match <?xml-model href="..."> processing instructions
  const xmlModelRegex = /<\?xml-model\s+href=["']([^"']+)["'][^?]*\?>/gi;
  let match: RegExpExecArray | null;

  while ((match = xmlModelRegex.exec(xmlContent)) !== null) {
    const href = match[1];
    declarations.push({
      type: 'xml-model',
      href,
      format: getSchemaFormat(href),
      isLocal: isLocalPath(href),
      originalDeclaration: match[0],
    });
  }

  // Match <!DOCTYPE ... SYSTEM "..."> declarations
  const doctypeRegex = /<!DOCTYPE\s+\w+\s+SYSTEM\s+["']([^"']+)["']\s*>/gi;
  while ((match = doctypeRegex.exec(xmlContent)) !== null) {
    // The SYSTEM literal is a URI reference; decode percent-escapes for cleaner
    // matching, but fall back to the raw literal if it contains a bare '%'
    // (e.g. "100%.dtd") — decodeURIComponent throws URIError on that, which
    // without this guard propagated out of every open/recovery/batch path and
    // made such a document impossible to open (audit #11).
    let href = match[1];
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
      originalDeclaration: match[0],
    });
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
export function findCustomSchemaDeclaration(declarations: SchemaDeclaration[]): SchemaDeclaration | null {
  const id = resolveSchemaIdFromDeclarations(declarations);
  if (!isCustomSchemaId(id)) return null;
  return declarations.find((d) => d.format === 'rng' && customSchemaIdForFileName(d.href) === id) ?? null;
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
      warnings.push(`DTD 스키마는 지원되지 않습니다: ${decl.href}`);
      suggestions.push(
        'DTD를 RelaxNG(.rng)로 변환하세요:\n' +
        '• trang 사용: java -jar trang.jar schema.dtd schema.rng\n' +
        '• 온라인: https://relaxng.org/jclark/trang.html'
      );
    } else if (decl.format === 'xsd') {
      hasUnsupportedFormat = true;
      warnings.push(`XSD 스키마는 지원되지 않습니다: ${decl.href}`);
      suggestions.push('XSD를 RelaxNG(.rng)로 변환하세요.');
    } else if (decl.format === 'rnc') {
      hasUnsupportedFormat = true;
      warnings.push(`RNC(Compact RelaxNG)는 지원되지 않습니다: ${decl.href}`);
      suggestions.push(
        'RNC를 RNG(XML RelaxNG)로 변환하세요:\n' +
        '• trang 사용: java -jar trang.jar schema.rnc schema.rng'
      );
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
  analysis: ReturnType<typeof analyzeSchemaDeclarations>
): string | null {
  // A local/custom .rng reference is not a problem to warn about here — the
  // schema intake resolves it (workspace lookup, or a "load it" prompt).
  if (analysis.warnings.length === 0) {
    return null;
  }

  const parts: string[] = [];

  if (analysis.warnings.length > 0) {
    parts.push('⚠️ 스키마 경고:\n');
    parts.push(analysis.warnings.join('\n'));
    parts.push('\n\n');
  }

  if (analysis.hasUnsupportedFormat) {
    // Primary recommendation: TEI Roma
    parts.push('💡 권장 사항:\n');
    parts.push('https://roma.tei-c.org/ 에서 .rng 스키마를 다운로드 받으세요.\n\n');

    // Secondary option: conversion tools
    if (analysis.suggestions.length > 0) {
      parts.push('혹은, ');
      parts.push(analysis.suggestions[0]);
    }
  }

  return parts.length > 0 ? parts.join('') : null;
}
