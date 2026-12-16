import { useEffect, useState } from 'react';

/** Below this many characters a document is cheap to re-derive on every change. */
export const SETTLE_THRESHOLD = 50_000;

/**
 * The document text for derived views (Outline, Preview) that re-parse the
 * WHOLE text (v0.7.1, plan R5 item 5): for a large document the value only
 * follows `value` once it has not changed for `delayMs` — not after every
 * keystroke. useDeferredValue alone still ran the full parse between
 * keystrokes (a ~100 ms long task per key on a 20,000-line document).
 *
 * Small documents (< SETTLE_THRESHOLD characters) pass straight through, and
 * so does a new `key` (another document): a derived view never shows the
 * previous document's text.
 */
export function useSettledValue(value: string, key: string | null, delayMs = 300): string {
  const [settled, setSettled] = useState({ value, key });
  const immediate = value.length < SETTLE_THRESHOLD;
  useEffect(() => {
    if (settled.value === value && settled.key === key) return;
    const timer = setTimeout(() => setSettled({ value, key }), immediate ? 0 : delayMs);
    return () => clearTimeout(timer);
  }, [value, key, immediate, delayMs, settled]);
  return immediate || settled.key !== key ? value : settled.value;
}
