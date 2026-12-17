import { useState } from 'react';
import { useSchematronStatus } from '../../hooks/useSchematronStatus';
import type { ValidationError } from '../../types/schema';
import { formatRuleSetCounts, totalCounts } from '../../utils/schematronLabels';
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
  const [open, setOpen] = useState(false);
  if (ruleSets.length === 0) return null;
  const totals = totalCounts(ruleSets);
  const allOff = ruleSets.every((s) => !s.enabled);
  const here = documentNotices.reduce((n, e) => n + (e.checks ?? 1), 0);
  const label = allOff
    ? 'Schematron: off'
    : `Schematron: ${formatRuleSetCounts(totals)}${here > 0 ? ` · ${here} not evaluated here` : ''}`;
  return (
    <>
      <button
        type="button"
        className={`schematron-counts-btn${className ? ` ${className}` : ''}`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title="Which Schematron rules run, which are skipped and why"
        data-testid={testId}
      >
        {label}
        {!allOff && totals.pending > 0 && ' (loading XPath 2.0…)'}
      </button>
      <SchematronRulesDialog
        open={open}
        onClose={() => setOpen(false)}
        documentNotices={documentNotices}
      />
    </>
  );
}
