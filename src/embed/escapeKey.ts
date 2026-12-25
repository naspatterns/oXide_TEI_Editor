/**
 * Escape for the host (v0.11.1, embed mode only): a key press inside the
 * iframe never reaches the host page, so a host's own dialog around the
 * editor could not close on Escape. An Escape nothing in the editor claimed is
 * passed on as the `escape` event.
 *
 * "Claimed" = something handled it and said so with `preventDefault()` or by
 * stopping the event: the completion list, the search panel, an oXide dialog,
 * menu or context menu, the QuickTagMenu, CodeMirror collapsing a selection,
 * … The decision is made once the key event has been dispatched to every
 * listener (a timer from the capturing phase), so the order in which the
 * handlers were added does not matter; the event must also have bubbled up to
 * the window. On top of that, nothing is passed on while an oXide dialog is
 * open (counted in the capturing phase, i.e. BEFORE the dialog's own handler
 * closes it), during IME composition, for a held-down key or with a modifier.
 */

export interface EscapeForwarding {
  dispose(): void;
}

/** Is this Escape press, fully dispatched, one that nothing in the editor took? */
export function isUnclaimedEscape(e: KeyboardEvent, dialogWasOpen: boolean): boolean {
  if (e.key !== 'Escape' && e.key !== 'Esc') return false;
  if (e.defaultPrevented || dialogWasOpen) return false;
  if (e.isComposing || e.keyCode === 229) return false;
  if (e.repeat) return false;
  return !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey);
}

/**
 * Listen on `win` and call `send` for every unclaimed Escape.
 * `openDialogs` tells how many oXide dialogs are open right now.
 */
export function forwardUnclaimedEscape(
  win: Pick<Window, 'addEventListener' | 'removeEventListener' | 'setTimeout'>,
  openDialogs: () => number,
  send: () => void,
): EscapeForwarding {
  /** Escape presses on their way, and whether each reached the window. */
  const reached = new WeakMap<Event, boolean>();
  let disposed = false;
  const capture = (e: Event) => {
    const key = (e as KeyboardEvent).key;
    if (key !== 'Escape' && key !== 'Esc') return;
    const dialogWasOpen = openDialogs() > 0;
    reached.set(e, false);
    win.setTimeout(() => {
      if (!disposed && reached.get(e) && isUnclaimedEscape(e as KeyboardEvent, dialogWasOpen))
        send();
    }, 0);
  };
  const bubble = (e: Event) => {
    if (reached.has(e)) reached.set(e, true);
  };
  win.addEventListener('keydown', capture, true);
  win.addEventListener('keydown', bubble);
  return {
    dispose() {
      disposed = true;
      win.removeEventListener('keydown', capture, true);
      win.removeEventListener('keydown', bubble);
    },
  };
}
