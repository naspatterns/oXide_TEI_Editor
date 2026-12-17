import { useState } from 'react';
import { useSchematronStatus } from '../../hooks/useSchematronStatus';
import { formatRuleSetCounts } from '../../utils/schematronLabels';
import { useSchema } from '../../store/useSchema';
import { useEditor } from '../../store/useEditor';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { Tooltip } from '../Tooltip/Tooltip';
import { ConfirmDialog } from '../FileDialog/ConfirmDialog';
import { CustomSchemasDialog } from './CustomSchemasDialog';
import {
  detectSchemaIdFromContent,
  schemaHrefForDocument,
  xmlModelDeclarationEdit,
} from '../../utils/schemaDetector';

import { isEmbedMode } from '../../embed/embedMode';

/** Embed mode (v0.10.0): the host supplies schemas — no picker, no stored list. */
const EMBED = isEmbedMode();

/** What the removal confirmation needs — a loaded or an unrestored schema. */
interface RemovableSchema {
  id: string;
  name: string;
  fileName: string;
}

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
  const {
    schemasById,
    availableSchemas,
    isLoading,
    ensureSchema,
    setEmbeddedRulesEnabled,
    removeCustomSchema,
    unrestoredSchemas,
    customSchemasRestored,
  } = useSchema();
  const { getActiveDocument, setDocumentSchemaId, multiTabState, editorViewRef } = useEditor();
  const { pickSchemaFile } = useSchemaIntake();

  const activeDoc = getActiveDocument();
  const activeSchemaId = activeDoc?.schemaId ?? 'tei_lite';
  const activeSchema = schemasById[activeSchemaId] ?? null;

  const customSchemaIds = Object.keys(schemasById).filter((id) => !availableSchemas.includes(id));
  const isMissing =
    !availableSchemas.includes(activeSchemaId) && !customSchemaIds.includes(activeSchemaId);
  // Stored schemas are still being restored right after start (v0.6.3).
  const isRestoring = isMissing && !customSchemasRestored;

  // ─── Uploaded-schema management (v0.5.2) ───
  // The list dialog and the removal confirmation are never open together
  // (two modal dialogs would both react to Escape): confirming or cancelling
  // a removal returns to the list.
  const [managerOpen, setManagerOpen] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<RemovableSchema | null>(null);
  const customSchemas = customSchemaIds.map((id) => schemasById[id]);
  const managedCount = customSchemas.length + unrestoredSchemas.length;
  const usage: Record<string, number> = {};
  for (const doc of multiTabState.openDocuments) {
    if (doc.schemaId) usage[doc.schemaId] = (usage[doc.schemaId] ?? 0) + 1;
  }

  const askRemove = (schema: RemovableSchema) => {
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
    setManagerOpen(
      customSchemaIds.some((other) => other !== id) ||
        unrestoredSchemas.some((other) => other.id !== id),
    );
  };

  const pendingUsers = pendingRemoval ? (usage[pendingRemoval.id] ?? 0) : 0;

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!activeDoc) return;
    const value = e.target.value;
    void ensureSchema(value);
    setDocumentSchemaId(activeDoc.id, value);
  };

  // ─── "Write to document" (v0.6.3) ───
  // The schema in use is not what the document declares (chosen in the
  // selector, or assumed because nothing is declared): offer to write the
  // xml-model declaration, so the choice travels with the file. Reads the
  // prolog only.
  const declaredId = activeDoc ? detectSchemaIdFromContent(activeDoc.content) : null;
  const writeHref =
    activeDoc && declaredId !== activeSchemaId
      ? schemaHrefForDocument(activeSchemaId, activeSchema, activeDoc.filePath)
      : null;
  const writeToDocument = () => {
    const view = editorViewRef.current;
    if (!activeDoc || !writeHref || !view) return;
    const edit = xmlModelDeclarationEdit(view.state.doc.toString(), writeHref);
    view.dispatch({ changes: edit, userEvent: 'input.schema' });
    // Declared now — the document follows its declaration again (unless the
    // written href does not map back to the same schema id).
    const written = detectSchemaIdFromContent(view.state.doc.toString());
    if (written === activeSchemaId) setDocumentSchemaId(activeDoc.id, activeSchemaId, 'declared');
  };

  const rules = activeSchema?.embeddedRules ?? null;
  const embeddedStatus = useSchematronStatus().ruleSets.find((s) => s.source === 'embedded');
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
          <option value={activeSchemaId}>
            {activeSchemaId.replace(/^custom_/, '')} ({isRestoring ? 'restoring…' : 'not loaded'})
          </option>
        )}
      </select>
      {!EMBED && (
        <Tooltip content="Load a RELAX NG schema file (.rng) for this document — you can also drop the file onto the editor">
          <button
            className={isMissing && !isRestoring ? 'toolbar-btn-attention' : undefined}
            onClick={pickSchemaFile}
          >
            Load…
          </button>
        </Tooltip>
      )}
      {writeHref && (
        <Tooltip
          content={`Declare this schema in the document: writes <?xml-model href="${writeHref}"?> into its prolog (replacing an existing RELAX NG declaration)`}
        >
          <button type="button" onClick={writeToDocument} data-testid="write-schema-declaration">
            Write to document
          </button>
        </Tooltip>
      )}
      {!EMBED && managedCount > 0 && (
        <Tooltip content="Uploaded schemas remembered in this browser — remove ones you no longer need">
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            aria-haspopup="dialog"
            aria-label={`Manage uploaded schemas (${managedCount})`}
          >
            Uploaded ({managedCount})…
          </button>
        </Tooltip>
      )}
      <CustomSchemasDialog
        open={managerOpen}
        schemas={customSchemas}
        usage={usage}
        unrestored={unrestoredSchemas}
        onRemove={askRemove}
        onClose={() => setManagerOpen(false)}
      />
      <ConfirmDialog
        open={pendingRemoval !== null}
        title="Remove schema?"
        message={
          pendingRemoval
            ? `Remove "${pendingRemoval.name}" (${pendingRemoval.fileName}) from this browser?` +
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
      {rules && rules.testCount + rules.skippedCount > 0 && (
        <Tooltip
          content={
            `This schema embeds Schematron rules: ${embeddedStatus ? formatRuleSetCounts(embeddedStatus.summary) : `${rules.testCount} checks`}` +
            ` (details: the Schematron counts in the status bar). Click to turn them ${rulesOn ? 'off' : 'on'}.`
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
