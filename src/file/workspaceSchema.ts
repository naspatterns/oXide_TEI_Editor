/**
 * Locate a schema file inside the open workspace (v0.3.2).
 *
 * A document usually points at its schema with a relative path
 * (`<?xml-model href="../schema/project.rng"?>`). When the project folder is
 * open we already hold a handle to that file, so the schema can be loaded
 * without asking the user to find and upload it.
 */

import type { FileTreeNode } from '../types/workspace';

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
 * Find the workspace file a schema reference points at.
 *
 * 1. the exact relative path from the declaring document, when known;
 * 2. otherwise the ONE file in the workspace with that file name
 *    (case-insensitive). An ambiguous name resolves to nothing — guessing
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
      const exact = files.find((f) => f.path === target);
      if (exact) return exact;
    }
  }

  const base = decodeSegment(href.split(/[?#]/)[0].split(/[\\/]/).pop() ?? '').toLowerCase();
  if (!base) return null;
  const sameName = files.filter((f) => f.name.toLowerCase() === base);
  return sameName.length === 1 ? sameName[0] : null;
}
