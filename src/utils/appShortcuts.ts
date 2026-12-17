/**
 * The app's own keyboard shortcuts — ONE table (v0.7.1, plan R5 item 2).
 *
 * App.tsx's window handler matches key events against it, and Help, the menu
 * bar and the command palette display from it, so the shortcuts that work and
 * the shortcuts that are listed cannot drift apart
 * (tests/helpShortcuts.test.ts, tests/appShortcuts.test.ts).
 *
 * Matching rule:
 * - "Mod" is the platform modifier ONLY: ⌘ on macOS, Ctrl elsewhere. Before
 *   v0.7.1 either one counted, so on macOS Ctrl+K / Ctrl+O / Ctrl+N / Ctrl+B
 *   (CodeMirror's Emacs-style line editing keys) also fired app commands.
 * - Modifiers must match exactly: Mod+Shift+K is not Mod+K (it deleted a
 *   line AND opened the command palette), Alt never matches.
 * - An event a handler already took (`defaultPrevented` — the editor, a
 *   dialog, the quick tag menu) is left alone.
 * - Nothing fires while an IME composition is in progress.
 *
 * Descriptions are message keys (v0.10.1), resolved when Help is shown.
 */
import { translate } from '../i18n/translate';
import type { MessageKey, Messages } from '../i18n/messages';

/** A key of a message without parameters (a label read as-is). */
export type TextKey = { [K in MessageKey]: Messages[K] extends string ? K : never }[MessageKey];

export type AppCommand =
  | 'newDocument'
  | 'newEmptyTab'
  | 'openFile'
  | 'save'
  | 'saveAs'
  | 'closeTab'
  | 'goToTab'
  | 'commandPalette'
  | 'toggleExplorer'
  | 'problems'
  | 'specialCharacters';

export interface AppShortcut {
  command: AppCommand;
  /** Display form; "Mod" becomes ⌘ on macOS and Ctrl elsewhere. */
  keys: string;
  /** What it does, in the UI language: `t(descriptionKey)` at render. */
  descriptionKey: TextKey;
  /** The same in English (fixed; for lookups and tests, never shown). */
  description: string;
  /** Help section. */
  section: 'file' | 'view' | 'problems' | 'insert';
  /** The `KeyboardEvent.key` values (lower case) it answers to. */
  eventKeys: string[];
  shift: boolean;
}

const SHORTCUT_TABLE: readonly Omit<AppShortcut, 'description'>[] = [
  {
    command: 'newDocument',
    keys: 'Mod+N',
    descriptionKey: 'app.shortcut.newDocument',
    section: 'file',
    eventKeys: ['n'],
    shift: false,
  },
  {
    command: 'newEmptyTab',
    keys: 'Mod+Shift+N',
    descriptionKey: 'app.shortcut.newEmptyTab',
    section: 'file',
    eventKeys: ['n'],
    shift: true,
  },
  {
    command: 'openFile',
    keys: 'Mod+O',
    descriptionKey: 'app.shortcut.openFile',
    section: 'file',
    eventKeys: ['o'],
    shift: false,
  },
  {
    command: 'save',
    keys: 'Mod+S',
    descriptionKey: 'app.shortcut.save',
    section: 'file',
    eventKeys: ['s'],
    shift: false,
  },
  {
    command: 'saveAs',
    keys: 'Mod+Shift+S',
    descriptionKey: 'app.shortcut.saveAs',
    section: 'file',
    eventKeys: ['s'],
    shift: true,
  },
  {
    command: 'closeTab',
    keys: 'Mod+W',
    descriptionKey: 'app.shortcut.closeTab',
    section: 'file',
    eventKeys: ['w'],
    shift: false,
  },
  {
    command: 'goToTab',
    keys: 'Mod+1 … Mod+8',
    descriptionKey: 'app.shortcut.goToTab',
    section: 'file',
    eventKeys: ['1', '2', '3', '4', '5', '6', '7', '8'],
    shift: false,
  },
  {
    command: 'commandPalette',
    keys: 'Mod+K',
    descriptionKey: 'app.shortcut.commandPalette',
    section: 'view',
    eventKeys: ['k'],
    shift: false,
  },
  {
    command: 'commandPalette',
    keys: 'Mod+Shift+P',
    descriptionKey: 'app.shortcut.commandPalette',
    section: 'view',
    eventKeys: ['p'],
    shift: true,
  },
  {
    command: 'toggleExplorer',
    keys: 'Mod+B',
    descriptionKey: 'app.shortcut.toggleExplorer',
    section: 'view',
    eventKeys: ['b'],
    shift: false,
  },
  {
    command: 'problems',
    keys: 'Mod+Shift+M',
    descriptionKey: 'app.shortcut.problems',
    section: 'problems',
    eventKeys: ['m'],
    shift: true,
  },
  // v0.8.0. Not bound by CodeMirror's default keymaps (with a lower-case
  // "x" CodeMirror also tries Ctrl-x, which is unbound too).
  {
    command: 'specialCharacters',
    keys: 'Mod+Shift+X',
    descriptionKey: 'app.shortcut.specialCharacters',
    section: 'insert',
    eventKeys: ['x'],
    shift: true,
  },
];

export const APP_SHORTCUTS: readonly AppShortcut[] = SHORTCUT_TABLE.map((s) => ({
  ...s,
  description: translate('en', s.descriptionKey),
}));

export const IS_MAC_PLATFORM =
  typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform ?? '');

/** The parts of a KeyboardEvent the matcher reads. */
export interface ShortcutEvent {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export interface ShortcutMatch {
  shortcut: AppShortcut;
  /** The key that matched (e.g. '3' for Mod+3). */
  key: string;
}

/** The physical-key form of an event, for layouts where `key` is not Latin. */
function codeKey(code: string | undefined): string | null {
  if (!code) return null;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return null;
}

export function matchAppShortcut(
  e: ShortcutEvent,
  isMac: boolean = IS_MAC_PLATFORM,
): ShortcutMatch | null {
  if (e.defaultPrevented) return null;
  // keyCode 229: the key went to an IME (some browsers report isComposing late).
  if (e.isComposing || e.keyCode === 229) return null;
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey) return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const physical = codeKey(e.code);
  for (const shortcut of APP_SHORTCUTS) {
    if (shortcut.shift !== e.shiftKey) continue;
    if (shortcut.eventKeys.includes(key)) return { shortcut, key };
    // Non-Latin layouts (e.g. Korean 2-set): Mod+ㅜ is the N key.
    if (physical && !/^[a-z0-9]$/.test(key) && shortcut.eventKeys.includes(physical)) {
      return { shortcut, key: physical };
    }
  }
  return null;
}

/** The first shortcut of a command, for menus and the palette ("Ctrl+S"). */
export function shortcutLabel(
  command: AppCommand,
  isMac: boolean = IS_MAC_PLATFORM,
): string | undefined {
  return APP_SHORTCUTS.find((s) => s.command === command)?.keys.replace(
    /Mod/g,
    isMac ? 'Cmd' : 'Ctrl',
  );
}

/**
 * Window event that opens the status bar's grouped problems list (Mod+Shift+M
 * and anything else that wants it; the status bar owns that dialog).
 */
export const OPEN_PROBLEMS_EVENT = 'oxide-open-problems';
