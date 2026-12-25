// @vitest-environment node
/**
 * v0.9.0: `oxide-validate` in-process (runCli) — options, input discovery,
 * the three report formats (JSON checked against
 * schemas/oxide-validate-report-1.schema.json, SARIF against the vendored
 * OASIS SARIF 2.1.0 schema) and the exit-status table. tests/cliBuilt.test.ts
 * runs the BUILT bin as a child process.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runCli, exitStatus, EXIT } from '../src/lib/cli/run';
import { parseArgs, UsageError, meetsLevel } from '../src/lib/cli/args';
import {
  discoverFiles,
  displayPath,
  expandBraces,
  hasGlobMagic,
  segmentRegExp,
  InputError,
} from '../src/lib/cli/discover';
import { pathToUri } from '../src/lib/cli/report';
import { makeCorpus, reportValidators, type Corpus } from './cliCorpus';

let corpus: Corpus;
const validators = reportValidators();

beforeAll(() => {
  corpus = makeCorpus();
});
afterAll(() => corpus.cleanup());

async function cli(...argv: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await runCli(argv, {
    cwd: corpus.root,
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
  });
  return { code, stdout, stderr };
}

describe('arguments', () => {
  it('defaults', () => {
    expect(parseArgs(['a.xml'])).toMatchObject({
      inputs: ['a.xml'],
      schematron: [],
      embeddedRules: true,
      references: true,
      format: 'text',
      quiet: false,
      minLevel: 'full',
    });
  });

  it('every option, both spellings', () => {
    const o = parseArgs([
      '--schema=tei_all',
      '--schematron',
      'a.sch',
      '--schematron=b.sch',
      '--no-embedded-rules',
      '--no-references',
      '--format',
      'sarif',
      '--output=r.sarif',
      '--quiet',
      '--max-warnings',
      '0',
      '--min-level=limited',
      '--',
      '--odd-name.xml',
    ]);
    expect(o).toMatchObject({
      schema: 'tei_all',
      schematron: ['a.sch', 'b.sch'],
      embeddedRules: false,
      references: false,
      format: 'sarif',
      output: 'r.sarif',
      quiet: true,
      maxWarnings: 0,
      minLevel: 'limited',
      inputs: ['--odd-name.xml'],
    });
    expect(parseArgs(['--help']).help).toBe(true);
    expect(parseArgs(['-v']).version).toBe(true);
  });

  it.each([
    [[], /no input/],
    [['--bogus', 'a.xml'], /unknown option --bogus/],
    [['--format', 'xml', 'a.xml'], /--format must be/],
    [['--max-warnings', '-1', 'a.xml'], /needs a value|whole number/],
    [['--max-warnings=x', 'a.xml'], /whole number/],
    [['--min-level=great', 'a.xml'], /--min-level must be/],
    [['--schema', 'a', '--schema', 'b', 'c.xml'], /once/],
    [['--quiet=yes', 'a.xml'], /takes no value/],
    [['--schema'], /needs a value/],
    [['-'], /standard input/],
  ])('usage error: %j', (argv, message) => {
    expect(() => parseArgs(argv as string[])).toThrow(UsageError);
    expect(() => parseArgs(argv as string[])).toThrow(message);
  });

  it('levels order', () => {
    expect(meetsLevel('full', 'full')).toBe(true);
    expect(meetsLevel('limited', 'full')).toBe(false);
    expect(meetsLevel('limited', 'basic')).toBe(true);
    expect(meetsLevel('none', 'none')).toBe(true);
  });
});

describe('input discovery', () => {
  it('files, folders, globs; sorted, deduplicated, displayed relative with "/"', () => {
    const found = discoverFiles(
      ['corpus/poems/valid.xml', 'corpus', 'elsewhere/*.xml', 'corpus/**/lite.xml'],
      corpus.root,
    ).map((f) => f.display);
    expect(found).toEqual([
      'corpus/poems/valid.xml',
      'corpus/poems/bad-type.xml',
      'corpus/poems/missing-n.xml',
      'corpus/tei/crlf.xml',
      'corpus/tei/lite.xml',
      'elsewhere/broken.xml',
      'elsewhere/pointer.xml',
      'elsewhere/remote.xml',
    ]);
  });

  it('brace expansion and character classes', () => {
    expect(expandBraces('a/{b,c}/{d,e{f,g}}.xml')).toEqual([
      'a/b/d.xml',
      'a/b/ef.xml',
      'a/b/eg.xml',
      'a/c/d.xml',
      'a/c/ef.xml',
      'a/c/eg.xml',
    ]);
    expect(expandBraces('{x}')).toEqual(['{x}']);
    const found = discoverFiles(
      ['corpus/poems/[bm]*.xml', 'corpus/{tei,none}/l?te.xml'],
      corpus.root,
    );
    expect(found.map((f) => f.display)).toEqual([
      'corpus/poems/bad-type.xml',
      'corpus/poems/missing-n.xml',
      'corpus/tei/lite.xml',
    ]);
  });

  it('a leading dot is not matched by * or ?; dot-folders and node_modules are skipped', () => {
    fs.mkdirSync(path.join(corpus.root, 'corpus/.hidden'), { recursive: true });
    fs.writeFileSync(path.join(corpus.root, 'corpus/.hidden/x.xml'), '<a/>');
    fs.mkdirSync(path.join(corpus.root, 'corpus/node_modules'), { recursive: true });
    fs.writeFileSync(path.join(corpus.root, 'corpus/node_modules/y.xml'), '<a/>');
    fs.writeFileSync(path.join(corpus.root, 'corpus/.dot.xml'), '<a/>');
    const all = discoverFiles(['corpus'], corpus.root).map((f) => f.display);
    expect(
      all.some((p) => p.includes('.hidden') || p.includes('node_modules') || p.includes('.dot')),
    ).toBe(false);
    const globbed = discoverFiles(['corpus/**/*.xml'], corpus.root).map((f) => f.display);
    expect(globbed.some((p) => p.includes('.hidden') || p.includes('.dot'))).toBe(false);
    expect(segmentRegExp('*.xml', false).test('.dot.xml')).toBe(false);
    expect(segmentRegExp('.*.xml', false).test('.dot.xml')).toBe(true);
  });

  it('Windows patterns: "\\" separates, case-insensitive; POSIX: "\\" escapes', () => {
    expect(hasGlobMagic('a\\*.xml', false)).toBe(false);
    expect(hasGlobMagic('a\\*.xml', true)).toBe(true);
    expect(segmentRegExp('*.XML', true).test('a.xml')).toBe(true);
    expect(segmentRegExp('*.XML', false).test('a.xml')).toBe(false);
    expect(segmentRegExp('a\\*', false).test('a*')).toBe(true);
    expect(segmentRegExp('a\\*', false).test('ab')).toBe(false);
    expect(displayPath(path.join(corpus.root, 'x', 'y.xml'), corpus.root)).toBe('x/y.xml');
  });

  it('names nothing → InputError', () => {
    expect(() => discoverFiles(['nope.xml'], corpus.root)).toThrow(InputError);
    expect(() => discoverFiles(['corpus/*.none'], corpus.root)).toThrow(/no file matches/);
    fs.mkdirSync(path.join(corpus.root, 'empty'), { recursive: true });
    expect(() => discoverFiles(['empty'], corpus.root)).toThrow(/no \.xml or \.tei files/);
  });

  it('SARIF URIs: relative, POSIX absolute, Windows absolute; segments escaped', () => {
    expect(pathToUri('a b/c#.xml')).toBe('a%20b/c%23.xml');
    expect(pathToUri('/srv/x.xml')).toBe('file:///srv/x.xml');
    expect(pathToUri('C:/data/x y.xml')).toBe('file:///C:/data/x%20y.xml');
  });
});

