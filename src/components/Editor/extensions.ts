import { xml, autoCloseTags } from '@codemirror/lang-xml';
import { autocompletion } from '@codemirror/autocomplete';
import { lintGutter, nextDiagnostic } from '@codemirror/lint';
import { keymap, EditorView } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import type { SchemaInfo } from '../../types/schema';
import type { ValidationError } from '../../types/schema';
import { createSchemaCompletionSource } from './completionSource';
import { createValidationLinter, type LintOptions } from './validationLinter';
import type { SchematronSchema } from '../../schema/schematron';
import { IS_MAC_PLATFORM, OPEN_PROBLEMS_EVENT } from '../../utils/appShortcuts';
import { openDialogCount } from '../../hooks/useDialogFocus';
import { teiEditorTheme, teiEditorThemeLight } from './theme';
import { lineNumbers } from '@codemirror/view';
import { paragraphIndentation } from './paragraphIndent';
import { INTERNAL_DRAG_TYPE } from '../../utils/dragDropUtils';
import { createTagSyncExtension } from './tagSync';
import { createScrollbarMarkersExtension } from './scrollbarMarkers';
import './scrollbarMarkers.css';
import { translate, type Locale, type MessageKey } from '../../i18n/translate';

/**
 * Custom event name for file drop operations.
 * Used to bridge CodeMirror's drop handler to React's file handling.
 */
export const FILE_DROP_EVENT = 'oxide-file-drop';

/**
 * Custom event name for QuickTagMenu display.
 * Used to bridge CodeMirror's mouseup handler to React's menu state.
 */
export const QUICK_TAG_MENU_EVENT = 'oxide-quick-tag-menu';

/**
 * Create an extension that handles mouseup events within the editor.
 *
 * Problem: When mouseup events are handled at the document level,
 * the QuickTagMenu appears even when the mouse is released outside
 * the editor area.
 *
 * Solution: Use EditorView.domEventHandlers() to register mouseup
 * handler that only fires when mouseup occurs within the editor.
 * Dispatches a custom event with selection info for React to handle.
 */
export function createMouseUpExtension(): Extension {
  return EditorView.domEventHandlers({
    mouseup: (_event, view) => {
      // Wait a short moment for CodeMirror to finalize selection state
      setTimeout(() => {
        const { from, to } = view.state.selection.main;
        if (from === to) return; // No selection

        const selection = view.state.doc.sliceString(from, to);

        // Validate selection: must be 1-500 chars, single line
        if (selection.length >= 1 && selection.length <= 500 && !selection.includes('\n')) {
          const coords = view.coordsAtPos(to);
          if (coords) {
            document.dispatchEvent(
              new CustomEvent(QUICK_TAG_MENU_EVENT, {
                detail: { selection, x: coords.left, y: coords.bottom },
              }),
            );
          }
        }
      }, 50); // 50ms for CodeMirror to update selection state

      return false; // Let other handlers run
    },

    mousedown: () => {
      // Cancel any pending menu display when starting a new selection
      // This is signaled via a separate event
      document.dispatchEvent(
        new CustomEvent(QUICK_TAG_MENU_EVENT, {
          detail: { cancel: true },
        }),
      );
      return false;
    },
  });
}

/**
 * Create an extension that intercepts file drops at the CodeMirror level.
 *
 * Problem: When files are dropped on CodeMirror, the default behavior is to
 * insert the file content as text. This happens before React's bubble-phase
 * handlers on parent elements can intercept the event.
 *
 * Solution: Use EditorView.domEventHandlers() to register handlers that run
 * at the CodeMirror level, preventing default behavior and dispatching a
 * custom event that React can handle.
 */
export function createFileDropExtension(): Extension {
  return EditorView.domEventHandlers({
    drop: (event, view) => {
      const dt = event.dataTransfer;
      if (!dt) return false;

      // Check for external file drop (from OS file explorer)
      if (dt.types.includes('Files')) {
        event.preventDefault();
        event.stopPropagation();

        // Dispatch custom event with the dataTransfer for React to handle
        const customEvent = new CustomEvent(FILE_DROP_EVENT, {
          bubbles: true,
          detail: { files: Array.from(dt.files) },
        });
        view.dom.dispatchEvent(customEvent);

        return true; // Prevent CodeMirror's default drop handling
      }

      // Check for internal drag (from FileExplorer)
      if (dt.types.includes(INTERNAL_DRAG_TYPE)) {
        event.preventDefault();
        event.stopPropagation();

        // Get the drag ID to retrieve file handle data
        const dragId = dt.getData(INTERNAL_DRAG_TYPE);
        const customEvent = new CustomEvent(FILE_DROP_EVENT, {
          bubbles: true,
          detail: { internalDragId: dragId },
        });
        view.dom.dispatchEvent(customEvent);

        return true;
      }

      return false; // Let CodeMirror handle other drop types (e.g., text)
    },

    dragover: (event) => {
      const dt = event.dataTransfer;
      if (!dt) return false;

      // Show drop cursor for file drops
      if (dt.types.includes('Files') || dt.types.includes(INTERNAL_DRAG_TYPE)) {
        event.preventDefault();
        dt.dropEffect = 'copy';
        return true;
      }

      return false;
    },
  });
}

/**
 * Read-only editor (embed mode, set by the host — v0.10.0): no typing, and no
 * change of the text by ANY command (insert dialogs, wrap, snippets, tag
 * sync) — they all go through transactions, which this filter drops.
 */
