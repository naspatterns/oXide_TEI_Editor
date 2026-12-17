/**
 * Rule-set wording shared by the status bar, toolbar, Problems panel and the
 * rules dialog (v0.8.1 coverage).
 */
import { describe, expect, it } from 'vitest';
import {
  formatRuleSetCounts,
  ruleSetLabel,
  semanticsLabel,
  totalCounts,
} from '../src/utils/schematronLabels';
import type { RuleSetStatus } from '../src/hooks/useSchematronStatus';

const set = (
  source: RuleSetStatus['source'],
  enabled: boolean,
  active: number,
  skipped: number,
  pending = 0,
): RuleSetStatus =>
  ({
    source,
    enabled,
    schema: { name: 'tei_all' },
    summary: { active, skipped, pending },
  }) as unknown as RuleSetStatus;

describe('schematronLabels', () => {
  it('formats counts the one way', () => {
    expect(formatRuleSetCounts({ active: 12, skipped: 3 })).toBe('12 active · 3 skipped');
  });

  it('names a rule set by where it comes from', () => {
    expect(ruleSetLabel(set('embedded', true, 0, 0))).toBe('Schema rules (tei_all)');
    expect(ruleSetLabel(set('project', true, 0, 0))).toBe('Project rules: tei_all');
  });

  it('totals only the rule sets that run', () => {
    expect(totalCounts([])).toEqual({ active: 0, skipped: 0, pending: 0 });
    expect(
      totalCounts([
        set('embedded', true, 10, 2, 4),
        set('embedded', false, 100, 100, 100),
        set('project', true, 1, 1),
      ]),
    ).toEqual({ active: 11, skipped: 3, pending: 4 });
  });

  it('describes the XPath language and the binding', () => {
    expect(semanticsLabel({ semantics: '2.0', queryBinding: 'xslt2' })).toBe(
      'XPath 2.0 rules (queryBinding "xslt2")',
    );
    expect(semanticsLabel({ semantics: '1.0', queryBinding: null })).toBe(
      'XPath 1.0 rules (no queryBinding)',
    );
  });
});
