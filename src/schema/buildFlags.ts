/**
 * Build flags (v0.11.1). Dependency-free: used by the core, the Node library
 * and the browser validator as well as by the app.
 */

/**
 * True only in the slim embed build (`npm run build:embed:slim`, `define` in
 * vite.embed.config.ts): for host apps that always supply their schema. The
 * built-in TEI schemas (grammars and tables), the AI demo and the corpus
 * Problems panel are not in it — the code that would load them is removed at
 * build time where this constant guards an `import()`.
 */
export const IS_EMBED_SLIM: boolean = typeof __EMBED_SLIM__ !== 'undefined' && __EMBED_SLIM__;

let builtinsIncluded = !IS_EMBED_SLIM;

/** False in the slim embed build: there is no built-in TEI schema to load. */
export function builtinSchemasIncluded(): boolean {
  return builtinsIncluded;
}

/** Tests only: behave as the slim build does (or not). */
export function __setBuiltinSchemasIncludedForTests(value: boolean): void {
  builtinsIncluded = value;
}

/** What loading a left-out part rejects with (never reached by the app itself). */
export function notInThisBuild(what: string): Error {
  return new Error(`${what} is not part of this build (slim embed build)`);
}
