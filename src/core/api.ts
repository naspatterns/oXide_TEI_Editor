/**
 * The validation API (v0.9.0): the editor's checks for programs.
 *
 * Text in, results out — no file system, no network, no React. A host that
 * reads files (the Node entry, src/lib/index.ts) supplies resolvers; this
 * module runs on whatever XML platform is installed (src/schema/platform.ts:
 * the browser's DOM by default, jsdom + `xpath` in Node).
 *
 *   const schema = await loadBuiltinSchema('tei_all');
 *   const result = await validateDocument(xml, { schema });
 *   if (!result.valid) for (const d of result.diagnostics) …
 *
 * A result is only `valid` when it has no problem AND was checked at the
 * `full` level — the editor's rule: a document checked against less than its
 * full grammar is never reported as a plain pass.
 */

import type { SchemaInfo, ValidationError } from '../types/schema';
import { SchemaEngine } from '../schema/SchemaEngine';
import {
  parseSchematron,
  prepareSchematron,
  summarizeSchematron,
  type SchematronSchema,
} from '../schema/schematron';
import { SchemaLoadError } from '../schema/schemaFile';
import { hasExternalReferences, listRngReferences, type RngFile } from '../schema/relaxng';
import { parseErrorElement, parseXml } from '../schema/platform';
import type { CheckingLevel } from '../schema/schemaQuery';
import {
  detectSchemaAssignment,
  detectSchemaDeclarations,
  findCustomSchemaDeclaration,
  schemaNameFromFileName,
} from '../utils/schemaDetector';
import {
  checkDocumentText,
  summarizeErrors,
  validateCorpus,
  type BatchFileResult,
  type DiagnosticSource,
} from './corpus';

export type { CheckingLevel, DiagnosticSource };
export { SchemaLoadError };

// ─── Schemas ────────────────────────────────────────────────────────────────

/** The built-in schemas: the official TEI All and TEI Lite grammars. */
export type BuiltinSchemaId = 'tei_all' | 'tei_lite';

export const BUILTIN_SCHEMA_IDS: readonly BuiltinSchemaId[] = ['tei_all', 'tei_lite'];

/** A loaded schema. Opaque: pass it back to `validateDocument` / `validateFiles`. */
export interface Schema {
  /** 'tei_all', 'tei_lite', or 'custom_<file name>' for a RELAX NG file. */
  readonly id: string;
  /** Display name ("TEI All", or the file name without .rng). */
  readonly name: string;
  readonly kind: 'builtin' | 'relaxng';
  /**
   * The level a well-formed document without entity problems is checked at:
   * 'full' with a compiled grammar; 'limited' when a built-in grammar could
   * not be loaded; 'basic' for a RELAX NG file the grammar compiler does not
   * support (heuristic checks only).
   */
  readonly checkingLevel: Exclude<CheckingLevel, 'none'>;
  /** Number of Schematron assertions embedded in the schema (TEI ODD rules). */
  readonly embeddedRuleCount: number;
  /** Why the grammar is missing ('limited' level), if it is. */
  readonly grammarLoadError?: string;
}

const schemaInfos = new WeakMap<Schema, SchemaInfo>();
const engine = new SchemaEngine();

function wrapSchema(info: SchemaInfo, kind: Schema['kind']): Schema {
  const schema: Schema = Object.freeze({
    id: info.id,
    name: info.name,
    kind,
    checkingLevel:
      info.grammarLoadError !== undefined ? 'limited' : info.grammar ? 'full' : 'basic',
    embeddedRuleCount: info.embeddedRules ? summarizeSchematron(info.embeddedRules).active : 0,
    ...(info.grammarLoadError !== undefined ? { grammarLoadError: info.grammarLoadError } : {}),
  });
  schemaInfos.set(schema, info);
  return schema;
}

function infoOf(schema: Schema | null | undefined): SchemaInfo | null {
  if (!schema) return null;
  const info = schemaInfos.get(schema);
  if (!info) throw new TypeError('Not a schema returned by loadBuiltinSchema / loadRelaxNgSchema');
  return info;
}

/** Load a built-in schema (its official grammar is compiled once per process). */
export async function loadBuiltinSchema(id: BuiltinSchemaId): Promise<Schema> {
  if (!BUILTIN_SCHEMA_IDS.includes(id)) throw new TypeError(`Unknown built-in schema: ${id}`);
  const info = await engine.loadBuiltin(id);
  // Embedded rules need the XPath 2.0 engine checked once (cheap afterwards).
  await prepareSchematron(info.embeddedRules);
  return wrapSchema(info, 'builtin');
}

