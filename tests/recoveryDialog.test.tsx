/**
 * Autosave recovery prompt (v0.5.1).
 *
 * Bug: the prompt's cancel button is "Discard", and ConfirmDialog sent Escape
 * and a click beside the dialog to the same handler — so merely closing the
 * prompt DELETED the autosaved documents. Dismissing must keep the record;
 * only the explicit "Discard" button deletes it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog } from '../src/components/FileDialog/ConfirmDialog';
import { RecoveryDialog } from '../src/components/FileDialog/RecoveryDialog';
import type { RecoverableSnapshot } from '../src/file/autoSave';

const clearSnapshotByKey = vi.fn<(key: string) => Promise<void>>(async () => {});
vi.mock('../src/file/autoSave', () => ({
  clearSnapshotByKey: (key: string) => clearSnapshotByKey(key),
}));

afterEach(cleanup);
beforeEach(() => clearSnapshotByKey.mockClear());

const snapshot: RecoverableSnapshot = {
  documents: [
    { fileName: 'a.xml', content: '<a/>' },
    { fileName: null, content: '<b/>' },
  ],
  timestamp: Date.now() - 60_000,
  sourceKey: 'tei-editor-autosave:dead-instance',
  instanceId: 'dead-instance',
};

function renderPrompt() {
  const onRecover = vi.fn();
  const onClose = vi.fn();
  render(<RecoveryDialog snapshot={snapshot} onRecover={onRecover} onClose={onClose} />);
  return {
    onRecover,
    onClose,
    dialog: screen.getByRole('alertdialog', { name: 'Recover Documents' }),
  };
}

describe('RecoveryDialog', () => {
  it('names the documents it offers', () => {
    const { dialog } = renderPrompt();
    expect(dialog).toHaveAccessibleDescription(/2 autosaved documents \(a\.xml, Untitled\)/);
  });

  it('Recover opens the documents and clears that record', () => {
    const { onRecover, onClose } = renderPrompt();
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }));
    expect(onRecover).toHaveBeenCalledWith(snapshot.documents);
    expect(clearSnapshotByKey).toHaveBeenCalledTimes(1);
    expect(clearSnapshotByKey).toHaveBeenCalledWith(snapshot.sourceKey);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the Discard button deletes the record', () => {
    const { onRecover, onClose } = renderPrompt();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onRecover).not.toHaveBeenCalled();
    expect(clearSnapshotByKey).toHaveBeenCalledWith(snapshot.sourceKey);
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
