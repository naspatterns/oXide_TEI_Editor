/**
 * App keyboard shortcuts (v0.7.1, plan R5 item 2). Reproduced first in the
 * browser against v0.7.0 (e2e/editorExperience.spec.ts): on macOS Ctrl+K /
 * Ctrl+B fired app commands, Mod+Shift+K deleted a line AND opened the
 * command palette, Mod+Shift+M opened CodeMirror's ungrouped lint panel.
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { basicSetup } from '@uiw/react-codemirror';
import { matchAppShortcut, shortcutLabel, type ShortcutEvent } from '../src/utils/appShortcuts';
import { createEditorExtensions } from '../src/components/Editor/extensions';
import { EDITOR_BASIC_SETUP } from '../src/components/Editor/editorSetup';

const ev = (over: Partial<ShortcutEvent>): ShortcutEvent => ({
  key: 'k',
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
  ...over,
});

describe('matchAppShortcut', () => {
  it('uses the platform modifier only', () => {
    expect(matchAppShortcut(ev({ metaKey: true }), true)?.shortcut.command).toBe('commandPalette');
    expect(matchAppShortcut(ev({ ctrlKey: true }), true)).toBeNull(); // macOS Ctrl+K = delete to line end
    expect(matchAppShortcut(ev({ ctrlKey: true }), false)?.shortcut.command).toBe('commandPalette');
    expect(matchAppShortcut(ev({ metaKey: true }), false)).toBeNull(); // Windows key
    for (const key of ['o', 'n', 'b'])
      expect(matchAppShortcut(ev({ key, ctrlKey: true }), true)).toBeNull();
    // Both modifiers at once is neither.
    expect(matchAppShortcut(ev({ metaKey: true, ctrlKey: true }), true)).toBeNull();
  });

  it('matches modifiers exactly', () => {
    expect(matchAppShortcut(ev({ key: 'K', ctrlKey: true, shiftKey: true }), false)).toBeNull(); // delete line
    expect(matchAppShortcut(ev({ ctrlKey: true, altKey: true }), false)).toBeNull();
    expect(
      matchAppShortcut(ev({ key: 'S', ctrlKey: true, shiftKey: true }), false)?.shortcut.command,
    ).toBe('saveAs');
    expect(matchAppShortcut(ev({ key: 's', ctrlKey: true }), false)?.shortcut.command).toBe('save');
    expect(
      matchAppShortcut(ev({ key: 'P', ctrlKey: true, shiftKey: true }), false)?.shortcut.command,
    ).toBe('commandPalette');
    expect(matchAppShortcut(ev({ key: 'p', ctrlKey: true }), false)).toBeNull(); // Ctrl+P = print, not ours
    expect(
      matchAppShortcut(ev({ key: 'M', ctrlKey: true, shiftKey: true }), false)?.shortcut.command,
    ).toBe('problems');
  });

  it('leaves events a handler already took, and IME composition, alone', () => {
    expect(matchAppShortcut(ev({ ctrlKey: true, defaultPrevented: true }), false)).toBeNull();
    expect(matchAppShortcut(ev({ ctrlKey: true, isComposing: true }), false)).toBeNull();
    expect(matchAppShortcut(ev({ ctrlKey: true, keyCode: 229 }), false)).toBeNull();
  });

  it('tab digits carry the key; a non-Latin layout matches by physical key', () => {
    const hit = matchAppShortcut(ev({ key: '3', ctrlKey: true }), false);
    expect(hit?.shortcut.command).toBe('goToTab');
    expect(hit?.key).toBe('3');
    expect(matchAppShortcut(ev({ key: '9', ctrlKey: true }), false)).toBeNull();
    // Korean 2-set: the S key produces 'ㄴ'.
    expect(
      matchAppShortcut(ev({ key: 'ㄴ', code: 'KeyS', ctrlKey: true }), false)?.shortcut.command,
    ).toBe('save');
  });
});

describe('shortcutLabel', () => {
  it('names the key that works on the platform', () => {
    expect(shortcutLabel('save', true)).toBe('Cmd+S');
    expect(shortcutLabel('save', false)).toBe('Ctrl+S');
    expect(shortcutLabel('problems', true)).toBe('Cmd+Shift+M');
  });
});

describe('editor setup', () => {
  it('installs ONE autocompletion keymap (basicSetup used to add a second)', () => {
    const state = EditorState.create({
      extensions: [basicSetup(EDITOR_BASIC_SETUP), createEditorExtensions(null, undefined, false)],
    });
    const ctrlSpace = state
      .facet(keymap)
      .flat()
      .filter((b) => b.key === 'Ctrl-Space');
    expect(ctrlSpace).toHaveLength(1);
  });
});
