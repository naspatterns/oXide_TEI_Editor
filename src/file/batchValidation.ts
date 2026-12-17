/**
 * Batch (corpus) validation core — P2's last item.
 *
 * Validates every XML file in the workspace tree against its OWN detected
 * schema (M3) plus the optional app-level Schematron ruleset, reusing the
 * exact validators the editor runs per keystroke. Pure of React: the
 * caller supplies a schema resolver and receives progress callbacks, so
 * this module is unit-testable with fake file handles.
 */

import type { FileTreeNode } from '../types/workspace';
import type { SchemaInfo, ValidationError } from '../types/schema';
import { validateXml } from '../schema/xmlValidator';
import { prepareSchematron, validateSchematron, type SchematronSchema } from '../schema/schematron';
import {
  checkingLevelForDiagnostics,
  getActiveEmbeddedRules,
  type CheckingLevel,
} from '../schema/schemaQuery';
import { isRelaxNgSchema } from '../schema/schemaFile';
import {
  builtinSchemaName,
  detectSchemaIdFromContent,
  isCustomSchemaId,
} from '../utils/schemaDetector';
import { readFileContent } from './fileSystemAccess';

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
}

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

/** Flatten the workspace tree into file nodes only, in tree order. */
export function flattenFileNodes(tree: FileTreeNode[]): FileTreeNode[] {
  const out: FileTreeNode[] = [];
  const walk = (nodes: FileTreeNode[]) => {
    for (const node of nodes) {
      if (node.type === 'file') out.push(node);
      if (node.children) walk(node.children);
    }
  };
  walk(tree);
  return out;
}

/**
 * Validate every file in the tree. Never throws for individual files — a
 * file that cannot be read yields a synthetic error result so the corpus
 * report stays complete.
 */
export async function runBatchValidation(
  tree: FileTreeNode[],
  resolveSchema: SchemaResolver,
  schematron: SchematronSchema | null,
  onProgress?: (progress: BatchProgress) => void,
  options: { signal?: AbortSignal; stats?: { skipped: number }; references?: boolean } = {},
): Promise<BatchFileResult[]> {
  const files = flattenFileNodes(tree);
  const results: BatchFileResult[] = [];
  const { signal, stats } = options;

  for (let i = 0; i < files.length; i++) {
    const node = files[i];
    onProgress?.({ done: i, total: files.length, currentPath: node.path });
    // Cancelled (or the workspace went away): stop with what was checked.
    if (signal?.aborted) return results;

    let errors: ValidationError[];
    let schemaId = 'tei_lite';
    let level: CheckingLevel = 'none';

    try {
      // FileTreeNode.handle is typed FileSystemHandle; file nodes always
      // carry a FileSystemFileHandle (buildFileTree only stores files here).
      const content = await readFileContent(node.handle as FileSystemFileHandle);
      // A schema file sitting in the project is not a document to validate —
      // it used to be reported as hundreds of "Unknown element" errors.
      if (isRelaxNgSchema(content, node.name)) {
        if (stats) stats.skipped++;
        continue;
      }

      schemaId = detectSchemaIdFromContent(content) ?? 'tei_lite';
      const schema = await resolveSchema(schemaId, { path: node.path, content });
      errors = validateXml(content, schema, { references: options.references === true });
      level = checkingLevelForDiagnostics(schema, errors);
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
        });
      }
      const embedded = getActiveEmbeddedRules(schema);
      if (embedded) {
        // Loads the XPath 2.0 engine once if the rules need it (v0.7.0).
        await prepareSchematron(embedded);
        errors.push(...validateSchematron(content, embedded));
      }
      if (schematron) {
        await prepareSchematron(schematron);
        errors.push(...validateSchematron(content, schematron));
      }
    } catch (err) {
      errors = [
        {
          message: `Could not read file: ${err instanceof Error ? err.message : 'unknown error'}`,
          line: 1,
          column: 1,
          severity: 'error',
        },
      ];
    }

    results.push({
      path: node.path,
      fileName: node.name,
      schemaId,
      errors,
      errorCount: errors.filter((e) => e.severity === 'error' && e.notice !== 'skipped').length,
      warningCount: errors.filter(
        (e) => e.severity === 'warning' && e.notice !== 'skipped' && !e.advisory,
      ).length,
      referenceWarningCount: errors.filter((e) => e.advisory === 'reference').length,
      skippedChecks: errors
        .filter((e) => e.notice === 'skipped')
        .reduce((n, e) => n + (e.checks ?? 1), 0),
      checkingLevel: level,
    });

    // Yield to the UI thread between files so a large corpus doesn't
    // freeze rendering (progress stays visible).
    if (i % 5 === 4) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  onProgress?.({ done: files.length, total: files.length, currentPath: '' });
  return results;
}
