import { translate } from '../../i18n/translate';
import { APP_SHORTCUTS, type AppShortcut, type TextKey } from '../../utils/appShortcuts';

/**
 * The keyboard shortcuts listed in Help → Keyboard Shortcuts (v0.6.3).
 *
 * Every entry is a key that actually works: either one of the app's own
 * shortcuts — taken from the table App.tsx matches against
 * (`utils/appShortcuts.ts`, v0.7.1), so the two cannot drift — or bound by a
 * CodeMirror keymap the editor installs (`cm`: the binding as CodeMirror
 * writes it — tests/helpShortcuts.test.ts checks each one against those
 * keymaps). The old list advertised Ctrl+H (replace) and Ctrl+[ / ] (fold),
 * which do something else or nothing.
 *
 * v0.10.1: titles and descriptions are message keys, resolved at render
 * (`description` keeps the English text for lookups and tests).
 */

export interface Shortcut {
  /** Display form; "Mod" becomes ⌘ on macOS and Ctrl elsewhere. */
  keys: string;
  /** Display form on macOS when it differs (CodeMirror's `mac` binding). */
  macKeys?: string;
  /** What it does, in the UI language: `t(descriptionKey)` at render. */
  descriptionKey: TextKey;
  /** The same in English (fixed; for lookups and tests, never shown). */
  description: string;
  /** The CodeMirror binding (key or mac form) that provides it, if any. */
  cm?: string;
  /** macOS binding when CodeMirror binds a different key there. */
  cmMac?: string;
  /** Set for the app's own shortcuts (from APP_SHORTCUTS). */
  app?: AppShortcut;
}

const appShortcuts = (section: AppShortcut['section']): Shortcut[] =>
  APP_SHORTCUTS.filter((s) => s.section === section).map((s) => ({
    keys: s.keys,
    descriptionKey: s.descriptionKey,
    description: s.description,
    app: s,
  }));

/** An editor (CodeMirror) shortcut; `description` is filled in from the key. */
const editorShortcut = (entry: Omit<Shortcut, 'description' | 'app'>): Shortcut => ({
  ...entry,
  description: translate('en', entry.descriptionKey),
});

export interface ShortcutSection {
  /** Section title (message key, resolved at render). */
  titleKey: TextKey;
  shortcuts: Shortcut[];
}

export const SHORTCUT_SECTIONS: ShortcutSection[] = [
  { titleKey: 'app.help.section.file', shortcuts: appShortcuts('file') },
  { titleKey: 'app.help.section.view', shortcuts: appShortcuts('view') },
  {
    titleKey: 'app.help.section.edit',
    shortcuts: [
      editorShortcut({ keys: 'Mod+Z', descriptionKey: 'app.shortcut.undo', cm: 'Mod-z' }),
      editorShortcut({
        keys: 'Mod+Y',
        macKeys: 'Mod+Shift+Z',
        descriptionKey: 'app.shortcut.redo',
        cm: 'Mod-y',
        cmMac: 'Mod-Shift-z',
      }),
      editorShortcut({ keys: 'Mod+F', descriptionKey: 'app.shortcut.find', cm: 'Mod-f' }),
      editorShortcut({ keys: 'Mod+G', descriptionKey: 'app.shortcut.findNext', cm: 'Mod-g' }),
      editorShortcut({
        keys: 'Mod+Shift+G',
        descriptionKey: 'app.shortcut.findPrevious',
        cm: 'Mod-g',
      }),
      editorShortcut({
        keys: 'Mod+Alt+G',
        descriptionKey: 'app.shortcut.goToLine',
        cm: 'Mod-Alt-g',
      }),
      editorShortcut({ keys: 'Mod+D', descriptionKey: 'app.shortcut.selectNext', cm: 'Mod-d' }),
    ],
  },
  {
    titleKey: 'app.help.section.editor',
    shortcuts: [
      editorShortcut({ keys: 'Mod+/', descriptionKey: 'app.shortcut.toggleComment', cm: 'Mod-/' }),
      editorShortcut({ keys: 'Tab', descriptionKey: 'app.shortcut.indent', cm: 'Tab' }),
      editorShortcut({ keys: 'Shift+Tab', descriptionKey: 'app.shortcut.outdent', cm: 'Tab' }),
      editorShortcut({ keys: 'Mod+]', descriptionKey: 'app.shortcut.indentLine', cm: 'Mod-]' }),
      editorShortcut({ keys: 'Mod+[', descriptionKey: 'app.shortcut.outdentLine', cm: 'Mod-[' }),
      editorShortcut({
        keys: 'Alt+↑',
        descriptionKey: 'app.shortcut.moveLineUp',
        cm: 'Alt-ArrowUp',
      }),
      editorShortcut({
        keys: 'Alt+↓',
        descriptionKey: 'app.shortcut.moveLineDown',
        cm: 'Alt-ArrowDown',
      }),
      editorShortcut({
        keys: 'Ctrl+Shift+[',
        macKeys: 'Mod+Alt+[',
        descriptionKey: 'app.shortcut.fold',
        cm: 'Ctrl-Shift-[',
        cmMac: 'Cmd-Alt-[',
      }),
      editorShortcut({
        keys: 'Ctrl+Shift+]',
        macKeys: 'Mod+Alt+]',
        descriptionKey: 'app.shortcut.unfold',
        cm: 'Ctrl-Shift-]',
        cmMac: 'Cmd-Alt-]',
      }),
    ],
  },
  {
    titleKey: 'app.help.section.problems',
    shortcuts: [
      ...appShortcuts('problems'),
      editorShortcut({ keys: 'F8', descriptionKey: 'app.shortcut.nextProblem', cm: 'F8' }),
    ],
  },
  {
    titleKey: 'app.help.section.insert',
    shortcuts: appShortcuts('insert'),
  },
  {
    titleKey: 'app.help.section.autocomplete',
    shortcuts: [
      editorShortcut({
        keys: 'Ctrl+Space',
        descriptionKey: 'app.shortcut.showSuggestions',
        cm: 'Ctrl-Space',
      }),
      editorShortcut({
        keys: 'Enter',
        descriptionKey: 'app.shortcut.acceptSuggestion',
        cm: 'Enter',
      }),
      editorShortcut({
        keys: 'Esc',
        descriptionKey: 'app.shortcut.dismissSuggestions',
        cm: 'Escape',
      }),
    ],
  },
];

/** Display keys for a platform. */
export function displayKeys(shortcut: Shortcut, isMac: boolean): string {
  const keys = isMac && shortcut.macKeys ? shortcut.macKeys : shortcut.keys;
  return keys.replace(/Mod/g, isMac ? '⌘' : 'Ctrl');
}