describe('exit status', () => {
  it('0: every file valid at the full level (reference warnings do not fail)', async () => {
    const r = await cli(...corpus.valid, corpus.reference);
    expect(r.code).toBe(EXIT.OK);
    expect(r.stderr).toBe('');
  });

  it('1: an invalid file', async () => {
    expect((await cli(...corpus.valid, corpus.invalid[0])).code).toBe(EXIT.PROBLEMS);
    expect((await cli(corpus.broken)).code).toBe(EXIT.PROBLEMS);
  });

  it('1 beats 3; 3 when nothing is wrong but a file was checked below --min-level', async () => {
    expect((await cli(corpus.partial)).code).toBe(EXIT.NOT_FULLY_CHECKED);
    expect((await cli(corpus.partial, corpus.invalid[0])).code).toBe(EXIT.PROBLEMS);
    expect((await cli('--min-level', 'none', corpus.partial)).code).toBe(EXIT.OK);
  });

  it('--max-warnings: validity warnings fail by default; a budget counts reference warnings too', async () => {
    const rules = ['--schematron', corpus.rules];
    // TEI_SMALL: three <p> without @n → three Schematron warnings.
    expect((await cli(...rules, 'corpus/tei/crlf.xml')).code).toBe(EXIT.PROBLEMS);
    expect((await cli(...rules, '--max-warnings', '3', 'corpus/tei/crlf.xml')).code).toBe(EXIT.OK);
    expect(
      (await cli(...rules, '--max-warnings=3', 'corpus/tei/crlf.xml', corpus.reference)).code,
    ).toBe(EXIT.PROBLEMS);
    expect((await cli('--max-warnings=0', corpus.reference)).code).toBe(EXIT.PROBLEMS);
    expect((await cli('--no-references', '--max-warnings=0', corpus.reference)).code).toBe(EXIT.OK);
  });

  it('2: usage and I/O errors', async () => {
    const bad = await cli('--format', 'yaml', 'x.xml');
    expect(bad.code).toBe(EXIT.USAGE_OR_IO);
    expect(bad.stderr).toMatch(/--format must be/);
    expect((await cli('missing.xml')).code).toBe(EXIT.USAGE_OR_IO);
    expect((await cli('--schema', 'nope.rng', corpus.valid[0])).code).toBe(EXIT.USAGE_OR_IO);
    const notRng = await cli('--schema', corpus.valid[0], corpus.valid[0]);
    expect(notRng.code).toBe(EXIT.USAGE_OR_IO);
    expect(notRng.stderr).toMatch(/--schema/);
    expect((await cli('--schematron', 'nope.sch', corpus.valid[0])).code).toBe(EXIT.USAGE_OR_IO);
    expect((await cli('--output', 'no/such/dir/r.txt', corpus.valid[0])).code).toBe(
      EXIT.USAGE_OR_IO,
    );
  });

  it('2 for an unreadable file (and the others are still reported)', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return; // chmod is not enforced
    const p = path.join(corpus.root, 'elsewhere/locked.xml');
    fs.writeFileSync(p, '<a/>');
    fs.chmodSync(p, 0o000);
    try {
      const r = await cli('--format', 'json', 'elsewhere/locked.xml', corpus.valid[0]);
      expect(r.code).toBe(EXIT.USAGE_OR_IO);
      expect(r.stderr).toMatch(/locked\.xml/);
      const report = JSON.parse(r.stdout);
      expect(report.files.map((f: { path: string }) => f.path)).toEqual([
        'elsewhere/locked.xml',
        corpus.valid[0],
      ]);
      expect(report.files[0].readError).toBeTruthy();
      expect(validators.json(report), JSON.stringify(validators.json.errors)).toBe(true);
    } finally {
      fs.chmodSync(p, 0o644);
      fs.rmSync(p);
    }
  });

  it('exitStatus precedence 2 > 1 > 3 > 0', () => {
    const f = (over: object) => ({
      path: 'x',
      schema: { id: 'tei_lite', name: 'TEI Lite', source: 'assumed' as const },
      valid: true,
      wellFormed: true,
      checkingLevel: 'full' as const,
      errorCount: 0,
      warningCount: 0,
      referenceWarningCount: 0,
      skippedChecks: 0,
      diagnostics: [],
      ...over,
    });
    const opts = { minLevel: 'full' as const, maxWarnings: undefined };
    expect(exitStatus([f({})], opts)).toBe(0);
    expect(exitStatus([f({ checkingLevel: 'basic' })], opts)).toBe(3);
    expect(exitStatus([f({ checkingLevel: 'basic' }), f({ errorCount: 1 })], opts)).toBe(1);
    expect(exitStatus([f({ errorCount: 1 }), f({ readError: 'x' })], opts)).toBe(2);
  });

  it('--help and --version', async () => {
    const h = await cli('--help');
    expect(h.code).toBe(0);
    expect(h.stdout).toMatch(/Exit status/);
    const v = await cli('--version');
    expect(v.stdout.trim()).toMatch(/^(dev|\d+\.\d+\.\d+)$/);
  });
});

