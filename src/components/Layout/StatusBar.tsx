import { useState, useCallback, useEffect, useId, useMemo } from 'react';
import { useEditor } from '../../store/useEditor';
import { useActiveSchema } from '../../hooks/useActiveSchema';
import { useCursor } from '../../store/useCursor';
import { useSchema } from '../../store/useSchema';
import type { ValidationError } from '../../types/schema';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { builtinSchemaName, isCustomSchemaId, isBuiltinSchemaId } from '../../utils/schemaDetector';
import { builtinSchemasIncluded } from '../../schema/buildFlags';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { GroupedDiagnosticList } from '../Diagnostics/GroupedDiagnosticList';
import { groupDiagnostics } from '../../utils/diagnosticGroups';
import { checkingLevelForDiagnostics } from '../../schema/schemaQuery';
import { SchematronCountsButton } from '../Schematron/SchematronCountsButton';
import { OPEN_PROBLEMS_EVENT } from '../../utils/appShortcuts';
import { useT } from '../../i18n/i18n';
import { useDiagnosticText } from '../../i18n/diagnosticText';
import { usePendingWrites } from '../../file/pendingWrites';
import './StatusBar.css';

/**
 * `showBar: false` (v0.11.0, an embedding page hides the bar): only the
 * problems dialog remains, reachable with its keyboard shortcut.
 */
