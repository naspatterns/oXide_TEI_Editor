/**
 * A document carried in a link's FRAGMENT (v0.10.0). The fragment (`#…`) is
 * never sent to any server — not to GitHub Pages, not in a Referer — so the
 * text travels only inside the link itself.
 *
 * Format:  #doc=1.<data>&name=<file name>
 *   1       format version (a later format gets a new number; this build
 *           refuses numbers it does not know)
 *   <data>  UTF-8 text → raw DEFLATE (CompressionStream 'deflate-raw') →
 *           base64url without padding
 *   name    percent-encoded; made safe by safeDocumentName
 *
 * Limits: the fragment at most MAX_LINK_FRAGMENT_CHARS characters (what
 * "Copy link" refuses to exceed), and the decompressed text at most
 * MAX_LINK_TEXT_BYTES (stops decompression bombs: decompression is streamed
 * and abandoned as soon as the limit is passed).
 *
 * Loaded lazily — only when a link carries a document or one is copied.
 */
import { safeDocumentName } from '../utils/safeName';

export const LINK_FORMAT_VERSION = '1';
/** Longest fragment accepted / produced (characters after `#`). */
export const MAX_LINK_FRAGMENT_CHARS = 64 * 1024;
/** Largest document text a link may expand to (UTF-8 bytes). */
export const MAX_LINK_TEXT_BYTES = 2 * 1024 * 1024;
export const DEFAULT_LINK_NAME = 'linked-document.xml';

export type DecodeResult =
  | { ok: true; text: string; name: string }
  | { ok: false; reason: 'too-large' | 'unreadable' | 'unsupported' };

/** Does this fragment carry a document (cheap; no decoding)? */
export function fragmentHasDocument(hash: string): boolean {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  return /(^|&)doc=/.test(raw);
}

function streamsSupported(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK)
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(data: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(data) || data.length % 4 === 1) return null;
  try {
    const binary = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function collect(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/**
 * The fragment (without `#`) for a document, or null when it would be longer
 * than MAX_LINK_FRAGMENT_CHARS (or the browser cannot compress).
 */
export async function encodeDocumentFragment(text: string, name: string): Promise<string | null> {
  if (!streamsSupported()) return null;
  const utf8 = new TextEncoder().encode(text);
  if (utf8.byteLength > MAX_LINK_TEXT_BYTES) return null;
  const compressed = await collect(
    streamOf(utf8).pipeThrough(new CompressionStream('deflate-raw')),
    MAX_LINK_FRAGMENT_CHARS,
  );
  if (!compressed) return null;
  const fragment =
    `doc=${LINK_FORMAT_VERSION}.${toBase64Url(compressed)}` +
    `&name=${encodeURIComponent(safeDocumentName(name, DEFAULT_LINK_NAME))}`;
  return fragment.length <= MAX_LINK_FRAGMENT_CHARS ? fragment : null;
}

/** Read the document a fragment carries. Never throws. */
export async function decodeDocumentFragment(hash: string): Promise<DecodeResult> {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw.length > MAX_LINK_FRAGMENT_CHARS) return { ok: false, reason: 'too-large' };
  if (!streamsSupported()) return { ok: false, reason: 'unsupported' };
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  const doc = params.get('doc');
  const dot = doc?.indexOf('.') ?? -1;
  if (!doc || dot < 0 || doc.slice(0, dot) !== LINK_FORMAT_VERSION)
    return { ok: false, reason: 'unreadable' };
  const bytes = fromBase64Url(doc.slice(dot + 1));
  if (!bytes) return { ok: false, reason: 'unreadable' };
  try {
    const inflated = await collect(
      streamOf(bytes).pipeThrough(new DecompressionStream('deflate-raw')),
      MAX_LINK_TEXT_BYTES,
    );
    if (!inflated) return { ok: false, reason: 'too-large' };
    const text = new TextDecoder('utf-8', { fatal: true }).decode(inflated);
    return { ok: true, text, name: safeDocumentName(params.get('name'), DEFAULT_LINK_NAME) };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}
