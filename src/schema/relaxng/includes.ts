/**
 * Multi-file RELAX NG schemas (v0.6.0): <include> and <externalRef>.
 *
 * Implements the simplification steps of the RELAX NG specification that
 * pull other files in (§4.5 href resolution, §4.6 externalRef, §4.7 include)
 * by FLATTENING the file set into one schema document. Everything downstream
 * — the grammar compiler, the completion tables (rngParser) and the embedded
 * Schematron extractor — then reads one merged source and sees exactly the
 * same grammar.
 *
 * Pure: files are obtained through a resolver (path → source text or null),
 * never fetched. Paths are '/'-separated and relative to a virtual root that
 * the caller chooses (an upload set: the file names; an open folder: the
 * workspace-relative paths).
 *
 * Context that must NOT leak across files is pinned on the imported root:
 * `datatypeLibrary` (§4.3 runs per file, before inclusion — the including
 * file's library does not apply to the included one). `ns` on the other hand
 * IS inherited from the including context (§4.9 runs after inclusion; checked
 * against xmllint).
 */

import { getXmlPlatform } from '../platform';

const RNG_NS = 'http://relaxng.org/ns/structure/1.0';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/**
 * Path (relative to the virtual root, or an absolute URL) → source text.
 *
 * A resolver that may answer a path with a file stored under ANOTHER path
 * (fileSetResolver's name fallback) also has `locate`, which says which file
 * it is and takes the path of the referring file (`from`). The include walk
 * keys files by that identity, so the same file reached through two paths is
 * one file — and a fallback never answers a file with itself (v0.6.1: a
 * flat upload of `common.rng` that includes `base/common.rng` used to resolve
 * to itself, again and again, and hung the tab).
 */
export type RngResolver = ((path: string) => string | null) & {
  locate?: (path: string, from: string | null) => RngFile | null;
};

function locateFile(resolve: RngResolver, path: string, from: string | null): RngFile | null {
  if (resolve.locate) return resolve.locate(path, from);
  const text = resolve(path);
  return text === null ? null : { path, text };
}

export type IncludeErrorCode =
  | 'missing'
  | 'cycle'
  | 'override'
  | 'start-override'
  | 'not-grammar'
  | 'not-pattern'
  | 'not-well-formed'
  | 'too-many';

/** A multi-file schema that cannot be assembled. `files` names the culprits. */
export class IncludeError extends Error {
  readonly code: IncludeErrorCode;
  readonly files: string[];

  constructor(code: IncludeErrorCode, message: string, files: string[] = []) {
    super(message);
    this.name = 'IncludeError';
    this.code = code;
    this.files = files;
  }
}

/** Guard against include graphs that blow up (diamonds re-included en masse). */
const MAX_INCLUSIONS = 2000;

/** Cheap pre-check: could the source refer to other files at all? */
export function hasExternalReferences(rngXml: string): boolean {
  return /<(?:[\w.-]+:)?(?:include|externalRef)\b/.test(rngXml);
}

const isAbsoluteUrl = (s: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(s);

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Resolve `href` against the path of the file (or xml:base) it appears in.
 * Relative paths stay relative to the virtual root; climbing above the root
 * keeps the leading '..' segments (such a file can still be matched by name).
 * Absolute URLs are returned as they are — they are never fetched.
 */
export function resolveRngHref(basePath: string, href: string): string {
  const clean = href.trim().split('#')[0];
  if (isAbsoluteUrl(clean)) return clean;
  if (isAbsoluteUrl(basePath)) {
    try {
      return new URL(clean, basePath).href;
    } catch {
      return clean;
    }
  }
  const trailingSlash = /[\\/]$/.test(clean);
  const segments = clean.startsWith('/') ? [] : basePath.split('/').slice(0, -1);
  for (const raw of clean.split(/[\\/]/)) {
    const seg = decodeSegment(raw);
    if (seg === '' || seg === '.') continue;
    if (seg === '..' && segments.length > 0 && segments[segments.length - 1] !== '..') {
      segments.pop();
    } else {
      segments.push(seg);
    }
  }
  return segments.join('/') + (trailingSlash && segments.length > 0 ? '/' : '');
}

/** File name part of a path or URL (for messages and name matching). */
export function rngFileName(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/[\\/]+$/, '');
  return decodeSegment(clean.split(/[\\/]/).pop() ?? clean);
}

