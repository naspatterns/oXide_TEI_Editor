/**
 * Corpus validation core (v0.9.0; the loop that used to live in
 * file/batchValidation.ts). Free of React, of file handles and of the
 * browser: files arrive as `{ path, name, read }`, schemas through a
 * resolver. The editor's Problems panel (file/batchValidation.ts, reading
 * FileSystemFileHandles) and the library / command-line validator (reading
 * from disk) both run this, so they report the same thing for the same file.
 */

import type { SchemaInfo, ValidationError } from '../types/schema';
import { validateXml } from '../schema/xmlValidator';
import { prepareSchematron, validateSchematron, type SchematronSchema } from '../schema/schematron';
import {
  checkingLevelForDiagnostics,
  getActiveEmbeddedRules,
  type CheckingLevel,
} from '../schema/schemaQuery';
import { isRelaxNgSchema } from '../schema/schemaFile';
import { parseErrorElement, parseXml } from '../schema/platform';
import {
  builtinSchemaName,
  detectSchemaIdFromContent,
  isCustomSchemaId,
} from '../utils/schemaDetector';

export interface BatchFileResult {
  /** Workspace-relative path (FileTreeNode.path). */
  path: string;
  fileName: string;
  /** Schema the file was validated against. */
  schemaId: string;
  errors: ValidationError[];
  errorCount: number;
  /** Warnings about validity — reference warnings are counted apart. */
  warningCount: number;
  /**
   * Reference warnings (v0.8.0, `advisory: 'reference'`): "#id" pointers
   * that name no ID, malformed URIs. Advisory: a file with only these is
   * still valid.
   */
  referenceWarningCount?: number;
  /**
   * Schematron checks that could not be evaluated on this file (v0.7.0,
   * `notice: 'skipped'` entries) — not counted as errors or warnings.
   */
  skippedChecks?: number;
  /**
   * How thoroughly the file was checked (v0.6.3): a corpus is only "all
   * valid" when every file was checked at the `full` level.
   */
  checkingLevel: CheckingLevel;
  /**
   * Where each entry of `errors` comes from (v0.9.0; same order). Absent for
   * results made before it existed.
   */
  sources?: DiagnosticSource[];
}

/**
 * Which check produced a diagnostic: the XML parser, the schema (its RELAX NG
 * grammar, or the basic checks when there is none), Schematron rules (the
 * schema's embedded ones or a separate rule set), the advisory reference
 * checks, or the checker itself (schema not loaded, file not readable).
 */
export type DiagnosticSource =
  | 'well-formedness'
  | 'relaxng'
  | 'schematron'
  | 'reference'
  | 'checker';

/** Number of checked files per checking level. */
export function countCheckingLevels(
  results: readonly BatchFileResult[],
): Record<CheckingLevel, number> {
  const counts: Record<CheckingLevel, number> = { full: 0, limited: 0, basic: 0, none: 0 };
  for (const r of results) counts[r.checkingLevel]++;
  return counts;
}

/**
 * Resolve the schema for one file. `file` lets the resolver look for a
 * project schema next to the document that declares it.
 */
export type SchemaResolver = (
  schemaId: string,
  file: { path: string; content: string },
) => Promise<SchemaInfo | null>;

export interface BatchProgress {
  done: number;
  total: number;
  currentPath: string;
}

/** One file of a corpus: where it is and how to read its text. */
export interface CorpusFile {
  path: string;
  name: string;
  read(): Promise<string>;
}

export interface CorpusOptions {
  signal?: AbortSignal;
  /** Incremented for every file skipped because it is a RELAX NG schema. */
  stats?: { skipped: number };
  /** Reference warnings (v0.8.0). */
  references?: boolean;
  /** Run the schema's embedded Schematron rules (default true). */
  embeddedRules?: boolean;
  /**
   * The schema id for a file that declares none (default: TEI Lite, the
   * editor's assumption). A file that declares one always gets its own.
   */
  schemaIdFor?: (content: string) => string;
}

/**
 * Everything one document is checked against, in the order the editor
 * reports it: well-formedness / the schema, a "schema not loaded" note when
 * the schema is missing, the schema's embedded Schematron rules, then each
 * extra rule set.
 */
