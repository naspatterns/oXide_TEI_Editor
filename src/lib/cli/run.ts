/**
 * `oxide-validate` (v0.9.0): the command-line validator. `runCli` is the
 * whole program minus the process: arguments in, report written, exit
 * status returned — so tests can run it in-process as well as through the
 * built bin (tests/cli.test.ts does both).
 */
import { writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import {
  loadBuiltinSchema,
  loadRelaxNgSchema,
  loadSchematron,
  validateFiles,
  VERSION,
  type FileResult,
  type Schema,
  type SchematronRules,
} from '../index';
import { diskFileResolver, diskSchemaFileResolver, readXmlFile } from '../disk';
import { HELP, meetsLevel, parseArgs, UsageError, type CliOptions } from './args';
import { discoverFiles, displayPath, InputError } from './discover';
import { formatJson, formatSarif, formatText, totals, type CliReport } from './report';

export interface CliIO {
  cwd: string;
  stdout(text: string): void;
  stderr(text: string): void;
}

export const EXIT = { OK: 0, PROBLEMS: 1, USAGE_OR_IO: 2, NOT_FULLY_CHECKED: 3 } as const;

class FatalError extends Error {}

function problem(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/\s*\n\s*/g, ' ').trim();
}

async function loadSchemaOption(value: string, cwd: string): Promise<Schema> {
  if (value === 'tei_all' || value === 'tei_lite') return loadBuiltinSchema(value);
  const file = resolve(cwd, value);
  let text: string;
  try {
    text = await readXmlFile(file);
  } catch (err) {
    throw new FatalError(`--schema ${value}: cannot read the file (${problem(err)})`);
  }
  try {
    return await loadRelaxNgSchema(text, { path: basename(file), resolve: diskFileResolver(file) });
  } catch (err) {
    throw new FatalError(`--schema ${value}: ${problem(err)}`);
  }
}

async function loadRuleSet(value: string, cwd: string): Promise<SchematronRules> {
  const file = resolve(cwd, value);
  let text: string;
  try {
    text = await readXmlFile(file);
  } catch (err) {
    throw new FatalError(`--schematron ${value}: cannot read the file (${problem(err)})`);
  }
  try {
    return await loadSchematron(text, { path: basename(file), resolve: diskFileResolver(file) });
  } catch (err) {
    throw new FatalError(`--schematron ${value}: ${problem(err)}`);
  }
}

/** The exit status for a set of results (see HELP for the table). */
export function exitStatus(
  files: readonly FileResult[],
  opts: Pick<CliOptions, 'maxWarnings' | 'minLevel'>,
): number {
  const t = totals(files);
  if (t.unreadable > 0) return EXIT.USAGE_OR_IO;
  const tooManyWarnings =
    opts.maxWarnings === undefined
      ? t.warnings > 0
      : t.warnings + t.referenceWarnings > opts.maxWarnings;
  if (t.errors > 0 || tooManyWarnings) return EXIT.PROBLEMS;
  if (files.some((f) => !meetsLevel(f.checkingLevel, opts.minLevel))) return EXIT.NOT_FULLY_CHECKED;
  return EXIT.OK;
}

export async function runCli(argv: readonly string[], io: CliIO): Promise<number> {
  let opts: CliOptions;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    io.stderr(`oxide-validate: ${err.message}\nTry 'oxide-validate --help'.\n`);
    return EXIT.USAGE_OR_IO;
  }
  if (opts.help) {
    io.stdout(HELP);
    return EXIT.OK;
  }
  if (opts.version) {
    io.stdout(`${VERSION}\n`);
    return EXIT.OK;
  }

  try {
    const found = discoverFiles(opts.inputs, io.cwd);
    const schema = opts.schema !== undefined ? await loadSchemaOption(opts.schema, io.cwd) : null;
    const ruleSets: CliReport['ruleSets'] = [];
    for (const file of opts.schematron)
      ruleSets.push({
        file: displayPath(resolve(io.cwd, file), io.cwd),
        rules: await loadRuleSet(file, io.cwd),
      });

    const absolute = new Map(found.map((f) => [f.display, f.absolute]));
    const { files, skippedSchemaFiles } = await validateFiles(
      found.map((f) => ({ path: f.display, read: () => readXmlFile(f.absolute) })),
      {
        schema,
        schematron: ruleSets.map((r) => r.rules),
        embeddedRules: opts.embeddedRules,
        references: opts.references,
        resolveSchemaFile: (href, docPath) =>
          diskSchemaFileResolver(href, absolute.get(docPath) ?? resolve(io.cwd, docPath)),
      },
    );

    const report: CliReport = {
      toolVersion: VERSION,
      files,
      skippedSchemaFiles,
      schemaOption: opts.schema ?? null,
      ruleSets,
      options: {
        embeddedRules: opts.embeddedRules,
        references: opts.references,
        maxWarnings: opts.maxWarnings ?? null,
        minLevel: opts.minLevel,
      },
      exitCode: exitStatus(files, opts),
    };
    for (const f of files)
      if (f.readError) io.stderr(`oxide-validate: ${f.path}: ${problem(f.readError)}\n`);

    const text =
      opts.format === 'json'
        ? formatJson(report, opts.quiet)
        : opts.format === 'sarif'
          ? formatSarif(report, opts.quiet)
          : formatText(report, opts.quiet);
    if (opts.output !== undefined) {
      try {
        await writeFile(resolve(io.cwd, opts.output), text, 'utf8');
      } catch (err) {
        throw new FatalError(`--output ${opts.output}: cannot write the report (${problem(err)})`);
      }
    } else io.stdout(text);
    return report.exitCode;
  } catch (err) {
    if (err instanceof FatalError || err instanceof InputError) {
      io.stderr(`oxide-validate: ${err.message}\n`);
      return EXIT.USAGE_OR_IO;
    }
    throw err;
  }
}