export function readOnlyExtensions(): Extension[] {
  return [
    EditorState.readOnly.of(true),
    EditorState.transactionFilter.of((tr) => (tr.docChanged ? [] : tr)),
    EditorView.contentAttributes.of({ 'aria-readonly': 'true' }),
  ];
}

/**
 * CodeMirror's own words (search panel, lint panel, folding, completion
 * list) in the UI language (v0.10.1). English is CodeMirror's default, so
 * nothing is added for it.
 */
export function editorPhrases(locale: Locale): Extension {
  if (locale === 'en') return [];
  const p = (key: MessageKey) => translate(locale, key);
  return EditorState.phrases.of({
    Find: p('cm.find'),
    Replace: p('cm.replace'),
    next: p('cm.next'),
    previous: p('cm.previous'),
    all: p('cm.all'),
    'match case': p('cm.matchCase'),
    regexp: p('cm.regexp'),
    'by word': p('cm.byWord'),
    replace: p('cm.replaceOne'),
    'replace all': p('cm.replaceAll'),
    close: p('cm.close'),
    'current match': p('cm.currentMatch'),
    'on line': p('cm.onLine'),
    'replaced $ matches': p('cm.replacedMatches'),
    'replaced match on line $': p('cm.replacedMatchOnLine'),
    'Go to line': p('cm.goToLine'),
    go: p('cm.go'),
    'Selection deleted': p('cm.selectionDeleted'),
    Diagnostics: p('cm.diagnostics'),
    'No diagnostics': p('cm.noDiagnostics'),
    Completions: p('cm.completions'),
    'Control character': p('cm.controlCharacter'),
    'folded code': p('cm.foldedCode'),
    unfold: p('cm.unfold'),
    'Fold line': p('cm.foldLine'),
    'Unfold line': p('cm.unfoldLine'),
    'Folded lines': p('cm.foldedLines'),
    'Unfolded lines': p('cm.unfoldedLines'),
    to: p('cm.to'),
  });
}

/**
 * Assemble all CodeMirror 6 extensions for the TEI XML editor.
 * `editorOptions.locale` (v0.10.1): the UI language for CodeMirror's own
 * words and the lint tooltips — a change rebuilds the extensions, which
 * also re-runs the linter so the underlined problems switch language.
 */
export function createEditorExtensions(
  schema: SchemaInfo | null,
  onValidationErrors?: (errors: ValidationError[], view: EditorView) => void,
  isDarkMode?: boolean,
  schematron?: SchematronSchema | null,
  lintOptions: LintOptions = {},
  editorOptions: { readOnly?: boolean; locale?: Locale } = {},
): Extension[] {
  // Determine theme: check parameter first, then DOM attribute
  const dark = isDarkMode ?? document.documentElement.getAttribute('data-theme') === 'dark';
  const editorTheme = dark ? teiEditorTheme : teiEditorThemeLight;

  return [
    // Logical line numbers. These must agree with the status bar, goToLine,
    // and validation-error positions — a previous "visual" (per wrapped row)
    // numbering scheme drifted from all of them and broke when scrolled.
    lineNumbers(),
    // XML language support
    xml(),
    // Auto-close tags when typing > or /
    autoCloseTags,
    // Schema-aware autocompletion
    autocompletion({
      activateOnTyping: true,
      maxRenderedOptions: 50,
      override: [createSchemaCompletionSource(schema)],
    }),
    // Real-time validation linter (schema + optional Schematron layer)
    createValidationLinter(schema, onValidationErrors, schematron, lintOptions),
    // Lint gutter for error markers
    lintGutter(),
    // Tab indentation; F8 = next problem (CodeMirror's lint keymap is not
    // installed: its Mod-Shift-M ungrouped panel is replaced by the app's
    // grouped problems list — editorSetup.ts, v0.7.1).
    keymap.of([indentWithTab, { key: 'F8', run: nextDiagnostic }]),
    // Off macOS, CodeMirror's default keymap binds Ctrl-m (tab focus mode)
    // and looks a letter key up WITHOUT Shift first. Ctrl+Shift+M normally
    // arrives as "M" and passes it by, but with Caps Lock on (or from a test
    // driver) it arrives as "m": CodeMirror then took the key and the app's
    // Mod+Shift+M (grouped problems list) never ran. Claim that one event.
    Prec.highest(
      EditorView.domEventHandlers({
        keydown(e) {
          if (IS_MAC_PLATFORM || e.key !== 'm') return false;
          if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.isComposing) return false;
          if (openDialogCount() === 0) window.dispatchEvent(new CustomEvent(OPEN_PROBLEMS_EVENT));
          return true;
        },
      }),
    ),
    // Line wrapping (no horizontal scroll)
    EditorView.lineWrapping,
    // Custom theme (Light or Dark based on current setting)
    editorTheme,
    // Paragraph block indentation (<p>, <lg> 등 내부 콘텐츠 들여쓰기)
    paragraphIndentation(),
    // File drop handling (prevent CodeMirror from inserting file content as text)
    createFileDropExtension(),
    // Tag name synchronization (opening ↔ closing tag names sync)
    createTagSyncExtension(),
    // Scrollbar error markers (visual indicators for error positions)
    createScrollbarMarkersExtension(),
    // Mouseup handling (trigger QuickTagMenu only when mouseup is inside editor)
    createMouseUpExtension(),
    ...(editorOptions.readOnly ? readOnlyExtensions() : []),
    editorPhrases(editorOptions.locale ?? 'en'),
  ];
}
