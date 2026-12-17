import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { summarizeSchematron } from '../../schema/schematron';
import { formatRuleSetCounts } from '../../utils/schematronLabels';
import type { SchemaInfo } from '../../types/schema';
import type { FileTreeNode, OpenDocument } from '../../types/workspace';
import { useSchema } from '../../store/useSchema';
import { useEditor } from '../../store/useEditor';
import { useWorkspace } from '../../store/useWorkspace';
import { useToast } from '../Toast/useToast';
import { AlertDialog } from '../FileDialog/AlertDialog';
import { ConfirmDialog } from '../FileDialog/ConfirmDialog';
import { schemaEngine } from '../../schema/SchemaEngine';
import {
  classifySchemaFile,
  explainUnusableSchemaFile,
  isRelaxNgSchema,
  SchemaLoadError,
} from '../../schema/schemaFile';
import { readFileContent } from '../../file/fileSystemAccess';
import { schemaSourceFingerprint } from '../../utils/contentFingerprint';
import { findDocumentForHandle } from '../../file/fileIdentity';
import { collectWorkspaceSchemaFiles, findSchemaNode } from '../../file/workspaceSchema';
import { splitSchemaFileSet } from '../../schema/schemaFileSet';
import { t, useLocale } from '../../i18n/i18n';
import type { RngFile } from '../../schema/relaxng';
import { isEmbedMode } from '../../embed/embedMode';
import {
  analyzeSchemaDeclarations,
  buildSchemaAlertMessage,
  customSchemaIdForFileName,
  detectSchemaDeclarations,
  findCustomSchemaDeclaration,
  schemaNameFromFileName,
} from '../../utils/schemaDetector';
import {
  SchemaIntakeContext,
  type LoadSchemaOptions,
  type SchemaIntakeContextValue,
} from './useSchemaIntake';

interface PendingSchemaFile {
  content: string;
  fileName: string;
  fileHandle: FileSystemFileHandle | null;
  filePath: string | null;
  /** Dropped together with it (multi-file schema, v0.6.0). */
  companions?: RngFile[];
}

/** One-line summary of what a freshly loaded schema brought with it. */
function describeLoadedSchema(info: SchemaInfo, appliedTo: number): string {
  let text = `Schema loaded: ${info.name} — ${info.elements.length} elements`;
  if (info.sourceFileCount) text += ` from ${info.sourceFileCount} files`;
  const rules = info.embeddedRules;
  if (rules) {
    // Same wording and counts as the status bar / rules dialog (v0.7.0).
    text += `, embedded Schematron: ${formatRuleSetCounts(summarizeSchematron(rules))}`;
  }
  if (appliedTo > 1) text += ` · applied to ${appliedTo} open documents`;
  return text;
}

/**
 * Single entry point for everything schema-FILE related (v0.3.2): the upload
 * button, drag & drop, File › Open, the file tree, and the automatic lookup
 * of a document's declared schema. Owns the dialogs, so no caller needs a
 * native alert() and every failure path ends in a message naming the cause.
 *
 * Joins Schema + Editor + Workspace + Toast contexts (the usual join-above-
 * the-providers pattern), so it must be mounted inside all four.
 */
