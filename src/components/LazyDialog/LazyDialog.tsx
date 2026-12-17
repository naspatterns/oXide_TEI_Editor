/**
 * A dialog whose code is a lazy chunk (v0.10.1, item 2).
 *
 * Gap reproduced first (e2e lazyDialogs.spec, chunk held back): after
 * Ctrl/⌘+Shift+X in the editor, the keys typed before the character
 * palette's chunk arrived went INTO THE DOCUMENT (the editor still had
 * focus); from the menu they went nowhere.
 *
 * Now, while the chunk loads, a placeholder dialog is shown at once: it is
 * modal (in the dialog stack, so app shortcuts and the editor get no keys),
 * it takes focus into a text field of its own (so typing — IME included —
 * lands there), Escape closes it, and when the real dialog opens the typed
 * text is handed to its first field (useDialogFocus + typeAhead.ts).
 */
import { Suspense, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { setTypeAhead } from '../../hooks/typeAhead';
import { useT } from '../../i18n/i18n';
import './LazyDialog.css';

interface LazyDialogProps {
  /** The dialog's accessible name (as the real dialog has it). */
  label: string;
  onClose: () => void;
  children: ReactNode;
}

export function LazyDialog({ label, onClose, children }: LazyDialogProps) {
  return (
    <Suspense fallback={<DialogPlaceholder label={label} onClose={onClose} />}>{children}</Suspense>
  );
}

function DialogPlaceholder({ label, onClose }: { label: string; onClose: () => void }) {
  const t = useT();
  const closed = useRef(false);
  const close = () => {
    closed.current = true;
    onClose();
  };
  const ref = useDialogFocus<HTMLDivElement>(true, close);
  const field = useRef<HTMLInputElement>(null);

  // Hand the typed text over when the real dialog replaces this one (layout
  // cleanup runs before the dialog's own focus effect). Not after a close.
  useLayoutEffect(() => {
    const input = field.current;
    return () => {
      if (input && !closed.current) setTypeAhead(input.value);
    };
  }, []);

  return (
    <div className="dialog-overlay" onClick={close}>
      <div
        ref={ref}
        className="lazy-dialog-placeholder"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-busy="true"
        tabIndex={-1}
        data-testid="lazy-dialog-placeholder"
        onClick={(e) => e.stopPropagation()}
      >
        <span role="status">{t('shell.dialogLoading')}</span>
        <input
          ref={field}
          className="lazy-dialog-typeahead"
          aria-label={label}
          data-autofocus
          autoComplete="off"
          spellCheck={false}
          onKeyDown={(e) => {
            // Nothing to submit yet.
            if (e.key === 'Enter') e.preventDefault();
          }}
        />
      </div>
    </div>
  );
}
