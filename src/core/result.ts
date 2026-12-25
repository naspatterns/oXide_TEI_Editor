/**
 * Validation results in the shape programs see (v0.9.0 API / JSON report),
 * built from the editor's ValidationError list. Shared by the library API
 * (api.ts) and the embedding protocol (src/embed/, v0.10.0).
 */
import type { ValidationError } from '../types/schema';
import type { DiagnosticCode, DiagnosticData } from '../types/diagnostic';
import type { CheckingLevel } from '../schema/schemaQuery';
import { summarizeErrors, type DiagnosticSource } from './corpus';

export type { DiagnosticCode, DiagnosticData };

/**
 * One problem or note. The fields of `DiagnosticData` (v0.12.0) say as data
 * what the English `message` says as text; see docs/diagnostics.md.
 */
export interface Diagnostic extends DiagnosticData {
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

const NAME_KEYS = ['code', 'element', 'parent', 'otherElement', 'attribute', 'value'] as const;
const LIST_KEYS = [
  'expectedElements',
  'missingElements',
  'expectedAttributes',
  'missingAttributes',
  'allowedValues',
] as const;

/**
 * Copies the data fields that are there. Lists are copied once and frozen:
 * they come from the schema's own tables or are shared by many diagnostics,
 * so a caller must not be able to change them — and sharing keeps a result
 * with 1,000 misplaced elements small.
 */
function copyData(from: ValidationError, to: Diagnostic, copies: Map<unknown, unknown>): void {
  const target = to as unknown as Record<string, unknown>;
  for (const key of NAME_KEYS) if (from[key] !== undefined) target[key] = from[key];
  for (const key of LIST_KEYS) {
    const list = from[key] as readonly (string | readonly string[])[] | undefined;
    if (!list) continue;
    if (!copies.has(list))
      copies.set(
        list,
        Object.freeze(list.map((x) => (typeof x === 'string' ? x : Object.freeze([...x])))),
      );
    target[key] = copies.get(list);
  }
  if (from.allowedValuesOpen) to.allowedValuesOpen = true;
}

export function toDiagnostics(
  errors: readonly ValidationError[],
  sources: readonly DiagnosticSource[],
) {
  const copies = new Map<unknown, unknown>();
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
    copyData(e, d, copies);
    return d;
  });
}

export function toResult(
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
