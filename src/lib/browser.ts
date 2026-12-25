/**
 * The validator for web pages (v0.11.0): the editor's checks without the
 * editor — no React, no CodeMirror, no jsdom, no storage, no network.
 *
 *   import { validate } from './oxide/browser.js';
 *   const result = await validate(xmlText, { schema: rngText });
 *   if (!result.valid) for (const d of result.diagnostics) …
 *
 * The same core as the Node library (src/core/api.ts) on the browser's own
 * DOMParser and XPath, so the result has the same shape and the same
 * diagnostics. It needs a DOM: call it from the page, not from a worker.
 *
 * A schema is compiled once per text and kept (the last few), so checking
 * many documents, or one again after each change, costs only the check.
 */
import {
  loadBuiltinSchema,
  loadRelaxNgSchema,
  loadSchematron,
  validateDocument,
  type BuiltinSchemaId,
  type DocumentResult,
  type Schema,
  type SchematronRules,
} from '../core/api';
import { getXPath2EngineSnapshot, loadXPath2Engine } from '../schema/xpath2Engine';

export { SchemaLoadError } from '../schema/schemaFile';
export type { SchemaLoadErrorCode } from '../schema/schemaFile';
export type { BuiltinSchemaId } from '../core/api';
export type { Diagnostic, DiagnosticCode, DiagnosticData, DocumentResult } from '../core/result';
export { diagnosticText, type DiagnosticLocale } from '../i18n/diagnosticDisplay';
export type { DiagnosticSource } from '../core/corpus';
export type { CheckingLevel } from '../schema/schemaQuery';

/** The package version (`define` at build time; 'dev' when run from source). */
export const VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** A RELAX NG schema or a Schematron rule set made of several files. */
export interface SourceFiles {
  /** The main file. */
  text: string;
  /** Its path, against which its includes resolve; its name is shown in messages. */
  fileName?: string;
  /** The files it includes: path → text. */
  files?: Readonly<Record<string, string>>;
}

export interface BrowserValidateOptions {
  /**
   * `'tei_all'` / `'tei_lite'` (the official grammars, a lazy chunk each), or
   * the text of a RELAX NG schema (XML syntax; several files: `SourceFiles`).
   * It is used whatever the document's `xml-model` says. Absent or null:
   * well-formedness only (checking level `none`).
   */
  schema?: BuiltinSchemaId | (string & {}) | SourceFiles | null;
  /** Schematron rules run on top of the schema's embedded ones. */
  schematron?: string | SourceFiles | null;
  /** Advisory warnings about dangling `#id` pointers and the like (default true). */
  references?: boolean;
  /** Run the Schematron rules embedded in the schema (default true). */
  embeddedRules?: boolean;
}

/** How many compiled schemas / rule sets are kept. */
export const CACHE_SIZE = 4;

/** Least recently used first; a failed load is not kept. */
class Cache<T> {
  private readonly entries = new Map<string, Promise<T>>();

  get(key: string, load: () => Promise<T>, keep: (value: T) => boolean = () => true): Promise<T> {
    const hit = this.entries.get(key);
    const entry = hit ?? load();
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (!hit) {
      const drop = () => {
        if (this.entries.get(key) === entry) this.entries.delete(key);
      };
      entry.then((value) => keep(value) || drop(), drop);
      if (this.entries.size > CACHE_SIZE) this.entries.delete(this.entries.keys().next().value!);
    }
    return entry;
  }

  clear(): void {
    this.entries.clear();
  }
}

const schemas = new Cache<Schema>();
const ruleSets = new Cache<SchematronRules>();

/** Forget the compiled schemas and rule sets (they can hold tens of MB). */
export function clearCache(): void {
  schemas.clear();
  ruleSets.clear();
}

const isBuiltin = (s: string): s is BuiltinSchemaId => s === 'tei_all' || s === 'tei_lite';

function sourceOf(source: string | SourceFiles, defaultName: string) {
  const {
    text,
    fileName = defaultName,
    files = {},
  } = typeof source === 'string' ? { text: source } : source;
  if (typeof text !== 'string') throw new TypeError('The schema or rule text must be a string');
  const names = Object.keys(files).sort();
  return {
    text,
    fileName,
    key: JSON.stringify([fileName, text, ...names.flatMap((n) => [n, files[n]])]),
    resolve: (path: string) => (Object.hasOwn(files, path) ? files[path]! : null),
  };
}

function schemaFor(source: NonNullable<BrowserValidateOptions['schema']>): Promise<Schema> {
  if (typeof source === 'string' && isBuiltin(source))
    // 'limited': its grammar chunk did not load — try again next time.
    return schemas.get(
      source,
      () => loadBuiltinSchema(source),
      (s) => s.checkingLevel !== 'limited',
    );
  const { text, fileName, key, resolve } = sourceOf(source, 'schema.rng');
  return schemas.get(key, () => loadRelaxNgSchema(text, { path: fileName, resolve }));
}

function rulesFor(source: string | SourceFiles): Promise<SchematronRules> {
  const { text, fileName, key, resolve } = sourceOf(source, 'rules.sch');
  return ruleSets.get(key, () => loadSchematron(text, { path: fileName, resolve }));
}

/**
 * Check one document. Rejects only when the schema or the rules cannot be
 * used (`SchemaLoadError` / `Error`, with a readable message); problems of
 * the document are in the result. `valid` is true only for a document
 * without problems that was checked against its full grammar.
 */
export async function validate(
  xmlText: string,
  options: BrowserValidateOptions = {},
): Promise<DocumentResult> {
  if (typeof xmlText !== 'string') throw new TypeError('The document must be a string');
  // The XPath 2.0 engine is a lazy chunk; if it failed to load, try again
  // (rules that need it are otherwise reported as skipped).
  if (getXPath2EngineSnapshot().status === 'failed' && (await loadXPath2Engine({ retry: true })))
    clearCache();
  const [schema, schematron] = await Promise.all([
    options.schema ? schemaFor(options.schema) : null,
    options.schematron ? rulesFor(options.schematron) : null,
  ]);
  return validateDocument(xmlText, {
    schema,
    ...(schematron ? { schematron } : {}),
    references: options.references,
    embeddedRules: options.embeddedRules,
  });
}
