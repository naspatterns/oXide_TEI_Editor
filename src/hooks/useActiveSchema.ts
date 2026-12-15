import { useEffect, useState } from 'react';
import type { SchemaInfo } from '../types/schema';
import { useEditor } from '../store/useEditor';
import { useSchema } from '../store/useSchema';
import { isCustomSchemaId } from '../utils/schemaDetector';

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
 */
export function useActiveSchema(): SchemaInfo | null {
  const { getActiveDocument } = useEditor();
  const { resolveSchema, ensureSchema, schemaLoadErrors } = useSchema();

  const schemaId = getActiveDocument()?.schemaId ?? 'tei_lite';
  const resolved = resolveSchema(schemaId);
  const loadFailed = schemaId in schemaLoadErrors;

  // Kick off (idempotent) loading for ids not yet in the registry — but not
  // for one that just failed: that would retry in a loop.
  const needsLoad = !resolved && !loadFailed;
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
  // An uploaded schema that is not in the registry (the document declares a
  // .rng that has not been loaded), or a built-in that failed to load, must
  // resolve to NO schema: showing the previous tab's schema would validate
  // the document against the wrong one.
  if (isCustomSchemaId(schemaId) || loadFailed) return null;

  return lastResolved;
}
