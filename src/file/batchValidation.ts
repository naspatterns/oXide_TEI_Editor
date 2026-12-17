/**
 * Batch (corpus) validation of the open workspace — P2's last item.
 *
 * Validates every XML file in the workspace tree against its OWN detected
 * schema (M3) plus the optional app-level Schematron ruleset, reusing the
 * exact validators the editor runs per keystroke. Since v0.9.0 the loop
 * itself is `validateCorpus` in core/corpus.ts (shared with the library and
 * the command-line validator); this module only turns the workspace tree
 * into files read through their FileSystemFileHandles.
 */

import type { FileTreeNode } from '../types/workspace';
import type { SchematronSchema } from '../schema/schematron';
import {
  validateCorpus,
  type BatchFileResult,
  type BatchProgress,
  type SchemaResolver,
} from '../core/corpus';
import { readFileContent } from './fileSystemAccess';

export {
  countCheckingLevels,
  type BatchFileResult,
  type BatchProgress,
  type SchemaResolver,
} from '../core/corpus';

/** Flatten the workspace tree into file nodes only, in tree order. */
export function flattenFileNodes(tree: FileTreeNode[]): FileTreeNode[] {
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

/**
 * Validate every file in the tree. Never throws for individual files — a
 * file that cannot be read yields a synthetic error result so the corpus
 * report stays complete.
 */
export async function runBatchValidation(
  tree: FileTreeNode[],
  resolveSchema: SchemaResolver,
  schematron: SchematronSchema | null,
  onProgress?: (progress: BatchProgress) => void,
  options: { signal?: AbortSignal; stats?: { skipped: number }; references?: boolean } = {},
): Promise<BatchFileResult[]> {
  const files = flattenFileNodes(tree).map((node) => ({
    path: node.path,
    name: node.name,
    // FileTreeNode.handle is typed FileSystemHandle; file nodes always
    // carry a FileSystemFileHandle (buildFileTree only stores files here).
    read: () => readFileContent(node.handle as FileSystemFileHandle),
  }));
  return validateCorpus(files, resolveSchema, schematron, onProgress, options);
}
