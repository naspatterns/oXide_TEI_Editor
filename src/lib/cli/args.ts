/**
 * Command-line options of `oxide-validate` (v0.9.0). A small hand-written
 * parser: no dependency, every option and error is tested.
 */
import type { CheckingLevel } from '../../core/api';

export type OutputFormat = 'text' | 'json' | 'sarif';

export interface CliOptions {
  inputs: string[];
  /** 'tei_all' | 'tei_lite' | a path to a .rng file; absent: each file's own declaration. */
  schema?: string;
  schematron: string[];
  embeddedRules: boolean;
  references: boolean;
  format: OutputFormat;
  output?: string;
  quiet: boolean;
  /** Absent: validity warnings are problems; reference warnings never fail. */
  maxWarnings?: number;
  /** Files checked below this level make the exit status 3 (default 'full'). */
  minLevel: CheckingLevel;
  help: boolean;
  version: boolean;
}

export class UsageError extends Error {}

const LEVELS: readonly CheckingLevel[] = ['full', 'limited', 'basic', 'none'];
const FORMATS: readonly OutputFormat[] = ['text', 'json', 'sarif'];

export const HELP = `Usage: oxide-validate [options] <file|directory|glob>...

Validate TEI / XML documents with oXide's checks: RELAX NG (the official TEI
grammars or your own schema), the Schematron rules embedded in the schema and
any extra rule sets, and advisory reference warnings. Nothing is fetched from
the network.

Inputs
  file                 an XML file
  directory            every *.xml and *.tei file below it (dot-folders and
                       node_modules are skipped)
  glob                 *, **, ?, [abc] and {a,b} patterns (quote them so the
                       shell does not expand them first)

Options
  --schema <id|file>   tei_all, tei_lite, or a .rng file for every document.
                       Default: each document's own <?xml-model?> declaration
                       (a relative href is read from disk next to the
                       document; the official TEI URLs mean the built-ins);
                       documents that declare nothing are checked against
                       TEI Lite, reported as "assumed".
  --schematron <file>  an extra Schematron rule set (repeatable); files it
                       includes are read relative to it
  --no-embedded-rules  do not run the Schematron rules embedded in the schema
  --references         advisory reference warnings (default)
  --no-references      no reference warnings
  --format <name>      text (default), json, or sarif
  --output <file>      write the report to a file instead of stdout
  --quiet              report errors only
  --max-warnings <n>   fail when there are more than n warnings, reference
                       warnings included. Default: any validity warning fails,
                       reference warnings never do.
  --min-level <level>  full (default), limited, basic or none: exit with 3
                       when a file was checked less thoroughly than this
  -h, --help           show this help
  -v, --version        show the version

Exit status
  0  every file is valid and was checked at the --min-level or better
  1  problems: an error, or warnings beyond what --max-warnings allows
  2  usage or I/O error (bad option, no input, unreadable file or schema)
  3  no problem found, but some file could only be checked at a lower level
     (limited: its grammar or its entities could not be used; basic: the
     schema has no usable grammar; none: no schema could be loaded)
`;

/** Parse argv (without node and the script). Throws UsageError. */
export function parseArgs(argv: readonly string[]): CliOptions {
  const opts: CliOptions = {
    inputs: [],
    schematron: [],
    embeddedRules: true,
    references: true,
    format: 'text',
    quiet: false,
    minLevel: 'full',
    help: false,
    version: false,
  };
  let i = 0;
  const value = (name: string, inline: string | undefined): string => {
    if (inline !== undefined) return inline;
    const next = argv[++i];
    if (next === undefined || (next.startsWith('-') && next !== '-'))
      throw new UsageError(`${name} needs a value`);
    return next;
  };
  let onlyInputs = false;
  for (; i < argv.length; i++) {
    const arg = argv[i];
    if (onlyInputs || !arg.startsWith('-') || arg === '-') {
      if (arg === '-') throw new UsageError('reading from standard input is not supported');
      opts.inputs.push(arg);
      continue;
    }
    if (arg === '--') {
      onlyInputs = true;
      continue;
    }
    const eq = arg.indexOf('=');
    const name = arg.startsWith('--') && eq !== -1 ? arg.slice(0, eq) : arg;
    const inline = arg.startsWith('--') && eq !== -1 ? arg.slice(eq + 1) : undefined;
    const flag = () => {
      if (inline !== undefined) throw new UsageError(`${name} takes no value`);
    };
    switch (name) {
      case '-h':
      case '--help':
        flag();
        opts.help = true;
        break;
      case '-v':
      case '--version':
        flag();
        opts.version = true;
        break;
      case '--schema':
        if (opts.schema !== undefined) throw new UsageError('--schema can be given once');
        opts.schema = value(name, inline);
        break;
      case '--schematron':
        opts.schematron.push(value(name, inline));
        break;
      case '--no-embedded-rules':
        flag();
        opts.embeddedRules = false;
        break;
      case '--references':
        flag();
        opts.references = true;
        break;
      case '--no-references':
        flag();
        opts.references = false;
        break;
      case '--format': {
        const f = value(name, inline);
        if (!(FORMATS as readonly string[]).includes(f))
          throw new UsageError(`--format must be one of ${FORMATS.join(', ')}`);
        opts.format = f as OutputFormat;
        break;
      }
      case '--output':
        opts.output = value(name, inline);
        break;
      case '--quiet':
        flag();
        opts.quiet = true;
        break;
      case '--max-warnings': {
        const v = value(name, inline);
        if (!/^\d+$/.test(v)) throw new UsageError('--max-warnings must be a whole number ≥ 0');
        opts.maxWarnings = Number(v);
        break;
      }
      case '--min-level': {
        const v = value(name, inline);
        if (!(LEVELS as readonly string[]).includes(v))
          throw new UsageError(`--min-level must be one of ${LEVELS.join(', ')}`);
        opts.minLevel = v as CheckingLevel;
        break;
      }
      default:
        throw new UsageError(`unknown option ${name}`);
    }
  }
  if (!opts.help && !opts.version && opts.inputs.length === 0)
    throw new UsageError('no input files (see --help)');
  return opts;
}

/** True when `level` is at least as thorough as `min`. */
export function meetsLevel(level: CheckingLevel, min: CheckingLevel): boolean {
  return LEVELS.indexOf(level) <= LEVELS.indexOf(min);
}
