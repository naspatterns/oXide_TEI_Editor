import { useCallback } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import {
  clearSnapshotByKey,
  keepSnapshotDocuments,
  type AutosavedDocument,
  type RecoverableSnapshot,
} from '../../file/autoSave';

/** What happened when the documents were opened (see `onRecover`). */
export interface RecoverOutcome {
  /** Documents that could not be opened — their autosave copy is kept. */
  failed: AutosavedDocument[];
  /**
   * Whether this instance's own autosave record (now holding the recovered
   * documents) was written. Until it is, the old records are the only copy
   * and are not deleted.
   */
  persisted: boolean;
}

interface Props {
  /** The autosave records offered for recovery (all of them); empty = no prompt. */
  snapshots: RecoverableSnapshot[];
  /** Open the recovered documents and store this instance's own snapshot. */
  onRecover: (documents: AutosavedDocument[]) => Promise<RecoverOutcome>;
  /** The prompt is finished (any of the three answers). */
  onClose: () => void;
}

function describe(snapshots: RecoverableSnapshot[]): string {
  return snapshots
    .map(
      (s) =>
        `${s.documents.map((d) => d.fileName ?? 'Untitled').join(', ')} (${new Date(s.timestamp).toLocaleString()})`,
    )
    .join('; ');
}

/**
 * "Recover autosaved documents?" prompt shown on start-up (v0.6.2: every
 * recoverable record at once, newest first).
 *
 * Three answers:
 * - Recover: the documents move into this instance's tabs. The old records
 *   are deleted only AFTER this instance has stored its own copy, and a
 *   document that could not be opened stays in its record.
 * - Discard (explicit button): the user threw the copies away — deleted.
 * - Dismiss (Escape, click beside the dialog): nothing is decided, so every
 *   record is KEPT and offered again on the next start. Records are never
 *   deleted for their age.
 */
export function RecoveryDialog({ snapshots, onRecover, onClose }: Props) {
  const recover = useCallback(() => {
    if (snapshots.length === 0) return;
    const offered = snapshots;
    onClose();
    void (async () => {
      const { failed, persisted } = await onRecover(offered.flatMap((s) => s.documents));
      if (!persisted) return; // the old records are still the only copy
      for (const snapshot of offered) {
        const left = snapshot.documents.filter((d) => failed.includes(d));
        await (left.length === 0
          ? clearSnapshotByKey(snapshot.sourceKey)
          : keepSnapshotDocuments(snapshot, left));
      }
    })();
  }, [snapshots, onRecover, onClose]);

  const discard = useCallback(() => {
    for (const snapshot of snapshots) void clearSnapshotByKey(snapshot.sourceKey);
    onClose();
  }, [snapshots, onClose]);

  const count = snapshots.reduce((n, s) => n + s.documents.length, 0);
  const plural = count > 1;

  return (
    <ConfirmDialog
      open={snapshots.length > 0}
      title={plural ? 'Recover Documents' : 'Recover Document'}
      message={
        snapshots.length > 0
          ? `Found ${count} autosaved document${plural ? 's' : ''} that ${plural ? 'were' : 'was'} not saved: ${describe(snapshots)}. Recover ${plural ? 'them' : 'it'} into new tab${plural ? 's' : ''}? Discard deletes ${plural ? 'these copies' : 'this copy'}; closing this prompt keeps ${plural ? 'them' : 'it'} for next time.`
          : ''
      }
      confirmLabel="Recover"
      cancelLabel="Discard"
      onConfirm={recover}
      onCancel={discard}
      onDismiss={onClose}
    />
  );
}
