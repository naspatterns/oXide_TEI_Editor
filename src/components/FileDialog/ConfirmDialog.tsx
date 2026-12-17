import { useId } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useT } from '../../i18n/i18n';
import './AlertDialog.css';

interface Props {
  open: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
  /**
   * Called when the dialog is dismissed without choosing a button (Escape,
   * click on the overlay). Defaults to `onCancel`. Give it separately when the
   * cancel button does something destructive that dismissing must not do —
   * e.g. the autosave recovery prompt, whose cancel button is "Discard".
   */
  onDismiss?: () => void;
}

/**
 * Custom confirm dialog that replaces native confirm()
 * - Styled consistently with the app theme
 * - Modal dialog semantics with a focus trap; the confirm button is focused
 *   on open (Enter confirms), Escape / overlay click dismiss (`onDismiss`,
 *   which defaults to `onCancel`)
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  variant = 'default',
  onConfirm,
  onCancel,
  onDismiss,
}: Props) {
  const t = useT();
  const dismiss = onDismiss ?? onCancel;
  // Focus moves to the confirm button, Tab stays inside, Escape cancels and
  // focus returns to the opener. Enter/Space activate whichever button has
  // focus (native behaviour) — a global Enter handler used to CONFIRM even
  // when the user had tabbed to Cancel.
  const dialogRef = useDialogFocus(open, dismiss);
  const titleId = useId();
  const messageId = useId();

  if (!open) return null;

  return (
    <div className="dialog-overlay" onClick={dismiss}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="alert-dialog confirm-dialog"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={messageId}
      >
        {title && (
          <h2 id={titleId} className="dialog-title">
            {title}
          </h2>
        )}
        <div id={messageId} className="alert-content">
          {message}
        </div>
        <div className="dialog-actions">
          <button className="dialog-secondary" onClick={onCancel}>
            {cancelLabel ?? t('files.dialog.cancel')}
          </button>
          <button
            data-autofocus
            className={`dialog-primary ${variant === 'danger' ? 'dialog-danger' : ''}`}
            onClick={onConfirm}
          >
            {confirmLabel ?? t('files.dialog.ok')}
          </button>
        </div>
      </div>
    </div>
  );
}