/** Base path of an element: the file's path refined by xml:base attributes. */
function baseOf(el: Element, docPath: string): string {
  const bases: string[] = [];
  for (let n: Element | null = el; n; n = n.parentElement) {
    const b = n.getAttributeNS(XML_NS, 'base');
    if (b) bases.unshift(b);
  }
  let base = docPath;
  for (const b of bases) base = resolveRngHref(base, b);
  return base;
}

function rngChildren(node: Element): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < node.children.length; i++) {
    if (node.children[i].namespaceURI === RNG_NS) out.push(node.children[i]);
  }
  return out;
}

interface Reference {
  el: Element;
  kind: 'include' | 'externalRef';
  path: string;
}

/** <include>/<externalRef> elements reachable through RNG elements only. */
function findReferences(root: Element, docPath: string): Reference[] {
  const out: Reference[] = [];
  const walk = (el: Element) => {
    for (const child of rngChildren(el)) {
      if (child.localName === 'include' || child.localName === 'externalRef') {
        out.push({
          el: child,
          kind: child.localName,
          path: resolveRngHref(baseOf(child, docPath), child.getAttribute('href') ?? ''),
        });
        // Overrides inside an <include> may themselves hold references.
        if (child.localName === 'include') walk(child);
      } else {
        walk(child);
      }
    }
  };
  if (
    root.namespaceURI === RNG_NS &&
    (root.localName === 'include' || root.localName === 'externalRef')
  ) {
    out.push({
      el: root,
      kind: root.localName,
      path: resolveRngHref(baseOf(root, docPath), root.getAttribute('href') ?? ''),
    });
  }
  walk(root);
  return out;
}

function parse(text: string, path: string): Document {
  const doc = getXmlPlatform().parseXml(text);
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new IncludeError('not-well-formed', `${rngFileName(path)} is not well-formed XML`, [
      path,
    ]);
  }
  return doc;
}

/**
 * Every file the schema needs, transitively. `missing` lists the referenced
 * paths the resolver could not supply (each once, in discovery order) — so a
 * caller can name ALL of them at once instead of failing one by one.
 */
export function listRngReferences(
  mainPath: string,
  mainText: string,
  resolve: RngResolver,
): { found: string[]; missing: string[] } {
  const found: string[] = [];
  const missing: string[] = [];
  /** Files reached, by identity (see RngResolver). */
  const seen = new Set<string>([mainPath]);
  const seenRefs = new Set<string>();
  /** `path`: as referenced (relative hrefs resolve against it); `id`: identity. */
  const queue: { path: string; id: string; text: string }[] = [
    { path: mainPath, id: mainPath, text: mainText },
  ];
  let processed = 0;
  while (queue.length > 0) {
    const { path, id, text } = queue.shift() as { path: string; id: string; text: string };
    if (++processed > MAX_INCLUSIONS) {
      throw new IncludeError('too-many', 'The schema includes too many files', [path]);
    }
    if (!hasExternalReferences(text)) continue;
    let doc: Document;
    try {
      doc = parse(text, path);
    } catch {
      continue; // reported when the set is flattened
    }
    for (const ref of findReferences(doc.documentElement, path)) {
      const file = locateFile(resolve, ref.path, id);
      if (file === null) {
        if (!seenRefs.has(ref.path)) missing.push(ref.path);
        seenRefs.add(ref.path);
        continue;
      }
      if (seen.has(file.path)) continue;
      seen.add(file.path);
      found.push(ref.path);
      queue.push({ path: ref.path, id: file.path, text: file.text });
    }
  }
  return { found, missing };
}

/**
 * Merge a multi-file schema into one RELAX NG document (serialized).
 * Returns `mainText` unchanged when it refers to no other file.
 *
 * @throws IncludeError — missing files (all of them named), an include cycle,
 *   an override that names nothing in the included grammar, an included file
 *   that is not a <grammar>, …
 */
