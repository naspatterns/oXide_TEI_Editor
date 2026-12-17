import { linter, type Diagnostic } from '@codemirror/lint';
import { localizeDiagnostic } from '../../i18n/diagnosticText';
import { currentLocale } from '../../i18n/translate';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SchemaInfo } from '../../types/schema';
import type { ValidationError } from '../../types/schema';
import { validateXml } from '../../schema/xmlValidator';
import {
  isSchematronReady,
  prepareSchematron,
  validateSchematron,
  type SchematronSchema,
} from '../../schema/schematron';
import { getActiveEmbeddedRules } from '../../schema/schemaQuery';

/**
 * Creates a CodeMirror 6 linter extension that validates XML against
 * the loaded TEI schema, plus the optional Schematron project-rules
 * layer (its diagnostics are simply concatenated — same ValidationError
 * shape, same StatusBar/scrollbar plumbing).
 *
 * CM6's linter API provides:
 * - Debouncing (delay option)
 * - Inline underline markers
 * - Gutter error indicators (via lintGutter() in extensions.ts)
 * - Tooltip on hover over errors
 */
export interface LintOptions {
  /**
   * Reference checks (v0.8.0): advisory warnings for "#id" pointers that
   * name no ID and certainly-malformed URIs (settings: referenceChecks).
   */
  references?: boolean;
}

/**
 * One lint pass over `doc` (v0.7.1): the schema check, then the rules the
 * schema embeds, then the project's Schematron — the same composition as
 * before, but the text is parsed ONCE and that DOM is shared by the
 * well-formedness check and every Schematron set (it was parsed up to three
 * times per pass). Diagnostics are identical.
 */
export function lintDocument(
  doc: string,
  schema: SchemaInfo | null,
  schematron?: SchematronSchema | null,
  options: LintOptions = {},
): ValidationError[] {
  const parsed = new DOMParser().parseFromString(doc, 'application/xml');
  const errors = validateXml(doc, schema, { parsed, references: options.references === true });
  // Rules the schema itself embeds (ODD constraints), then the project's.
  const embedded = getActiveEmbeddedRules(schema);
  if (embedded) {
    errors.push(...validateSchematron(doc, embedded, parsed));
  }
  if (schematron) {
    errors.push(...validateSchematron(doc, schematron, parsed));
  }
  return errors;
}

export function createValidationLinter(
  schema: SchemaInfo | null,
  onErrors?: (errors: ValidationError[], view: EditorView) => void,
  schematron?: SchematronSchema | null,
  options: LintOptions = {},
): Extension {
  const run = (view: EditorView): Diagnostic[] => {
    const errors = lintDocument(view.state.doc.toString(), schema, schematron, options);

    // Report errors to parent (for StatusBar) — with the view, so they reach
    // the document this view shows (v0.7.1).
    onErrors?.(errors, view);

    // Convert ValidationError[] to CM6 Diagnostic[]. A 'limited' or
    // 'skipped' notice is about the check, not a place in the text: the
    // status bar shows it.
    return errors
      .filter((err) => err.notice !== 'limited' && err.notice !== 'skipped')
      .map((err) => validationErrorToDiagnostic(err, view.state.doc))
      .filter((d): d is Diagnostic => d !== null);
  };

  return linter(
    (view) => {
      // A rule set that needs the XPath 2.0 engine waits for its (lazy)
      // chunk once; every later pass is synchronous again (v0.7.0).
      const sets = [getActiveEmbeddedRules(schema), schematron];
      if (sets.every((s) => isSchematronReady(s))) return run(view);
      const startDoc = view.state.doc;
      return Promise.all(sets.map((s) => prepareSchematron(s))).then(() =>
        // The document changed meanwhile: CodeMirror drops this result and
        // the next pass reports.
        view.state.doc === startDoc ? run(view) : [],
      );
    },
    {
      delay: 500,
    },
  );
}

/** Convert a ValidationError (line/col based) to a CM6 Diagnostic (offset based) */
function validationErrorToDiagnostic(
  error: ValidationError,
  doc: { line: (n: number) => { from: number; to: number }; lines: number },
): Diagnostic | null {
  // Clamp line to valid range
  const lineNum = Math.max(1, Math.min(error.line, doc.lines));
  const lineInfo = doc.line(lineNum);

  const from = lineInfo.from + Math.max(0, error.column - 1);
  // Highlight to end of line or end position
  const to = error.endColumn
    ? lineInfo.from + Math.max(0, error.endColumn - 1)
    : Math.min(from + 20, lineInfo.to); // Highlight ~20 chars by default

  if (from > lineInfo.to) return null;

  return {
    from: Math.min(from, lineInfo.to),
    to: Math.min(to, lineInfo.to),
    severity: error.severity === 'error' ? 'error' : 'warning',
    // Shown in the UI language; the errors handed to `onErrors` (status
    // bar, problems list, embedding host) keep the validator's English.
    message: localizeDiagnostic(currentLocale(), error.message),
  };
}
