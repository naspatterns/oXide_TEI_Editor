import { useCallback } from 'react';
import { useWorkspace } from '../../store/useWorkspace';
import { useBatchValidation } from '../../hooks/useBatchValidation';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { useToast } from '../Toast/useToast';
import { countCheckingLevels, type BatchFileResult } from '../../file/batchValidation';
import { CHECKING_LEVEL_LABEL, type CheckingLevel } from '../../schema/schemaQuery';
import type { ValidationError } from '../../types/schema';
import { GroupedDiagnosticList } from '../Diagnostics/GroupedDiagnosticList';
import { SchematronCountsButton } from '../Schematron/SchematronCountsButton';
import './ProblemsPanel.css';

/**
 * Corpus-wide validation results (P2 batch validation).
 *
 * "Validate workspace" runs every XML file in the tree through the same
 * schema (+ Schematron) validators the editor uses live; results group by
 * file, identical kinds within a file group once with a count, and a click
 * opens the file (deduped by path) at the offending line.
 */
export function ProblemsPanel() {
  const { state, batch, findFileNode, cancelBatch } = useWorkspace();
  const { openFileHandle } = useSchemaIntake();
  const toast = useToast();
  const runBatch = useBatchValidation();

  const handleDiagnosticClick = useCallback(
    async (result: BatchFileResult, error: ValidationError) => {
      const node = findFileNode(result.path);
      if (!node || node.type !== 'file') {
        toast.warning(
          `${result.path} is no longer in the open folder — refresh the file tree or validate again.`,
          8000,
        );
        return;
      }

      try {
        // An already-open (possibly dirty) tab on the same file is simply
        // activated — its content is NOT overwritten. The place is shown by
        // that document's editor once its view exists (a reveal request,
        // v0.7.1 — it used to be two blind timers).
        await openFileHandle(node.handle as FileSystemFileHandle, {
          filePath: result.path,
          reveal: { line: error.line, column: error.column },
        });
      } catch (err) {
        toast.error(
          `Could not open ${result.path}: ${err instanceof Error ? err.message : 'unknown error'}`,
          8000,
        );
      }
    },
    [findFileNode, openFileHandle, toast],
  );

  const hasWorkspace = state.rootHandle !== null;
  const results = batch.results;
  // 'skipped' notices (Schematron checks that could not run, v0.7.0) are not
  // problems: a file with only those is clean, and they are counted apart.
  const dirtyResults = results?.filter((r) => r.errors.some((e) => e.notice !== 'skipped')) ?? [];
  // Reference warnings (v0.8.0) are advisory: files with only those are
  // listed, but the corpus can still be "all valid".
  const invalidResults = dirtyResults.filter((r) =>
    r.errors.some((e) => e.notice !== 'skipped' && !e.advisory),
  );
  const totalReferenceWarnings =
    results?.reduce((n, r) => n + (r.referenceWarningCount ?? 0), 0) ?? 0;
  const skippedFiles = results?.filter((r) => (r.skippedChecks ?? 0) > 0) ?? [];
  const totalSkippedChecks = skippedFiles.reduce((n, r) => n + (r.skippedChecks ?? 0), 0);
  const totalErrors = results?.reduce((n, r) => n + r.errorCount, 0) ?? 0;
  const totalWarnings = results?.reduce((n, r) => n + r.warningCount, 0) ?? 0;
  // v0.6.3: "all valid" only when EVERY file got the full grammar check.
  const levels = results ? countCheckingLevels(results) : null;
  const partiallyChecked = levels ? results!.length - levels.full : 0;
  const levelBreakdown = levels
    ? (['full', 'limited', 'basic', 'none'] as CheckingLevel[])
        .filter((l) => levels[l] > 0)
        .map((l) => `${levels[l]} ${CHECKING_LEVEL_LABEL[l]}`)
        .join(', ')
    : '';

  return (
    <div className="problems-panel">
      <div className="problems-header">
        <span className="problems-title">Problems</span>
        <button
          className="problems-run-btn"
          onClick={() => void runBatch()}
          disabled={!hasWorkspace || batch.running}
          title={
            hasWorkspace
              ? 'Validate every XML file in the workspace'
              : 'Open a project folder first'
          }
        >
          {batch.running ? `Validating… ${batch.done}/${batch.total}` : 'Validate workspace'}
        </button>
        {batch.running && (
          <button
            className="problems-run-btn problems-cancel-btn"
            onClick={cancelBatch}
            aria-label="Cancel workspace validation"
          >
            Cancel
          </button>
        )}
      </div>

      {!hasWorkspace && (
        <div className="problems-empty">Open a project folder to validate the whole corpus.</div>
      )}

      {hasWorkspace && !batch.running && results === null && (
        <div className="problems-empty">
          Run “Validate workspace” to check every XML file against its schema and the active
          Schematron rules.
        </div>
      )}

      {results !== null && !batch.running && (
        <>
          {batch.cancelled && (
            <div className="problems-partial" role="status">
              Cancelled — partial results: only {results.length} of {batch.total} file
              {batch.total === 1 ? '' : 's'} were checked.
            </div>
          )}
          <div className="problems-summary">
            {results.length} file{results.length === 1 ? '' : 's'} checked
            {batch.skipped > 0 &&
              ` (${batch.skipped} schema file${batch.skipped === 1 ? '' : 's'} skipped)`}{' '}
            ·{' '}
            <span className="problems-count-error">
              {totalErrors} error{totalErrors === 1 ? '' : 's'}
            </span>{' '}
            ·{' '}
            <span className="problems-count-warning">
              {totalWarnings} warning{totalWarnings === 1 ? '' : 's'}
            </span>
            {totalReferenceWarnings > 0 && (
              <>
                {' · '}
                <span className="problems-count-warning" data-testid="problems-reference-count">
                  {totalReferenceWarnings} reference warning
                  {totalReferenceWarnings === 1 ? '' : 's'}
                </span>
              </>
            )}
          </div>
          <div className="problems-levels" data-testid="problems-schematron">
            <SchematronCountsButton testId="problems-schematron-counts" />
            {totalSkippedChecks > 0 &&
              ` ${totalSkippedChecks} Schematron check${totalSkippedChecks === 1 ? '' : 's'} could not be evaluated in ${skippedFiles.length} file${skippedFiles.length === 1 ? '' : 's'} (not counted as problems).`}
          </div>
          {partiallyChecked > 0 && (
            <div className="problems-levels" data-testid="problems-levels">
              Checking: {levelBreakdown}. Files checked without the full grammar can still contain
              errors.
            </div>
          )}

          {invalidResults.length === 0 && (
            <div className="problems-clean">
              {batch.cancelled
                ? 'No problems in the files checked so far'
                : partiallyChecked === 0
                  ? '✓ All files valid'
                  : `No problems found — but only ${levels!.full} of ${results.length} file${results.length === 1 ? ' was' : 's were'} fully checked`}
              {totalReferenceWarnings > 0 && ' (reference warnings below)'}
            </div>
          )}
          {dirtyResults.length > 0 && (
            <div className="problems-list">
              {dirtyResults.map((result) => (
                <div key={result.path} className="problems-file">
                  <div className="problems-file-header" title={result.path}>
                    <span className="problems-file-name">{result.fileName}</span>
                    <span className="problems-file-schema">{result.schemaId}</span>
                    {result.checkingLevel !== 'full' && (
                      <span
                        className="problems-file-level"
                        title="How thoroughly this file was checked"
                      >
                        {CHECKING_LEVEL_LABEL[result.checkingLevel]}
                      </span>
                    )}
                    <span className="problems-file-counts">
                      {result.errorCount > 0 && (
                        <span className="problems-count-error">{result.errorCount}✕</span>
                      )}
                      {result.warningCount > 0 && (
                        <span className="problems-count-warning">{result.warningCount}⚠</span>
                      )}
                      {(result.referenceWarningCount ?? 0) > 0 && (
                        <span
                          className="problems-count-warning"
                          title="Reference warnings (pointers to no xml:id, malformed URIs)"
                        >
                          {result.referenceWarningCount} ref
                        </span>
                      )}
                      {(result.skippedChecks ?? 0) > 0 && (
                        <span
                          className="problems-file-level"
                          title="Schematron checks that could not be evaluated on this file"
                        >
                          {result.skippedChecks} not evaluated
                        </span>
                      )}
                    </span>
                  </div>
                  {/* Same kind once with a count, expandable (v0.5.2) */}
                  <GroupedDiagnosticList
                    errors={result.errors.filter((e) => e.notice !== 'skipped')}
                    onSelect={(error) => void handleDiagnosticClick(result, error)}
                    label={`Problems in ${result.fileName}`}
                    formatLocation={(error) => `:${error.line}:${error.column}`}
                    itemTitle={(error) => `${result.path}:${error.line}`}
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
