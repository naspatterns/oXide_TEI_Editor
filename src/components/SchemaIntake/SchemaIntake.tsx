import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SchemaInfo } from '../../types/schema';
import type { FileTreeNode, OpenDocument } from '../../types/workspace';
import { useSchema } from '../../store/useSchema';
import { useEditor } from '../../store/useEditor';
import { useWorkspace } from '../../store/useWorkspace';
import { useToast } from '../Toast/useToast';
import { AlertDialog } from '../FileDialog/AlertDialog';
import { ConfirmDialog } from '../FileDialog/ConfirmDialog';
import { schemaEngine } from '../../schema/SchemaEngine';
import { classifySchemaFile, isRelaxNgSchema, SchemaLoadError } from '../../schema/schemaFile';
import { readFileContent } from '../../file/fileSystemAccess';
import { findSchemaNode } from '../../file/workspaceSchema';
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
}

/** One-line summary of what a freshly loaded schema brought with it. */
function describeLoadedSchema(info: SchemaInfo, appliedTo: number): string {
  let text = `Schema loaded: ${info.name} — ${info.elements.length} elements`;
  const rules = info.embeddedRules;
  if (rules) {
    text += `, ${rules.testCount} embedded rule${rules.testCount === 1 ? '' : 's'}`;
    if (rules.skippedCount) text += ` (${rules.skippedCount} more need XPath 2.0 and are skipped)`;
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
  const { schemasById, registerCustomSchema, loadSchematron, customSchemasRestored } = useSchema();
  const { multiTabState, openFileAsTab, setDocumentSchemaId } = useEditor();
  const { state: workspace } = useWorkspace();
  const toast = useToast();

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
          toast.success(`Rules loaded: ${rules.name} — ${rules.testCount} checks`);
        } catch (err) {
          setNotice(
            `⚠️ ${fileName}: Schematron 규칙을 읽지 못했습니다.\n\n${err instanceof Error ? err.message : ''}`,
          );
        }
        return null;
      }

      let info: SchemaInfo;
      try {
        info = await schemaEngine.loadCustomRng(text, name, fileName);
      } catch (err) {
        setNotice(
          err instanceof SchemaLoadError
            ? err.message
            : `⚠️ ${fileName}: 스키마를 읽지 못했습니다.\n\n${err instanceof Error ? err.message : '알 수 없는 오류'}`,
        );
        return null;
      }

      registerCustomSchema(info, { rngXml: text, fileName });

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
      if (latest.current.schemasById[id]) return;

      // The project folder is open: the schema file is probably right there.
      const node = findSchemaNode(latest.current.fileTree, filePath, custom.href);
      if (node) {
        try {
          const text = await readFileContent(node.handle as FileSystemFileHandle);
          if (isRelaxNgSchema(text, node.name)) {
            await loadSchemaText(text, node.name, {
              assign: 'none',
              name: schemaNameFromFileName(custom.href),
            });
            return;
          }
        } catch {
          // unreadable — fall through to the prompt
        }
      }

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

  const openDocument = useCallback<SchemaIntakeContextValue['openDocument']>(
    (content, fileName, fileHandle, filePath) => {
      if (isRelaxNgSchema(content, fileName)) {
        setPendingSchemaFiles((queue) => [...queue, { content, fileName, fileHandle, filePath }]);
        return false;
      }
      openFileAsTab(content, fileName, fileHandle, filePath);
      void resolveDeclaredSchema(content, fileName, filePath);
      return true;
    },
    [openFileAsTab, resolveDeclaredSchema],
  );

  const pickSchemaFile = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFilePicked = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.target;
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        await loadSchemaText(text, file.name, { assign: 'active' });
      } catch (err) {
        setNotice(
          `⚠️ ${file.name}: 파일을 읽지 못했습니다.\n\n${err instanceof Error ? err.message : ''}`,
        );
      }
      // Reset so the same file can be picked again after editing it.
      input.value = '';
    },
    [loadSchemaText],
  );

  const pending = pendingSchemaFiles[0] ?? null;

  const useAsSchema = useCallback(() => {
    if (!pending) return;
    setPendingSchemaFiles((queue) => queue.slice(1));
    void loadSchemaText(pending.content, pending.fileName, { assign: 'auto' });
  }, [pending, loadSchemaText]);

  const openAsDocument = useCallback(() => {
    if (!pending) return;
    setPendingSchemaFiles((queue) => queue.slice(1));
    openFileAsTab(pending.content, pending.fileName, pending.fileHandle, pending.filePath);
  }, [pending, openFileAsTab]);

  const value = useMemo<SchemaIntakeContextValue>(
    () => ({ pickSchemaFile, loadSchemaText, openDocument }),
    [pickSchemaFile, loadSchemaText, openDocument],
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
        aria-label="Schema file"
        data-testid="schema-file-input"
        style={{ display: 'none' }}
        onChange={handleFilePicked}
      />
      <AlertDialog
        open={notice !== null}
        title="스키마 알림"
        message={notice ?? ''}
        onClose={() => setNotice(null)}
      />
      <ConfirmDialog
        open={pending !== null}
        title="RELAX NG 스키마"
        message={
          pending
            ? `"${pending.fileName}"은(는) RELAX NG 스키마 파일입니다. 이 스키마로 문서를 검사할까요? ("문서로 열기"를 고르면 스키마 파일 자체를 편집합니다.)`
            : ''
        }
        confirmLabel="스키마로 사용"
        cancelLabel="문서로 열기"
        onConfirm={useAsSchema}
        onCancel={openAsDocument}
      />
    </SchemaIntakeContext.Provider>
  );
}