/**
 * Supplies the text of another file of a multi-file schema or rule set.
 * `path` is the reference resolved against the including file's path (the
 * paths you gave, joined with '/'; '..' segments kept when they climb above
 * the first file). Return null when there is no such file. Absolute URLs
 * arrive as they are written: return null unless you have a local copy —
 * the core never fetches anything.
 */
export type FileResolver = (path: string) => string | null | Promise<string | null>;

export interface RelaxNgSchemaOptions {
  /** Display name; default: the file name without .rng. */
  name?: string;
  /** Path of the schema file, against which its <include>s resolve (default 'schema.rng'). */
  path?: string;
  /** Reads the files its <include> / <externalRef> elements name. */
  resolve?: FileResolver;
}

/**
 * Load a RELAX NG schema (XML syntax). Throws `SchemaLoadError` (with a
 * readable message) when the text is not usable as a schema: not RELAX NG,
 * not well-formed, no elements, an included file missing (all missing
 * files are named).
 */
export async function loadRelaxNgSchema(
  source: string,
  options: RelaxNgSchemaOptions = {},
): Promise<Schema> {
  const path = options.path ?? 'schema.rng';
  const fileName = path.split('/').pop() || path;
  const companions = options.resolve
    ? await collectRngFiles(path, source, options.resolve)
    : ([] as RngFile[]);
  const info = await engine.loadCustomRng(
    source,
    options.name ?? schemaNameFromFileName(fileName),
    fileName,
    { companions, mainPath: path, exactPaths: true },
  );
  await prepareSchematron(info.embeddedRules);
  return wrapSchema(info, 'relaxng');
}

/** Every file a RELAX NG schema reaches, read through the resolver. */
async function collectRngFiles(
  mainPath: string,
  mainText: string,
  resolve: FileResolver,
): Promise<RngFile[]> {
  if (!hasExternalReferences(mainText)) return [];
  const known = new Map<string, string>();
  const tried = new Set<string>();
  for (;;) {
    const { missing } = listRngReferences(mainPath, mainText, (p) => known.get(p) ?? null);
    const next = missing.filter((p) => !tried.has(p));
    if (next.length === 0) break;
    for (const p of next) {
      tried.add(p);
      try {
        const text = await resolve(p);
        if (text !== null) known.set(p, text);
      } catch {
        // unreadable: reported as missing by the loader
      }
    }
  }
  return [...known.entries()].map(([p, text]) => ({ path: p, text }));
}

// ─── Schematron ─────────────────────────────────────────────────────────────

/** A loaded Schematron rule set. Opaque except for its counts. */
export interface SchematronRules {
  readonly name: string;
  /** 'xslt2' and friends → XPath 2.0 semantics; none/'xslt' → XPath 1.0. */
  readonly queryBinding: string | null;
  /** Assertions that run. */
  readonly active: number;
  /** Assertions that cannot run, with the reasons (never reported as failures). */
  readonly skipped: number;
  readonly skips: readonly { where: string; reason: string; count: number }[];
}

const ruleSets = new WeakMap<SchematronRules, SchematronSchema>();

export interface SchematronOptions {
  /** Display name; default: the file name without its extension. */
  name?: string;
  /** Path of the rule set, against which its <include>s resolve (default 'rules.sch'). */
  path?: string;
  /** Reads the files its <sch:include> elements name. */
  resolve?: FileResolver;
}

/**
 * Load an ISO Schematron rule set. Throws an Error with a readable message
 * when the text is not a usable rule set. Rules that need XPath 2.0 load
 * fontoxpath once.
 */
export async function loadSchematron(
  source: string,
  options: SchematronOptions = {},
): Promise<SchematronRules> {
  const path = options.path ?? 'rules.sch';
  const fileName = path.split('/').pop() || path;
  const files = options.resolve ? await collectSchematronFiles(path, source, options.resolve) : {};
  const schema = parseSchematron(source, options.name ?? fileName.replace(/\.[^.]*$/, ''), {
    files,
  });
  await prepareSchematron(schema);
  const summary = summarizeSchematron(schema);
  const rules: SchematronRules = Object.freeze({
    name: schema.name,
    queryBinding: schema.queryBinding,
    active: summary.active,
    skipped: summary.skipped,
    skips: summary.skips.map(({ where, reason, count }) => ({ where, reason, count })),
  });
  ruleSets.set(rules, schema);
  return rules;
}

