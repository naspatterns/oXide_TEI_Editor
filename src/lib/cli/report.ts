/**
 * The three report formats of `oxide-validate` (v0.9.0).
 *
 * - text:  one line per diagnostic, `path:line:column: severity: message
 *          [source]` (severity error | warning | note — notes are about the
 *          check, not the document), file-level notes as `path: note: …`,
 *          then a summary line. Paths are relative to the working directory
 *          with '/' on every OS.
 * - json:  the versioned report described by
 *          schemas/oxide-validate-report-1.schema.json (`version: 1`).
 * - sarif: SARIF 2.1.0 (one run; rule ids = the diagnostic sources).
 */
import type { CheckingLevel, Diagnostic, FileResult, SchematronRules } from '../../core/api';
import type { DiagnosticSource } from '../../core/corpus';

export const TOOL_NAME = 'oxide-validate';
export const INFORMATION_URI = 'https://github.com/naspatterns/oXide_TEI_Editor';
export const JSON_REPORT_VERSION = 1;

export interface CliReport {
  toolVersion: string;
  files: FileResult[];
  /** RELAX NG schema files found among the inputs (not validated as documents). */
  skippedSchemaFiles: string[];
  /** The --schema given ('tei_all', 'tei_lite' or the file as typed), if any. */
  schemaOption: string | null;
  ruleSets: { file: string; rules: SchematronRules }[];
  options: {
    embeddedRules: boolean;
    references: boolean;
    maxWarnings: number | null;
    minLevel: CheckingLevel;
  };
  exitCode: number;
}

export interface Totals {
  files: number;
  valid: number;
  errors: number;
  warnings: number;
  referenceWarnings: number;
  skippedChecks: number;
  levels: Record<CheckingLevel, number>;
  unreadable: number;
}

export function totals(files: readonly FileResult[]): Totals {
  const t: Totals = {
    files: files.length,
    valid: 0,
    errors: 0,
    warnings: 0,
    referenceWarnings: 0,
    skippedChecks: 0,
    levels: { full: 0, limited: 0, basic: 0, none: 0 },
    unreadable: 0,
  };
  for (const f of files) {
    if (f.valid) t.valid++;
    t.errors += f.errorCount;
    t.warnings += f.warningCount;
    t.referenceWarnings += f.referenceWarningCount;
    t.skippedChecks += f.skippedChecks;
    if (f.readError) t.unreadable++;
    else t.levels[f.checkingLevel]++;
  }
  return t;
}

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim();

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A file-level note when a file was not fully checked, else null. */
export function levelNote(f: FileResult): string | null {
  if (f.readError) return null;
  const why = f.schema.error ? ` (${oneLine(f.schema.error)})` : '';
  const schema = f.schema.name ?? f.schema.id;
  switch (f.checkingLevel) {
    case 'full':
      return null;
    case 'limited':
      return `checked at the limited level against ${schema}: the schema's grammar or the document's entities could not be used${why}`;
    case 'basic':
      return `checked at the basic level against ${schema}: the schema has no usable grammar, heuristic checks only${why}`;
    case 'none':
      return `not checked against a schema${why}; well-formedness only`;
  }
}

function shown(d: Diagnostic, quiet: boolean): boolean {
  return !quiet || (d.severity === 'error' && !d.notice);
}

export function formatText(report: CliReport, quiet: boolean): string {
  const lines: string[] = [];
  for (const f of report.files) {
    for (const d of f.diagnostics) {
      if (!shown(d, quiet)) continue;
      const severity = d.notice ? 'note' : d.severity;
      lines.push(
        `${f.path}:${d.line}:${d.column}: ${severity}: ${oneLine(d.message)} [${d.source}]`,
      );
    }
    if (!quiet) {
      if (f.schema.source === 'assumed' && !f.readError)
        lines.push(`${f.path}: note: no schema declared; checked against TEI Lite (assumed)`);
      const note = levelNote(f);
      if (note) lines.push(`${f.path}: note: ${note}`);
    }
  }
  if (!quiet) {
    for (const p of report.skippedSchemaFiles)
      lines.push(`${p}: note: a RELAX NG schema, not validated as a document`);
    for (const { file, rules } of report.ruleSets)
      if (rules.skipped > 0)
        lines.push(
          `${file}: note: ${plural(rules.skipped, 'assertion')} of this rule set cannot be evaluated (${rules.skips
            .map((s) => oneLine(s.reason))
            .filter((r, i, a) => a.indexOf(r) === i)
            .join('; ')})`,
        );
    const t = totals(report.files);
    const partial = t.levels.limited + t.levels.basic + t.levels.none;
    const parts = [
      plural(t.errors, 'error'),
      plural(t.warnings, 'warning'),
      ...(t.referenceWarnings ? [plural(t.referenceWarnings, 'reference warning')] : []),
    ];
    let summary = `${plural(t.files, 'file')} checked: ${t.valid} valid; ${parts.join(', ')}`;
    if (partial) summary += `; ${partial} not fully checked`;
    if (t.skippedChecks)
      summary += `; ${plural(t.skippedChecks, 'Schematron check')} not evaluated`;
    if (t.unreadable) summary += `; ${t.unreadable} unreadable`;
    lines.push(summary);
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}

/**
 * Name lists (v0.12.0) on one line each: a misplaced element can have 200
 * expected names, which would otherwise be 200 lines. A list is replaced by a
 * marked string of its JSON while the report is laid out, then unwrapped.
 */
const MARK = '\u0001list:';
const COMPACT = /"\\u0001list:((?:[^"\\]|\\.)*)"/g;
const LISTS = new Set([
  'expectedElements',
  'missingElements',
  'expectedAttributes',
  'missingAttributes',
  'allowedValues',
]);
const compactLists = (key: string, value: unknown) =>
  LISTS.has(key) && Array.isArray(value) ? MARK + JSON.stringify(value) : value;

