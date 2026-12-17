import { useEffect, useRef, type RefObject } from 'react';
import { takeTypeAhead, typeInto } from './typeAhead';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Open dialogs, oldest first (v0.6.2). Only the LAST one — the dialog on top —
 * answers keys: with one capture listener per dialog, a single Escape used to
 * answer every open dialog at once, and Tab was pinned to one of them.
 */
const dialogStack: object[] = [];

/** Number of open dialogs (for tests). */
export function openDialogCount(): number {
  return dialogStack.length;
}

/**
 * Keyboard behaviour every modal dialog needs (WAI-ARIA dialog pattern):
 *
 * - on open, focus moves INTO the dialog — to the element marked
 *   `data-autofocus`, else the first focusable control, else the dialog;
 * - Tab / Shift+Tab cycle inside it (the page behind is not reachable);
 * - Escape closes it (not while an IME composition is in progress — that
 *   Escape cancels the composition, e.g. Korean input);
 * - when several dialogs are open, only the topmost one reacts;
 * - on close, focus returns to whatever had it before (the menu item or
 *   button that opened the dialog), so keyboard users are not dropped at
 *   the top of the page;
 * - text typed while the dialog's code was still loading (LazyDialog's
 *   placeholder, v0.10.1) goes into its initial field, if that is an
 *   empty text field — never into the document.
 *
 * Returns the ref to put on the dialog element (give it `tabIndex={-1}`).
 */
export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
  onClose: () => void,
): RefObject<T> {
  const ref = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    if (!dialog) return;

    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));

    const initial =
      dialog.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[0] ?? dialog;
    initial.focus();
    const typed = takeTypeAhead();
    if (
      typed &&
      (initial instanceof HTMLInputElement || initial instanceof HTMLTextAreaElement) &&
      initial.value === '' &&
      !initial.readOnly
    )
      typeInto(initial, typed);

    const entry = {};
    dialogStack.push(entry);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== entry) return; // not on top
      if (e.key === 'Escape') {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    // Capture phase: the editor and the menu bar also listen on document.
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      const index = dialogStack.indexOf(entry);
      if (index >= 0) dialogStack.splice(index, 1);
      // Only restore when focus is still inside (or lost to <body>): if the
      // close handler deliberately focused something else, leave it there.
      const active = document.activeElement;
      if (
        previous &&
        previous.isConnected &&
        (!active || active === document.body || dialog.contains(active))
      ) {
        previous.focus();
      }
    };
  }, [open]);

  return ref;
}