export async function checkDocumentText(
  content: string,
  schemaId: string,
  schema: SchemaInfo | null,
  ruleSets: readonly SchematronSchema[],
  options: { references?: boolean; embeddedRules?: boolean } = {},
): Promise<{
  errors: ValidationError[];
  sources: DiagnosticSource[];
  checkingLevel: CheckingLevel;
  wellFormed: boolean;
}> {
  // One parse shared by the validator and every rule set (as the editor's lint pass).
  const parsed = parseXml(content);
  const wellFormed = !parseErrorElement(parsed);
  const errors = validateXml(content, schema, {
    parsed,
    references: options.references === true,
  });
  const sources: DiagnosticSource[] = errors.map((e) =>
    !wellFormed ? 'well-formedness' : e.advisory === 'reference' ? 'reference' : 'relaxng',
  );
  const checkingLevel = checkingLevelForDiagnostics(schema, errors);
  if (!schema) {
    // Never a silent pass: say that only well-formedness was checked —
    // for an undeclared project schema AND for a built-in that failed to
    // load (e.g. TEI All offline). Never another schema in its place.
    errors.push({
      message: isCustomSchemaId(schemaId)
        ? `Schema "${schemaId.replace(/^custom_/, '')}.rng" is not loaded — only well-formedness was checked`
        : `Schema "${builtinSchemaName(schemaId)}" could not be loaded — only well-formedness was checked`,
      line: 1,
      column: 1,
      severity: 'warning',
      code: 'schema-not-loaded',
    });
    sources.push('checker');
  }
  const embedded = options.embeddedRules === false ? null : getActiveEmbeddedRules(schema);
  for (const rules of embedded ? [embedded, ...ruleSets] : ruleSets) {
    // Loads the XPath 2.0 engine once if the rules need it (v0.7.0).
    await prepareSchematron(rules);
    for (const e of validateSchematron(content, rules, parsed)) {
      errors.push(e);
      sources.push('schematron');
    }
  }
  return { errors, sources, checkingLevel, wellFormed };
}

/** The counts of a result, as every place that shows them computes them. */
export function summarizeErrors(
  errors: readonly ValidationError[],
): Pick<
  BatchFileResult,
  'errorCount' | 'warningCount' | 'referenceWarningCount' | 'skippedChecks'
> {
  return {
    errorCount: errors.filter((e) => e.severity === 'error' && e.notice !== 'skipped').length,
    warningCount: errors.filter(
      (e) => e.severity === 'warning' && e.notice !== 'skipped' && !e.advisory,
    ).length,
    referenceWarningCount: errors.filter((e) => e.advisory === 'reference').length,
    skippedChecks: errors
      .filter((e) => e.notice === 'skipped')
      .reduce((n, e) => n + (e.checks ?? 1), 0),
  };
}

/**
 * Validate every file. Never throws for individual files — a file that
 * cannot be read yields a synthetic error result so the corpus report stays
 * complete. RELAX NG schema files among them are skipped (counted in
 * `options.stats`).
 */
export async function validateCorpus(
  files: readonly CorpusFile[],
  resolveSchema: SchemaResolver,
  schematron: SchematronSchema | readonly SchematronSchema[] | null,
  onProgress?: (progress: BatchProgress) => void,
  options: CorpusOptions = {},
): Promise<BatchFileResult[]> {
  const results: BatchFileResult[] = [];
  const { signal, stats } = options;
  const ruleSets: readonly SchematronSchema[] = !schematron
    ? []
    : Array.isArray(schematron)
      ? schematron
      : [schematron as SchematronSchema];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.({ done: i, total: files.length, currentPath: file.path });
    // Cancelled (or the workspace went away): stop with what was checked.
    if (signal?.aborted) return results;

    let errors: ValidationError[];
    let sources: DiagnosticSource[];
    let schemaId = 'tei_lite';
    let level: CheckingLevel = 'none';

    try {
      const content = await file.read();
      // A schema file sitting in the project is not a document to validate —
      // it used to be reported as hundreds of "Unknown element" errors.
      if (isRelaxNgSchema(content, file.name)) {
        if (stats) stats.skipped++;
        continue;
      }

      schemaId = options.schemaIdFor
        ? options.schemaIdFor(content)
        : (detectSchemaIdFromContent(content) ?? 'tei_lite');
      const schema = await resolveSchema(schemaId, { path: file.path, content });
      ({
        errors,
        sources,
        checkingLevel: level,
      } = await checkDocumentText(content, schemaId, schema, ruleSets, {
        references: options.references,
        embeddedRules: options.embeddedRules,
      }));
    } catch (err) {
      errors = [
        {
          message: `Could not read file: ${err instanceof Error ? err.message : 'unknown error'}`,
          line: 1,
          column: 1,
          severity: 'error',
          code: 'file-unreadable',
        },
      ];
      sources = ['checker'];
    }

    results.push({
      path: file.path,
      fileName: file.name,
      schemaId,
      errors,
      ...summarizeErrors(errors),
      checkingLevel: level,
      sources,
    });

    // Yield between files so a large corpus doesn't freeze rendering
    // (progress stays visible).
    if (i % 5 === 4) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  onProgress?.({ done: files.length, total: files.length, currentPath: '' });
  return results;
}
