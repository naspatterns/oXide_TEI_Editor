import { linter, type Diagnostic } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SchemaInfo } from '../../types/schema';
import type { ValidationError } from '../../types/schema';
import { validateXml } from '../../schema/xmlValidator';
import { isSchematronReady, prepareSchematron, validateSchematron, type SchematronSchema } from '../../schema/schematron';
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
export function createValidationLinter(
  schema: SchemaInfo | null,
  onErrors?: (errors: ValidationError[]) => void,
  schematron?: SchematronSchema | null,
): Extension {
  const run = (view: EditorView): Diagnostic[] => {
    const doc = view.state.doc.toString();
    const errors = validateXml(doc, schema);
    // Rules the schema itself embeds (ODD constraints), then the project's.
    const embedded = getActiveEmbeddedRules(schema);
    if (embedded) {
      errors.push(...validateSchematron(doc, embedded));
    }
    if (schematron) {
      errors.push(...validateSchematron(doc, schematron));
    }

    // Report errors to parent (for StatusBar)
    onErrors?.(errors);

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
    message: error.message,
  };
}
