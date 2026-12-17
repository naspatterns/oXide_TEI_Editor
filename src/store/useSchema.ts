import { createContext, useContext } from 'react';
import type { RngFile } from '../schema/relaxng';
import type { SchemaInfo } from '../types/schema';
import type { SchematronParseOptions, SchematronSchema } from '../schema/schematron';

/** Source of an uploaded schema — given to persist it across reloads. */
export interface CustomSchemaSource {
  rngXml: string;
  fileName: string;
  /** The other files of a multi-file schema (v0.6.0) — stored with it. */
  companions?: RngFile[];
  /** Path of the main file relative to the companions' root (default: fileName). */
  mainPath?: string;
}

/**
 * A schema remembered by an earlier session that could not be restored
 * (v0.6.3) — e.g. a v0.5.x copy of a multi-file schema that was stored
 * without the files it includes. Listed in "Uploaded schemas" with the
 * reason, and removable there; it used to occupy a storage slot invisibly.
 */
export interface UnrestoredSchema {
  id: string;
  name: string;
  fileName: string;
  /** Short reason for the list (in the UI language at the time of the restore). */
  reason: string;
}

export interface SchemaContextValue {
  /** Legacy app-level schema (the default). Prefer useActiveSchema(). */
  schema: SchemaInfo | null;
  /** Registry of loaded schemas, keyed by schema id (M3). */
  schemasById: Record<string, SchemaInfo>;
  /**
   * Built-in schema ids whose last load attempt failed → error message.
   * Cleared when a later `ensureSchema(id)` succeeds. A failed id must
   * resolve to NO schema (well-formedness only), never to another one.
   */
  schemaLoadErrors: Record<string, string>;
  /** Available built-in schema IDs */
  availableSchemas: string[];
  /** Whether a schema is loading */
  isLoading: boolean;
  /** Legacy: load a builtin and make it the app-level schema */
  loadSchema: (id: string) => Promise<void>;
  /** Legacy: register + select a custom schema */
  setSchema: (schema: SchemaInfo) => void;
  /** Idempotently load a builtin schema into the registry (also the retry after a failure) */
  ensureSchema: (id: string) => Promise<SchemaInfo | null>;
  /** Sync registry read — null while loading; undefined id → default */
  resolveSchema: (id: string | undefined) => SchemaInfo | null;
  /** Put an uploaded custom schema into the registry (persisted when `source` is given) */
  registerCustomSchema: (info: SchemaInfo, source?: CustomSchemaSource) => void;
  /**
   * Remove an uploaded schema from the registry, the engine cache and storage
   * (resolves when the stored copy is gone) — also one that failed to
   * restore. Built-in ids are ignored.
   */
  removeCustomSchema: (id: string) => Promise<void>;
  /** Switch a schema's embedded Schematron rules on/off */
  setEmbeddedRulesEnabled: (id: string, enabled: boolean) => void;
  /** True once schemas stored by earlier sessions have been restored */
  customSchemasRestored: boolean;
  /** Stored schemas that failed to restore (removable via removeCustomSchema) */
  unrestoredSchemas: UnrestoredSchema[];
  /** Active Schematron project rules (app-level second validation layer) */
  schematron: SchematronSchema | null;
  /** Parse + activate a Schematron ruleset; throws on unusable input */
  loadSchematron: (
    schXml: string,
    name: string,
    options?: SchematronParseOptions,
  ) => SchematronSchema;
  /** Deactivate the Schematron ruleset */
  clearSchematron: () => void;
}

export const SchemaContext = createContext<SchemaContextValue | null>(null);

export function useSchema(): SchemaContextValue {
  const ctx = useContext(SchemaContext);
  if (!ctx) throw new Error('useSchema must be used within SchemaProvider');
  return ctx;
}
