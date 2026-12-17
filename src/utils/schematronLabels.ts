import type { SchematronSummary } from '../schema/schematron';
import type { RuleSetStatus } from '../hooks/useSchematronStatus';

/** "12 active · 3 skipped" — the one wording used everywhere (v0.7.0). */
export function formatRuleSetCounts(
  summary: Pick<SchematronSummary, 'active' | 'skipped'>,
): string {
  return `${summary.active} active · ${summary.skipped} skipped`;
}

/** Display name of a rule set: where it comes from. */
export function ruleSetLabel(set: Pick<RuleSetStatus, 'source' | 'schema'>): string {
  return set.source === 'embedded'
    ? `Schema rules (${set.schema.name})`
    : `Project rules: ${set.schema.name}`;
}

/** Totals over the rule sets that run (turned-off embedded rules excluded). */
export function totalCounts(sets: readonly RuleSetStatus[]): {
  active: number;
  skipped: number;
  pending: number;
} {
  let active = 0;
  let skipped = 0;
  let pending = 0;
  for (const s of sets) {
    if (!s.enabled) continue;
    active += s.summary.active;
    skipped += s.summary.skipped;
    pending += s.summary.pending;
  }
  return { active, skipped, pending };
}

/** The language a rule set is evaluated with, in words. */
export function semanticsLabel(
  summary: Pick<SchematronSummary, 'semantics' | 'queryBinding'>,
): string {
  const binding = summary.queryBinding
    ? `queryBinding "${summary.queryBinding}"`
    : 'no queryBinding';
  return summary.semantics === '2.0'
    ? `XPath 2.0 rules (${binding})`
    : `XPath 1.0 rules (${binding})`;
}
