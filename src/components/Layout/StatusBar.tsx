import { useState, useCallback } from 'react';
import { useEditor } from '../../store/useEditor';
import { useActiveSchema } from '../../hooks/useActiveSchema';
import { useCursor } from '../../store/useCursor';
import { useSchema } from '../../store/useSchema';
import type { ValidationError } from '../../types/schema';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { builtinSchemaName, isCustomSchemaId } from '../../utils/schemaDetector';
import './StatusBar.css';

export function StatusBar() {
  const { state, scrollToLine, getActiveDocument } = useEditor();
  const schema = useActiveSchema();
  const { pickSchemaFile } = useSchemaIntake();
  // The document declares its own schema file, and that file is not loaded:
  // only well-formedness is being checked — say so instead of "Valid".
  const activeSchemaId = getActiveDocument()?.schemaId;
  const missingSchemaName = !schema && isCustomSchemaId(activeSchemaId) ? activeSchemaId!.replace(/^custom_/, '') : null;
  // A built-in schema that failed to load (e.g. TEI All offline): same
  // well-formedness-only state, plus a retry.
  const { schemaLoadErrors, ensureSchema } = useSchema();
  const failedSchemaId = activeSchemaId ?? 'tei_lite';
  const schemaLoadError = !schema && !missingSchemaName ? schemaLoadErrors[failedSchemaId] : undefined;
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
  // Cursor lives in its own context so typing/clicking does not re-render
  // every editor consumer. See C7 in CHANGELOG.
  const { line: cursorLine, column: cursorColumn } = useCursor();
  const [showErrorDialog, setShowErrorDialog] = useState(false);

  const errorCount = state.errors.length;

  const handleDoubleClick = useCallback(() => {
    if (errorCount > 0) {
      setShowErrorDialog(true);
    }
  }, [errorCount]);

  // Navigate to error line when clicked
  const handleErrorClick = useCallback((error: ValidationError) => {
    scrollToLine(error.line);
    setShowErrorDialog(false);
  }, [scrollToLine]);

  const closeDialog = useCallback(() => {
    setShowErrorDialog(false);
  }, []);

  return (
    <>
      <footer className="statusbar" role="status" aria-label="Editor status">
        <div className="statusbar-left" aria-live="polite">
          {state.isValidating ? (
            <span className="statusbar-validating" aria-busy="true">Validating...</span>
          ) : errorCount > 0 ? (
            <span
              className="statusbar-errors statusbar-errors-clickable"
              onClick={() => handleErrorClick(state.errors[0])}
              onDoubleClick={handleDoubleClick}
              title="Click to go to first error • Double-click to see all errors"
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && handleErrorClick(state.errors[0])}
              aria-label={`${errorCount} validation error${errorCount !== 1 ? 's' : ''}. Press Enter to go to first error.`}
            >
              {errorCount} error{errorCount !== 1 ? 's' : ''}: {state.errors[0]?.message}
            </span>
          ) : (
            notCheckedAgainstSchema ? (
              <span className="statusbar-wellformed" aria-label="Document is well-formed; schema not loaded">
                Well-formed (not checked against a schema)
              </span>
            ) : (
              <span className="statusbar-valid" aria-label="Document is valid">Valid</span>
            )
          )}
        </div>
        <div className="statusbar-center" aria-label="Current file">
          {state.fileName ?? 'Untitled'}
          {state.isDirty && ' *'}
        </div>
        <div className="statusbar-right">
          <span className="statusbar-cursor" aria-label={`Cursor at line ${cursorLine}, column ${cursorColumn}`}>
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
          {schema && (
            <span className="statusbar-schema" aria-label={`Schema: ${schema.name} with ${schema.elements.length} elements`}>
              {schema.name} ({schema.elements.length})
            </span>
          )}
        </div>
      </footer>

      {/* Error Details Dialog */}
      {showErrorDialog && (
        <div
          className="error-dialog-overlay"
          onClick={closeDialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="error-dialog-title"
        >
          <div className="error-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="error-dialog-header">
              <h3 id="error-dialog-title">Validation Errors ({errorCount})</h3>
              <button
                className="error-dialog-close"
                onClick={closeDialog}
                aria-label="Close error dialog"
              >
                ×
              </button>
            </div>
            <div className="error-dialog-content" role="list">
              {state.errors.map((error, idx) => (
                <div
                  key={idx}
                  className={`error-item error-item-${error.severity} error-item-clickable`}
                  onClick={() => handleErrorClick(error)}
                  onKeyDown={(e) => e.key === 'Enter' && handleErrorClick(error)}
                  title="Click to go to this line"
                  role="listitem"
                  tabIndex={0}
                >
                  <span className="error-icon" aria-hidden="true">
                    {error.severity === 'error' ? '❌' : '⚠️'}
                  </span>
                  <span className="error-location">
                    Ln {error.line}, Col {error.column}
                  </span>
                  <span className="error-message">{error.message}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
