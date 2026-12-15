import type { SchemaInfo, ElementSpec } from '../types/schema';
import { getTeiLiteElements, getTeiAllElements, getElementCounts } from './teiStaticSchema';
import { parseRng } from './rngParser';
import { extractEmbeddedSchematron } from './schematron';
import {
  classifySchemaFile,
  explainEmptyRng,
  explainNotWellFormed,
  explainUnusableSchemaFile,
  findExternalRngReferences,
  SchemaLoadError,
} from './schemaFile';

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

    return this.buildSchemaInfo(id, name, elements);
  }

  /**
   * Load a custom schema from RNG XML source.
   *
   * @param name      display name; the schema id is `custom_<name>`
   * @param fileName  original file name, used in error messages
   * @throws SchemaLoadError with a user-facing explanation whenever the file
   *   cannot serve as a schema — it is never registered as an empty schema.
   */
  async loadCustomRng(rngXml: string, name: string, fileName: string = `${name}.rng`): Promise<SchemaInfo> {
    const id = `custom_${name}`;
    // Cache by CONTENT, not by name: re-uploading an edited schema with the
    // same file name must reflect the edits (previously it returned the
    // stale first parse until a full page reload).
    const cacheKey = `${id}#${hashString(rngXml)}`;
    const cached = this.customCache.get(cacheKey);
    if (cached) return cached;

    const kind = classifySchemaFile(rngXml, fileName);
    const unusable = explainUnusableSchemaFile(kind, fileName);
    if (unusable) throw unusable;
    if (kind === 'schematron') {
      throw new SchemaLoadError(
        kind,
        `⚠️ ${fileName}: Schematron 규칙 파일입니다.\n\n스키마가 아니라 규칙이므로 도구 모음의 "Rules..." 버튼으로 올려 주세요.`,
      );
    }

    let elements: ElementSpec[];
    try {
      elements = parseRng(rngXml);
    } catch (err) {
      throw explainNotWellFormed(fileName, err instanceof Error ? err.message.replace(/^RNG parse error:\s*/, '') : '');
    }

    const externalRefs = findExternalRngReferences(rngXml);
    if (elements.length === 0) {
      throw explainEmptyRng(fileName, externalRefs);
    }

    const info = this.buildSchemaInfo(id, name, elements);
    info.sourceFileName = fileName;
    info.embeddedRules = extractEmbeddedSchematron(rngXml, name);
    if (externalRefs.length > 0) {
      // Usable, but the definitions living in the other files are missing.
      info.loadWarnings = [
        `다른 파일(${externalRefs.slice(0, 3).join(', ')}${externalRefs.length > 3 ? ' …' : ''})을 불러오는 스키마입니다. 그 파일에 정의된 요소는 검사에서 빠집니다.`,
      ];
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
