/**
 * SchemaIntake's `loadHostDocument` (v0.10.0), in the embed chunk: a document
 * supplied by the embedding page, with the schema / Schematron it supplied.
 * Kept in memory only (no source is given to the registry → nothing is
 * persisted; storage is off in embed mode anyway). No dialog: a problem is
 * thrown as HostLoadError and answered to the host. Nothing changes until
 * the schema and the rules are known to be usable.
 */
import { schemaEngine } from '../schema/SchemaEngine';
import { schemaNameFromFileName } from '../utils/schemaDetector';
import { t } from '../i18n/i18n';
import type { SchemaInfo } from '../types/schema';
import type { SchemaContextValue } from '../store/useSchema';
import type { EditorContextValue } from '../store/useEditor';
import { HostLoadError, type HostDocumentInput } from '../components/SchemaIntake/useSchemaIntake';

export interface HostDocumentDeps {
  loadSchematron: SchemaContextValue['loadSchematron'];
  clearSchematron: SchemaContextValue['clearSchematron'];
  registerCustomSchema: SchemaContextValue['registerCustomSchema'];
  ensureSchema: SchemaContextValue['ensureSchema'];
  openFileAsTab: EditorContextValue['openFileAsTab'];
  setDocumentSchemaId: EditorContextValue['setDocumentSchemaId'];
}

const reason = (err: unknown) => (err instanceof Error ? err.message : t('intake.unknownError'));

export async function loadHostDocumentWith(
  { text, name, schema, schematron }: HostDocumentInput,
  deps: HostDocumentDeps,
): Promise<{ id: string; schemaId: string | null }> {
  let schemaId: string | null = null;
  let custom: SchemaInfo | null = null;
  if (schema && 'relaxng' in schema) {
    const fileName = schema.relaxng.fileName || 'schema.rng';
    try {
      custom = await schemaEngine.loadCustomRng(
        schema.relaxng.text,
        schemaNameFromFileName(fileName) || 'schema',
        fileName,
        {
          companions: schema.relaxng.companions,
          mainPath: schema.relaxng.companions?.length ? fileName : undefined,
        },
      );
    } catch (err) {
      throw new HostLoadError('schema', reason(err));
    }
    schemaId = custom.id;
  } else if (schema) {
    schemaId = schema.builtin;
  }
  if (schematron) {
    try {
      deps.loadSchematron(schematron.text, schematron.name || 'rules', {
        ...(schematron.files?.length
          ? {
              // Null prototype: an include named "constructor" finds nothing.
              files: Object.assign(
                Object.create(null) as Record<string, string>,
                Object.fromEntries(schematron.files.map((f) => [f.path, f.text])),
              ),
            }
          : {}),
      });
    } catch (err) {
      throw new HostLoadError('schematron', reason(err));
    }
  } else {
    deps.clearSchematron();
  }
  if (custom) deps.registerCustomSchema(custom);
  else if (schemaId) void deps.ensureSchema(schemaId);
  // The host said this is the document — no "use as schema?" question.
  const id = deps.openFileAsTab(text, name, null, null);
  // No schema given: the document's own declaration (or TEI Lite) applies.
  // Given: it wins over the declaration, now and after every edit (v0.11.0).
  if (schemaId) deps.setDocumentSchemaId(id, schemaId, 'host');
  return { id, schemaId };
}