export function flattenRng(mainText: string, mainPath: string, resolve: RngResolver): string {
  if (!hasExternalReferences(mainText)) return mainText;

  const { found, missing } = listRngReferences(mainPath, mainText, resolve);
  // "<include" only inside documentation or comments: nothing to merge.
  if (found.length === 0 && missing.length === 0) return mainText;
  if (missing.length > 0) {
    throw new IncludeError(
      'missing',
      `Missing schema file${missing.length === 1 ? '' : 's'}: ${missing.map(rngFileName).join(', ')}`,
      missing,
    );
  }

  const mainDoc = parse(mainText, mainPath);
  let inclusions = 0;

  /** `stack`: identities (see RngResolver) of the files being processed. */
  const load = (path: string, stack: string[]): { root: Element; id: string } => {
    const file = locateFile(resolve, path, stack[stack.length - 1] ?? null);
    if (file === null)
      throw new IncludeError('missing', `Missing schema file: ${rngFileName(path)}`, [path]);
    if (stack.includes(file.path)) {
      throw new IncludeError(
        'cycle',
        `Include cycle: ${[...stack.slice(stack.indexOf(file.path)), file.path].map(rngFileName).join(' → ')}`,
        [path],
      );
    }
    if (++inclusions > MAX_INCLUSIONS) {
      throw new IncludeError('too-many', 'The schema includes too many files', [path]);
    }
    const root = parse(file.text, path).documentElement;
    if (root.namespaceURI !== RNG_NS) {
      throw new IncludeError('not-pattern', `${rngFileName(path)} is not a RELAX NG 1.0 schema`, [
        path,
      ]);
    }
    return { root, id: file.path };
  };

  /**
   * Replace every reference below `container` (a file's own tree). `stack` is
   * the chain of files being processed, ending with the one at `docPath`.
   */
  const processTree = (container: Element, docPath: string, stack: string[]) => {
    for (const child of rngChildren(container)) {
      if (child.localName === 'externalRef') replaceExternalRef(child, docPath, stack);
      else if (child.localName === 'include') replaceInclude(child, docPath, stack);
      else processTree(child, docPath, stack);
    }
  };

  /** A referenced file's root, with all of ITS references already resolved. */
  const loadResolved = (path: string, stack: string[]): Element => {
    const { root, id } = load(path, stack);
    if (root.localName === 'include' || root.localName === 'externalRef') {
      throw new IncludeError(
        'not-pattern',
        `${rngFileName(path)}: a schema file cannot consist of a single <${root.localName}>`,
        [path],
      );
    }
    processTree(root, path, [...stack, id]);
    return root;
  };

  /** §4.3: a file's datatypeLibrary context ends at the file boundary. */
  const pinDatatypeLibrary = (el: Element) => {
    if (!el.hasAttribute('datatypeLibrary')) el.setAttribute('datatypeLibrary', '');
  };

  // §4.6
  const replaceExternalRef = (el: Element, docPath: string, stack: string[]) => {
    const path = resolveRngHref(baseOf(el, docPath), el.getAttribute('href') ?? '');
    const root = loadResolved(path, stack);
    pinDatatypeLibrary(root);
    if (!root.hasAttribute('ns') && el.hasAttribute('ns'))
      root.setAttribute('ns', el.getAttribute('ns') ?? '');
    el.replaceWith(el.ownerDocument.importNode(root, true));
  };

  /** start/define components of a grammar, through <div>s (not nested grammars). */
  const components = (container: Element, out: Element[] = []): Element[] => {
    for (const child of rngChildren(container)) {
      if (child.localName === 'start' || child.localName === 'define') out.push(child);
      else if (child.localName === 'div') components(child, out);
    }
    return out;
  };

  // §4.7
  const replaceInclude = (el: Element, docPath: string, stack: string[]) => {
    // References inside the overrides belong to THIS file.
    processTree(el, docPath, stack);
    const path = resolveRngHref(baseOf(el, docPath), el.getAttribute('href') ?? '');
    const root = loadResolved(path, stack);
    if (root.localName !== 'grammar') {
      throw new IncludeError(
        'not-grammar',
        `${rngFileName(path)} is included but is not a <grammar>`,
        [path],
      );
    }

    const overrides = components(el);
    const included = components(root);
    if (overrides.some((c) => c.localName === 'start')) {
      const starts = included.filter((c) => c.localName === 'start');
      if (starts.length === 0) {
        throw new IncludeError(
          'start-override',
          `The <include> of ${rngFileName(path)} replaces <start>, but that file has no <start>`,
          [path],
        );
      }
      for (const s of starts) s.remove();
    }
    const overridden = new Set(
      overrides
        .filter((c) => c.localName === 'define')
        .map((c) => c.getAttribute('name')?.trim() ?? ''),
    );
    for (const name of overridden) {
      const defs = included.filter(
        (c) => c.localName === 'define' && c.getAttribute('name')?.trim() === name,
      );
      if (defs.length === 0) {
        throw new IncludeError(
          'override',
          `The <include> of ${rngFileName(path)} replaces the definition "${name}", which that file does not define`,
          [path],
        );
      }
      for (const d of defs) d.remove();
    }

    const doc = el.ownerDocument;
    const outer = doc.createElementNS(RNG_NS, 'div');
    for (const attr of Array.from(el.attributes)) {
      if (attr.namespaceURI === null && attr.localName === 'href') continue;
      outer.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    }
    const inner = doc.createElementNS(RNG_NS, 'div');
    for (const attr of Array.from(root.attributes)) {
      inner.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    }
    if (!inner.hasAttribute('datatypeLibrary')) inner.setAttribute('datatypeLibrary', '');
    for (const node of Array.from(root.childNodes)) inner.appendChild(doc.importNode(node, true));
    outer.appendChild(inner);
    while (el.firstChild) outer.appendChild(el.firstChild);
    el.replaceWith(outer);
  };

  const root = mainDoc.documentElement;
  if (root.namespaceURI === RNG_NS && root.localName === 'externalRef') {
    // A schema that is just a pointer to another file.
    const path = resolveRngHref(baseOf(root, mainPath), root.getAttribute('href') ?? '');
    const target = loadResolved(path, [mainPath]);
    pinDatatypeLibrary(target);
    if (!target.hasAttribute('ns') && root.hasAttribute('ns'))
      target.setAttribute('ns', root.getAttribute('ns') ?? '');
    const imported = mainDoc.importNode(target, true);
    mainDoc.replaceChild(imported, root);
  } else {
    processTree(root, mainPath, [mainPath]);
  }

  // Namespace declarations travel with the imported roots / inner <div>s
  // (copied as xmlns attributes), so QNames keep resolving in their own file's
  // context.
  return getXmlPlatform().serializeXml(mainDoc);
}