const SCH_NAMESPACES = new Set([
  'http://purl.oclc.org/dsdl/schematron',
  'http://www.ascc.net/xml/schematron',
]);

/**
 * The files a rule set includes, keyed by the href as written (that is how
 * the parser looks them up), read relative to the including file.
 */
async function collectSchematronFiles(
  mainPath: string,
  mainText: string,
  resolve: FileResolver,
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const queue: { path: string; text: string; depth: number }[] = [
    { path: mainPath, text: mainText, depth: 0 },
  ];
  const seen = new Set<string>([mainPath]);
  while (queue.length > 0) {
    const { path, text, depth } = queue.shift()!;
    if (depth > 20) continue;
    const doc = parseXml(text);
    if (parseErrorElement(doc)) continue;
    for (const el of Array.from(doc.getElementsByTagName('*'))) {
      if (el.localName !== 'include') continue;
      if (el.namespaceURI !== null && !SCH_NAMESPACES.has(el.namespaceURI)) continue;
      const href = (el.getAttribute('href') ?? '').split('#')[0];
      if (!href || href in files) continue;
      const target = joinPath(path, href);
      if (target === null || seen.has(target)) continue;
      seen.add(target);
      let included: string | null;
      try {
        included = await resolve(target);
      } catch {
        included = null;
      }
      if (included === null) continue; // listed as a skip by the parser
      files[href] = included;
      queue.push({ path: target, text: included, depth: depth + 1 });
    }
  }
  return files;
}

/** `href` resolved against the path of the file it appears in; null for a URL. */
function joinPath(from: string, href: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return null;
  const segments = href.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const raw of href.split(/[\\/]/)) {
    let seg = raw;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      // keep it
    }
    if (seg === '' || seg === '.') continue;
    if (seg === '..' && segments.length > 0 && segments[segments.length - 1] !== '..')
      segments.pop();
    else segments.push(seg);
  }
  return (href.startsWith('/') ? '/' : '') + segments.join('/');
}

function schemaOf(rules: SchematronRules): SchematronSchema {
  const schema = ruleSets.get(rules);
  if (!schema) throw new TypeError('Not a rule set returned by loadSchematron');
  return schema;
}

// ─── Results ────────────────────────────────────────────────────────────────

export interface Diagnostic {
  severity: 'error' | 'warning';
  source: DiagnosticSource;
  message: string;
  /** 1-based. */
  line: number;
  /** 1-based, in UTF-16 code units of the line (as the editor counts). */
  column: number;
  endLine?: number;
  endColumn?: number;
  /**
   * Not a problem in the document but a note about the check: 'skipped' —
   * Schematron checks that could not be evaluated (`checks` says how many);
   * 'limited' — the document was not checked against the schema (entities);
   * 'truncated' — the validator stopped after 1,000 problems;
   * 'not-checked' — the document's schema could not be loaded, only
   * well-formedness was checked (the file's `checkingLevel` is 'none').
   */
  notice?: 'skipped' | 'limited' | 'truncated' | 'not-checked';
  /** For a 'skipped' notice: how many checks it stands for. */
  checks?: number;
}

export interface DocumentResult {
  /** No problem, and checked at the `full` level. */
  valid: boolean;
  wellFormed: boolean;
  checkingLevel: CheckingLevel;
  /** Errors (notices excluded). */
  errorCount: number;
  /** Validity warnings (reference warnings and notices excluded). */
  warningCount: number;
  /** Advisory reference warnings (dangling "#id" pointers, malformed URIs). */
  referenceWarningCount: number;
  /** Schematron checks that could not be evaluated on this document. */
  skippedChecks: number;
  /** Every diagnostic, in the editor's order. */
  diagnostics: Diagnostic[];
}

export interface ValidateOptions {
  /** The schema; null or absent: well-formedness only (level 'none'). */
  schema?: Schema | null;
  /** Extra Schematron rule sets, run after the schema's own. */
  schematron?: SchematronRules | readonly SchematronRules[];
  /** Run the Schematron rules embedded in the schema (default true). */
  embeddedRules?: boolean;
  /** Advisory reference warnings (default true, as in the editor). */
  references?: boolean;
}

