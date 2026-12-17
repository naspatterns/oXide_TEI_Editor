/**
 * Autosave recovery prompt (v0.5.1).
 *
 * Bug: the prompt's cancel button is "Discard", and ConfirmDialog sent Escape
 * and a click beside the dialog to the same handler — so merely closing the
 * prompt DELETED the autosaved documents. Dismissing must keep the record;
 * only the explicit "Discard" button deletes it.
 *
 * v0.6.2: every recoverable record is offered in ONE prompt; on Recover the
 * old records are deleted only after this instance stored its own copy, and a
 * document that could not be opened stays in its record.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfirmDialog } from '../src/components/FileDialog/ConfirmDialog';
import { RecoveryDialog } from '../src/components/FileDialog/RecoveryDialog';
import type { RecoverableSnapshot } from '../src/file/autoSave';

const clearSnapshotByKey = vi.fn<(key: string) => Promise<void>>(async () => {});
const keepSnapshotDocuments = vi.fn(async () => {});
vi.mock('../src/file/autoSave', () => ({
  clearSnapshotByKey: (key: string) => clearSnapshotByKey(key),
  keepSnapshotDocuments: (...args: unknown[]) => keepSnapshotDocuments(...(args as [])),
}));

afterEach(cleanup);
beforeEach(() => {
  clearSnapshotByKey.mockClear();
  keepSnapshotDocuments.mockClear();
});

const snapshot: RecoverableSnapshot = {
  documents: [
    { fileName: 'a.xml', content: '<a/>' },
    { fileName: null, content: '<b/>' },
  ],
  timestamp: Date.now() - 60_000,
  sourceKey: 'tei-editor-autosave:dead-instance',
  instanceId: 'dead-instance',
};

const older: RecoverableSnapshot = {
  documents: [{ fileName: 'friday.xml', content: '<f/>' }],
  timestamp: Date.now() - 3 * 24 * 3600_000,
  sourceKey: 'tei-editor-autosave:older-instance',
  instanceId: 'older-instance',
};

function renderPrompt(
  snapshots: RecoverableSnapshot[] = [snapshot],
  outcome: { failed: RecoverableSnapshot['documents']; persisted: boolean } = {
    failed: [],
    persisted: true,
  },
) {
  const onRecover = vi.fn(async () => outcome);
  const onClose = vi.fn();
  render(<RecoveryDialog snapshots={snapshots} onRecover={onRecover} onClose={onClose} />);
  return {
    onRecover,
    onClose,
    dialog: screen.getByRole('alertdialog', { name: 'Recover Documents' }),
  };
}

describe('RecoveryDialog', () => {
  it('names the documents it offers', () => {
    const { dialog } = renderPrompt();
    expect(dialog).toHaveAccessibleDescription(/2 autosaved documents .*: a\.xml, Untitled \(/);
  });

  it('Recover opens the documents and clears that record once they are stored again', async () => {
    const { onRecover, onClose } = renderPrompt();
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }));
    expect(onRecover).toHaveBeenCalledWith(snapshot.documents);
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(clearSnapshotByKey).toHaveBeenCalledTimes(1));
    expect(clearSnapshotByKey).toHaveBeenCalledWith(snapshot.sourceKey);
  });

  it('offers every record in one prompt and recovers them all (v0.6.2)', async () => {
    const { onRecover } = renderPrompt([snapshot, older]);
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      /3 autosaved documents.*friday\.xml/,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }));
    expect(onRecover).toHaveBeenCalledWith([...snapshot.documents, ...older.documents]);
    await waitFor(() => expect(clearSnapshotByKey).toHaveBeenCalledTimes(2));
    expect(clearSnapshotByKey.mock.calls.map((c) => c[0]).sort()).toEqual(
      [older.sourceKey, snapshot.sourceKey].sort(),
    );
  });

  it('keeps every record when this instance could not store its own copy (v0.6.2 #4)', async () => {
    const { onRecover } = renderPrompt([snapshot], { failed: [], persisted: false });
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }));
    await waitFor(() => expect(onRecover).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(clearSnapshotByKey).not.toHaveBeenCalled();
    expect(keepSnapshotDocuments).not.toHaveBeenCalled();
  });

  it('keeps the documents that could not be opened (v0.6.2 #5)', async () => {
    renderPrompt([snapshot, older], { failed: [snapshot.documents[1]], persisted: true });
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }));
    await waitFor(() => expect(keepSnapshotDocuments).toHaveBeenCalledTimes(1));
    expect(keepSnapshotDocuments).toHaveBeenCalledWith(snapshot, [snapshot.documents[1]]);
    expect(clearSnapshotByKey).toHaveBeenCalledWith(older.sourceKey);
    expect(clearSnapshotByKey).not.toHaveBeenCalledWith(snapshot.sourceKey);
  });

  it('the Discard button deletes every offered record', () => {
    const { onRecover, onClose } = renderPrompt([snapshot, older]);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onRecover).not.toHaveBeenCalled();
    expect(clearSnapshotByKey).toHaveBeenCalledWith(snapshot.sourceKey);
    expect(clearSnapshotByKey).toHaveBeenCalledWith(older.sourceKey);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape closes the prompt but keeps the record for the next start', () => {
    const { onRecover, onClose } = renderPrompt();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onRecover).not.toHaveBeenCalled();
    expect(clearSnapshotByKey).not.toHaveBeenCalled();
  });

  it('a click beside the dialog closes it but keeps the record', () => {
    const { onRecover, onClose, dialog } = renderPrompt();
    fireEvent.click(dialog.parentElement!); // the overlay
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onRecover).not.toHaveBeenCalled();
    expect(clearSnapshotByKey).not.toHaveBeenCalled();
  });

  it('a click inside the dialog does nothing', () => {
    const { onClose, dialog } = renderPrompt();
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(clearSnapshotByKey).not.toHaveBeenCalled();
  });
});

describe('ConfirmDialog onDismiss', () => {
  it('routes Escape and overlay clicks to onDismiss, the cancel button to onCancel', () => {
    const onCancel = vi.fn();
    const onDismiss = vi.fn();
    render(
      <ConfirmDialog
        open
        title="T"
        message="m"
        onConfirm={vi.fn()}
        onCancel={onCancel}
        onDismiss={onDismiss}
      />,
    );
    const dialog = screen.getByRole('alertdialog', { name: 'T' });

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(dialog.parentElement!);
    expect(onDismiss).toHaveBeenCalledTimes(2);
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('without onDismiss, Escape and overlay clicks still cancel (other callers unchanged)', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog open title="T" message="m" onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('alertdialog', { name: 'T' }).parentElement!);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
