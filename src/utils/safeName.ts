/**
 * A document name that came from outside (a link, an embedding page, v0.10.0)
 * made safe to show and to use as a file name: no path, no control or
 * bidirectional-override characters, at most 100 characters. React escapes it
 * when rendering anyway — this is about what the user is SHOWN (a name that
 * pretends to be something else) and about a later Save As suggestion.
 */
const MAX_NAME = 100;

/**
 * C0/C1 controls, zero-width marks and joiners, bidirectional embeddings,
 * overrides and isolates, invisible operators, the byte-order mark.
 */
function isHidden(cp: number): boolean {
  return (
    cp <= 0x1f ||
    (cp >= 0x7f && cp <= 0x9f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) ||
    cp === 0xfeff
  );
}

export function safeDocumentName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  let name = Array.from(raw)
    .filter((ch) => !isHidden(ch.codePointAt(0)!))
    .join('')
    .split(/[\\/]/)
    .pop()!
    .trim();
  if (name.length > MAX_NAME) name = name.slice(0, MAX_NAME).trim();
  if (name === '' || name === '.' || name === '..') return fallback;
  return name;
}
