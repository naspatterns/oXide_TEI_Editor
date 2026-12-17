/**
 * Reading documents and schemas from disk for the Node library and the CLI
 * (v0.9.0). Nothing here touches the network: a schema reference is
 * resolved relative to the file that makes it, and an absolute URL is
 * reported as unavailable.
 */
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, resolve as resolvePath } from 'node:path';
import type { FileResolver, SchemaFileResolver } from '../core/api';

/**
 * Decode a file the way the editor sees its text: a byte-order mark selects
 * UTF-8 / UTF-16 (and is dropped, as the browser's Blob.text() drops it);
 * without one, an encoding named in the XML declaration is honoured when the
 * runtime knows it, else UTF-8. Line ends become "\n" (the editor's
 * CodeMirror does the same), so lines and columns match the editor's.
 */
export function decodeXml(bytes: Uint8Array): string {
  let label = 'utf-8';
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    label = 'utf-16le';
    start = 2;
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    label = 'utf-16be';
    start = 2;
  } else {
    const head = String.fromCharCode(...bytes.subarray(0, 200));
    const declared = /^<\?xml\s[^>]*?encoding\s*=\s*["']([A-Za-z][\w.:-]*)["']/.exec(head)?.[1];
    if (declared && !/^utf-?8$/i.test(declared)) {
      try {
        new TextDecoder(declared);
        label = declared;
      } catch {
        // unknown to this runtime: read as UTF-8
      }
    }
  }
  const text = new TextDecoder(label).decode(bytes.subarray(start));
  // A BOM-less UTF-8 file may still start with U+FEFF after decoding.
  return (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(/\r\n?/g, '\n');
}

/** Read and decode an XML file (see decodeXml). */
export async function readXmlFile(path: string): Promise<string> {
  return decodeXml(await readFile(path));
}

/**
 * A FileResolver for the other files of a schema or rule set at `mainFile`:
 * the core asks with paths relative to the main file's folder ('/'-joined,
 * possibly starting with '..'); absolute URLs are never fetched.
 */
export function diskFileResolver(mainFile: string): FileResolver {
  const root = dirname(mainFile);
  return async (path) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return null;
    const target = isAbsolute(path) ? path : resolvePath(root, ...path.split('/'));
    try {
      return await readXmlFile(target);
    } catch {
      return null;
    }
  };
}

/**
 * Resolve a document's <?xml-model href?> on disk, relative to the document
 * (`documentPath` is the path as given to validateFiles; relative paths are
 * taken from the current directory). Query and fragment are ignored;
 * percent-escapes are decoded.
 */
export const diskSchemaFileResolver: SchemaFileResolver = async (href, documentPath) => {
  const clean = href.split(/[?#]/)[0];
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    // keep the raw text
  }
  const target = resolvePath(dirname(resolvePath(documentPath)), ...decoded.split(/[\\/]/));
  if (!existsSync(target) || !statSync(target).isFile()) return null;
  const text = await readXmlFile(target);
  // Relative to the schema's own folder: see diskFileResolver.
  return { path: basename(target), key: target, text, resolve: diskFileResolver(target) };
};
