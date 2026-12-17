import { useId, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useSchematronStatus } from '../../hooks/useSchematronStatus';
import { loadXPath2Engine } from '../../schema/xpath2Engine';
import type { ValidationError } from '../../types/schema';
import {
  localizedRuleSetCounts,
  localizedRuleSetLabel,
  localizedSemanticsLabel,
} from '../../utils/schematronLabels';
import { useT } from '../../i18n/i18n';
import { useDiagnosticText } from '../../i18n/diagnosticText';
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
  const t = useT();
  const diag = useDiagnosticText();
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
          {t('panels.rules.title')}
        </h2>
        {ruleSets.length === 0 ? (
          <p className="schematron-rules-empty">{t('panels.rules.none')}</p>
        ) : (
          ruleSets.map((set) => (
            <section
              key={set.source}
              className="schematron-rules-set"
              data-testid={`rule-set-${set.source}`}
            >
              <h3 className="schematron-rules-name">
                {localizedRuleSetLabel(t, set)}
                {!set.enabled && (
                  <span className="schematron-rules-off">{t('panels.rules.turnedOff')}</span>
                )}
              </h3>
              <p className="schematron-rules-meta">
                <span data-testid="rule-set-counts">{localizedRuleSetCounts(t, set.summary)}</span>
                {' · '}
                {localizedSemanticsLabel(t, set.summary)}
                {set.schema.phase && t('panels.rules.phase', set.schema.phase)}
              </p>
              {set.summary.needsXPath2 && (
                <p className="schematron-rules-engine" data-testid="xpath2-engine-status">
                  {set.summary.engineStatus === 'ready' && t('panels.rules.engineLoaded')}
                  {set.summary.engineStatus === 'loading' &&
                    t('panels.rules.engineLoading', set.summary.pending)}
                  {set.summary.engineStatus === 'failed' && (
                    <>
                      {t('panels.rules.engineFailed', engine.error ?? t('intake.unknownError'))}{' '}
                      <button
                        type="button"
                        className="schematron-rules-retry"
                        onClick={() => void retry()}
                        disabled={retrying}
                      >
                        {retrying ? t('panels.rules.retrying') : t('panels.rules.retry')}
                      </button>
                    </>
                  )}
                </p>
              )}
              {set.summary.skips.length > 0 && (
                <ul
                  className="schematron-rules-skips"
                  aria-label={t('panels.rules.skipsOf', localizedRuleSetLabel(t, set))}
                >
                  {set.summary.skips.map((skip, i) => (
                    <li key={i} className="schematron-rules-skip" data-testid="schematron-skip">
                      <span className="schematron-rules-where">{skip.where}</span>
                      <span className="schematron-rules-reason">
                        {skip.count > 0 ? t('panels.rules.checks', skip.count) : ''}
                        {diag(skip.reason)}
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
            <h3 className="schematron-rules-name">{t('panels.rules.onDocument')}</h3>
            <ul className="schematron-rules-skips">
              {documentNotices.map((n, i) => (
                <li key={i} className="schematron-rules-skip">
                  <span className="schematron-rules-reason">
                    {diag(n.message).replace(/^\[Schematron\] /, '')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="schematron-rules-note">{t('panels.rules.note')}</p>
        <div className="dialog-actions">
          <button type="button" data-autofocus className="dialog-primary" onClick={onClose}>
            {t('panels.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