export function StatusBar({ showBar = true }: { showBar?: boolean } = {}) {
  const { state, scrollToLine, getActiveDocument } = useEditor();
  const t = useT();
  // v0.10.1: a schema still being written to browser storage.
  const pendingWrites = usePendingWrites();
  const diag = useDiagnosticText();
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
  // Texts of the schema buttons, made here: the React compiler assumes a
  // call may mutate its arguments, and calling `t` with these values in the
  // JSX (after the callbacks below) defeats their memoization.
  const missingLabels = missingSchemaName
    ? {
        title: t('panels.status.missingTitle', missingSchemaName),
        text: t('panels.status.missing', missingSchemaName),
      }
    : null;
  const loadFailedLabels = {
    title: t('panels.status.loadFailedTitle', failedSchemaName, schemaLoadError ?? ''),
    loading: t('panels.status.loadingNamed', failedSchemaName),
    text: t('panels.status.loadFailed', failedSchemaName),
  };
  const [retrying, setRetrying] = useState(false);
  const retrySchemaLoad = useCallback(async () => {
    setRetrying(true);
    try {
      await ensureSchema(failedSchemaId);
    } finally {
      setRetrying(false);
    }
  }, [ensureSchema, failedSchemaId]);
  // The slim embed build has no built-in schemas (v0.11.1): well-formedness
  // only, said as such (not "loading" for ever).
  const builtinLeftOut = !schema && isBuiltinSchemaId(failedSchemaId) && !builtinSchemasIncluded();
  const notCheckedAgainstSchema =
    missingSchemaName !== null || schemaLoadError !== undefined || builtinLeftOut;
  // No schema yet, and it neither failed nor is missing: still loading.
  const schemaPending = !schema && !notCheckedAgainstSchema;
  // No schema declared: TEI Lite is ASSUMED — say so (v0.6.3).
  const assumedSchema = activeDocument?.schemaSource === 'default';
  // Supplied by the embedding page (v0.11.0): it wins over the declaration.
  const hostSchema = activeDocument?.schemaSource === 'host';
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
      {showBar && (
        <footer className="statusbar" role="status" aria-label={t('panels.status.label')}>
          <div className="statusbar-left" aria-live="polite">
            {errorCount > 0 ? (
              <>
                <span
                  className="statusbar-errors statusbar-errors-clickable"
                  onClick={() => handleErrorClick(problems[0])}
                  onDoubleClick={handleDoubleClick}
                  title={t('panels.status.errorsTitle')}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && handleErrorClick(problems[0])}
                  aria-label={t('panels.status.errorsAria', errorCount, truncated)}
                >
                  {t(
                    'panels.status.errorsSummary',
                    countLabel,
                    errorCount,
                    diag(problems[0]?.message ?? ''),
                  )}
                </span>
                <button
                  type="button"
                  className="statusbar-errors-list"
                  onClick={() => setShowErrorDialog(true)}
                  aria-haspopup="dialog"
                  title={t('panels.status.showAllTitle')}
                  aria-label={t('panels.status.showAllAria', countLabel, errorCount, kindCount)}
                >
                  {t('panels.status.showAll', errorCount, kindCount)}
                </button>
              </>
            ) : schemaPending ? (
              <span
                className="statusbar-validating"
                data-testid="statusbar-verdict"
                data-level="pending"
              >
                {restoringCustom ? t('panels.status.restoring') : t('panels.status.loadingSchema')}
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
                {t('panels.status.checking')}
              </span>
            ) : notCheckedAgainstSchema || limitedNotice ? (
              <span
                className="statusbar-wellformed"
                data-testid="statusbar-verdict"
                data-level={level}
                aria-label={
                  limitedNotice && !notCheckedAgainstSchema
                    ? t('panels.status.wellFormedLimitedAria')
                    : t('panels.status.wellFormedNoSchemaAria')
                }
              >
                {limitedNotice && !notCheckedAgainstSchema
                  ? t('panels.status.wellFormedLimited')
                  : t('panels.status.wellFormedNoSchema')}
              </span>
            ) : level === 'full' ? (
              <span
                className="statusbar-valid"
                data-testid="statusbar-verdict"
                data-level="full"
                aria-label={t('panels.status.validAria')}
              >
                {t('panels.status.valid')}
              </span>
            ) : (
              // Checked, but not with the full grammar: never a plain "Valid".
              <span
                className="statusbar-wellformed"
                data-testid="statusbar-verdict"
                data-level={level}
                aria-label={t('panels.status.noErrorsAria', level === 'limited')}
                title={
                  level === 'limited'
                    ? t('panels.status.limitedTitle')
                    : t('panels.status.basicTitle')
                }
              >
                {t('panels.status.noErrors', level === 'limited')}
              </span>
            )}
          </div>
          <div className="statusbar-center" aria-label={t('panels.status.currentFile')}>
            {state.fileName ?? t('panels.status.untitled')}
            {state.isDirty && ' *'}
          </div>
          <div className="statusbar-right">
            <span
              className="statusbar-cursor"
              aria-label={t('panels.status.cursorAria', cursorLine, cursorColumn)}
            >
              {t('panels.lineColumn', cursorLine, cursorColumn)}
            </span>
            {missingLabels && (
              <button
                type="button"
                className="statusbar-schema statusbar-schema-missing"
                onClick={pickSchemaFile}
                title={missingLabels.title}
              >
                {missingLabels.text}
              </button>
            )}
            {builtinLeftOut && (
              <span
                className="statusbar-schema statusbar-schema-missing"
                data-testid="statusbar-not-in-build"
                title={t('panels.status.notInBuildTitle', failedSchemaName)}
              >
                {t('panels.status.notInBuild', failedSchemaName)}
              </span>
            )}
            {schemaLoadError !== undefined && (
              <button
                type="button"
                className="statusbar-schema statusbar-schema-missing"
                onClick={() => void retrySchemaLoad()}
                disabled={retrying}
                title={loadFailedLabels.title}
              >
                {retrying ? loadFailedLabels.loading : loadFailedLabels.text}
              </button>
            )}
            {grammarLoadError !== undefined && (
              <button
                type="button"
                className="statusbar-schema statusbar-schema-limited"
                onClick={() => void retrySchemaLoad()}
                disabled={retrying}
                title={t('panels.status.grammarFailedTitle', schema!.name, grammarLoadError)}
              >
                {retrying ? t('panels.status.loadingGrammar') : t('panels.status.grammarFailed')}
              </button>
            )}
            {limitedNotice && (
              <span
                className="statusbar-schema statusbar-schema-limited"
                title={diag(limitedNotice.message)}
                data-testid="statusbar-limited-document"
              >
                {t('panels.status.entitiesLimited')}
              </span>
            )}
            {referenceWarnings.length > 0 && (
              <button
                type="button"
                className="statusbar-schema statusbar-schema-references"
                data-testid="statusbar-references"
                onClick={() => setShowErrorDialog(true)}
                aria-haspopup="dialog"
                title={t('panels.status.referencesTitle')}
              >
                {t('panels.referenceWarnings', referenceWarnings.length)}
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
                aria-label={t(
                  'panels.status.schemaAria',
                  schema.name,
                  schema.elements.length,
                  assumedSchema,
                )}
                data-source={activeDocument?.schemaSource}
                title={
                  assumedSchema
                    ? t('panels.status.assumedTitle', schema.name)
                    : hostSchema
                      ? t('panels.status.hostSchemaTitle', schema.name)
                      : undefined
                }
              >
                {schema.name} ({schema.elements.length})
                {assumedSchema
                  ? t('panels.status.assumed')
                  : hostSchema
                    ? t('panels.status.hostSchema')
                    : ''}
              </span>
            )}
            {pendingWrites > 0 && (
              <span
                className="statusbar-schema"
                data-testid="storage-pending"
                title={t('shell.storagePendingTitle')}
              >
                {t('shell.storagePending')}
              </span>
            )}
            {basicChecking && (
              <span
                className="statusbar-schema statusbar-schema-basic"
                title={t('panels.status.basicCheckingTitle')}
              >
                {t('panels.status.basicChecking')}
              </span>
            )}
          </div>
        </footer>
      )}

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
                {t(
                  'panels.status.problemsHeading',
                  countLabel,
                  errorCount,
                  kindCount,
                  referenceWarnings.length,
                )}
              </h3>
              <button
                className="error-dialog-close"
                onClick={closeDialog}
                aria-label={t('panels.status.closeProblems')}
              >
                ×
              </button>
            </div>
            <div className="error-dialog-content">
              {listed.length === 0 ? (
                <p className="error-dialog-empty">
                  {state.isValidating
                    ? t('panels.status.notChecked')
                    : t('panels.status.noProblems')}
                </p>
              ) : (
                <GroupedDiagnosticList
                  errors={listed}
                  onSelect={handleErrorClick}
                  label={t('panels.status.problemsList')}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
