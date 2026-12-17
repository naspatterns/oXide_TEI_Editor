/**
 * The editor linter and Schematron (v0.7.0): a rule set that needs the lazy
 * XPath 2.0 engine is validated once it has loaded, and checks that could
 * not run on the document reach the status bar (onErrors) but never become
 * editor diagnostics.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { forceLinting, forEachDiagnostic, type Diagnostic } from '@codemirror/lint';
import { createValidationLinter } from '../src/components/Editor/validationLinter';
import { parseSchematron } from '../src/schema/schematron';
import type { ValidationError } from '../src/types/schema';

const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
});

async function lint(doc: string, rulesXml: string) {
  const rules = parseSchematron(rulesXml, 'rules');
  let reported: ValidationError[] = [];
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [createValidationLinter(null, (e) => (reported = e), rules)],
    }),
    parent: document.body,
  });
  views.push(view);
  forceLinting(view);
  await expect.poll(() => reported.length, { timeout: 5000 }).toBeGreaterThan(0);
  // The diagnostics are dispatched in the same tick as onErrors.
  await new Promise((r) => setTimeout(r, 0));
  const diagnostics: Diagnostic[] = [];
  forEachDiagnostic(view.state, (d) => diagnostics.push(d));
  return { reported, diagnostics };
}

describe('validation linter with Schematron', () => {
  it('waits for the XPath 2.0 engine, then reports; skipped checks are not diagnostics', async () => {
    const { reported, diagnostics } = await lint(
      '<book>\n<chapter n="x"/>\n<chapter n="-1"/>\n</book>',
      `<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt2"><pattern>
        <rule context="chapter"><assert test="xs:integer(@n) gt 0">n must be positive</assert></rule>
      </pattern></schema>`,
    );
    expect(reported.filter((e) => e.notice === 'skipped')).toHaveLength(1);
    expect(reported.filter((e) => !e.notice).map((e) => e.line)).toEqual([3]);
    expect(diagnostics.map((d) => d.message)).toEqual(['[Schematron] n must be positive']);
  });
});
