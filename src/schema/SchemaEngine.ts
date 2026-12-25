import type { SchemaInfo, ElementSpec } from '../types/schema';
import { schemaSourceFingerprint } from '../utils/contentFingerprint';
import { getTeiLiteElements, getTeiAllElements, getElementCounts } from './teiStaticSchema';
import { IS_EMBED_SLIM, notInThisBuild } from './buildFlags';
import { parseRng } from './rngParser';
import { extractEmbeddedSchematron } from './schematron';
import { t } from '../i18n/translate';
import {
  exactPathResolver,
  fileSetResolver,
  flattenRng,
  hasExternalReferences,
  IncludeError,
  RngGrammar,
  type RngFile,
} from './relaxng';
import {
  classifySchemaFile,
  explainEmptyRng,
  explainIncludeProblem,
  explainMissingIncludes,
  explainNotWellFormed,
  explainUnusableSchemaFile,
  SchemaLoadError,
} from './schemaFile';

/** Where a multi-file schema's other files come from (v0.6.0). */
export interface CustomRngFiles {
  /**
   * Files selected/dropped together with the schema, or read from the open
   * folder. Paths are relative to the same root as `mainPath`.
   */
  companions?: RngFile[];
  /** Path of the main file (default: its file name). */
  mainPath?: string;
  /**
   * The companions were read from an open folder (v0.6.1): resolve the
   * schema's references by exact path only. Without it (an upload/drop set,
   * which is flat) a reference may also be answered by the one file of that
   * name.
   */
  exactPaths?: boolean;
}

/**
 * SchemaEngine is the central module for loading, parsing, and managing TEI schemas.
 * It provides ElementSpec[] data for autocompletion and validation.
 *
 * Built-in schemas are always freshly constructed from the static data
 * to avoid stale cache issues during development (HMR).
 * Custom schemas (uploaded .rng files) are cached since they're expensive to parse.
 */
export class SchemaEngine {
  private customCache = new Map<string, SchemaInfo>();
  /** Compiled official grammars + their embedded rules, by built-in id. */
  private builtinGrammars = new Map<
    string,
    Promise<Pick<SchemaInfo, 'grammar' | 'embeddedRules' | 'grammarLoadError'>>
  >();

  /** Fetch the official .rng source of a built-in (lazy chunk). Overridable in tests. */
  protected importOfficialGrammar(id: string): Promise<string> {
    // The slim embed build has no grammar chunks (v0.11.1): a constant, so
    // the bundler drops both imports there.
    if (IS_EMBED_SLIM) return Promise.reject(notInThisBuild(`The ${id} grammar`));
    return (
      id === 'tei_all'
        ? import('./official/tei_all.rng?raw')
        : import('./official/tei_lite.rng?raw')
    ).then((m) => m.default);
  }

  /**
   * The official TEI grammar behind a built-in schema. The .rng sources are
   * separate lazy chunks (tei_all.rng is ~1 MB), compiled once per session.
   * A failure here must not take the schema down: completion still works and
   * validation falls back to the heuristic checks — but the schema says so
   * (`grammarLoadError`) and the failure is NOT cached, so a later
   * `loadBuiltin` (the status bar's retry) tries the download again.
   */
  private builtinGrammar(
    id: string,
    name: string,
  ): Promise<Pick<SchemaInfo, 'grammar' | 'embeddedRules' | 'grammarLoadError'>> {
    let pending = this.builtinGrammars.get(id);
    if (!pending) {
      // The attempt reads its own promise (below) to forget itself on failure.
      const slot: {
        attempt?: Promise<Pick<SchemaInfo, 'grammar' | 'embeddedRules' | 'grammarLoadError'>>;
      } = {};
      slot.attempt = (async () => {
        try {
          // Settle asynchronously even if the import throws synchronously, so
          // `slot.attempt` is assigned before the catch reads it.
          await null;
          const source = await this.importOfficialGrammar(id);
          return {
            grammar: new RngGrammar(source),
            embeddedRules: extractEmbeddedSchematron(source, name),
          };
        } catch (err) {
          console.error(`Could not load the official grammar for ${name}:`, err);
          // Forget the failed attempt (only if it is still the cached one).
          if (this.builtinGrammars.get(id) === slot.attempt) this.builtinGrammars.delete(id);
          return { grammarLoadError: err instanceof Error ? err.message : String(err) };
        }
      })();
      pending = slot.attempt;
      this.builtinGrammars.set(id, pending);
    }
    return pending;
  }

  /**
   * Forget everything cached for an uploaded schema (its parsed info, with
   * the compiled grammar and embedded rules) — used when the user removes it.
   */
  forgetCustom(id: string): void {
    for (const key of [...this.customCache.keys()]) {
      if (key.startsWith(`${id}#`)) this.customCache.delete(key);
    }
  }

