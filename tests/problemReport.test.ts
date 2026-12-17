import { describe, expect, it } from 'vitest';
import {
  buildIssueUrl,
  buildProblemReport,
  ISSUES_URL,
  maskQuotedValues,
  type ProblemReportInput,
} from '../src/utils/problemReport';
import type { SchemaInfo } from '../src/types/schema';
import { parseSchematron, summarizeSchematron } from '../src/schema/schematron';
import { formatRuleSetCounts } from '../src/utils/schematronLabels';

const base: ProblemReportInput = {
  appVersion: '9.9.9',
  browser: 'TestBrowser/1.0',
  language: 'ko-KR',
  viewport: { width: 1280, height: 720 },
  online: true,
  serviceWorker: false,
  fileSystemAccess: true,
  schemaId: 'tei_lite',
  schema: null,
  document: null,
  openTabs: 0,
};

const schema = (extra: Partial<SchemaInfo> = {}): SchemaInfo => ({
  id: 'custom_proj',
  name: 'proj',
  elements: [{ name: 'TEI' }, { name: 'p' }],
  elementMap: new Map(),
  hasSalveGrammar: false,
  ...extra,
});

describe('problem report', () => {
  it('describes the environment and an unloaded schema', () => {
    const report = buildProblemReport({ ...base, schemaId: 'custom_proj' });
    expect(report).toContain('oXide TEI Editor v9.9.9');
    expect(report).toContain('Browser: TestBrowser/1.0');
    expect(report).toContain('window 1280×720');
    expect(report).toContain('custom_proj — NOT LOADED');
    expect(report).toContain('Document: none open');
  });

  it('says how the schema validates', () => {
    expect(buildProblemReport({ ...base, schema: schema() })).toContain('heuristic fallback');
    const withGrammar = schema({
      grammar: { validate: () => [] } as unknown as SchemaInfo['grammar'],
      loadWarnings: ['uses include'],
    });
    const report = buildProblemReport({ ...base, schema: withGrammar });
    expect(report).toContain('proj (custom_proj), 2 elements');
    expect(report).toContain('RELAX NG grammar');
    expect(report).toContain('Schema warning: uses include');
  });

  it('summarises diagnostics by kind and NEVER includes document text', () => {
    const secret = 'SECRET-MANUSCRIPT-TEXT';
    const report = buildProblemReport({
      ...base,
      schema: schema(),
      openTabs: 2,
      document: {
        content: `<TEI>\n<p>${secret}</p>\n</TEI>`,
        errors: [
          {
            message: `"${secret}" is not a valid value for <n>`,
            line: 2,
            column: 1,
            severity: 'error',
          },
          {
            message: 'Invalid value "x1" for attribute "when" on <date>.',
            line: 2,
            column: 1,
            severity: 'error',
          },
          {
            message: 'Invalid value "x2" for attribute "when" on <date>.',
            line: 3,
            column: 1,
            severity: 'error',
          },
          { message: 'Unknown element <foo>', line: 3, column: 1, severity: 'warning' },
        ],
      },
    });
    expect(report).not.toContain(secret);
    expect(report).toContain('3 lines');
    expect(report).toContain('(2 tabs open)');
    expect(report).toContain('3 errors, 1 warning');
    expect(report).toContain('2× error: Invalid value "…" for attribute "…" on <date>.');
    expect(report).toContain('1× warning: Unknown element <foo>');
  });

  it('masks every quoted value', () => {
    expect(maskQuotedValues('a "b" c "d e"')).toBe('a "…" c "…"');
  });

  it('builds a capped, pre-filled issue link', () => {
    const url = new URL(buildIssueUrl('Upload fails\nmore detail', 'REPORT'));
    expect(url.origin + url.pathname).toBe(ISSUES_URL);
    expect(url.searchParams.get('title')).toBe('Upload fails');
    expect(url.searchParams.get('body')).toContain('more detail');
    expect(url.searchParams.get('body')).toContain('REPORT');
    expect(new URL(buildIssueUrl('', 'x'.repeat(20000))).searchParams.get('body')!.length).toBe(
      6000,
    );
    expect(new URL(buildIssueUrl('', 'r')).searchParams.has('title')).toBe(false);
  });

  it('reports Schematron counts as the UI shows them, never the rule-set or file name (v0.7.0)', () => {
    const rules = parseSchematron(
      `<schema xmlns="http://purl.oclc.org/dsdl/schematron"><pattern><rule context="a">
        <assert test="@b">b</assert><assert test="@c = $secretVar">c</assert>
        <assert test="matches(@d, 'SECRET-PATTERN')">d</assert>
      </rule></pattern></schema>`,
      'SECRET-RULESET-NAME',
    );
    const report = buildProblemReport({
      ...base,
      projectRules: rules,
      document: {
        content: '<a/>',
        errors: [
          {
            line: 1,
            column: 1,
            message: '[Schematron] 2 checks of “SECRET-RULESET-NAME” could not be evaluated',
            severity: 'warning',
            notice: 'skipped',
            checks: 2,
          },
          { line: 1, column: 1, message: '[Schematron] b', severity: 'error' },
        ],
      },
      openTabs: 1,
    });
    expect(report).toContain(
      `- Project Schematron rules: ${formatRuleSetCounts(summarizeSchematron(rules))}; XPath 1.0`,
    );
    expect(report).toContain('1 active · 2 skipped');
    expect(report).toContain('- Diagnostics: 1 error, 0 warnings');
    expect(report).toContain('- Schematron checks not evaluated on this document: 2');
    expect(report).not.toContain('SECRET-RULESET-NAME');
    expect(report).not.toContain('SECRET-PATTERN');
  });
});
