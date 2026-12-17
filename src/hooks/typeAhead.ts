/**
 * Text typed into a lazy dialog's placeholder while its code was loading
 * (v0.10.1, item 2), handed to the real dialog's first text field when it
 * opens (useDialogFocus). Kept only briefly: text older than HAND_OVER_MS
 * belongs to nothing any more and is dropped.
 */
const HAND_OVER_MS = 2000;

let pending: { text: string; at: number } | null = null;

export function setTypeAhead(text: string): void {
  pending = text ? { text, at: Date.now() } : null;
}

/** The typed text, once (null when there is none or it is stale). */
export function takeTypeAhead(): string | null {
  const p = pending;
  pending = null;
  return p && Date.now() - p.at <= HAND_OVER_MS ? p.text : null;
}

/**
 * Put text into an input or textarea the way typing would, so a React
 * controlled field sees it (its onChange runs).
 */
export function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
  setter?.call(field, field.value + text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  const end = field.value.length;
  field.setSelectionRange?.(end, end);
}
