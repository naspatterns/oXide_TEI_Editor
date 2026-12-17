/**
 * A cheap, synchronous fingerprint of a text (length + 53-bit cyrb53 hash).
 *
 * Used to tell whether a file on disk still holds the text this editor last
 * read from or wrote to it (v0.6.2 save-conflict check). It is not a security
 * hash: it only has to make an accidental match of two different texts
 * practically impossible.
 */
export function contentFingerprint(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `${text.length}:${hash.toString(36)}`;
}

/**
 * Fingerprint of a schema's source: the main file plus the files it includes
 * (by content, in a fixed order — their paths differ between an upload set
 * and a workspace folder). Tells whether a stored/uploaded copy is the same
 * schema as a file in the open folder (v0.6.3).
 */
export function schemaSourceFingerprint(
  main: string,
  companions: readonly { text: string }[] = [],
): string {
  return contentFingerprint([main, ...companions.map((c) => c.text).sort()].join('\u0000'));
}