function toDiagnostics(errors: readonly ValidationError[], sources: readonly DiagnosticSource[]) {
  return errors.map((e, i): Diagnostic => {
    const d: Diagnostic = {
      severity: e.severity,
      source: sources[i] ?? 'checker',
      message: e.message,
      line: e.line,
      column: e.column,
    };
    if (e.endLine !== undefined) d.endLine = e.endLine;
    if (e.endColumn !== undefined) d.endColumn = e.endColumn;
    if (e.notice) d.notice = e.notice;
    // The corpus core's "schema not loaded" warning (the editor lists it
    // among the problems) is a note about the check here: the level 'none'
    // already says it, and it must not count as a problem in the document.
    else if (d.source === 'checker' && d.severity === 'warning') d.notice = 'not-checked';
    if (e.checks !== undefined) d.checks = e.checks;
    return d;
  });
}

function toResult(
  errors: ValidationError[],
  sources: DiagnosticSource[],
  checkingLevel: CheckingLevel,
  wellFormed: boolean,
): DocumentResult {
  const counts = summarizeErrors(errors);
  const notChecked = errors.filter(
    (e, i) => sources[i] === 'checker' && e.severity === 'warning' && !e.notice,
  ).length;
  return {
    valid:
      counts.errorCount === 0 &&
      counts.warningCount - notChecked === 0 &&
      checkingLevel === 'full' &&
      wellFormed,
    wellFormed,
    checkingLevel,
    errorCount: counts.errorCount,
    warningCount: counts.warningCount - notChecked,
    referenceWarningCount: counts.referenceWarningCount ?? 0,
    skippedChecks: counts.skippedChecks ?? 0,
    diagnostics: toDiagnostics(errors, sources),
  };
}

const ruleSetList = (option: ValidateOptions['schematron']): SchematronSchema[] =>
  !option
    ? []
    : (Array.isArray(option) ? option : [option as SchematronRules]).map((r) => schemaOf(r));

/** Validate one document. */
export async function validateDocument(
  text: string,
  options: ValidateOptions = {},
): Promise<DocumentResult> {
  const info = infoOf(options.schema);
  const { errors, sources, checkingLevel, wellFormed } = await checkDocumentText(
    text,
    info?.id ?? 'none',
    info,
    ruleSetList(options.schematron),
    { references: options.references !== false, embeddedRules: options.embeddedRules },
  );
  // No schema asked for: the "not loaded" note of the corpus path does not apply.
  if (!info) {
    const i = sources.indexOf('checker');
    if (i !== -1) {
      errors.splice(i, 1);
      sources.splice(i, 1);
    }
  }
  return toResult(errors, sources, checkingLevel, wellFormed);
}

// ─── Many files ─────────────────────────────────────────────────────────────

export interface FileInput {
  /** How the file is named in the results (any string; '/' separates folders). */
  path: string;
  read(): Promise<string>;
}

/** The schema a file was checked against, and why that one. */
export interface FileSchema {
  /** Schema id ('tei_lite', 'tei_all', 'custom_<name>'). */
  id: string;
  name: string | null;
  /**
   * 'declared' — the file's own <?xml-model?>; 'assumed' — it declares none,
   * TEI Lite assumed (as the editor does); 'option' — the caller's schema.
   */
  source: 'declared' | 'assumed' | 'option';
  /** The declared href, for a declared project schema. */
  href?: string;
  /** Present when the schema could not be used: why. */
  error?: string;
}

export interface FileResult extends DocumentResult {
  path: string;
  schema: FileSchema;
  /** The file could not be read (then `diagnostics` holds one error saying why). */
  readError?: string;
}

/**
 * Finds the schema file a document declares (relative href, from the
 * document). `path` is the schema's path as its own <include>s see it (see
 * RelaxNgSchemaOptions); `key` identifies the file (default `path`): a schema
 * is loaded once per key.
 */
export type SchemaFileResolver = (
  href: string,
  documentPath: string,
) => Promise<{ path: string; key?: string; text: string; resolve?: FileResolver } | null>;

export interface ValidateFilesOptions extends Omit<ValidateOptions, 'schema'> {
  /**
   * One schema for every file; absent: each file's own <?xml-model?>
   * declaration (TEI Lite assumed when it declares none).
   */
  schema?: Schema | null;
  /** Loads a project schema a document declares; absent: such schemas are not loaded. */
  resolveSchemaFile?: SchemaFileResolver;
  /** Called before each file and once at the end. */
  onProgress?: (done: number, total: number, path: string) => void;
}

export interface ValidateFilesResult {
  files: FileResult[];
  /** RELAX NG schema files among the inputs, not validated as documents. */
  skippedSchemaFiles: string[];
}

/**
 * Validate many files, each against its own declared schema (or the given
 * one) — what the editor's Problems panel does for an open folder. Schemas
 * are loaded once per call. Never throws for one file: an unreadable file
 * gives an error result.
 */
