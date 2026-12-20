// @vitest-environment node
/**
 * v0.9.0: the BUILT `oxide-validate` (vite.lib.config.ts output) run as a
 * child process, as a user runs it: real argv, stdout/stderr, exit codes,
 * the three formats. Builds into node_modules/.cache/oxide-cli-test (so the
 * bin finds the dependencies exactly as an installed package would) unless
 * OXIDE_CLI_BIN names an already built cli.js (CI: dist-lib/cli.js after
 * `npm run build:lib`).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeCorpus, reportValidators, type Corpus } from './cliCorpus';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'node_modules/.cache/oxide-cli-test');
let bin: string;
let corpus: Corpus;
const validators = reportValidators();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
  version: string;
};

beforeAll(() => {
  corpus = makeCorpus();
  if (process.env.OXIDE_CLI_BIN) {
    bin = path.resolve(ROOT, process.env.OXIDE_CLI_BIN);
    return;
  }
  execFileSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules/vite/bin/vite.js'),
      'build',
      '-c',
      'vite.lib.config.ts',
      '--outDir',
      OUT,
      '--logLevel',
      'error',
    ],
    { cwd: ROOT, stdio: 'pipe' },
  );
  bin = path.join(OUT, 'cli.js');
}, 180_000);

afterAll(() => corpus.cleanup());

function run(...argv: string[]) {
  const r = spawnSync(process.execPath, [bin, ...argv], { cwd: corpus.root, encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

// Every test starts the built bin several times; each start loads jsdom and
// compiles a grammar (~1 s on a laptop, several on a loaded CI runner under
// coverage), so the default 5 s is not enough (it timed out on CI at v0.10.1).
describe('built oxide-validate (child process)', { timeout: 120_000 }, () => {
  it('starts with a shebang and reports the package version', () => {
    expect(fs.readFileSync(bin, 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true);
    expect(run('--version')).toMatchObject({ code: 0, stdout: `${pkg.version}\n` });
    expect(run('--help').stdout).toMatch(/^Usage: oxide-validate/);
  });

  it('exit 0 / 1 / 2 / 3', () => {
    expect(run(...corpus.valid).code).toBe(0);
    expect(run(...corpus.invalid).code).toBe(1);
    expect(run(corpus.broken).code).toBe(1);
    expect(run('--bogus').code).toBe(2);
    expect(run('missing.xml').code).toBe(2);
    expect(run(corpus.partial).code).toBe(3);
    expect(run('--min-level', 'none', corpus.partial).code).toBe(0);
  });

  it('text: one line per diagnostic and a summary; nothing on stderr', () => {
    const r = run('corpus');
    expect(r.code).toBe(1);
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^corpus\/poems\/bad-type\.xml:\d+:\d+: error: .+ \[relaxng\]$/m);
    expect(r.stdout.trimEnd().split('\n').at(-1)).toMatch(/^5 files checked: 3 valid; /);
    // The console output of the core is compiled out of the build.
    expect(r.stdout).not.toMatch(/\[SchemaEngine\]/);
  });

  it('XPath 2.0 rules run in the built bin (fontoxpath loads under plain Node)', () => {
    const dir = path.join(ROOT, 'tests/fixtures/schematron/xpath2');
    const r = run(
      '--format',
      'json',
      '--min-level',
      'none',
      '--schematron',
      path.join(dir, 'rules.sch'),
      path.join(dir, 'invalid.xml'),
      path.join(dir, 'valid.xml'),
    );
    const report = JSON.parse(r.stdout);
    expect(report.ruleSets[0]).toMatchObject({ active: 3, skipped: 0 });
    const [invalid, valid] = report.files;
    expect(invalid.skippedChecks).toBe(0);
    expect(
      invalid.diagnostics.filter((d: { source: string }) => d.source === 'schematron').length,
    ).toBeGreaterThan(0);
    // (the fixtures are not TEI: the assumed TEI Lite grammar complains; only the rules matter here)
    expect(valid.diagnostics.filter((d: { source: string }) => d.source === 'schematron')).toEqual(
      [],
    );
    expect(r.code).toBe(1);
  });

  it('json and sarif validate against their schemas', () => {
    const json = run('--format', 'json', 'corpus', 'elsewhere');
    const report = JSON.parse(json.stdout);
    expect(validators.json(report), JSON.stringify(validators.json.errors)).toBe(true);
    expect(report.tool.version).toBe(pkg.version);
    expect(report.exitCode).toBe(json.code);

    const sarif = run('--format', 'sarif', '--schematron', corpus.rules, 'corpus', 'elsewhere');
    const log = JSON.parse(sarif.stdout);
    expect(validators.sarif(log), JSON.stringify(validators.sarif.errors)).toBe(true);
    expect(log.runs[0].invocations[0].exitCode).toBe(sarif.code);
    expect(log.runs[0].results.length).toBeGreaterThan(0);
  });

  it('the library entry imports under plain Node and validates', () => {
    const entry = path.join(path.dirname(bin), 'index.js');
    const script = `
      const lib = await import(${JSON.stringify(pathToFileURL(entry).href)});
      const schema = await lib.loadBuiltinSchema('tei_lite');
      const r = await lib.validateDocument('<TEI xmlns="http://www.tei-c.org/ns/1.0"><text/></TEI>', { schema });
      console.log(JSON.stringify({ level: r.checkingLevel, errors: r.errorCount, version: lib.VERSION }));
    `;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(r.stderr).toBe('');
    const out = JSON.parse(r.stdout);
    expect(out).toMatchObject({ level: 'full', version: pkg.version });
    expect(out.errors).toBeGreaterThan(0);
  });
});