describe('text format', () => {
  it('path:line:column: severity: message [source]; notes; summary', async () => {
    const r = await cli(
      corpus.invalid[0],
      corpus.partial,
      corpus.reference,
      corpus.broken,
      'corpus/tei/crlf.xml',
    );
    const lines = r.stdout.trimEnd().split('\n');
    expect(
      lines.some((l) => /^corpus\/poems\/bad-type\.xml:\d+:\d+: error: .+ \[relaxng\]$/.test(l)),
    ).toBe(true);
    expect(
      lines.some((l) =>
        /^elsewhere\/pointer\.xml:\d+:\d+: warning: .*#nowhere.* \[reference\]$/.test(l),
      ),
    ).toBe(true);
    expect(
      lines.some((l) => /^elsewhere\/broken\.xml:\d+:\d+: error: .+ \[well-formedness\]$/.test(l)),
    ).toBe(true);
    expect(lines).toContain(
      'corpus/tei/crlf.xml: note: no schema declared; checked against TEI Lite (assumed)',
    );
    expect(
      lines.some((l) =>
        /^elsewhere\/remote\.xml: note: not checked against a schema \(.*not fetched.*\); well-formedness only$/.test(
          l,
        ),
      ),
    ).toBe(true);
    expect(lines.at(-1)).toMatch(
      /^5 files checked: 2 valid; \d+ errors?, 0 warnings, 1 reference warning; 1 not fully checked$/,
    );
    expect(lines).toContain(
      'elsewhere/remote.xml:1:1: note: Schema "private.rng" is not loaded — only well-formedness was checked [checker]',
    );
    // One line per diagnostic: no embedded line breaks.
    for (const l of lines) expect(l).not.toMatch(/\r/);
  });

  it('--quiet: errors only, no notes, no summary', async () => {
    const r = await cli('--quiet', corpus.invalid[0], corpus.partial, corpus.reference);
    const lines = r.stdout.trimEnd().split('\n');
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toMatch(/: error: /);
  });

  it('a schema file among the inputs is listed, not validated', async () => {
    const r = await cli('--schema', 'schemas/poem.rng', 'corpus/poems', 'schemas/poem.rng');
    expect(r.stdout).toMatch(
      /^schemas\/poem\.rng: note: a RELAX NG schema, not validated as a document$/m,
    );
  });

  it('--schema <file.rng> overrides declarations and matches xmllint on the rng-multi docs', async () => {
    const r = await cli('--format', 'json', '--schema', 'schemas/poem.rng', 'corpus/poems');
    const report = JSON.parse(r.stdout);
    const verdict = Object.fromEntries(
      report.files.map((f: { path: string; valid: boolean }) => [f.path, f.valid]),
    );
    // xmllint --relaxng poem.rng: valid.xml validates, bad-type and missing-n fail.
    expect(verdict).toEqual({
      'corpus/poems/bad-type.xml': false,
      'corpus/poems/missing-n.xml': false,
      'corpus/poems/valid.xml': true,
    });
    expect(
      report.files.every((f: { schema: { source: string } }) => f.schema.source === 'option'),
    ).toBe(true);
  });
});

