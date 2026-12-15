import { useState } from 'react';
import type { SchemaInfo } from '../../types/schema';
import { useSchema } from '../../store/useSchema';
import { useEditor } from '../../store/useEditor';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { Tooltip } from '../Tooltip/Tooltip';
import { ConfirmDialog } from '../FileDialog/ConfirmDialog';
import { CustomSchemasDialog } from './CustomSchemasDialog';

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
  const { schemasById, availableSchemas, isLoading, ensureSchema, setEmbeddedRulesEnabled, removeCustomSchema } =
    useSchema();
  const { getActiveDocument, setDocumentSchemaId, multiTabState } = useEditor();
  const { pickSchemaFile } = useSchemaIntake();

  const activeDoc = getActiveDocument();
  const activeSchemaId = activeDoc?.schemaId ?? 'tei_lite';
  const activeSchema = schemasById[activeSchemaId] ?? null;

  const customSchemaIds = Object.keys(schemasById).filter((id) => !availableSchemas.includes(id));
  const isMissing = !availableSchemas.includes(activeSchemaId) && !customSchemaIds.includes(activeSchemaId);

  // ─── Uploaded-schema management (v0.5.2) ───
  // The list dialog and the removal confirmation are never open together
  // (two modal dialogs would both react to Escape): confirming or cancelling
  // a removal returns to the list.
  const [managerOpen, setManagerOpen] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<SchemaInfo | null>(null);
  const customSchemas = customSchemaIds.map((id) => schemasById[id]);
  const usage: Record<string, number> = {};
  for (const doc of multiTabState.openDocuments) {
    if (doc.schemaId) usage[doc.schemaId] = (usage[doc.schemaId] ?? 0) + 1;
  }

  const askRemove = (schema: SchemaInfo) => {
    setManagerOpen(false);
    setPendingRemoval(schema);
  };
  const cancelRemove = () => {
    setPendingRemoval(null);
    setManagerOpen(true);
  };
  const confirmRemove = () => {
    if (!pendingRemoval) return;
    const id = pendingRemoval.id;
    void removeCustomSchema(id);
    setPendingRemoval(null);
    // Back to the list while anything is left in it.
    setManagerOpen(customSchemaIds.some((other) => other !== id));
  };

  const pendingUsers = pendingRemoval ? (usage[pendingRemoval.id] ?? 0) : 0;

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
      {customSchemas.length > 0 && (
        <Tooltip content="Uploaded schemas remembered in this browser — remove ones you no longer need">
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            aria-haspopup="dialog"
            aria-label={`Manage uploaded schemas (${customSchemas.length})`}
          >
            Uploaded ({customSchemas.length})…
          </button>
        </Tooltip>
      )}
      <CustomSchemasDialog
        open={managerOpen}
        schemas={customSchemas}
        usage={usage}
        onRemove={askRemove}
        onClose={() => setManagerOpen(false)}
      />
      <ConfirmDialog
        open={pendingRemoval !== null}
        title="Remove schema?"
        message={
          pendingRemoval
            ? `Remove "${pendingRemoval.name}" (${pendingRemoval.sourceFileName ?? `${pendingRemoval.name}.rng`}) from this browser?` +
              (pendingUsers > 0
                ? ` ${pendingUsers} open document${pendingUsers === 1 ? ' uses' : 's use'} it and will only be checked for well-formedness until you load the file again.`
                : ' You can load the file again at any time.')
            : ''
        }
        confirmLabel="Remove"
        variant="danger"
        onConfirm={confirmRemove}
        onCancel={cancelRemove}
      />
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
