import type { AutosavedDocument } from './autoSave';
import { createNewDocument, type OpenDocument } from '../types/workspace';
import { detectSchemaAssignment } from '../utils/schemaDetector';

/**
 * What the autosave snapshot keeps of a dirty document: its text, and the
 * schema only when the USER chose it (v0.6.3) — a declared or assumed schema
 * is re-detected from the text on recovery.
 */
export function autosavedDocumentOf(doc: {
  fileName: string | null;
  content: string;
  schemaId?: string;
  schemaSource?: OpenDocument['schemaSource'];
}): AutosavedDocument {
  return {
    fileName: doc.fileName,
    content: doc.content,
    ...(doc.schemaSource === 'user' && doc.schemaId
      ? { schemaId: doc.schemaId, schemaSource: 'user' as const }
      : {}),
  };
}

/** A recovered document as a new, dirty tab (its text exists nowhere on disk). */
export function recoveredDocument(saved: AutosavedDocument): OpenDocument {
  const { schemaId, schemaSource } =
    saved.schemaSource === 'user' && saved.schemaId
      ? { schemaId: saved.schemaId, schemaSource: 'user' as const }
      : detectSchemaAssignment(saved.content);
  const doc = createNewDocument(
    saved.fileName ?? 'Recovered.xml',
    saved.content,
    schemaId,
    schemaSource,
  );
  doc.isDirty = true;
  return doc;
}

export interface RecoveryResult {
  opened: AutosavedDocument[];
  /** Documents whose tab could not be created — their record is kept. */
  failed: AutosavedDocument[];
  /** Whether this instance's own snapshot (incl. the recovered ones) was stored. */
  persisted: boolean;
}

/**
 * Open recovered documents, then store THIS instance's autosave snapshot —
 * the documents already dirty here plus the recovered ones — before the
 * caller deletes the crashed instance's record (v0.6.2 #4). The recovered
 * tabs are not in React state yet when this runs, so they are added to the
 * snapshot explicitly. One document that cannot be opened does not stop the
 * others (#5).
 */
export async function recoverDocuments(
  documents: AutosavedDocument[],
  deps: {
    open: (document: AutosavedDocument) => void;
    dirtySnapshot: () => AutosavedDocument[];
    persist: (snapshot: AutosavedDocument[]) => Promise<boolean>;
  },
): Promise<RecoveryResult> {
  const opened: AutosavedDocument[] = [];
  const failed: AutosavedDocument[] = [];
  for (const saved of documents) {
    try {
      deps.open(saved);
      opened.push(saved);
    } catch (err) {
      console.error('Failed to recover a document:', err);
      failed.push(saved);
    }
  }
  const persisted = await deps.persist([
    ...deps.dirtySnapshot(),
    ...opened.map(autosavedDocumentOf),
  ]);
  return { opened, failed, persisted };
}
