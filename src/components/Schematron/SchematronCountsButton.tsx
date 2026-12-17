import { useState } from 'react';
import { useSchematronStatus } from '../../hooks/useSchematronStatus';
import type { ValidationError } from '../../types/schema';
import { localizedRuleSetCounts, totalCounts } from '../../utils/schematronLabels';
import { useT } from '../../i18n/i18n';
import { SchematronRulesDialog } from './SchematronRulesDialog';
import './SchematronRulesDialog.css';

interface Props {
  /** 'skipped' notices of the active document. */
  documentNotices?: readonly ValidationError[];
  className?: string;
  testId?: string;
}

/**
 * "Schematron: 12 active · 3 skipped" — opens the rules dialog (v0.7.0).
 * Renders nothing when no rule set applies.
 */
export function SchematronCountsButton({
  documentNotices = [],
  className,
  testId = 'schematron-counts',
}: Props) {
  const { ruleSets } = useSchematronStatus();
  const t = useT();
  const [open, setOpen] = useState(false);
  if (ruleSets.length === 0) return null;
  const totals = totalCounts(ruleSets);
  const allOff = ruleSets.every((s) => !s.enabled);
  const here = documentNotices.reduce((n, e) => n + (e.checks ?? 1), 0);
  const label = allOff
    ? t('panels.rules.off')
    : t('panels.rules.button', localizedRuleSetCounts(t, totals), here);
  return (
    <>
      <button
        type="button"
        className={`schematron-counts-btn${className ? ` ${className}` : ''}`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title={t('panels.rules.buttonTitle')}
        data-testid={testId}
      >
        {label}
        {!allOff && totals.pending > 0 && t('panels.rules.loadingXPath2')}
      </button>
      <SchematronRulesDialog
        open={open}
        onClose={() => setOpen(false)}
        documentNotices={documentNotices}
      />
    </>
  );
}
