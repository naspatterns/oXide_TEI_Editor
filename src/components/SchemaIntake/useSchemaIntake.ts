import { createContext, useContext } from 'react';
import type { SchemaInfo } from '../../types/schema';
import type { RngFile } from '../../schema/relaxng';

export interface LoadSchemaOptions {
  /**
   * Which document gets the schema assigned explicitly:
   * - 'active': the active tab (the user picked the file for this document);
   * - 'auto':   the active tab unless an open document already declares it;
   * - 'none':   nobody — documents that declare it pick it up by id.
   */
  assign?: 'active' | 'auto' | 'none';
  /** Registry name override (defaults to the file name without extension). */
  name?: string;
  /** Other files of a multi-file schema, supplied together with it (v0.6.0). */
  companions?: RngFile[];
  /** Path of the main file relative to the companions' root (default: file name). */
  mainPath?: string;
  /**
   * Workspace path of the schema file when it comes from the open folder: the
   * files it includes are then looked up next to it (v0.6.0).
   */
  workspacePath?: string;
}

export interface SchemaIntakeContextValue {
  /** Open the system file dialog to choose a schema for the active document. */
  pickSchemaFile: () => void;
  /**
   * Load schema source text. Every failure ends in an explanatory dialog;
   * resolves to the registered schema, or null when nothing was loaded.
   */
  loadSchemaText: (
    text: string,
    fileName: string,
    options?: LoadSchemaOptions,
  ) => Promise<SchemaInfo | null>;
  /**
   * Load several files picked together as ONE schema set: the main schema is
   * the file the others do not refer to (v0.6.0). Files that do not refer to
   * each other are loaded one by one.
   */
  loadSchemaFiles: (files: RngFile[], options?: LoadSchemaOptions) => Promise<void>;
  /**
   * Several RELAX NG files dropped together: ask once whether to use them as
   * the schema (set), like `openDocument` does for a single dropped .rng.
   */
  offerSchemaFiles: (files: RngFile[]) => void;
  /**
   * Open files dropped together (from the OS). Two or more RELAX NG files in
   * the drop are offered as ONE schema set (v0.6.0); every other file goes
   * through `openDocument`. Returns how many document tabs were opened and
   * the last one's name.
   */
  openDroppedFiles: (files: { content: string; fileName: string }[]) => {
    opened: number;
    lastOpened: string;
  };
  /**
   * Open a file the user chose/dropped. A RELAX NG schema is not opened as a
   * document tab straight away — the user is asked whether to use it as the
   * schema. Returns true when a document tab was opened.
   */
  openDocument: (
    content: string,
    fileName: string,
    fileHandle: FileSystemFileHandle | null,
    filePath: string | null,
  ) => boolean;
  /**
   * Open a file the user picked or clicked, given its handle (v0.6.2). If a
   * tab is already attached to the same file (same workspace path, or the
   * browser says `isSameEntry`), that tab is activated and its text — dirty
   * or not — is left alone; otherwise the file is read (unless `content` is
   * supplied) and opened like `openDocument`. Reading errors reject.
   *
   * 'opened' = new tab, 'activated' = existing tab, 'schema' = the file is a
   * RELAX NG schema and the user is being asked what to do with it.
   */
  openFileHandle: (
    handle: FileSystemFileHandle,
    options?: {
      filePath?: string | null;
      content?: string;
      /** Show this place once the document's editor is ready (v0.7.1). */
      reveal?: { line: number; column?: number };
    },
  ) => Promise<OpenFileOutcome>;
}

export type OpenFileOutcome = 'opened' | 'activated' | 'schema';

export const SchemaIntakeContext = createContext<SchemaIntakeContextValue | null>(null);

export function useSchemaIntake(): SchemaIntakeContextValue {
  const ctx = useContext(SchemaIntakeContext);
  if (!ctx) throw new Error('useSchemaIntake must be used within SchemaIntakeProvider');
  return ctx;
}
