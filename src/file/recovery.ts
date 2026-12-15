import type { AutosavedDocument } from './autoSave';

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
    ...opened.map((d) => ({ fileName: d.fileName, content: d.content })),
  ]);
  return { opened, failed, persisted };
}
