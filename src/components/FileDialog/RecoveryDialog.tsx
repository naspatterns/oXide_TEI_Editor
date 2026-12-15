import { useCallback } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import {
  clearSnapshotByKey,
  type AutosavedDocument,
  type RecoverableSnapshot,
} from '../../file/autoSave';

interface Props {
  /** The autosave record offered for recovery; null = no prompt. */
  snapshot: RecoverableSnapshot | null;
  /** Open the recovered documents (the record is cleared afterwards). */
  onRecover: (documents: AutosavedDocument[]) => void;
  /** The prompt is finished (any of the three answers). */
  onClose: () => void;
}

/**
 * "Recover autosaved documents?" prompt shown on start-up.
 *
 * Three answers, and only two of them delete the autosave record:
 * - Recover: the documents move into this instance's tabs, so the record of
 *   the instance that died is cleared.
 * - Discard (explicit button): the user threw the copy away — cleared.
 * - Dismiss (Escape, click beside the dialog): nothing is decided, so the
 *   record is KEPT and offered again on the next start. It lives under the
 *   dead instance's key, which this instance never writes; it is only
 *   garbage-collected once it is older than 24 hours.
 */
export function RecoveryDialog({ snapshot, onRecover, onClose }: Props) {
  const recover = useCallback(() => {
    if (!snapshot) return;
    onRecover(snapshot.documents);
    void clearSnapshotByKey(snapshot.sourceKey);
    onClose();
  }, [snapshot, onRecover, onClose]);

  const discard = useCallback(() => {
    if (snapshot) void clearSnapshotByKey(snapshot.sourceKey);
    onClose();
  }, [snapshot, onClose]);

  const count = snapshot?.documents.length ?? 0;
  const plural = count > 1;

  return (
    <ConfirmDialog
      open={snapshot !== null}
      title={plural ? 'Recover Documents' : 'Recover Document'}
      message={
        snapshot
          ? `Found ${count} autosaved document${plural ? 's' : ''} (${snapshot.documents
              .map((d) => d.fileName ?? 'Untitled')
              .join(
                ', ',
              )}) from ${new Date(snapshot.timestamp).toLocaleString()}. Recover ${plural ? 'them' : 'it'} into new tab${plural ? 's' : ''}?`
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
