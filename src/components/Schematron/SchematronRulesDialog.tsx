import { useId, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useSchematronStatus } from '../../hooks/useSchematronStatus';
import { loadXPath2Engine } from '../../schema/xpath2Engine';
import type { ValidationError } from '../../types/schema';
import { formatRuleSetCounts, ruleSetLabel, semanticsLabel } from '../../utils/schematronLabels';
import './SchematronRulesDialog.css';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 'skipped' notices of the active document (checks that failed on it). */
  documentNotices?: readonly ValidationError[];
}

/**
 * Which Schematron rules run, which are skipped and why (v0.7.0). Opened
 * from the status bar, the toolbar and the Problems panel; the counts come
 * from useSchematronStatus, so they match every other place.
 */
export function SchematronRulesDialog({ open, onClose, documentNotices = [] }: Props) {
  const dialogRef = useDialogFocus(open, onClose);
  const titleId = useId();
  const { ruleSets, engine } = useSchematronStatus();
  const [retrying, setRetrying] = useState(false);
  if (!open) return null;

  const retry = async () => {
    setRetrying(true);
    try {
      await loadXPath2Engine({ retry: true });
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="alert-dialog schematron-rules-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="schematron-rules-dialog"
      >
        <h2 id={titleId} className="dialog-title">
          Schematron rules
        </h2>
        {ruleSets.length === 0 ? (
          <p className="schematron-rules-empty">No Schematron rules apply to this document.</p>
        ) : (
          ruleSets.map((set) => (
            <section
              key={set.source}
              className="schematron-rules-set"
              data-testid={`rule-set-${set.source}`}
            >
              <h3 className="schematron-rules-name">
                {ruleSetLabel(set)}
                {!set.enabled && <span className="schematron-rules-off"> — turned off</span>}
              </h3>
              <p className="schematron-rules-meta">
                <span data-testid="rule-set-counts">{formatRuleSetCounts(set.summary)}</span>
                {' · '}
                {semanticsLabel(set.summary)}
                {set.schema.phase && ` · phase "${set.schema.phase}"`}
              </p>
              {set.summary.needsXPath2 && (
                <p className="schematron-rules-engine" data-testid="xpath2-engine-status">
                  {set.summary.engineStatus === 'ready' && 'XPath 2.0 engine loaded.'}
                  {set.summary.engineStatus === 'loading' &&
                    `Loading the XPath 2.0 engine… (${set.summary.pending} check${set.summary.pending === 1 ? '' : 's'} wait for it)`}
                  {set.summary.engineStatus === 'failed' && (
                    <>
                      The XPath 2.0 engine could not be loaded ({engine.error ?? 'unknown error'}).{' '}
                      <button
                        type="button"
                        className="schematron-rules-retry"
                        onClick={() => void retry()}
                        disabled={retrying}
                      >
                        {retrying ? 'Retrying…' : 'Retry'}
                      </button>
                    </>
                  )}
                </p>
              )}
              {set.summary.skips.length > 0 && (
                <ul
                  className="schematron-rules-skips"
                  aria-label={`Skipped checks of ${ruleSetLabel(set)}`}
                >
                  {set.summary.skips.map((skip, i) => (
                    <li key={i} className="schematron-rules-skip" data-testid="schematron-skip">
                      <span className="schematron-rules-where">{skip.where}</span>
                      <span className="schematron-rules-reason">
                        {skip.count > 0
                          ? `${skip.count} check${skip.count === 1 ? '' : 's'}: `
                          : ''}
                        {skip.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))
        )}
        {documentNotices.length > 0 && (
          <section className="schematron-rules-set" data-testid="schematron-document-skips">
            <h3 className="schematron-rules-name">On this document</h3>
            <ul className="schematron-rules-skips">
              {documentNotices.map((n, i) => (
                <li key={i} className="schematron-rules-skip">
                  <span className="schematron-rules-reason">
                    {n.message.replace(/^\[Schematron\] /, '')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="schematron-rules-note">
          Skipped checks are never reported as errors: a document can still break a rule that was
          skipped.
        </p>
        <div className="dialog-actions">
          <button type="button" data-autofocus className="dialog-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
