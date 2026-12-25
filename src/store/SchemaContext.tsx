import {
  useState,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import type { SchemaInfo } from '../types/schema';
import { schemaEngine } from '../schema/SchemaEngine';
import {
  parseSchematron,
  type SchematronParseOptions,
  type SchematronSchema,
} from '../schema/schematron';
import {
  loadStoredSchemas,
  MAX_STORED_SCHEMAS,
  removeStoredSchema,
  saveStoredSchema,
} from '../schema/customSchemaStore';
import { SchemaContext, type CustomSchemaSource, type UnrestoredSchema } from './useSchema';
import { SchemaLoadError } from '../schema/schemaFile';
import { ToastContext } from '../components/Toast/useToast';
import { builtinSchemaName } from '../utils/schemaDetector';
import { t } from '../i18n/i18n';
import { isEmbedMode } from '../embed/embedMode';
import { builtinSchemasIncluded } from '../schema/buildFlags';

const BUILTIN_SCHEMAS = ['tei_lite', 'tei_all'];

/** Why a stored schema could not be restored, in one line (UI language at restore time). */
function unrestoredReason(err: unknown): string {
  if (err instanceof SchemaLoadError) {
    if (err.code === 'needs-includes') return t('files.storedSchema.needsIncludes');
    if (err.code === 'include-error') return t('files.storedSchema.includeError');
  }
  return t('files.storedSchema.unreadable');
}
const DEFAULT_SCHEMA_ID = 'tei_lite';

/**
 * Schema REGISTRY provider (M3): schemas are loaded once and kept in an
 * id-keyed map so each document/tab can resolve its own schema. The legacy
 * single-`schema` field is retained for backward compatibility and now
 * means "the default/app-level schema" — new consumers should go through
 * `resolveSchema`/`ensureSchema` (usually via the `useActiveSchema` hook).
 */
export function SchemaProvider({ children }: { children: ReactNode }) {
  const [schemasById, setSchemasById] = useState<Record<string, SchemaInfo>>({});
  const [isLoading, setIsLoading] = useState(false);
  // In-flight builtin loads, so concurrent ensureSchema('tei_all') calls
  // share one dynamic import instead of racing.
  const pendingRef = useRef<Map<string, Promise<SchemaInfo | null>>>(new Map());
  // Built-in ids whose last load attempt FAILED (e.g. the lazy TEI All chunk
  // could not be fetched offline) → the error message. Distinct from "still
  // loading": consumers must not bridge a failed id with another schema.
  const [schemaLoadErrors, setSchemaLoadErrors] = useState<Record<string, string>>({});
  // Mirror of the ids above, read inside ensureSchema to toast only on the
  // transition into "failed" (a failing retry does not toast again).
  const failedIdsRef = useRef<Set<string>>(new Set());
  // Optional: the provider also works without a ToastProvider (tests). Only
  // the stable `error` callback is taken — depending on the whole toast value
  // would give ensureSchema a new identity on every toast.
  const toastError = useContext(ToastContext)?.error;
  const toastWarning = useContext(ToastContext)?.warning;
  // Ids the user removed this session (see removeCustomSchema).
  const removedIdsRef = useRef<Set<string>>(new Set());
  // Stored schemas that could not be restored on start (v0.6.3).
  const [unrestoredSchemas, setUnrestoredSchemas] = useState<UnrestoredSchema[]>([]);

  /**
   * Put an uploaded schema into the registry. With `source` it is also
   * remembered in IndexedDB so it survives a reload (restored below).
   */
  const registerCustomSchema = useCallback(
    (info: SchemaInfo, source?: CustomSchemaSource) => {
      removedIdsRef.current.delete(info.id);
      setSchemasById((prev) => ({ ...prev, [info.id]: info }));
      setUnrestoredSchemas((prev) =>
        prev.some((s) => s.id === info.id) ? prev.filter((s) => s.id !== info.id) : prev,
      );
      if (source) {
        void saveStoredSchema({
          id: info.id,
          name: info.name,
          fileName: source.fileName,
          rngXml: source.rngXml,
          ...(source.companions?.length ? { companions: source.companions } : {}),
          ...(source.mainPath ? { mainPath: source.mainPath } : {}),
        }).then((result) => {
          // v0.6.3: neither outcome is silent any more.
          if (!result.stored) {
            if (result.reason === 'disabled') return; // embed mode: by design
            toastWarning?.(
              result.reason === 'too-large'
                ? t('files.storedSchema.tooLarge', info.name)
                : t('files.storedSchema.storageFailed', info.name),
              12000,
            );
          } else if (result.evicted.length > 0) {
            toastWarning?.(
              t(
                'files.storedSchema.evicted',
                MAX_STORED_SCHEMAS,
                result.evicted.map((e) => `${e.name} (${e.fileName})`).join(', '),
                result.evicted.length,
              ),
              12000,
            );
          }
        });
      }
    },
    [toastWarning],
  );

  /**
   * Drop an uploaded schema: from the registry (its grammar and embedded
   * Schematron rules live on the SchemaInfo and go with it), from the
   * engine's parse cache, and from storage. Documents that use it fall into
   * the "not loaded" state (well-formedness only) — never onto another
   * schema. Built-in schemas cannot be removed. Resolves once the stored copy
   * is gone.
   */
  const removeCustomSchema = useCallback(async (id: string): Promise<void> => {
    if (BUILTIN_SCHEMAS.includes(id)) return;
    // A restore still running from mount must not bring it back.
    removedIdsRef.current.add(id);
    setUnrestoredSchemas((prev) =>
      prev.some((s) => s.id === id) ? prev.filter((s) => s.id !== id) : prev,
    );
    setSchemasById((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    schemaEngine.forgetCustom(id);
    await removeStoredSchema(id);
  }, []);

  /** Switch a schema's embedded Schematron rules on/off (new identity → editors re-lint). */
  const setEmbeddedRulesEnabled = useCallback((id: string, enabled: boolean) => {
    setSchemasById((prev) => {
      const info = prev[id];
      if (!info || !info.embeddedRules || !!info.embeddedRulesDisabled === !enabled) return prev;
      return { ...prev, [id]: { ...info, embeddedRulesDisabled: !enabled } };
    });
  }, []);

  // Restore the schemas uploaded in earlier sessions. Re-parsed from source,
  // oldest first so the registry keeps the stored recency order. A schema the
  // user loads while this runs wins (never overwritten by the stored copy).
  const [customSchemasRestored, setCustomSchemasRestored] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await loadStoredSchemas();
      for (const record of [...stored].reverse()) {
        if (cancelled) return;
        try {
          const info = await schemaEngine.loadCustomRng(
            record.rngXml,
            record.name,
            record.fileName,
            {
              companions: record.companions,
              mainPath: record.mainPath,
            },
          );
          if (cancelled) return;
          if (removedIdsRef.current.has(info.id)) continue;
          setSchemasById((prev) => (prev[info.id] ? prev : { ...prev, [info.id]: info }));
        } catch (err) {
          console.warn(`Stored schema "${record.name}" could not be restored:`, err);
          if (cancelled) return;
          if (removedIdsRef.current.has(record.id)) continue;
          // v0.6.3: listed (with the reason) and removable instead of
          // silently occupying a storage slot.
          const failed: UnrestoredSchema = {
            id: record.id,
            name: record.name,
            fileName: record.fileName,
            reason: unrestoredReason(err),
          };
          setUnrestoredSchemas((prev) => [...prev.filter((s) => s.id !== record.id), failed]);
        }
      }
      if (!cancelled) setCustomSchemasRestored(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Idempotently load a schema into the registry and return it.
   * Built-in ids go through schemaEngine (tei_all keeps its lazy ~528KB
   * dynamic import); unknown/custom ids resolve to whatever the registry
   * already holds (custom schemas enter via registerCustomSchema).
   */
  const ensureSchema = useCallback(
    async (id: string): Promise<SchemaInfo | null> => {
      const pending = pendingRef.current.get(id);
      if (pending) return pending;

      if (!BUILTIN_SCHEMAS.includes(id)) {
        // Custom ids are registered explicitly at upload time; nothing to load.
        return null;
      }
      // The slim embed build has no built-in schemas (v0.11.1): nothing to
      // load, and nothing failed — the status bar says it is not in the build.
      if (!builtinSchemasIncluded()) return null;

      const load = (async () => {
        setIsLoading(true);
        try {
          const info = await schemaEngine.loadBuiltin(id);
          setSchemasById((prev) => (prev[id] === info ? prev : { ...prev, [id]: info }));
          if (failedIdsRef.current.delete(id)) {
            setSchemaLoadErrors((prev) => {
              const next = { ...prev };
              delete next[id];
              return next;
            });
          }
          return info;
        } catch (err) {
          console.error('Failed to load schema:', err);
          const message = err instanceof Error ? err.message : String(err);
          setSchemaLoadErrors((prev) => ({ ...prev, [id]: message }));
          if (!failedIdsRef.current.has(id)) {
            failedIdsRef.current.add(id);
            toastError?.(t('files.storedSchema.builtinFailed', builtinSchemaName(id)), 10000);
          }
          return null;
        } finally {
          setIsLoading(false);
          pendingRef.current.delete(id);
        }
      })();
      pendingRef.current.set(id, load);
      return load;
    },
    [toastError],
  );

  /** Synchronous registry read — null while a schema is still loading. */
  const resolveSchema = useCallback(
    (id: string | undefined): SchemaInfo | null => schemasById[id ?? DEFAULT_SCHEMA_ID] ?? null,
    [schemasById],
  );

  // ─── Schematron project rules (app-level, applied on top of any schema) ───

  const [schematron, setSchematron] = useState<SchematronSchema | null>(null);

  /** Parse + activate a Schematron ruleset. Throws on unusable input. */
  const loadSchematron = useCallback(
    (schXml: string, name: string, options?: SchematronParseOptions): SchematronSchema => {
      const parsed = parseSchematron(schXml, name, options);
      setSchematron(parsed);
      return parsed;
    },
    [],
  );

  const clearSchematron = useCallback(() => setSchematron(null), []);

  // ─── Legacy single-schema API (backward compatibility) ───

  const [legacySchemaId, setLegacySchemaId] = useState<string>(DEFAULT_SCHEMA_ID);

  const loadSchema = useCallback(
    async (id: string) => {
      await ensureSchema(id);
      setLegacySchemaId(id);
    },
    [ensureSchema],
  );

  const setSchema = useCallback(
    (s: SchemaInfo) => {
      registerCustomSchema(s);
      setLegacySchemaId(s.id);
    },
    [registerCustomSchema],
  );

  const schema = schemasById[legacySchemaId] ?? null;

  // Auto-load TEI Lite on mount.
  // This is a legitimate one-time async data fetch on mount; the alternative
  // (Suspense + use()) would require restructuring the whole provider tree.
  // Not in embed mode (v0.11.1): the host usually supplies its schema, and a
  // built-in one is loaded when a document needs it (embed/hostDocument.ts).
  useEffect(() => {
    if (!isEmbedMode()) void ensureSchema(DEFAULT_SCHEMA_ID);
  }, [ensureSchema]);

  const value = useMemo(
    () => ({
      schema,
      schemasById,
      schemaLoadErrors,
      availableSchemas: BUILTIN_SCHEMAS,
      isLoading,
      loadSchema,
      setSchema,
      ensureSchema,
      resolveSchema,
      registerCustomSchema,
      removeCustomSchema,
      setEmbeddedRulesEnabled,
      customSchemasRestored,
      unrestoredSchemas,
      schematron,
      loadSchematron,
      clearSchematron,
    }),
    [
      schema,
      schemasById,
      schemaLoadErrors,
      isLoading,
      loadSchema,
      setSchema,
      ensureSchema,
      resolveSchema,
      registerCustomSchema,
      removeCustomSchema,
      setEmbeddedRulesEnabled,
      customSchemasRestored,
      unrestoredSchemas,
      schematron,
      loadSchematron,
      clearSchematron,
    ],
  );

  return <SchemaContext.Provider value={value}>{children}</SchemaContext.Provider>;
}
