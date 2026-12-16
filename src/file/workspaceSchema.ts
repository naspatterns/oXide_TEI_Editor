/**
 * Locate a schema file inside the open workspace (v0.3.2).
 *
 * A document usually points at its schema with a relative path
 * (`<?xml-model href="../schema/project.rng"?>`). When the project folder is
 * open we already hold a handle to that file, so the schema can be loaded
 * without asking the user to find and upload it.
 */

import type { FileTreeNode } from '../types/workspace';
import { hasExternalReferences, listRngReferences, type RngFile } from '../schema/relaxng';

function fileNodes(tree: FileTreeNode[]): FileTreeNode[] {
  const out: FileTreeNode[] = [];
  const walk = (nodes: FileTreeNode[]) => {
    for (const node of nodes) {
      if (node.type === 'file') out.push(node);
      if (node.children) walk(node.children);
    }
  };
  walk(tree);
  return out;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Resolve `href` against the workspace-relative path of the declaring
 * document. Returns null for URLs, absolute paths, and paths that climb out
 * of the workspace root.
 */
export function resolveWorkspacePath(docPath: string, href: string): string | null {
  const clean = href.split(/[?#]/)[0];
  if (
    !clean ||
    /^[a-z][a-z0-9+.-]*:/i.test(clean) ||
    clean.startsWith('/') ||
    clean.startsWith('\\')
  )
    return null;

  const segments = docPath.split('/').slice(0, -1);
  for (const raw of clean.split(/[\\/]/)) {
    const seg = decodeSegment(raw);
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (segments.length === 0) return null;
      segments.pop();
    } else {
      segments.push(seg);
    }
  }
  return segments.join('/');
}

/**
 * The file at `path`; failing that, the ONE file whose path matches it
 * ignoring case (v0.6.1: `Modules/Core.rng` for `modules/core.rng` — the file
 * systems of macOS and Windows, and so xmllint there, do not tell them apart).
 * Two case variants of the path: nothing (no guessing).
 */
function findByPath(files: FileTreeNode[], path: string): FileTreeNode | null {
  const exact = files.find((f) => f.path === path);
  if (exact) return exact;
  const lower = path.toLowerCase();
  const folded = files.filter((f) => f.path.toLowerCase() === lower);
  return folded.length === 1 ? folded[0] : null;
}

/**
 * Find the workspace file a schema reference points at.
 *
 * 1. the exact relative path from the declaring document, when the
 *    document's workspace path is known and `href` is a relative reference —
 *    nothing else then (v0.6.3);
 * 2. otherwise (a URL or absolute path, or a document outside the folder)
 *    the ONE file in the workspace with that file name (case-insensitive). An ambiguous name resolves to nothing — guessing
 *    between two schemas would validate against the wrong one.
 */
export function findSchemaNode(
  tree: FileTreeNode[],
  docPath: string | null,
  href: string,
): FileTreeNode | null {
  const files = fileNodes(tree);
  if (files.length === 0) return null;

  if (docPath) {
    const target = resolveWorkspacePath(docPath, href);
    if (target) {
      // v0.6.3: the document's relative reference is authoritative. A
      // same-named file elsewhere in the folder is a different schema, not a
      // fallback (it used to be picked by its name alone).
      return findByPath(files, target);
    }
  }

  const base = decodeSegment(href.split(/[?#]/)[0].split(/[\\/]/).pop() ?? '').toLowerCase();
  if (!base) return null;
  const sameName = files.filter((f) => f.name.toLowerCase() === base);
  return sameName.length === 1 ? sameName[0] : null;
}

/**
 * The other files of a multi-file schema (v0.6.0) found in the open folder:
 * every file its <include>/<externalRef> elements reach, resolved relative to
 * the including file — exact workspace paths only (no name guessing inside a
 * folder). Paths not found are simply left out; loading the schema then
 * fails with a message that names them.
 *
 * @param read  reads a workspace file (rejections count as "not found")
 */
export async function collectWorkspaceSchemaFiles(
  tree: FileTreeNode[],
  mainPath: string,
  mainText: string,
  read: (node: FileTreeNode) => Promise<string>,
): Promise<RngFile[]> {
  if (!hasExternalReferences(mainText)) return [];
  const nodes = fileNodes(tree);
  const known = new Map<string, string>();
  const tried = new Set<string>();
  for (;;) {
    const { missing } = listRngReferences(mainPath, mainText, (p) => known.get(p) ?? null);
    const next = missing.filter((p) => !tried.has(p));
    if (next.length === 0) break;
    for (const path of next) {
      tried.add(path);
      const node = findByPath(nodes, path);
      if (!node) continue;
      try {
        known.set(path, await read(node));
      } catch {
        // unreadable: reported as missing
      }
    }
  }
  return [...known.entries()].map(([path, text]) => ({ path, text }));
}
