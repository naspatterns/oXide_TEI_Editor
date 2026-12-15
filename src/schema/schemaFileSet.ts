/**
 * Several schema files supplied together (v0.6.0): which one is the main
 * schema, and which are the files it pulls in?
 */

import { listRngReferences, rngFileName, type RngFile } from './relaxng';
import { explainAmbiguousSchemaSet } from './schemaFile';

export interface SchemaFileSet {
  main: RngFile;
  companions: RngFile[];
}

/** Paths an RNG source refers to directly (<include>/<externalRef>). */
function directReferences(file: RngFile): string[] {
  return listRngReferences(file.path, file.text, () => null).missing;
}

/**
 * Split a set of RELAX NG files into the main schema + its companions.
 *
 * - No file refers to another one → null: the files are independent schemas.
 * - Otherwise the main schema is the one file nobody refers to; when several
 *   qualify, the only one of them with a <start>.
 *
 * @throws SchemaLoadError ('ambiguous-set') when no single main schema stands out.
 */
export function splitSchemaFileSet(files: RngFile[]): SchemaFileSet | null {
  if (files.length < 2) return files.length === 1 ? { main: files[0], companions: [] } : null;
  const referenced = new Set<string>();
  for (const file of files) {
    for (const ref of directReferences(file)) referenced.add(rngFileName(ref).toLowerCase());
  }
  if (referenced.size === 0) return null;
  let roots = files.filter((f) => !referenced.has(rngFileName(f.path).toLowerCase()));
  if (roots.length > 1) {
    const withStart = roots.filter((f) => /<(?:[\w.-]+:)?start\b/.test(f.text));
    if (withStart.length === 1) roots = withStart;
  }
  if (roots.length !== 1) {
    throw explainAmbiguousSchemaSet((roots.length > 0 ? roots : files).map((f) => f.path));
  }
  const main = roots[0];
  return { main, companions: files.filter((f) => f !== main) };
}
