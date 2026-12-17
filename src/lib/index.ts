/**
 * oXide TEI validator — the Node entry point (v0.9.0).
 *
 * The same checks as the editor (RELAX NG grammar, embedded and separate
 * Schematron rules, reference warnings), for programs. Importing this module
 * installs the Node XML platform (jsdom + `xpath` + fontoxpath; see
 * nodePlatform.ts) the first time a check needs a DOM.
 *
 *   import { loadBuiltinSchema, validateDocument } from 'oxide-tei-editor';
 *   const schema = await loadBuiltinSchema('tei_all');
 *   const result = await validateDocument(xmlText, { schema });
 *
 *   import { validatePaths } from 'oxide-tei-editor';
 *   const { files } = await validatePaths(['corpus/a.xml', 'corpus/b.xml']);
 *
 * Nothing is fetched from the network: schema references are read from disk
 * relative to the document; absolute URLs other than the official TEI ones
 * (which map to the built-in schemas) are reported as unavailable.
 */
import { getXmlPlatform, setXmlPlatform, type XmlPlatform } from '../schema/platform';
import { createNodePlatform } from './nodePlatform';
import { diskSchemaFileResolver, readXmlFile } from './disk';
import { validateFiles, type ValidateFilesOptions, type ValidateFilesResult } from '../core/api';

export * from '../core/api';
export { createNodePlatform, setXmlPlatform, getXmlPlatform, type XmlPlatform };
export { decodeXml, diskFileResolver, diskSchemaFileResolver, readXmlFile } from './disk';

/** The package version (`define` at build time; 'dev' when run from source). */
export const VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

// The Node platform, created on first use (a jsdom window costs ~20 ms).
// Installed on import, also where browser globals exist (a jsdom test
// environment: jsdom's own XPath cannot run prefixed Schematron rules); a
// host can install another one afterwards with setXmlPlatform.
let nodePlatform: XmlPlatform | null = null;
const lazy = (): XmlPlatform => (nodePlatform ??= createNodePlatform());
setXmlPlatform({
  name: 'node',
  parseXml: (text) => lazy().parseXml(text),
  serializeXml: (node) => lazy().serializeXml(node),
  evaluateXPath1: (...args) => lazy().evaluateXPath1(...args),
  compilesXPath1: (...args) => lazy().compilesXPath1(...args),
  createXPath2DomFacade: () => lazy().createXPath2DomFacade(),
});

/**
 * Validate files on disk (paths as given; relative to the current
 * directory). Each file is read as the editor would (BOM / declared
 * encoding, line ends normalized) and checked against its own declared
 * schema unless `options.schema` is given; project schemas are read relative
 * to the document.
 */
export function validatePaths(
  paths: readonly string[],
  options: ValidateFilesOptions = {},
): Promise<ValidateFilesResult> {
  return validateFiles(
    paths.map((path) => ({ path, read: () => readXmlFile(path) })),
    { resolveSchemaFile: diskSchemaFileResolver, ...options },
  );
}