describe('JSON format', () => {
  it('data fields: complete lists, one line each, any character (v0.12.0)', async () => {
    const values = ['a"b', 'c\\d', '$& $1', '', '[x], y', '한 글', 'l\u2028m'];
    const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    fs.writeFileSync(
      path.join(corpus.root, 'schemas/odd.rng'),
      `<element name="r" xmlns="http://relaxng.org/ns/structure/1.0"><attribute name="v"><choice>${values
        .map((v) => `<value type="string">${xml(v)}</value>`)
        .join('')}</choice></attribute><element name="a"><empty/></element></element>`,
    );
    fs.writeFileSync(path.join(corpus.root, 'elsewhere/odd.xml'), '<r v="?"/>');
    const { stdout } = await cli(
      '--format',
      'json',
      '--schema',
      'schemas/odd.rng',
      'elsewhere/odd.xml',
    );
    const report = JSON.parse(stdout);
    expect(validators.json(report), JSON.stringify(validators.json.errors)).toBe(true);
    const [value, content] = report.files[0].diagnostics;
    expect(value).toMatchObject({ code: 'invalid-attribute-value', element: 'r', attribute: 'v' });
    expect([...value.allowedValues].sort()).toEqual([...values].sort());
    expect(content).toMatchObject({ code: 'incomplete-content', missingElements: [['a']] });
    expect(stdout).toContain('"missingElements": [["a"]]');
    expect(stdout.split('\n').filter((l) => l.includes('"allowedValues": ['))[0]).toContain(
      '한 글',
    );
  });

  it('validates against the published report schema, every case', async () => {
    for (const argv of [
      [...corpus.valid],
      [...corpus.invalid, corpus.partial, corpus.reference, corpus.broken],
      ['--quiet', ...corpus.invalid],
      ['--schematron', corpus.rules, '--max-warnings', '3', '--min-level', 'basic', 'corpus'],
      ['--schema', 'tei_all', '--no-embedded-rules', '--no-references', 'corpus/tei'],
    ]) {
      const r = await cli('--format', 'json', ...argv);
      const report = JSON.parse(r.stdout);
      expect(validators.json(report), JSON.stringify(validators.json.errors)).toBe(true);
      expect(report.exitCode).toBe(r.code);
      expect(report.summary.files).toBe(report.files.length);
    }
  });

  it('the schema rejects a report that breaks it (self-check)', async () => {
    const report = JSON.parse((await cli('--format', 'json', ...corpus.invalid)).stdout);
    report.files[0].diagnostics[0].source = 'xsd';
    expect(validators.json(report)).toBe(false);
    delete report.summary;
    expect(validators.json(report)).toBe(false);
  });

  it('--output writes the report to a file and nothing to stdout', async () => {
    const r = await cli('--format', 'json', '--output', 'out/report.json', ...corpus.invalid);
    expect(r.stdout).toBe('');
    // --output into a folder that does not exist is an I/O error (exit 2)...
    expect(r.code).toBe(EXIT.USAGE_OR_IO);
    fs.mkdirSync(path.join(corpus.root, 'out'), { recursive: true });
    const ok = await cli('--format', 'json', '--output', 'out/report.json', ...corpus.invalid);
    expect(ok.code).toBe(EXIT.PROBLEMS);
    expect(ok.stdout).toBe('');
    const written = JSON.parse(fs.readFileSync(path.join(corpus.root, 'out/report.json'), 'utf8'));
    expect(written.files).toHaveLength(2);
  });
});

