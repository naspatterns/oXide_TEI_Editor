import { useCallback } from 'react';
import { useWorkspace } from '../../store/useWorkspace';
import { useBatchValidation } from '../../hooks/useBatchValidation';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { useToast } from '../Toast/useToast';
import { countCheckingLevels, type BatchFileResult } from '../../file/batchValidation';
import type { CheckingLevel } from '../../schema/schemaQuery';
import type { ValidationError } from '../../types/schema';
import { GroupedDiagnosticList } from '../Diagnostics/GroupedDiagnosticList';
import { SchematronCountsButton } from '../Schematron/SchematronCountsButton';
import { useT } from '../../i18n/i18n';
import './ProblemsPanel.css';

type Translate = ReturnType<typeof useT>;

/** The UI's name of a checking level (schemaQuery's English labels stay for other uses). */
function levelLabel(t: Translate, level: CheckingLevel): string {
  switch (level) {
    case 'full':
      return t('panels.level.full');
    case 'limited':
      return t('panels.level.limited');
    case 'basic':
      return t('panels.level.basic');
    case 'none':
      return t('panels.level.none');
  }
}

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
  const t = useT();

  const handleDiagnosticClick = useCallback(
    async (result: BatchFileResult, error: ValidationError) => {
      const node = findFileNode(result.path);
      if (!node || node.type !== 'file') {
        toast.warning(t('panels.problems.gone', result.path), 8000);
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
          t(
            'panels.problems.openFailed',
            result.path,
            err instanceof Error ? err.message : t('intake.unknownError'),
          ),
          8000,
        );
      }
    },
    [findFileNode, openFileHandle, toast, t],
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
        .map((l) => t('panels.problems.levelCount', levels[l], levelLabel(t, l)))
        .join(', ')
    : '';

  return (
    <div className="problems-panel">
      <div className="problems-header">
        <span className="problems-title">{t('panels.problems')}</span>
        <button
          className="problems-run-btn"
          onClick={() => void runBatch()}
          disabled={!hasWorkspace || batch.running}
          title={hasWorkspace ? t('panels.problems.runTitle') : t('panels.problems.needsFolder')}
        >
          {batch.running
            ? t('panels.problems.validating', batch.done, batch.total)
            : t('panels.problems.validate')}
        </button>
        {batch.running && (
          <button
            className="problems-run-btn problems-cancel-btn"
            onClick={cancelBatch}
            aria-label={t('panels.problems.cancelAria')}
          >
            {t('panels.cancel')}
          </button>
        )}
      </div>

      {!hasWorkspace && <div className="problems-empty">{t('panels.problems.noFolder')}</div>}

      {hasWorkspace && !batch.running && results === null && (
        <div className="problems-empty">{t('panels.problems.intro')}</div>
      )}

      {results !== null && !batch.running && (
        <>
          {batch.cancelled && (
            <div className="problems-partial" role="status">
              {t('panels.problems.cancelled', results.length, batch.total)}
            </div>
          )}
          <div className="problems-summary">
            {t('panels.problems.filesChecked', results.length)}
            {batch.skipped > 0 && t('panels.problems.schemaFilesSkipped', batch.skipped)} ·{' '}
            <span className="problems-count-error">{t('panels.errors', totalErrors)}</span> ·{' '}
            <span className="problems-count-warning">{t('panels.warnings', totalWarnings)}</span>
            {totalReferenceWarnings > 0 && (
              <>
                {' · '}
                <span className="problems-count-warning" data-testid="problems-reference-count">
                  {t('panels.referenceWarnings', totalReferenceWarnings)}
                </span>
              </>
            )}
          </div>
          <div className="problems-levels" data-testid="problems-schematron">
            <SchematronCountsButton testId="problems-schematron-counts" />
            {totalSkippedChecks > 0 &&
              ` ${t('panels.problems.schematronSkipped', totalSkippedChecks, skippedFiles.length)}`}
          </div>
          {partiallyChecked > 0 && (
            <div className="problems-levels" data-testid="problems-levels">
              {t('panels.problems.levels', levelBreakdown)}
            </div>
          )}

          {invalidResults.length === 0 && (
            <div className="problems-clean">
              {batch.cancelled
                ? t('panels.problems.cleanSoFar')
                : partiallyChecked === 0
                  ? t('panels.problems.allValid')
                  : t('panels.problems.cleanPartial', levels!.full, results.length)}
              {totalReferenceWarnings > 0 && t('panels.problems.refsBelow')}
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
                      <span className="problems-file-level" title={t('panels.problems.levelTitle')}>
                        {levelLabel(t, result.checkingLevel)}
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
                          title={t('panels.problems.refTitle')}
                        >
                          {t('panels.problems.refCount', result.referenceWarningCount ?? 0)}
                        </span>
                      )}
                      {(result.skippedChecks ?? 0) > 0 && (
                        <span
                          className="problems-file-level"
                          title={t('panels.problems.skippedTitle')}
                        >
                          {t('panels.problems.notEvaluated', result.skippedChecks ?? 0)}
                        </span>
                      )}
                    </span>
                  </div>
                  {/* Same kind once with a count, expandable (v0.5.2) */}
                  <GroupedDiagnosticList
                    errors={result.errors.filter((e) => e.notice !== 'skipped')}
                    onSelect={(error) => void handleDiagnosticClick(result, error)}
                    label={t('panels.problems.listLabel', result.fileName)}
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
