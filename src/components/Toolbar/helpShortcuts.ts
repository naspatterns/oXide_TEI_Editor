import { APP_SHORTCUTS, type AppShortcut } from '../../utils/appShortcuts';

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
 */

export interface Shortcut {
  /** Display form; "Mod" becomes ⌘ on macOS and Ctrl elsewhere. */
  keys: string;
  /** Display form on macOS when it differs (CodeMirror's `mac` binding). */
  macKeys?: string;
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
    description: s.description,
    app: s,
  }));

export interface ShortcutSection {
  title: string;
  shortcuts: Shortcut[];
}

export const SHORTCUT_SECTIONS: ShortcutSection[] = [
  { title: 'File and tabs', shortcuts: appShortcuts('file') },
  { title: 'View', shortcuts: appShortcuts('view') },
  {
    title: 'Edit',
    shortcuts: [
      { keys: 'Mod+Z', description: 'Undo', cm: 'Mod-z' },
      {
        keys: 'Mod+Y',
        macKeys: 'Mod+Shift+Z',
        description: 'Redo',
        cm: 'Mod-y',
        cmMac: 'Mod-Shift-z',
      },
      { keys: 'Mod+F', description: 'Find and replace (search panel)', cm: 'Mod-f' },
      { keys: 'Mod+G', description: 'Find next', cm: 'Mod-g' },
      { keys: 'Mod+Shift+G', description: 'Find previous', cm: 'Mod-g' },
      { keys: 'Mod+Alt+G', description: 'Go to line', cm: 'Mod-Alt-g' },
      { keys: 'Mod+D', description: 'Select next occurrence', cm: 'Mod-d' },
    ],
  },
  {
    title: 'Editor',
    shortcuts: [
      { keys: 'Mod+/', description: 'Toggle comment', cm: 'Mod-/' },
      { keys: 'Tab', description: 'Indent', cm: 'Tab' },
      { keys: 'Shift+Tab', description: 'Outdent', cm: 'Tab' },
      { keys: 'Mod+]', description: 'Indent line', cm: 'Mod-]' },
      { keys: 'Mod+[', description: 'Outdent line', cm: 'Mod-[' },
      { keys: 'Alt+↑', description: 'Move line up', cm: 'Alt-ArrowUp' },
      { keys: 'Alt+↓', description: 'Move line down', cm: 'Alt-ArrowDown' },
      {
        keys: 'Ctrl+Shift+[',
        macKeys: 'Mod+Alt+[',
        description: 'Fold block',
        cm: 'Ctrl-Shift-[',
        cmMac: 'Cmd-Alt-[',
      },
      {
        keys: 'Ctrl+Shift+]',
        macKeys: 'Mod+Alt+]',
        description: 'Unfold block',
        cm: 'Ctrl-Shift-]',
        cmMac: 'Cmd-Alt-]',
      },
    ],
  },
  {
    title: 'Problems',
    shortcuts: [
      ...appShortcuts('problems'),
      { keys: 'F8', description: 'Go to the next problem', cm: 'F8' },
    ],
  },
  {
    title: 'Insert',
    shortcuts: appShortcuts('insert'),
  },
  {
    title: 'Autocomplete',
    shortcuts: [
      { keys: 'Ctrl+Space', description: 'Show suggestions', cm: 'Ctrl-Space' },
      { keys: 'Enter', description: 'Accept suggestion', cm: 'Enter' },
      { keys: 'Esc', description: 'Dismiss suggestions', cm: 'Escape' },
    ],
  },
];

/** Display keys for a platform. */
export function displayKeys(shortcut: Shortcut, isMac: boolean): string {
  const keys = isMac && shortcut.macKeys ? shortcut.macKeys : shortcut.keys;
  return keys.replace(/Mod/g, isMac ? '⌘' : 'Ctrl');
}