describe('SARIF format', () => {
  it('validates against the OASIS SARIF 2.1.0 schema, every case', async () => {
    for (const argv of [
      [...corpus.valid],
      [...corpus.invalid, corpus.partial, corpus.reference, corpus.broken],
      ['--schematron', corpus.rules, 'corpus'],
    ]) {
      const r = await cli('--format', 'sarif', ...argv);
      const log = JSON.parse(r.stdout);
      expect(validators.sarif(log), JSON.stringify(validators.sarif.errors)).toBe(true);
      expect(log.version).toBe('2.1.0');
      expect(log.runs[0].invocations[0].exitCode).toBe(r.code);
    }
  });

  it('results carry the kind and the names in `properties` (v0.12.0)', async () => {
    const [report, log] = await Promise.all(
      ['json', 'sarif'].map(async (f) =>
        JSON.parse((await cli('--format', f, ...corpus.invalid)).stdout),
      ),
    );
    const diagnostics = report.files.flatMap((f: { diagnostics: object[] }) => f.diagnostics);
    const pick = ({ code, element, parent, attribute }: Record<string, string>) =>
      JSON.parse(JSON.stringify({ code, element, parent, attribute }));
    const properties = log.runs[0].results.map((r: { properties: object }) => r.properties);
    expect(properties).toEqual(diagnostics.map(pick));
    expect(properties.some((p: { element?: string }) => p.element)).toBe(true);
  });

  it('results carry the rule (source), level and region', async () => {
    const log = JSON.parse(
      (await cli('--format', 'sarif', corpus.invalid[0], corpus.reference)).stdout,
    );
    const results = log.runs[0].results as {
      ruleId: string;
      ruleIndex: number;
      level: string;
      locations: {
        physicalLocation: {
          artifactLocation: { uri: string };
          region?: { startLine: number; startColumn: number };
        };
      }[];
    }[];
    const rules = log.runs[0].tool.driver.rules.map((r: { id: string }) => r.id);
    for (const res of results) expect(rules[res.ruleIndex]).toBe(res.ruleId);
    const error = results.find((r) => r.ruleId === 'relaxng')!;
    expect(error.level).toBe('error');
    expect(error.locations[0].physicalLocation.artifactLocation.uri).toBe(
      'corpus/poems/bad-type.xml',
    );
    expect(error.locations[0].physicalLocation.region!.startLine).toBeGreaterThan(0);
    expect(results.find((r) => r.ruleId === 'reference')!.level).toBe('warning');
  });

  it('the vendored schema rejects a broken log (self-check)', () => {
    expect(validators.sarif({ version: '2.1.0', runs: [{ tool: {} }] })).toBe(false);
  });
});
