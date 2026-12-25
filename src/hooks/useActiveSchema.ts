import { useEffect, useState } from 'react';
import type { SchemaInfo } from '../types/schema';
import { useEditor } from '../store/useEditor';
import { useSchema } from '../store/useSchema';
import { isBuiltinSchemaId, isCustomSchemaId } from '../utils/schemaDetector';
import { builtinSchemasIncluded } from '../schema/buildFlags';
import { isEmbedMode } from '../embed/embedMode';
import { isUntouchedStartDocument } from '../store/initialDocument';

/**
 * Resolve the ACTIVE document's schema (M3 per-document schema).
 *
 * Joins EditorContext (which knows the active tab's `schemaId`) with the
 * SchemaContext registry (which holds loaded SchemaInfo objects) — the same
 * two-provider join pattern as useWrapSelection, so EditorProvider stays
 * decoupled from SchemaContext.
 *
 * While a schema is still loading (e.g. first switch to the lazy tei_all),
 * the previously-resolved schema is returned instead of null so completion/
 * validation don't flash to "no schema" on tab focus. Two cases resolve to
 * null — well-formedness checking only — rather than to somebody else's
 * schema:
 *  - a document whose own (custom) schema has not been loaded;
 *  - a built-in schema whose load FAILED (e.g. the TEI All chunk could not be
 *    fetched offline). The failure is not retried automatically on every
 *    render or tab switch; the status bar offers the retry.
 *
 * Embed mode (v0.11.1): the start-up document is a stand-in until the host's
 * `load`, so nothing is fetched for it (well-formedness only) — a host that
 * supplies its schema never downloads a built-in grammar. In the slim embed
 * build a built-in schema resolves to null too (it is not in the build).
 */
export function useActiveSchema(): SchemaInfo | null {
  const { getActiveDocument } = useEditor();
  const { resolveSchema, ensureSchema, schemaLoadErrors } = useSchema();

  const activeDoc = getActiveDocument();
  const schemaId = activeDoc?.schemaId ?? 'tei_lite';
  // Nothing to load: the start-up stand-in (embed mode), or a built-in
  // schema in the slim embed build, which has none (v0.11.1).
  const leftOut = isBuiltinSchemaId(schemaId) && !builtinSchemasIncluded();
  const standIn = leftOut || (isEmbedMode() && isUntouchedStartDocument(activeDoc));
  const resolved = standIn ? null : resolveSchema(schemaId);
  const loadFailed = schemaId in schemaLoadErrors;

  // Kick off (idempotent) loading for ids not yet in the registry — but not
  // for one that just failed: that would retry in a loop.
  const needsLoad = !resolved && !loadFailed && !standIn;
  useEffect(() => {
    if (needsLoad) void ensureSchema(schemaId);
  }, [schemaId, needsLoad, ensureSchema]);

  // Hold the last non-null resolution to bridge async loads (render-time
  // derived-state pattern — same as QuickTagMenu's prevFilter).
  const [lastResolved, setLastResolved] = useState<SchemaInfo | null>(null);
  if (resolved && resolved !== lastResolved) {
    setLastResolved(resolved);
  }

  if (resolved) return resolved;
  if (standIn) return null;
  // An uploaded schema that is not in the registry (the document declares a
  // .rng that has not been loaded), or a built-in that failed to load, must
  // resolve to NO schema: showing the previous tab's schema would validate
  // the document against the wrong one.
  if (isCustomSchemaId(schemaId) || loadFailed) return null;

  return lastResolved;
}