  /** Load a built-in schema by ID */
  async loadBuiltin(id: string): Promise<SchemaInfo> {
    let elements: ElementSpec[];
    let name: string;

    switch (id) {
      case 'tei_lite':
        elements = getTeiLiteElements();
        name = 'TEI Lite';
        break;
      case 'tei_all':
        // Triggers a one-time dynamic import of teiP5Generated (~528 KB).
        elements = await getTeiAllElements();
        name = 'TEI All';
        // Log element counts for diagnostics (dev mode only)
        if (import.meta.env.DEV) {
          const counts = await getElementCounts();
          console.log('[SchemaEngine] TEI All element counts:', counts);
          console.log(`[SchemaEngine] Total unique elements: ${elements.length}`);
        }
        break;
      default:
        throw new Error(`Unknown builtin schema: ${id}`);
    }

    const info = this.buildSchemaInfo(id, name, elements);
    Object.assign(info, await this.builtinGrammar(id, name));
    return info;
  }

  /**
   * Load a custom schema from RNG XML source.
   *
   * @param name      display name; the schema id is `custom_<name>`
   * @param fileName  original file name, used in error messages
   * @param files     the other files of a multi-file schema (<include>,
   *                  <externalRef>); they are merged into one grammar
   * @throws SchemaLoadError with a user-facing explanation whenever the file
   *   cannot serve as a schema — it is never registered as an empty schema,
   *   and a multi-file schema with a missing file is never registered partly
   *   (the message names every missing file).
   */
  async loadCustomRng(
    rngXml: string,
    name: string,
    fileName: string = `${name}.rng`,
    files: CustomRngFiles = {},
  ): Promise<SchemaInfo> {
    const id = `custom_${name}`;
    const companions = files.companions ?? [];
    // Cache by CONTENT, not by name: re-uploading an edited schema with the
    // same file name must reflect the edits (previously it returned the
    // stale first parse until a full page reload).
    const cacheKey = `${id}#${hashString(
      [
        files.exactPaths ? `\u0001${files.mainPath ?? ''}\u0001` : '',
        rngXml,
        ...companions.map((f) => `\u0000${f.path}\u0000${f.text}`),
      ].join(''),
    )}`;
    const cached = this.customCache.get(cacheKey);
    if (cached) return cached;

    const kind = classifySchemaFile(rngXml, fileName);
    const unusable = explainUnusableSchemaFile(kind, fileName);
    if (unusable) throw unusable;
    if (kind === 'schematron') {
      throw new SchemaLoadError(kind, t('schema.schematronNotSchema', fileName));
    }

    // A multi-file schema is merged into ONE source first, so the completion
    // tables, the embedded rules and the grammar all see the same schema.
    let source = rngXml;
    if (hasExternalReferences(rngXml)) {
      try {
        source = flattenRng(
          rngXml,
          files.mainPath ?? fileName,
          files.exactPaths ? exactPathResolver(companions) : fileSetResolver(companions),
        );
      } catch (err) {
        if (err instanceof IncludeError) {
          if (err.code === 'missing') throw explainMissingIncludes(fileName, err.files);
          if (err.code === 'not-well-formed') {
            throw explainNotWellFormed(err.files[0] ?? fileName, err.message);
          }
          throw explainIncludeProblem(fileName, err.message);
        }
        throw explainNotWellFormed(fileName, err instanceof Error ? err.message : '');
      }
    }

    let elements: ElementSpec[];
    try {
      elements = parseRng(source);
    } catch (err) {
      throw explainNotWellFormed(
        fileName,
        err instanceof Error ? err.message.replace(/^RNG parse error:\s*/, '') : '',
      );
    }

    if (elements.length === 0) {
      throw explainEmptyRng(fileName);
    }

    const info = this.buildSchemaInfo(id, name, elements);
    info.sourceFileName = fileName;
    info.sourceFingerprint = schemaSourceFingerprint(rngXml, companions);
    if (files.exactPaths && files.mainPath) info.workspacePath = files.mainPath;
    if (companions.length > 0) info.sourceFileCount = 1 + companions.length;
    info.embeddedRules = extractEmbeddedSchematron(source, name);
    try {
      info.grammar = new RngGrammar(source);
    } catch (err) {
      // Not compilable: the heuristic checks still apply. Never a reason to
      // refuse the schema.
      console.warn(`Grammar-based validation unavailable for ${fileName}:`, err);
    }

    // Bound the cache — schema-iteration workflows would otherwise
    // accumulate one entry per edit for the whole session.
    if (this.customCache.size >= 8) {
      this.customCache.clear();
    }
    this.customCache.set(cacheKey, info);
    return info;
  }

  /** Build SchemaInfo from element specs */
  private buildSchemaInfo(id: string, name: string, elements: ElementSpec[]): SchemaInfo {
    const elementMap = new Map<string, ElementSpec>();
    for (const el of elements) {
      elementMap.set(el.name, el);
    }

    return {
      id,
      name,
      elements,
      elementMap,
      hasSalveGrammar: false,
    };
  }
}

/** djb2 — cheap, stable content fingerprint for the custom-schema cache. */
function hashString(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

/** Singleton engine instance */
export const schemaEngine = new SchemaEngine();
