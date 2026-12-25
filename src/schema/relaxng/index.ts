import type { ValidationError } from '../../types/schema';
import { compileGrammar, type CompileOptions, type Grammar } from './compile';
import { flattenRng, hasExternalReferences } from './includes';
import { validateWithGrammar, type GrammarValidateOptions } from './validate';

export {
  compileGrammar,
  GrammarUnsupportedError,
  type CompileOptions,
  type Grammar,
} from './compile';
export {
  exactPathResolver,
  fileSetResolver,
  flattenRng,
  hasExternalReferences,
  IncludeError,
  listRngReferences,
  resolveRngHref,
  rngFileName,
  type RngFile,
  type RngResolver,
} from './includes';
export {
  validateWithGrammar,
  referenceProblem,
  setExpectationReader,
  type GrammarValidateOptions,
} from './validate';

/**
 * Derivatives are memoized on the pattern graph, which therefore grows with
 * the variety of documents validated. Past this many patterns the grammar is
 * recompiled from source — a cheap reset that bounds memory in long sessions.
 */
const MAX_PATTERNS = 400_000;

/** A compiled RELAX NG schema, ready to validate documents. */
export class RngGrammar {
  private compiled: Grammar;
  /** Single-document source (multi-file schemas are flattened once, here). */
  private readonly source: string;

  /**
   * @throws GrammarUnsupportedError when the schema cannot be compiled, or
   *   IncludeError when a multi-file schema cannot be assembled.
   */
  constructor(source: string, options: CompileOptions = {}) {
    this.source =
      options.resolve && hasExternalReferences(source)
        ? flattenRng(source, options.path ?? 'schema.rng', options.resolve)
        : source;
    this.compiled = compileGrammar(this.source);
  }

  /**
   * @param options.references opt-in reference checks (v0.8.0): advisory
   *   warnings only, never part of the xmllint gate. Default off.
   */
  validate(xml: string, options: GrammarValidateOptions = {}): ValidationError[] {
    if (this.compiled.builder.size > MAX_PATTERNS) this.compiled = compileGrammar(this.source);
    return validateWithGrammar(xml, this.compiled, options);
  }
}
