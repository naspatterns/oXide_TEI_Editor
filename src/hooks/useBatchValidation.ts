import { useCallback } from 'react';
import type { SchemaInfo } from '../types/schema';
import { useWorkspace } from '../store/useWorkspace';
import { useSchema } from '../store/useSchema';
import { flattenFileNodes, runBatchValidation } from '../file/batchValidation';
import { readFileContent } from '../file/fileSystemAccess';
import { collectWorkspaceSchemaFiles, findSchemaNode } from '../file/workspaceSchema';
import { schemaEngine } from '../schema/SchemaEngine';
import { getPreference } from '../settings/preferences';
import { schemaSourceFingerprint } from '../utils/contentFingerprint';
import {
  detectSchemaDeclarations,
  findCustomSchemaDeclaration,
  isCustomSchemaId,
  schemaNameFromFileName,
} from '../utils/schemaDetector';

/**
 * Run corpus validation over the whole workspace tree.
 *
 * Joins WorkspaceContext (file tree + shared batch state) with
 * SchemaContext (per-file schema resolution via the M3 registry + the
 * app-level Schematron ruleset) — the usual two-provider join hook so the
 * providers stay decoupled.
 *
 * Each run carries a token from `startBatch` (v0.6.2): progress is reported at
 * most every PROGRESS_INTERVAL_MS (one context update per file re-rendered
 * every workspace consumer), and a run that was cancelled, or whose workspace
 * was closed or switched, stops at the next file and cannot write its results
 * into the new state.
 */
export const PROGRESS_INTERVAL_MS = 100;

export function useBatchValidation(): () => Promise<void> {
  const { state, batch, startBatch, reportBatchProgress, finishBatch } = useWorkspace();
  const { ensureSchema, resolveSchema, registerCustomSchema, schematron } = useSchema();

  return useCallback(async () => {
    if (batch.running) return;

    // Count first so the progress bar has a stable total.
    const run = startBatch(flattenFileNodes(state.fileTree).length);
    let lastReport = 0;
    const stats = { skipped: 0 };

    // Project schemas found in the workspace during THIS run (null = looked,
    // not there) so each .rng is read and parsed once, not once per file.
    const projectSchemas = new Map<string, SchemaInfo | null>();
    // Built-ins resolved during THIS run: a built-in that fails to load (e.g.
    // TEI All offline) is tried once per run, not once per file — every file
    // that uses it is then reported as "could not be loaded".
    const builtinSchemas = new Map<string, Promise<SchemaInfo | null>>();

    const results = await runBatchValidation(
      state.fileTree,
      async (schemaId, file) => {
        // Built-ins: ensureSchema loads + caches (tei_all stays lazy and is
        // fetched once for the whole run).
        if (!isCustomSchemaId(schemaId)) {
          let builtin = builtinSchemas.get(schemaId);
          if (!builtin) {
            builtin = ensureSchema(schemaId);
            builtinSchemas.set(schemaId, builtin);
          }
          return builtin;
        }

        if (projectSchemas.has(schemaId)) return projectSchemas.get(schemaId) ?? null;
        const registered = resolveSchema(schemaId);

        // The document declares a project schema: look for the file in the
        // workspace (relative to the document) and load it. v0.6.3: a file in
        // the folder also wins over a stored copy of the same name whose
        // content differs (it used to be ignored once anything was registered).
        let info: SchemaInfo | null = registered;
        const declaration = findCustomSchemaDeclaration(detectSchemaDeclarations(file.content));
        const node = declaration
          ? findSchemaNode(state.fileTree, file.path, declaration.href)
          : null;
        if (declaration && node) {
          try {
            const rngXml = await readFileContent(node.handle as FileSystemFileHandle);
            // A multi-file schema: its included files are next to it.
            const companions = await collectWorkspaceSchemaFiles(
              state.fileTree,
              node.path,
              rngXml,
              (n) => readFileContent(n.handle as FileSystemFileHandle),
            );
            if (
              !registered ||
              registered.sourceFingerprint !== schemaSourceFingerprint(rngXml, companions)
            ) {
              info = await schemaEngine.loadCustomRng(
                rngXml,
                schemaNameFromFileName(declaration.href),
                node.name,
                {
                  companions,
                  mainPath: node.path,
                  exactPaths: true,
                },
              );
              registerCustomSchema(info, {
                rngXml,
                fileName: node.name,
                ...(companions.length > 0 ? { companions, mainPath: node.path } : {}),
              });
            }
          } catch {
            // unusable schema file — the registered copy (if any) is used;
            // otherwise reported per document as "not loaded"
          }
        }
        projectSchemas.set(schemaId, info);
        return info;
      },
      schematron,
      ({ done }) => {
        const now = Date.now();
        if (now - lastReport < PROGRESS_INTERVAL_MS) return;
        lastReport = now;
        reportBatchProgress(run.token, done);
      },
      // Reference checks follow the same preference as the editor (v0.8.0).
      { signal: run.signal, stats, references: getPreference('referenceChecks') },
    );

    // Ignored by the provider when this run is no longer the current one.
    finishBatch(run.token, results, { cancelled: run.signal.aborted, skipped: stats.skipped });
  }, [
    batch.running,
    state.fileTree,
    startBatch,
    reportBatchProgress,
    finishBatch,
    ensureSchema,
    resolveSchema,
    registerCustomSchema,
    schematron,
  ]);
}