export async function validateFiles(
  files: readonly FileInput[],
  options: ValidateFilesOptions = {},
): Promise<ValidateFilesResult> {
  const forced = options.schema ? infoOf(options.schema) : null;
  const builtins = new Map<string, Promise<SchemaInfo | null>>();
  const projectSchemas = new Map<string, Promise<{ info: SchemaInfo | null; error?: string }>>();
  const fileSchemas = new Map<string, FileSchema>();
  const skippedSchemaFiles: string[] = [];

  const loadBuiltin = (id: string): Promise<SchemaInfo | null> => {
    let hit = builtins.get(id);
    if (!hit) {
      hit = loadBuiltinSchema(id as BuiltinSchemaId).then(
        (s) => infoOf(s),
        () => null,
      );
      builtins.set(id, hit);
    }
    return hit;
  };

  const loadProject = async (
    href: string,
    docPath: string,
  ): Promise<{ info: SchemaInfo | null; error?: string }> => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/'))
      return { info: null, error: `"${href}" is not a relative reference; it is not fetched` };
    if (!options.resolveSchemaFile)
      return { info: null, error: 'project schemas are not loaded (no resolver)' };
    let file: Awaited<ReturnType<SchemaFileResolver>>;
    try {
      file = await options.resolveSchemaFile(href, docPath);
    } catch (err) {
      return { info: null, error: err instanceof Error ? err.message : String(err) };
    }
    if (!file) return { info: null, error: `"${href}" was not found next to the document` };
    const key = file.key ?? file.path;
    let hit = projectSchemas.get(key);
    if (!hit) {
      const { path, text, resolve } = file;
      hit = loadRelaxNgSchema(text, { path, resolve }).then(
        (s) => ({ info: infoOf(s) }),
        (err: unknown) => ({ info: null, error: err instanceof Error ? err.message : String(err) }),
      );
      projectSchemas.set(key, hit);
    }
    return hit;
  };

  const stats = { skipped: 0 };
  const inputs = files.map((f) => ({
    path: f.path,
    name: f.path.split('/').pop() || f.path,
    read: () => f.read(),
  }));
  const results: BatchFileResult[] = await validateCorpus(
    inputs,
    async (schemaId, file) => {
      if (forced) {
        fileSchemas.set(file.path, { id: forced.id, name: forced.name, source: 'option' });
        return forced;
      }
      const { schemaSource } = detectSchemaAssignment(file.content);
      const source = schemaSource === 'declared' ? 'declared' : 'assumed';
      if (schemaId === 'tei_all' || schemaId === 'tei_lite') {
        const info = await loadBuiltin(schemaId);
        fileSchemas.set(file.path, {
          id: schemaId,
          name: info?.name ?? null,
          source,
          ...(info ? {} : { error: 'the built-in grammar could not be loaded' }),
        });
        return info;
      }
      const declaration = findCustomSchemaDeclaration(detectSchemaDeclarations(file.content));
      const href = declaration?.href ?? '';
      const { info, error } = declaration
        ? await loadProject(href, file.path)
        : { info: null, error: 'no schema declaration found' };
      fileSchemas.set(file.path, {
        id: schemaId,
        name: info?.name ?? schemaNameFromFileName(href),
        source,
        href,
        ...(error ? { error } : {}),
      });
      return info;
    },
    ruleSetList(options.schematron),
    options.onProgress ? (p) => options.onProgress!(p.done, p.total, p.currentPath) : undefined,
    {
      stats,
      references: options.references !== false,
      embeddedRules: options.embeddedRules,
      ...(forced ? { schemaIdFor: () => forced.id } : {}),
    },
  );

  const done = new Set(results.map((r) => r.path));
  for (const f of inputs) if (!done.has(f.path)) skippedSchemaFiles.push(f.path);

  return {
    files: results.map((r): FileResult => {
      const sources = r.sources ?? [];
      const schema = fileSchemas.get(r.path);
      // The resolver runs for every file that was read; never for one that was not.
      const readError = schema ? undefined : (r.errors[0]?.message ?? 'Could not read file');
      const wellFormed = !readError && !sources.includes('well-formedness');
      return {
        path: r.path,
        schema: schema ?? { id: r.schemaId, name: null, source: 'assumed' },
        ...toResult(r.errors, sources, r.checkingLevel, wellFormed),
        ...(readError ? { readError } : {}),
      };
    }),
    skippedSchemaFiles,
  };
}
