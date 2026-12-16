/**
 * Help → Keyboard Shortcuts lists keys that work (v0.6.3, plan R3 item 5).
 *
 * Bug reproduced first: the dialog advertised Ctrl+H (Replace — bound to
 * nothing) and Ctrl+[ / Ctrl+] for folding (they indent), and Ctrl+Shift+Z for
 * redo on Windows/Linux (CodeMirror binds Ctrl+Y there).
 */
import { describe, it, expect } from 'vitest';
import { defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap } from '@codemirror/search';
import { foldKeymap } from '@codemirror/language';
import { completionKeymap } from '@codemirror/autocomplete';
import { lintKeymap } from '@codemirror/lint';
import type { KeyBinding } from '@codemirror/view';
import { displayKeys, SHORTCUT_SECTIONS } from '../src/components/Toolbar/helpShortcuts';

// The keymaps the editor installs (basicSetup + extensions.ts).
const KEYMAPS: readonly KeyBinding[] = [
  ...defaultKeymap,
  ...historyKeymap,
  ...searchKeymap,
  ...foldKeymap,
  ...completionKeymap,
  ...lintKeymap,
  indentWithTab,
];

function bound(key: string, platform: 'mac' | 'other'): boolean {
  return KEYMAPS.some((b) => (platform === 'mac' ? (b.mac ?? b.key) : b.key) === key);
}

const all = SHORTCUT_SECTIONS.flatMap((s) => s.shortcuts);

describe('help shortcuts', () => {
  it('every editor shortcut is bound by CodeMirror on both platforms', () => {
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

  it('the app-level keys match the window handler in App.tsx', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const app = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    for (const key of ['n', 'o', 's', 'b', 'k', 'p', 'w', '1', '8']) {
      expect(app).toContain(`case '${key}':`);
    }
  });
});