/** Supplied companion files (an upload set or files read from a folder). */
export interface RngFile {
  /** Path relative to the virtual root (an upload: just the file name). */
  path: string;
  text: string;
}

/**
 * Resolver over a set of files: the exact path first; otherwise the ONE file
 * with that file name (an upload set is flat, so `modules/core.rng` and an
 * absolute TEI URL ending in `core.rng` both find a selected `core.rng`).
 * An ambiguous name resolves to nothing.
 */
export function fileSetResolver(files: RngFile[]): RngResolver {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const locate = (path: string, from: string | null): RngFile | null => {
    const exact = byPath.get(path);
    if (exact !== undefined) return exact;
    const name = rngFileName(path);
    // Never the referring file itself: `common.rng` including
    // `base/common.rng` means ANOTHER file of that name (v0.6.1).
    const others = files.filter((f) => f.path !== from);
    let match = others.filter((f) => rngFileName(f.path) === name);
    if (match.length === 0)
      match = others.filter((f) => rngFileName(f.path).toLowerCase() === name.toLowerCase());
    return match.length === 1 ? match[0] : null;
  };
  return Object.assign((path: string) => locate(path, null)?.text ?? null, { locate });
}

/**
 * Resolver over files read from an open folder (v0.6.1): exact paths only —
 * a folder HAS a layout, so `b/common.rng` is never answered with
 * `a/common.rng` (xmllint refuses such a schema as well). The paths are the
 * ones the schema references (see collectWorkspaceSchemaFiles).
 */
export function exactPathResolver(files: RngFile[]): RngResolver {
  const byPath = new Map(files.map((f) => [f.path, f]));
  return Object.assign((path: string) => byPath.get(path)?.text ?? null, {
    locate: (path: string) => byPath.get(path) ?? null,
  });
}
