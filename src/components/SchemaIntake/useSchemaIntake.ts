import { createContext, useContext } from 'react';
import type { SchemaInfo } from '../../types/schema';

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
}

export const SchemaIntakeContext = createContext<SchemaIntakeContextValue | null>(null);

export function useSchemaIntake(): SchemaIntakeContextValue {
  const ctx = useContext(SchemaIntakeContext);
  if (!ctx) throw new Error('useSchemaIntake must be used within SchemaIntakeProvider');
  return ctx;
}
