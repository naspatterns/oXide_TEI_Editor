/**
 * Help → Keyboard Shortcuts lists keys that work (v0.6.3, plan R3 item 5;
 * v0.7.1, plan R5 item 2).
 *
 * Bug reproduced first (v0.6.3): the dialog advertised Ctrl+H (Replace — bound
 * to nothing) and Ctrl+[ / Ctrl+] for folding (they indent), and Ctrl+Shift+Z
 * for redo on Windows/Linux (CodeMirror binds Ctrl+Y there).
 *
 * v0.7.1: the editor shortcuts are checked against the keymaps the editor
 * REALLY installs (basicSetup options + extensions), and the app shortcuts
 * ARE the table App.tsx matches against.
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { keymap, type KeyBinding } from '@codemirror/view';
import { basicSetup } from '@uiw/react-codemirror';
import { displayKeys, SHORTCUT_SECTIONS } from '../src/components/Toolbar/helpShortcuts';
import { createEditorExtensions } from '../src/components/Editor/extensions';
import { EDITOR_BASIC_SETUP } from '../src/components/Editor/editorSetup';
import { APP_SHORTCUTS, matchAppShortcut } from '../src/utils/appShortcuts';

function installedBindings(): KeyBinding[] {
  const state = EditorState.create({
    extensions: [basicSetup(EDITOR_BASIC_SETUP), createEditorExtensions(null, undefined, false)],
  });
  return state.facet(keymap).flat();
}

const BINDINGS = installedBindings();

function bound(key: string, platform: 'mac' | 'other'): boolean {
  return BINDINGS.some((b) => (platform === 'mac' ? (b.mac ?? b.key) : b.key) === key);
}

const all = SHORTCUT_SECTIONS.flatMap((s) => s.shortcuts);

describe('help shortcuts', () => {
  it('every editor shortcut is bound by the editor on both platforms', () => {
    for (const s of all.filter((x) => x.cm)) {
      expect(bound(s.cm!, 'other'), `${s.keys} (${s.cm})`).toBe(true);
      expect(bound(s.cmMac ?? s.cm!, 'mac'), `${s.keys} on macOS (${s.cmMac ?? s.cm})`).toBe(true);
    }
  });

  it('no longer lists keys that do not work', () => {
    const shown = all.flatMap((s) => [displayKeys(s, false), displayKeys(s, true)]);
    expect(shown).not.toContain('Ctrl+H');
    const fold = all.find((s) => s.description === 'Fold block')!;
    expect(displayKeys(fold, false)).toBe('Ctrl+Shift+[');
    expect(displayKeys(fold, true)).toBe('⌘+Alt+[');
    const redo = all.find((s) => s.description === 'Redo')!;
    expect(displayKeys(redo, false)).toBe('Ctrl+Y');
    expect(displayKeys(redo, true)).toBe('⌘+Shift+Z');
  });

  it('lists every app shortcut, from the table the app matches against', () => {
    const listed = all.filter((s) => s.app).map((s) => s.app);
    expect(listed).toEqual([...APP_SHORTCUTS]);
    for (const s of all.filter((x) => x.app)) expect(s.keys).toBe(s.app!.keys);
  });

  it('each listed app shortcut is matched by the handler (with the platform modifier)', () => {
    for (const s of APP_SHORTCUTS) {
      for (const isMac of [true, false]) {
        const hit = matchAppShortcut(
          {
            key: s.shift ? s.eventKeys[0].toUpperCase() : s.eventKeys[0],
            metaKey: isMac,
            ctrlKey: !isMac,
            shiftKey: s.shift,
            altKey: false,
            defaultPrevented: false,
          },
          isMac,
        );
        expect(hit?.shortcut, `${s.keys} on ${isMac ? 'macOS' : 'Windows/Linux'}`).toBe(s);
      }
    }
  });

  it('no app shortcut collides with an editor binding (the editor would take it first)', () => {
    for (const s of APP_SHORTCUTS) {
      for (const k of s.eventKeys) {
        const cm = `Mod-${s.shift ? 'Shift-' : ''}${k}`;
        expect(bound(cm, 'other'), `${s.keys} is also an editor key (${cm})`).toBe(false);
      }
    }
  });

  it("Mod-Shift-M is the app's grouped list, not CodeMirror's lint panel; F8 still works", () => {
    expect(bound('Mod-Shift-m', 'other')).toBe(false);
    expect(all.find((s) => s.keys === 'Mod+Shift+M')?.app?.command).toBe('problems');
    expect(bound('F8', 'other')).toBe(true);
  });
  it('Mod+Shift+X (special characters, v0.8.0) reaches the app on both platforms, whatever case the key arrives in', () => {
    // CodeMirror looks a character key up WITHOUT "Shift-" first (Ctrl+Shift+X
    // → "Ctrl-X", or "Ctrl-x" with Caps Lock — the v0.7.2 Ctrl-m lesson), then
    // with it. None of those names may be bound by the editor.
    const names = [
      'Mod-x',
      'Mod-X',
      'Mod-Shift-x',
      'Mod-Shift-X',
      'Ctrl-x',
      'Ctrl-X',
      'Ctrl-Shift-x',
      'Ctrl-Shift-X',
      'Meta-x',
      'Meta-X',
      'Cmd-x',
      'Cmd-X',
    ];
    for (const platform of ['mac', 'other'] as const) {
      for (const n of names) expect(bound(n, platform), `${n} on ${platform}`).toBe(false);
    }
    for (const mac of [true, false]) {
      for (const key of ['X', 'x']) {
        const e = {
          key,
          code: 'KeyX',
          metaKey: mac,
          ctrlKey: !mac,
          shiftKey: true,
          altKey: false,
          defaultPrevented: false,
        };
        expect(matchAppShortcut(e, mac)?.shortcut.command).toBe('specialCharacters');
      }
    }
    expect(all.find((s) => s.keys === 'Mod+Shift+X')?.app?.command).toBe('specialCharacters');
  });
});