export function formatJson(report: CliReport, quiet: boolean): string {
  const t = totals(report.files);
  const out = {
    format: 'oxide-validate-report',
    version: JSON_REPORT_VERSION,
    tool: { name: TOOL_NAME, version: report.toolVersion },
    exitCode: report.exitCode,
    options: {
      schema: report.schemaOption,
      schematron: report.ruleSets.map((r) => r.file),
      embeddedRules: report.options.embeddedRules,
      references: report.options.references,
      maxWarnings: report.options.maxWarnings,
      minLevel: report.options.minLevel,
      quiet,
    },
    summary: {
      files: t.files,
      valid: t.valid,
      errors: t.errors,
      warnings: t.warnings,
      referenceWarnings: t.referenceWarnings,
      skippedChecks: t.skippedChecks,
      unreadable: t.unreadable,
      levels: t.levels,
    },
    ruleSets: report.ruleSets.map(({ file, rules }) => ({
      file,
      name: rules.name,
      queryBinding: rules.queryBinding,
      active: rules.active,
      skipped: rules.skipped,
      skips: rules.skips.map((s) => ({ ...s })),
    })),
    skippedSchemaFiles: report.skippedSchemaFiles,
    files: report.files.map((f) => ({
      path: f.path,
      valid: f.valid,
      wellFormed: f.wellFormed,
      checkingLevel: f.checkingLevel,
      schema: { ...f.schema },
      ...(f.readError ? { readError: f.readError } : {}),
      errorCount: f.errorCount,
      warningCount: f.warningCount,
      referenceWarningCount: f.referenceWarningCount,
      skippedChecks: f.skippedChecks,
      diagnostics: f.diagnostics.filter((d) => shown(d, quiet)).map((d) => ({ ...d })),
    })),
  };
  return (
    JSON.stringify(out, compactLists, 2).replace(COMPACT, (_, json) => JSON.parse(`"${json}"`)) +
    '\n'
  );
}

const SARIF_RULES: { id: DiagnosticSource; text: string }[] = [
  { id: 'well-formedness', text: 'The document is not well-formed XML.' },
  { id: 'relaxng', text: 'The document does not conform to its RELAX NG schema.' },
  { id: 'schematron', text: 'A Schematron assertion or report fired.' },
  { id: 'reference', text: 'A same-document pointer names no ID, or a URI is malformed.' },
  { id: 'checker', text: 'A note about the check itself (schema not loaded, file unreadable).' },
];

/** A path as a relative URI reference ('/'-separated, each segment percent-encoded). */
export function pathToUri(path: string): string {
  const encode = (p: string) => p.split('/').map(encodeURIComponent).join('/');
  if (/^[a-z]:\//i.test(path)) return `file:///${path.slice(0, 2)}${encode(path.slice(2))}`;
  if (path.startsWith('/')) return `file://${encode(path)}`;
  return encode(path);
}

export function formatSarif(report: CliReport, quiet: boolean): string {
  const ruleIndex = new Map(SARIF_RULES.map((r, i) => [r.id, i]));
  const results: unknown[] = [];
  const location = (path: string, region?: Record<string, number>) => ({
    physicalLocation: {
      artifactLocation: { uri: pathToUri(path) },
      ...(region ? { region } : {}),
    },
  });
  for (const f of report.files) {
    for (const d of f.diagnostics) {
      if (!shown(d, quiet)) continue;
      const region: Record<string, number> = { startLine: d.line, startColumn: d.column };
      if (d.endLine !== undefined) region.endLine = d.endLine;
      if (d.endColumn !== undefined && (d.endLine ?? d.line) >= d.line) {
        // SARIF: endColumn is exclusive and must exceed startColumn on one line.
        if (!((d.endLine ?? d.line) === d.line && d.endColumn <= d.column))
          region.endColumn = d.endColumn;
      }
      results.push({
        ruleId: d.source,
        ruleIndex: ruleIndex.get(d.source),
        level: d.notice ? 'note' : d.severity,
        ...(d.notice ? { kind: 'informational' } : {}),
        message: { text: d.message },
        locations: [location(f.path, region)],
        // The kind and the names (v0.12.0); the lists are in the JSON report.
        properties: {
          code: d.code,
          element: d.element,
          parent: d.parent,
          attribute: d.attribute,
        },
      });
    }
    const note = quiet ? null : levelNote(f);
    if (note)
      results.push({
        ruleId: 'checker',
        ruleIndex: ruleIndex.get('checker'),
        level: 'note',
        kind: 'informational',
        message: { text: note.charAt(0).toUpperCase() + note.slice(1) + '.' },
        locations: [location(f.path)],
      });
  }
  const sarif = {
    $schema:
      'https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: TOOL_NAME,
            version: report.toolVersion,
            informationUri: INFORMATION_URI,
            rules: SARIF_RULES.map((r) => ({
              id: r.id,
              shortDescription: { text: r.text },
            })),
          },
        },
        columnKind: 'utf16CodeUnits',
        invocations: [
          {
            executionSuccessful: report.exitCode !== 2,
            exitCode: report.exitCode,
          },
        ],
        results,
      },
    ],
  };
  return JSON.stringify(sarif, null, 2) + '\n';
}
