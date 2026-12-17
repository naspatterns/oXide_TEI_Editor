/**
 * Text of an in-app problem report (Help → Report a Problem).
 *
 * The report describes the ENVIRONMENT and the SHAPE of the situation — app
 * version, browser, which schema is active and how it was loaded, how large
 * the document is, what kinds of diagnostics are showing. It never contains
 * the document's text or its file name: quoted values inside diagnostic
 * messages are masked, since they are copied from the document.
 */

import type { SchemaInfo, ValidationError } from '../types/schema';
import { checkingLevelForDiagnostics } from '../schema/schemaQuery';
import { summarizeSchematron, type SchematronSchema } from '../schema/schematron';
import { formatRuleSetCounts } from './schematronLabels';

/** The project's public issue tracker (same repository the README links to). */
export const ISSUES_URL = 'https://github.com/naspatterns/oXide_TEI_Editor/issues/new';

export interface ProblemReportInput {
  appVersion: string;
  browser: string;
  language: string;
  viewport: { width: number; height: number };
  online: boolean;
  /** Controlled by a service worker (installed / offline-capable)? */
  serviceWorker: boolean;
  fileSystemAccess: boolean;
  schemaId: string | null;
  schema: SchemaInfo | null;
  /** Where the active document's schema id came from (declared/default/user). */
  schemaSource?: string;
  /** The project Schematron rule set (Rules…), if one is loaded (v0.7.0). */
  projectRules?: SchematronSchema | null;
  document: { content: string; errors: ValidationError[] } | null;
  openTabs: number;
}

/** Mask text copied from the document: "…" quoted values in a message. */
export function maskQuotedValues(message: string): string {
  return message.replace(/"[^"]*"/g, '"…"');
}

function describeSchema(
  schemaId: string | null,
  schema: SchemaInfo | null,
  errors: readonly ValidationError[],
  schemaSource: string | undefined,
): string[] {
  // v0.6.3: what the verdict the user sees is worth.
  const level = `- Checking level: ${checkingLevelForDiagnostics(schema, errors)}`;
  if (!schema) {
    return [
      `- Schema: ${schemaId ? `${schemaId} — NOT LOADED (well-formedness only)` : 'none'}`,
      level,
    ];
  }
  const lines = [
    `- Schema: ${schema.name} (${schema.id}), ${schema.elements.length} elements${schemaSource ? `; source: ${schemaSource}` : ''}`,
    `- Validation: ${schema.grammar ? 'RELAX NG grammar' : 'heuristic fallback (grammar not compiled)'}`,
    level,
  ];
  // Error text from loading the official grammar (a chunk download): it names
  // app files, never the user's — still masked like every message here.
  if (schema.grammarLoadError !== undefined) {
    lines.push(`- Grammar load error: ${maskQuotedValues(schema.grammarLoadError)}`);
  }
  const rules = schema.embeddedRules;
  if (rules)
    lines.push(
      `- Embedded Schematron: ${describeRuleSet(rules)}${schema.embeddedRulesDisabled ? ' (turned off)' : ''}`,
    );
  for (const warning of schema.loadWarnings ?? []) lines.push(`- Schema warning: ${warning}`);
  return lines;
}

/** Counts as the UI shows them + the skip reasons (no document text in them). */
function describeRuleSet(rules: SchematronSchema): string {
  const s = summarizeSchematron(rules);
  const reasons = [...new Set(s.skips.map((k) => k.reason.replace(/'[^']*'/g, "'…'")))].slice(0, 5);
  return (
    `${formatRuleSetCounts(s)}; XPath ${s.semantics}` +
    (s.needsXPath2 ? `; XPath 2.0 engine ${s.engineStatus}` : '') +
    (reasons.length ? `; skipped because: ${reasons.join(' | ')}` : '')
  );
}

function describeDocument(doc: ProblemReportInput['document'], openTabs: number): string[] {
  if (!doc) return [`- Document: none open`];
  const lineCount = doc.content === '' ? 0 : doc.content.split('\n').length;
  // Schematron checks that could not run here are counted on their own (and
  // their messages name the rule set, so they are never quoted) — v0.7.0.
  const diagnostics = doc.errors.filter((e) => e.notice !== 'skipped');
  const notEvaluated = doc.errors.reduce(
    (n, e) => n + (e.notice === 'skipped' ? (e.checks ?? 1) : 0),
    0,
  );
  const errors = diagnostics.filter((e) => e.severity === 'error').length;
  const warnings = diagnostics.length - errors;
  const lines = [
    `- Document: ${lineCount} lines, ${doc.content.length} characters (${openTabs} tab${openTabs === 1 ? '' : 's'} open)`,
    `- Diagnostics: ${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`,
  ];
  if (notEvaluated > 0)
    lines.push(`- Schematron checks not evaluated on this document: ${notEvaluated}`);

  // The most frequent message kinds, values masked.
  const kinds = new Map<string, number>();
  for (const e of diagnostics) {
    const key = `${e.severity}: ${maskQuotedValues(e.message)}`;
    kinds.set(key, (kinds.get(key) ?? 0) + 1);
  }
  const top = [...kinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  for (const [kind, count] of top) lines.push(`  - ${count}× ${kind}`);
  if (kinds.size > top.length) lines.push(`  - … ${kinds.size - top.length} more kinds`);
  return lines;
}

export function buildProblemReport(input: ProblemReportInput): string {
  return [
    '### Environment',
    `- oXide TEI Editor v${input.appVersion}`,
    `- Browser: ${input.browser}`,
    `- Language: ${input.language}; window ${input.viewport.width}×${input.viewport.height}`,
    `- Online: ${input.online ? 'yes' : 'no'}; installed/offline cache: ${input.serviceWorker ? 'yes' : 'no'}; folder access API: ${input.fileSystemAccess ? 'yes' : 'no'}`,
    '',
    '### Current state',
    ...describeSchema(
      input.schemaId,
      input.schema,
      input.document?.errors ?? [],
      input.schemaSource,
    ),
    ...(input.projectRules
      ? [`- Project Schematron rules: ${describeRuleSet(input.projectRules)}`]
      : []),
    ...describeDocument(input.document, input.openTabs),
  ].join('\n');
}

/** The complete text the user copies or files. */
export function composeReport(description: string, report: string): string {
  return `### What happened?\n${description.trim() || '(please describe)'}\n\n${report}`;
}

/** Pre-filled "new issue" link. GitHub rejects very long URLs, so the body is capped. */
export function buildIssueUrl(description: string, report: string): string {
  const title = description.trim().split('\n')[0].slice(0, 80);
  const params = new URLSearchParams({ body: composeReport(description, report).slice(0, 6000) });
  if (title) params.set('title', title);
  return `${ISSUES_URL}?${params.toString()}`;
}
