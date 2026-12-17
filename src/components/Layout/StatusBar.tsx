import { useState, useCallback, useEffect, useId, useMemo } from 'react';
import { useEditor } from '../../store/useEditor';
import { useActiveSchema } from '../../hooks/useActiveSchema';
import { useCursor } from '../../store/useCursor';
import { useSchema } from '../../store/useSchema';
import type { ValidationError } from '../../types/schema';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { builtinSchemaName, isCustomSchemaId } from '../../utils/schemaDetector';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { GroupedDiagnosticList } from '../Diagnostics/GroupedDiagnosticList';
import { groupDiagnostics } from '../../utils/diagnosticGroups';
import { checkingLevelForDiagnostics } from '../../schema/schemaQuery';
import { SchematronCountsButton } from '../Schematron/SchematronCountsButton';
import { OPEN_PROBLEMS_EVENT } from '../../utils/appShortcuts';
import './StatusBar.css';

export function StatusBar() {
  const { state, scrollToLine, getActiveDocument } = useEditor();
  const schema = useActiveSchema();
  const { pickSchemaFile } = useSchemaIntake();
  // The document declares its own schema file, and that file is not loaded:
  // only well-formedness is being checked — say so instead of "Valid".
  const activeDocument = getActiveDocument();
  const activeSchemaId = activeDocument?.schemaId;
  // A built-in schema that failed to load (e.g. TEI All offline): same
  // well-formedness-only state, plus a retry.
  const { schemaLoadErrors, ensureSchema, customSchemasRestored } = useSchema();
  // Schemas stored by earlier sessions are still being restored right after
  // start: a declared custom schema is then "loading", not "not loaded"
  // (v0.6.3 — the warning used to flash on every start).
  const restoringCustom = !schema && isCustomSchemaId(activeSchemaId) && !customSchemasRestored;
  const missingSchemaName =
    !schema && isCustomSchemaId(activeSchemaId) && customSchemasRestored
      ? activeSchemaId!.replace(/^custom_/, '')
      : null;
  const failedSchemaId = activeSchemaId ?? 'tei_lite';
  const schemaLoadError =
    !schema && !missingSchemaName ? schemaLoadErrors[failedSchemaId] : undefined;
  // A built-in schema that loaded WITHOUT its official grammar (the grammar
  // chunk failed to download): validated with the heuristic checks only.
  // The same retry reloads it; a success brings the grammar and a new
  // schema identity, so the editor re-validates.
  const grammarLoadError = schema?.grammarLoadError;
  // An uploaded schema whose grammar cannot be compiled (e.g. it includes
  // other files) is checked heuristically BY DESIGN — a neutral hint, not a
  // failure.
  const basicChecking =
    !!schema && !schema.grammar && !grammarLoadError && isCustomSchemaId(schema.id);
  const failedSchemaName = builtinSchemaName(failedSchemaId);
  const [retrying, setRetrying] = useState(false);
  const retrySchemaLoad = useCallback(async () => {
    setRetrying(true);
    try {
      await ensureSchema(failedSchemaId);
    } finally {
      setRetrying(false);
    }
  }, [ensureSchema, failedSchemaId]);
  const notCheckedAgainstSchema = missingSchemaName !== null || schemaLoadError !== undefined;
  // No schema yet, and it neither failed nor is missing: still loading.
  const schemaPending = !schema && !notCheckedAgainstSchema;
  // No schema declared: TEI Lite is ASSUMED — say so (v0.6.3).
  const assumedSchema = activeDocument?.schemaSource === 'default';
  // Cursor lives in its own context so typing/clicking does not re-render
  // every editor consumer. See C7 in CHANGELOG.
  const { line: cursorLine, column: cursorColumn } = useCursor();
  const [showErrorDialog, setShowErrorDialog] = useState(false);

  // Notes about the check itself (v0.6.1) are not problems in the document:
  // 'truncated' — only the first 1,000 problems are listed ("1000+");
  // 'limited' — the document was not checked against the schema.
  // Reference warnings (v0.8.0, `advisory`) are listed with the problems but
  // never change the verdict: a document with only those is still "Valid".
  const problems = useMemo(
    () => state.errors.filter((e) => !e.notice && !e.advisory),
    [state.errors],
  );
  const referenceWarnings = useMemo(
    () => state.errors.filter((e) => e.advisory === 'reference'),
    [state.errors],
  );
  const truncated =
    problems.length < state.errors.length && state.errors.some((e) => e.notice === 'truncated');
  const limitedNotice = state.errors.find((e) => e.notice === 'limited');
  // Schematron checks that could not be evaluated on this document (v0.7.0).
  const skippedNotices = useMemo(
    () => state.errors.filter((e) => e.notice === 'skipped'),
    [state.errors],
  );
  // The problems dialog lists places in the text; Schematron checks that could
  // not run are listed by the rules dialog instead (v0.7.0).
  const listed = useMemo(() => state.errors.filter((e) => e.notice !== 'skipped'), [state.errors]);
  const errorCount = problems.length;
  // What the verdict below is worth (v0.6.3): only a full check is "Valid".
  const level = checkingLevelForDiagnostics(schema, state.errors);
  const countLabel = truncated ? `${errorCount}+` : String(errorCount);
  // Only needed for the summary ("in N kinds"); grouping 1,000 is cheap.
  const kindCount = useMemo(
    () => (errorCount > 1 ? groupDiagnostics(problems).length : errorCount),
    [problems, errorCount],
  );

  const handleDoubleClick = useCallback(() => {
    if (state.errors.length > 0) {
      setShowErrorDialog(true);
    }
  }, [state.errors.length]);

  // Navigate to error line when clicked
  const handleErrorClick = useCallback(
    (error: ValidationError) => {
      scrollToLine(error.line, error.column);
      setShowErrorDialog(false);
    },
    [scrollToLine],
  );

  const closeDialog = useCallback(() => {
    setShowErrorDialog(false);
  }, []);
  // Mod+Shift+M / "Show All Problems" (v0.7.1): this grouped list replaces
  // CodeMirror's ungrouped lint panel.
  useEffect(() => {
    const open = () => setShowErrorDialog(true);
    window.addEventListener(OPEN_PROBLEMS_EVENT, open);
    return () => window.removeEventListener(OPEN_PROBLEMS_EVENT, open);
  }, []);
  const dialogRef = useDialogFocus(showErrorDialog, closeDialog);
  const dialogTitleId = useId();

  return (
    <>
      <footer className="statusbar" role="status" aria-label="Editor status">
        <div className="statusbar-left" aria-live="polite">
          {errorCount > 0 ? (
            <>
              <span
                className="statusbar-errors statusbar-errors-clickable"
                onClick={() => handleErrorClick(problems[0])}
                onDoubleClick={handleDoubleClick}
                title="Click to go to first error • Double-click to see all errors"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && handleErrorClick(problems[0])}
                aria-label={`${truncated ? 'More than ' : ''}${errorCount} validation error${errorCount !== 1 ? 's' : ''}. Press Enter to go to first error.`}
              >
                {countLabel} error{errorCount !== 1 ? 's' : ''}: {problems[0]?.message}
              </span>
              <button
                type="button"
                className="statusbar-errors-list"
                onClick={() => setShowErrorDialog(true)}
                aria-haspopup="dialog"
                title="Show all problems, grouped by kind"
                aria-label={`Show all ${countLabel} problem${errorCount !== 1 ? 's' : ''}${kindCount < errorCount ? ` (${kindCount} kind${kindCount !== 1 ? 's' : ''})` : ''}`}
              >
                {kindCount < errorCount
                  ? `All (${kindCount} kind${kindCount !== 1 ? 's' : ''})…`
                  : 'All…'}
              </button>
            </>
          ) : schemaPending ? (
            <span
              className="statusbar-validating"
              data-testid="statusbar-verdict"
              data-level="pending"
            >
              {restoringCustom ? 'Restoring stored schemas…' : 'Loading schema…'}
            </span>
          ) : state.isValidating ? (
            // No result for this document yet (v0.7.1): neutral — the verdicts
            // below ("Valid", "Well-formed…") need one. A new tab used to say
            // "Valid" for half a second before its first check.
            <span
              className="statusbar-validating"
              aria-busy="true"
              data-testid="statusbar-verdict"
              data-level="checking"
            >
              Checking…
            </span>
          ) : notCheckedAgainstSchema || limitedNotice ? (
            <span
              className="statusbar-wellformed"
              data-testid="statusbar-verdict"
              data-level={level}
              aria-label={
                limitedNotice && !notCheckedAgainstSchema
                  ? 'Document is well-formed; not checked against the schema'
                  : 'Document is well-formed; schema not loaded'
              }
            >
              {limitedNotice && !notCheckedAgainstSchema
                ? 'Well-formed (not checked against the schema)'
                : 'Well-formed (not checked against a schema)'}
            </span>
          ) : level === 'full' ? (
            <span
              className="statusbar-valid"
              data-testid="statusbar-verdict"
              data-level="full"
              aria-label="Document is valid"
            >
              Valid
            </span>
          ) : (
            // Checked, but not with the full grammar: never a plain "Valid".
            <span
              className="statusbar-wellformed"
              data-testid="statusbar-verdict"
              data-level={level}
              aria-label={`No errors found; ${level === 'limited' ? 'limited' : 'basic'} checking only`}
              title={
                level === 'limited'
                  ? 'The full grammar is not available, so simpler rules were used — some errors can be missed.'
                  : 'This schema has no usable grammar, so simpler rules were used — some errors can be missed.'
              }
            >
              No errors found ({level === 'limited' ? 'limited' : 'basic'} checking)
            </span>
          )}
        </div>
        <div className="statusbar-center" aria-label="Current file">
          {state.fileName ?? 'Untitled'}
          {state.isDirty && ' *'}
        </div>
        <div className="statusbar-right">
          <span
            className="statusbar-cursor"
            aria-label={`Cursor at line ${cursorLine}, column ${cursorColumn}`}
          >
            Ln {cursorLine}, Col {cursorColumn}
          </span>
          {missingSchemaName && (
            <button
              type="button"
              className="statusbar-schema statusbar-schema-missing"
              onClick={pickSchemaFile}
              title={`This document declares ${missingSchemaName}.rng, which is not loaded. Click to choose the file.`}
            >
              ⚠ {missingSchemaName}.rng not loaded — click to load
            </button>
          )}
          {schemaLoadError !== undefined && (
            <button
              type="button"
              className="statusbar-schema statusbar-schema-missing"
              onClick={() => void retrySchemaLoad()}
              disabled={retrying}
              title={`The ${failedSchemaName} schema could not be loaded (${schemaLoadError}). The document is only checked for well-formedness. Click to try again.`}
            >
              {retrying
                ? `Loading ${failedSchemaName}…`
                : `⚠ ${failedSchemaName} could not be loaded — click to retry`}
            </button>
          )}
          {grammarLoadError !== undefined && (
            <button
              type="button"
              className="statusbar-schema statusbar-schema-limited"
              onClick={() => void retrySchemaLoad()}
              disabled={retrying}
              title={`The full ${schema!.name} grammar could not be loaded (${grammarLoadError}). The document is checked with simpler rules that can miss some errors. Click to try again.`}
            >
              {retrying
                ? 'Loading the full grammar…'
                : 'Limited checking — full grammar could not be loaded (retry)'}
            </button>
          )}
          {limitedNotice && (
            <span
              className="statusbar-schema statusbar-schema-limited"
              title={limitedNotice.message}
              data-testid="statusbar-limited-document"
            >
              Limited checking — entities not expanded
            </span>
          )}
          {referenceWarnings.length > 0 && (
            <button
              type="button"
              className="statusbar-schema statusbar-schema-references"
              data-testid="statusbar-references"
              onClick={() => setShowErrorDialog(true)}
              aria-haspopup="dialog"
              title="Pointers (#id) that name no xml:id in this document, or malformed URIs. These are warnings, not validity errors. Turn the check off in View › Check References."
            >
              {referenceWarnings.length} reference warning
              {referenceWarnings.length === 1 ? '' : 's'}
            </button>
          )}
          <SchematronCountsButton
            documentNotices={skippedNotices}
            className="statusbar-schema"
            testId="statusbar-schematron"
          />
          {schema && (
            <span
              className={`statusbar-schema${assumedSchema ? ' statusbar-schema-assumed' : ''}`}
              data-testid="statusbar-schema"
              aria-label={`Schema: ${schema.name} with ${schema.elements.length} elements${assumedSchema ? ' (assumed: the document declares no schema)' : ''}`}
              title={
                assumedSchema
                  ? `The document declares no schema (no <?xml-model?>), so ${schema.name} is assumed. Choose a schema in the toolbar and use "Write to document" to declare it.`
                  : undefined
              }
            >
              {schema.name} ({schema.elements.length})
              {assumedSchema ? ' — assumed, none declared' : ''}
            </span>
          )}
          {basicChecking && (
            <span
              className="statusbar-schema statusbar-schema-basic"
              title="This schema could not be compiled into a full grammar (it uses a RELAX NG construct the editor does not support), so documents are checked with simpler rules."
            >
              basic checking
            </span>
          )}
        </div>
      </footer>

      {/* All problems of the active document, grouped by kind (v0.5.2) */}
      {showErrorDialog && (
        <div className="error-dialog-overlay" onClick={closeDialog}>
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="error-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
          >
            <div className="error-dialog-header">
              <h3 id={dialogTitleId}>
                Problems ({countLabel}
                {kindCount < errorCount ? ` in ${kindCount} kind${kindCount !== 1 ? 's' : ''}` : ''}
                )
                {referenceWarnings.length > 0 &&
                  ` · ${referenceWarnings.length} reference warning${referenceWarnings.length === 1 ? '' : 's'}`}
              </h3>
              <button
                className="error-dialog-close"
                onClick={closeDialog}
                aria-label="Close problems list"
              >
                ×
              </button>
            </div>
            <div className="error-dialog-content">
              {listed.length === 0 ? (
                <p className="error-dialog-empty">
                  {state.isValidating ? 'Not checked yet.' : 'No problems in this document.'}
                </p>
              ) : (
                <GroupedDiagnosticList
                  errors={listed}
                  onSelect={handleErrorClick}
                  label="Problems in this document"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