export function SchemaIntakeProvider({ children }: { children: ReactNode }) {
  const {
    schemasById,
    registerCustomSchema,
    loadSchematron,
    clearSchematron,
    customSchemasRestored,
    ensureSchema,
  } = useSchema();
  const {
    multiTabState,
    openFileAsTab,
    setDocumentSchemaId,
    setActiveTab,
    requestReveal,
    updateTabContent,
  } = useEditor();
  const { state: workspace } = useWorkspace();
  const toast = useToast();

  // Messages come from the message table (v0.8.0); re-render on a language change.
  useLocale();
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingSchemaFiles, setPendingSchemaFiles] = useState<PendingSchemaFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Latest state for the async callbacks below (kept out of their deps so the
  // context value stays stable across keystrokes).
  const latest = useRef({
    schemasById,
    documents: multiTabState.openDocuments as OpenDocument[],
    activeId: multiTabState.activeDocumentId,
    fileTree: workspace.fileTree as FileTreeNode[],
    restored: customSchemasRestored,
  });
  useEffect(() => {
    latest.current = {
      schemasById,
      documents: multiTabState.openDocuments,
      activeId: multiTabState.activeDocumentId,
      fileTree: workspace.fileTree,
      restored: customSchemasRestored,
    };
  });
  /** Schema ids the user was already told are missing (once per session). */
  const promptedMissing = useRef(new Set<string>());

  const loadSchemaText = useCallback(
    async (
      text: string,
      fileName: string,
      options: LoadSchemaOptions = {},
    ): Promise<SchemaInfo | null> => {
      const assign = options.assign ?? 'active';
      const name = options.name || schemaNameFromFileName(fileName) || 'schema';

      // A Schematron file picked here is a harmless mix-up — load it as rules.
      if (classifySchemaFile(text, fileName) === 'schematron') {
        try {
          const rules = loadSchematron(text, fileName.replace(/\.(sch|xml)$/i, ''));
          toast.success(
            `Rules loaded: ${rules.name} — ${formatRuleSetCounts(summarizeSchematron(rules))}`,
          );
        } catch (err) {
          setNotice(t('intake.rulesUnreadable', fileName, err instanceof Error ? err.message : ''));
        }
        return null;
      }

      // A schema from the open folder: its included files are next to it.
      let companions = options.companions;
      let mainPath = options.mainPath;
      let exactPaths = false;
      if (!companions && options.workspacePath) {
        exactPaths = true;
        mainPath = options.workspacePath;
        companions = await collectWorkspaceSchemaFiles(
          latest.current.fileTree,
          options.workspacePath,
          text,
          (node) => readFileContent(node.handle as FileSystemFileHandle),
        );
      }

      let info: SchemaInfo;
      try {
        info = await schemaEngine.loadCustomRng(text, name, fileName, {
          companions,
          mainPath,
          exactPaths,
        });
      } catch (err) {
        setNotice(
          err instanceof SchemaLoadError
            ? err.message
            : t(
                'intake.schemaUnreadable',
                fileName,
                err instanceof Error ? err.message : t('intake.unknownError'),
              ),
        );
        return null;
      }

      registerCustomSchema(info, {
        rngXml: text,
        fileName,
        ...(companions?.length ? { companions } : {}),
        ...(companions?.length && mainPath ? { mainPath } : {}),
      });

      const { documents, activeId } = latest.current;
      const declaring = documents.filter((d) => d.schemaId === info.id);
      const active = documents.find((d) => d.id === activeId);
      let appliedTo = declaring.length;
      if (
        active &&
        active.schemaId !== info.id &&
        (assign === 'active' || (assign === 'auto' && declaring.length === 0))
      ) {
        setDocumentSchemaId(active.id, info.id);
        appliedTo++;
      }

      toast.success(describeLoadedSchema(info, appliedTo), 6000);
      for (const warning of info.loadWarnings ?? []) toast.warning(warning, 10000);
      return info;
    },
    [loadSchematron, registerCustomSchema, setDocumentSchemaId, toast],
  );

  /** After a document tab opened: resolve the schema it declares. */
  const resolveDeclaredSchema = useCallback(
    async (content: string, fileName: string, filePath: string | null) => {
      const declarations = detectSchemaDeclarations(content);
      if (declarations.length === 0) return;

      // DTD / XSD / RNC declarations: explain that they cannot be used.
      const unsupported = buildSchemaAlertMessage(analyzeSchemaDeclarations(declarations));
      if (unsupported) setNotice(unsupported);

      const custom = findCustomSchemaDeclaration(declarations);
      if (!custom) return;
      const id = customSchemaIdForFileName(custom.href);
      const registered = latest.current.schemasById[id];

      // The project folder is open: the schema file is probably right there.
      // v0.6.3: it also wins over a stored/uploaded copy of the same name
      // whose content differs (the file in the folder was edited since).
      const node = findSchemaNode(latest.current.fileTree, filePath, custom.href);
      if (node) {
        try {
          const read = (n: FileTreeNode) => readFileContent(n.handle as FileSystemFileHandle);
          const text = await read(node);
          if (isRelaxNgSchema(text, node.name)) {
            if (registered) {
              const companions = await collectWorkspaceSchemaFiles(
                latest.current.fileTree,
                node.path,
                text,
                read,
              );
              if (registered.sourceFingerprint === schemaSourceFingerprint(text, companions))
                return;
            }
            await loadSchemaText(text, node.name, {
              assign: 'none',
              name: schemaNameFromFileName(custom.href),
              workspacePath: node.path,
            });
            return;
          }
        } catch {
          // unreadable — fall through
        }
      }
      if (registered) return;

      // Stored schemas may still be restoring right after startup.
      if (!latest.current.restored || promptedMissing.current.has(id)) return;
      promptedMissing.current.add(id);
      toast.warning(
        `${fileName} declares the schema "${schemaNameFromFileName(custom.href)}.rng", which is not loaded yet — only well-formedness is checked. Use "Load…" next to the schema list (or drop the .rng file here).`,
        12000,
      );
    },
    [loadSchemaText, toast],
  );

  /** Open as a document tab; the new tab's id, or null for a schema file. */
  const openDocumentTab = useCallback(
    (
      content: string,
      fileName: string,
      fileHandle: FileSystemFileHandle | null,
      filePath: string | null,
    ): string | null => {
      if (isRelaxNgSchema(content, fileName)) {
        setPendingSchemaFiles((queue) => [...queue, { content, fileName, fileHandle, filePath }]);
        return null;
      }
      const id = openFileAsTab(content, fileName, fileHandle, filePath);
      void resolveDeclaredSchema(content, fileName, filePath);
      return id;
    },
    [openFileAsTab, resolveDeclaredSchema],
  );

  const openDocument = useCallback<SchemaIntakeContextValue['openDocument']>(
    (content, fileName, fileHandle, filePath) =>
      openDocumentTab(content, fileName, fileHandle, filePath) !== null,
    [openDocumentTab],
  );

  const openFileHandle = useCallback<SchemaIntakeContextValue['openFileHandle']>(
    async (handle, options = {}) => {
      const filePath = options.filePath ?? null;
      const { reveal } = options;
      const existing = await findDocumentForHandle(latest.current.documents, handle, filePath);
      if (existing) {
        // Never a second tab on the same file (two tabs saving over each
        // other), and never replace what the open tab holds.
        setActiveTab(existing.id);
        if (reveal) requestReveal({ docId: existing.id }, reveal.line, reveal.column);
        return 'activated';
      }
      const content = options.content ?? (await readFileContent(handle));
      const id = openDocumentTab(content, handle.name, handle, filePath);
      if (id === null) return 'schema';
      // The new tab's editor serves this once its view exists (v0.7.1).
      if (reveal) requestReveal({ docId: id, filePath }, reveal.line, reveal.column);
      return 'opened';
    },
    [openDocumentTab, setActiveTab, requestReveal],
  );

  const openLinkedDocument = useCallback<SchemaIntakeContextValue['openLinkedDocument']>(
    (content, fileName, options = {}) => {
      const id = openDocumentTab(content, fileName, null, null);
      if (id === null) return 'schema';
      // Unsaved from the start: same text, marked dirty.
      updateTabContent(id, content);
      if (options.schemaId) setDocumentSchemaId(id, options.schemaId);
      if (options.reveal) requestReveal({ docId: id }, options.reveal.line, options.reveal.column);
      return 'opened';
    },
    [openDocumentTab, updateTabContent, setDocumentSchemaId, requestReveal],
  );

  // Embed mode only — its code is a lazy chunk (src/embed/hostDocument.ts).
  const loadHostDocument = useCallback<SchemaIntakeContextValue['loadHostDocument']>(
    async (input) => {
      const { loadHostDocumentWith } = await import('../../embed/hostDocument');
      return loadHostDocumentWith(input, {
        loadSchematron,
        clearSchematron,
        registerCustomSchema,
        ensureSchema,
        openFileAsTab,
        setDocumentSchemaId,
      });
    },
    [
      loadSchematron,
      clearSchematron,
      registerCustomSchema,
      ensureSchema,
      openFileAsTab,
      setDocumentSchemaId,
    ],
  );

  const loadSchemaFiles = useCallback<SchemaIntakeContextValue['loadSchemaFiles']>(
    async (files, options = {}) => {
      if (files.length === 0) return;
      if (files.length === 1) {
        await loadSchemaText(files[0].text, files[0].path, options);
        return;
      }
      // Every file of a set must be a RELAX NG schema — say which one is not.
      for (const file of files) {
        const kind = classifySchemaFile(file.text, file.path);
        if (kind === 'rng') continue;
        const why =
          kind === 'schematron'
            ? t('intake.schematronInSet', file.path)
            : (explainUnusableSchemaFile(kind, file.path)?.message ??
              t('intake.notASchema', file.path));
        setNotice(t('intake.setNotLoaded', why));
        return;
      }
      let set;
      try {
        set = splitSchemaFileSet(files);
      } catch (err) {
        setNotice(err instanceof SchemaLoadError ? err.message : String(err));
        return;
      }
      if (!set) {
        // Independent schemas: load them one after another.
        for (const file of files) await loadSchemaText(file.text, file.path, options);
        return;
      }
      await loadSchemaText(set.main.text, set.main.path, {
        ...options,
        companions: set.companions,
        mainPath: set.main.path,
      });
    },
    [loadSchemaText],
  );

  const offerSchemaFiles = useCallback<SchemaIntakeContextValue['offerSchemaFiles']>((files) => {
    if (files.length === 0) return;
    let set: ReturnType<typeof splitSchemaFileSet>;
    try {
      set = splitSchemaFileSet(files);
    } catch (err) {
      setNotice(err instanceof SchemaLoadError ? err.message : String(err));
      return;
    }
    const entries: PendingSchemaFile[] = set
      ? [
          {
            content: set.main.text,
            fileName: set.main.path,
            fileHandle: null,
            filePath: null,
            companions: set.companions,
          },
        ]
      : files.map((f) => ({ content: f.text, fileName: f.path, fileHandle: null, filePath: null }));
    setPendingSchemaFiles((queue) => [...queue, ...entries]);
  }, []);

  const openDroppedFiles = useCallback<SchemaIntakeContextValue['openDroppedFiles']>(
    (files) => {
      const schemas = files.filter((f) => isRelaxNgSchema(f.content, f.fileName));
      const asSet = schemas.length >= 2;
      if (asSet) offerSchemaFiles(schemas.map((f) => ({ path: f.fileName, text: f.content })));
      let opened = 0;
      let lastOpened = '';
      for (const f of files) {
        if (asSet && schemas.includes(f)) continue;
        if (openDocument(f.content, f.fileName, null, null)) {
          opened++;
          lastOpened = f.fileName;
        }
      }
      return { opened, lastOpened };
    },
    [offerSchemaFiles, openDocument],
  );

  const pickSchemaFile = useCallback(() => {
    // Embed mode (v0.10.0): no file pickers; the host supplies schemas.
    if (isEmbedMode()) return;
    fileInputRef.current?.click();
  }, []);

  const handleFilePicked = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.target;
      const picked = Array.from(input.files ?? []);
      if (picked.length === 0) return;
      const files: RngFile[] = [];
      for (const file of picked) {
        try {
          files.push({ path: file.name, text: await file.text() });
        } catch (err) {
          setNotice(t('intake.fileUnreadable', file.name, err instanceof Error ? err.message : ''));
          input.value = '';
          return;
        }
      }
      await loadSchemaFiles(files, { assign: 'active' });
      // Reset so the same file can be picked again after editing it.
      input.value = '';
    },
    [loadSchemaFiles],
  );

  const pending = pendingSchemaFiles[0] ?? null;

  const useAsSchema = useCallback(() => {
    if (!pending) return;
    setPendingSchemaFiles((queue) => queue.slice(1));
    void loadSchemaText(pending.content, pending.fileName, {
      assign: 'auto',
      ...(pending.companions ? { companions: pending.companions, mainPath: pending.fileName } : {}),
    });
  }, [pending, loadSchemaText]);

  const openAsDocument = useCallback(() => {
    if (!pending) return;
    setPendingSchemaFiles((queue) => queue.slice(1));
    openFileAsTab(pending.content, pending.fileName, pending.fileHandle, pending.filePath);
    for (const file of pending.companions ?? []) openFileAsTab(file.text, file.path, null, null);
  }, [pending, openFileAsTab]);

  const value = useMemo<SchemaIntakeContextValue>(
    () => ({
      pickSchemaFile,
      loadSchemaText,
      loadSchemaFiles,
      offerSchemaFiles,
      openDroppedFiles,
      openDocument,
      openFileHandle,
      openLinkedDocument,
      loadHostDocument,
    }),
    [
      pickSchemaFile,
      loadSchemaText,
      loadSchemaFiles,
      offerSchemaFiles,
      openDroppedFiles,
      openDocument,
      openFileHandle,
      openLinkedDocument,
      loadHostDocument,
    ],
  );

  return (
    <SchemaIntakeContext.Provider value={value}>
      {children}
      {/*
        No `accept` filter on purpose: ".rng" has no registered type on
        several platforms (iOS/Android grey every file out), and the file is
        identified by its content anyway.
      */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        aria-label="Schema file"
        data-testid="schema-file-input"
        style={{ display: 'none' }}
        onChange={handleFilePicked}
      />
      <AlertDialog
        open={notice !== null}
        title={t('intake.noticeTitle')}
        message={notice ?? ''}
        onClose={() => setNotice(null)}
      />
      {/* One prompt at a time (v0.6.2): the schema question waits until the
          notice above is closed — two stacked dialogs shared one Escape. */}
      <ConfirmDialog
        open={pending !== null && notice === null}
        title={t('intake.rngTitle')}
        message={
          pending
            ? pending.companions?.length
              ? t(
                  'intake.rngQuestionSet',
                  pending.fileName,
                  pending.companions.length,
                  `${pending.companions
                    .slice(0, 3)
                    .map((f) => f.path)
                    .join(', ')}${pending.companions.length > 3 ? ' …' : ''}`,
                )
              : t('intake.rngQuestion', pending.fileName)
            : ''
        }
        confirmLabel={t('intake.useAsSchema')}
        cancelLabel={t('intake.openAsDocument')}
        onConfirm={useAsSchema}
        onCancel={openAsDocument}
      />
    </SchemaIntakeContext.Provider>
  );
}
