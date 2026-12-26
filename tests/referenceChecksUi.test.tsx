/**
 * Reference checks in the app (v0.8.0, plan R6 items 1–2):
 * - on by default (a persisted preference), applied by the editor's lint pass
 *   and by workspace validation;
 * - a document with ONLY reference warnings still reads "Valid": the warnings
 *   get their own status-bar chip and never change the checking level;
 * - the Problems panel counts them apart and still says "All files valid".
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import { SchemaProvider } from '../src/store/SchemaContext';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { EditorProvider } from '../src/store/EditorContext';
import { CursorProvider } from '../src/store/CursorContext';
import { ToastProvider } from '../src/components/Toast/Toast';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import { StatusBar } from '../src/components/Layout/StatusBar';
import { useEditor, type EditorContextValue } from '../src/store/useEditor';
import { useActiveSchema } from '../src/hooks/useActiveSchema';
import { lintDocument } from '../src/components/Editor/validationLinter';
import { runBatchValidation } from '../src/file/batchValidation';
import { checkingLevelForDiagnostics } from '../src/schema/schemaQuery';
import { SchemaEngine } from '../src/schema/SchemaEngine';
import {
  getPreference,
  PREFERENCE_KEYS,
  reloadPreferences,
  setPreference,
} from '../src/settings/preferences';
import type { SchemaInfo, ValidationError } from '../src/types/schema';
import type { FileTreeNode } from '../src/types/workspace';

vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  del: vi.fn(async () => undefined),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => undefined),
}));

beforeEach(() => {
  localStorage.clear();
  reloadPreferences();
});
afterEach(() => cleanup());

const LITE_DOC = (
  body: string,
) => `<?xml-model href="tei_lite.rng" schematypens="http://relaxng.org/ns/structure/1.0"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>t</title></titleStmt><publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc></teiHeader><text><body>${body}</body></text></TEI>`;

const advisory: ValidationError = {
  message: '"#nope" in attribute "target" on <ref> points to no xml:id in this document',
  line: 2,
  column: 5,
  severity: 'warning',
  advisory: 'reference',
};

function mount() {
  const api = {} as { editor: EditorContextValue; active: SchemaInfo | null };
  const capture = (editor: EditorContextValue, active: SchemaInfo | null) => {
    api.editor = editor;
    api.active = active;
  };
  function Probe() {
    capture(useEditor(), useActiveSchema());
    return null;
  }
  render(
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <CursorProvider>
              <SchemaIntakeProvider>
                <Probe />
                <StatusBar />
              </SchemaIntakeProvider>
            </CursorProvider>
          </EditorProvider>
        </WorkspaceProvider>
      </SchemaProvider>
    </ToastProvider>,
  );
  return api;
}

describe('the preference', () => {
  it('is on by default and persists', () => {
    expect(getPreference('referenceChecks')).toBe(true);
    setPreference('referenceChecks', false);
    expect(localStorage.getItem(PREFERENCE_KEYS.referenceChecks)).toBe('false');
    reloadPreferences();
    expect(getPreference('referenceChecks')).toBe(false);
  });
});

describe('status bar', () => {
  it('only reference warnings: still "Valid" (full), plus a reference-warnings chip', async () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(LITE_DOC('<p/>'), 'a.xml', null, null));
    await waitFor(() => expect(api.active?.grammar).toBeDefined());
    act(() => api.editor.setErrors([advisory]));
    const verdict = screen.getByTestId('statusbar-verdict');
    expect(verdict).toHaveTextContent(/^Valid$/);
    expect(verdict).toHaveAttribute('data-level', 'full');
    expect(screen.getByTestId('statusbar-references')).toHaveTextContent('1 reference warning');
    expect(checkingLevelForDiagnostics(api.active, [advisory])).toBe('full');
    // The chip opens the problems list, where the warning is listed.
    fireEvent.click(screen.getByTestId('statusbar-references'));
    expect(screen.getByRole('dialog')).toHaveTextContent('points to no xml:id');
  });

  it('a real problem is counted without the reference warnings', async () => {
    const api = mount();
    act(() => api.editor.openFileAsTab(LITE_DOC('<p/>'), 'b.xml', null, null));
    await waitFor(() => expect(api.active?.grammar).toBeDefined());
    const error: ValidationError = {
      message: 'Unknown element <x>',
      line: 2,
      column: 1,
      severity: 'error',
    };
    act(() => api.editor.setErrors([advisory, error, { ...advisory, column: 9 }]));
    expect(screen.getByText(/^1 error: Unknown element/)).toBeInTheDocument();
    expect(screen.getByTestId('statusbar-references')).toHaveTextContent('2 reference warnings');
  });
});

describe('editor lint pass and workspace validation', () => {
  let lite: SchemaInfo;
  beforeEach(async () => {
    lite ??= await new SchemaEngine().loadBuiltin('tei_lite');
  });

  it('lintDocument passes the option through (off → no advisories)', () => {
    const doc = LITE_DOC('<p><ref target="#nope">x</ref></p>');
    expect(lintDocument(doc, lite, null)).toEqual([]);
    const on = lintDocument(doc, lite, null, { references: true });
    expect(on).toHaveLength(1);
    expect(on[0].advisory).toBe('reference');
  });

  it('batch: counted apart from validity warnings', async () => {
    const doc = LITE_DOC('<p><ref target="#nope">x</ref></p>');
    const tree: FileTreeNode[] = [
      {
        name: 'a.xml',
        path: 'a.xml',
        type: 'file',
        handle: {
          kind: 'file',
          name: 'a.xml',
          getFile: async () => ({ text: async () => doc }),
        } as unknown as FileSystemFileHandle,
      } as unknown as FileTreeNode,
    ];
    const [off] = await runBatchValidation(tree, async () => lite, null);
    expect(off.errors).toEqual([]);
    const [on] = await runBatchValidation(tree, async () => lite, null, undefined, {
      references: true,
    });
    expect(on).toMatchObject({
      errorCount: 0,
      warningCount: 0,
      referenceWarningCount: 1,
      checkingLevel: 'full',
    });
  });
});
