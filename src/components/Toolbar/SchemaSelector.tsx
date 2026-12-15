import { useSchema } from '../../store/useSchema';
import { useEditor } from '../../store/useEditor';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { Tooltip } from '../Tooltip/Tooltip';

/**
 * Schema selector for the ACTIVE document (M3 per-document schema).
 *
 * The selection reads/writes the active tab's `schemaId` — switching tabs
 * switches the displayed schema, and picking a schema here affects only the
 * current document. Uploaded custom schemas are registered app-wide (any tab
 * may select them) and remembered across reloads.
 *
 * Loading a schema FILE is a real button ("Load…") handled by SchemaIntake —
 * it used to be the last <option> of the list, which was easy to miss and
 * opened the file dialog from a change event (not reliable on every browser).
 */
export function SchemaSelector() {
  const { schemasById, availableSchemas, isLoading, ensureSchema, setEmbeddedRulesEnabled } = useSchema();
  const { getActiveDocument, setDocumentSchemaId } = useEditor();
  const { pickSchemaFile } = useSchemaIntake();

  const activeDoc = getActiveDocument();
  const activeSchemaId = activeDoc?.schemaId ?? 'tei_lite';
  const activeSchema = schemasById[activeSchemaId] ?? null;

  const customSchemaIds = Object.keys(schemasById).filter(id => !availableSchemas.includes(id));
  const isMissing = !availableSchemas.includes(activeSchemaId) && !customSchemaIds.includes(activeSchemaId);

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!activeDoc) return;
    const value = e.target.value;
    void ensureSchema(value);
    setDocumentSchemaId(activeDoc.id, value);
  };

  const rules = activeSchema?.embeddedRules ?? null;
  const rulesOn = !!rules && !activeSchema?.embeddedRulesDisabled;

  return (
    <>
      <select
        value={activeSchemaId}
        onChange={handleChange}
        disabled={isLoading || !activeDoc}
        title="Select the schema for the current document"
        aria-label="Schema for the current document"
      >
        <option value="" disabled>
          Schema...
        </option>
        {availableSchemas.map((id) => (
          <option key={id} value={id}>
            {id === 'tei_lite' ? 'TEI Lite' : id === 'tei_all' ? 'TEI All' : id}
          </option>
        ))}
        {customSchemaIds.map((id) => (
          <option key={id} value={id}>
            {schemasById[id].name}
          </option>
        ))}
        {/* The active doc declares a schema file that has not been loaded */}
        {isMissing && (
          <option value={activeSchemaId}>{activeSchemaId.replace(/^custom_/, '')} (not loaded)</option>
        )}
      </select>
      <Tooltip content="Load a RELAX NG schema file (.rng) for this document — you can also drop the file onto the editor">
        <button className={isMissing ? 'toolbar-btn-attention' : undefined} onClick={pickSchemaFile}>
          Load…
        </button>
      </Tooltip>
      {rules && rules.testCount > 0 && (
        <Tooltip
          content={
            `This schema embeds ${rules.testCount} Schematron rule${rules.testCount === 1 ? '' : 's'}` +
            (rules.skippedCount ? ` (${rules.skippedCount} more need XPath 2.0 and are skipped)` : '') +
            `. Click to turn them ${rulesOn ? 'off' : 'on'}.`
          }
        >
          <button
            className={rulesOn ? 'toolbar-btn-active' : undefined}
            aria-pressed={rulesOn}
            onClick={() => setEmbeddedRulesEnabled(activeSchemaId, !rulesOn)}
          >
            Schema rules: {rulesOn ? 'on' : 'off'}
          </button>
        </Tooltip>
      )}
    </>
  );
}
