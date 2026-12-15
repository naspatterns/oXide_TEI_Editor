import { useCallback } from 'react';
import { useWorkspace } from '../../store/useWorkspace';
import { useEditor } from '../../store/useEditor';
import { useBatchValidation } from '../../hooks/useBatchValidation';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { useToast } from '../Toast/useToast';
import type { BatchFileResult } from '../../file/batchValidation';
import type { ValidationError } from '../../types/schema';
import { GroupedDiagnosticList } from '../Diagnostics/GroupedDiagnosticList';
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
  const { goToLine } = useEditor();
  const { openFileHandle } = useSchemaIntake();
  const toast = useToast();
  const runBatch = useBatchValidation();

  const handleDiagnosticClick = useCallback(
    async (result: BatchFileResult, error: ValidationError) => {
      const node = findFileNode(result.path);
      if (!node || node.type !== 'file') {
        toast.warning(`${result.path} is no longer in the open folder — refresh the file tree or validate again.`, 8000);
        return;
      }

      try {
        // An already-open (possibly dirty) tab on the same file is simply
        // activated — its content is NOT overwritten.
        const outcome = await openFileHandle(node.handle as FileSystemFileHandle, { filePath: result.path });
        if (outcome === 'schema') return;
      } catch (err) {
        toast.error(`Could not open ${result.path}: ${err instanceof Error ? err.message : 'unknown error'}`, 8000);
        return;
      }

      // The editor remounts asynchronously when a new tab opens, and
      // goToLine targets the live view ref. Navigate once quickly (covers
      // the already-open case) and once after the remount settles.
      setTimeout(() => goToLine(error.line), 50);
      setTimeout(() => goToLine(error.line), 400);
    },
    [findFileNode, openFileHandle, goToLine, toast],
  );

  const hasWorkspace = state.rootHandle !== null;
  const results = batch.results;
  const dirtyResults = results?.filter(r => r.errors.length > 0) ?? [];
  const totalErrors = results?.reduce((n, r) => n + r.errorCount, 0) ?? 0;
  const totalWarnings = results?.reduce((n, r) => n + r.warningCount, 0) ?? 0;

  return (
    <div className="problems-panel">
      <div className="problems-header">
        <span className="problems-title">Problems</span>
        <button
          className="problems-run-btn"
          onClick={() => void runBatch()}
          disabled={!hasWorkspace || batch.running}
          title={hasWorkspace ? 'Validate every XML file in the workspace' : 'Open a project folder first'}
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
          Run “Validate workspace” to check every XML file against its schema
          and the active Schematron rules.
        </div>
      )}

      {results !== null && !batch.running && (
        <>
          {batch.cancelled && (
            <div className="problems-partial" role="status">
              Cancelled — partial results: only {results.length} of {batch.total} file{batch.total === 1 ? '' : 's'} were checked.
            </div>
          )}
          <div className="problems-summary">
            {results.length} file{results.length === 1 ? '' : 's'} checked
            {batch.skipped > 0 && ` (${batch.skipped} schema file${batch.skipped === 1 ? '' : 's'} skipped)`} ·{' '}
            <span className="problems-count-error">{totalErrors} error{totalErrors === 1 ? '' : 's'}</span> ·{' '}
            <span className="problems-count-warning">{totalWarnings} warning{totalWarnings === 1 ? '' : 's'}</span>
          </div>

          {dirtyResults.length === 0 ? (
            <div className="problems-clean">
              {batch.cancelled ? 'No problems in the files checked so far' : '✓ All files valid'}
            </div>
          ) : (
            <div className="problems-list">
              {dirtyResults.map(result => (
                <div key={result.path} className="problems-file">
                  <div className="problems-file-header" title={result.path}>
                    <span className="problems-file-name">{result.fileName}</span>
                    <span className="problems-file-schema">{result.schemaId}</span>
                    <span className="problems-file-counts">
                      {result.errorCount > 0 && <span className="problems-count-error">{result.errorCount}✕</span>}
                      {result.warningCount > 0 && <span className="problems-count-warning">{result.warningCount}⚠</span>}
                    </span>
                  </div>
                  {/* Same kind once with a count, expandable (v0.5.2) */}
                  <GroupedDiagnosticList
                    errors={result.errors}
                    onSelect={(error) => void handleDiagnosticClick(result, error)}
                    label={`Problems in ${result.fileName}`}
                    formatLocation={(error) => `:${error.line}`}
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
