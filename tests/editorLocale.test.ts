/**
 * v0.10.1: the CodeMirror parts we control follow the UI language — the
 * editor's own phrases (search panel, lint panel, folding) and the text of
 * the lint diagnostics. The errors handed to the status bar / embedding
 * host keep the validator's English.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { forceLinting, forEachDiagnostic, type Diagnostic } from '@codemirror/lint';
import { editorPhrases } from '../src/components/Editor/extensions';
import { createValidationLinter } from '../src/components/Editor/validationLinter';
import { setLocale } from '../src/i18n/i18n';
import type { ValidationError } from '../src/types/schema';

const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
  setLocale('en');
});

describe('editor phrases', () => {
  it('Korean phrases for the CodeMirror panels; English needs none', () => {
    const ko = EditorState.create({ extensions: editorPhrases('ko') });
    expect(ko.phrase('Find')).toBe('찾기');
    expect(ko.phrase('Replace')).toBe('바꾸기');
    expect(ko.phrase('next')).toBe('다음');
    const en = EditorState.create({ extensions: editorPhrases('en') });
    expect(en.phrase('Find')).toBe('Find');
  });
});

describe('lint diagnostics', () => {
  async function lint(doc: string) {
    let reported: ValidationError[] = [];
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [createValidationLinter(null, (e) => (reported = e))],
      }),
      parent: document.body,
    });
    views.push(view);
    forceLinting(view);
    await expect.poll(() => reported.length, { timeout: 5000 }).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 0));
    const diagnostics: Diagnostic[] = [];
    forEachDiagnostic(view.state, (d) => diagnostics.push(d));
    return { reported, diagnostics };
  }

  it('are shown in Korean; the reported errors stay English', async () => {
    setLocale('ko');
    const { reported, diagnostics } = await lint('<a>\n<b>\n</a>');
    const english = reported.map((e) => e.message);
    expect(english.some((m) => /^Unclosed tag <b>/.test(m))).toBe(true);
    expect(diagnostics.some((d) => d.message.startsWith('닫히지 않은 태그 <b>'))).toBe(true);
    expect(diagnostics.some((d) => d.message.startsWith('Unclosed tag'))).toBe(false);
  });

  it('are English in English', async () => {
    const { diagnostics } = await lint('<a>\n<b>\n</a>');
    expect(diagnostics.some((d) => d.message.startsWith('Unclosed tag <b>'))).toBe(true);
  });
});
