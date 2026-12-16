import type { BasicSetupOptions } from '@uiw/react-codemirror';

/**
 * @uiw/react-codemirror `basicSetup` options for the XML editor (v0.7.1:
 * shared with the tests that read the editor's real keymaps).
 *
 * - `autocompletion` / `completionKeymap`: off here because extensions.ts
 *   installs the schema-aware autocompletion() (which brings its own keymap);
 *   basicSetup used to add a second, default autocompletion() and a second
 *   completion keymap on top of it.
 * - `lintKeymap`: off — Mod-Shift-M belongs to the app (the grouped problems
 *   list, utils/appShortcuts.ts) instead of CodeMirror's ungrouped lint
 *   panel; F8 (next problem) is bound in extensions.ts.
 */
export const EDITOR_BASIC_SETUP: BasicSetupOptions = {
  lineNumbers: false, // extensions.ts adds lineNumbers()
  highlightActiveLineGutter: true,
  highlightActiveLine: true,
  foldGutter: true,
  bracketMatching: true,
  closeBrackets: false, // Disabled to avoid conflict with XML autoCloseTags
  indentOnInput: true,
  history: true,
  searchKeymap: true,
  autocompletion: false,
  completionKeymap: false,
  lintKeymap: false,
};
