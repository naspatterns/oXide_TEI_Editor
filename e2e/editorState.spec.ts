/**
 * Per-tab editor state (v0.7.1, plan R5 item 1): undo history, selection,
 * folds and scroll position survive a tab round trip, and undo never crosses
 * documents. Reproduced first: before v0.7.1 every switch rebuilt CodeMirror
 * from the text (undo did nothing, the caret went to the top while Ln/Col
 * still showed the old position, folds and scroll were gone).
 */
import { expect, test, type Page } from '@playwright/test';
import { gotoApp, openDocument, statusBar, teiDoc } from './helpers';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const FOLD = process.platform === 'darwin' ? 'Meta+Alt+BracketLeft' : 'Control+Shift+BracketLeft';

const paragraphs = (tag: string, n: number) =>
  Array.from({ length: n }, (_, i) => `<p n="${i + 1}">${tag} paragraph ${i + 1}</p>`).join('\n');

type View = import('@codemirror/view').EditorView;
const view = (page: Page, fn: (v: View) => unknown) =>
  page.evaluate((src) => {
    const v = (document.querySelector('.cm-content') as unknown as { cmTile: { view: View } })
      .cmTile.view;
    return new Function('v', `return (${src})(v)`)(v);
  }, fn.toString());

async function tab(page: Page, name: string) {
  await page.getByRole('tab', { name: new RegExp(name.replace('.', '\\.')) }).click();
  await expect(
    page.getByRole('tab', { name: new RegExp(name.replace('.', '\\.')) }),
  ).toHaveAttribute('aria-selected', 'true');
}

/** Put the caret at a 1-based line/column via the view, then focus. */
async function caret(page: Page, line: number, column: number) {
  await page.evaluate(
    ([l, c]) => {
      const v = (document.querySelector('.cm-content') as unknown as { cmTile: { view: View } })
        .cmTile.view;
      const info = v.state.doc.line(l);
      v.dispatch({ selection: { anchor: info.from + c - 1 }, scrollIntoView: true });
      v.focus();
    },
    [line, column],
  );
}

test.beforeEach(async ({ page }) => {
  await gotoApp(page);
});

test('undo, caret, folds and scroll survive a tab round trip', async ({ page }) => {
  // Line 5 opens a short <div> (lines 5-8) that can be folded.
  const a = teiDoc(
    `<div>\n<p>one</p>\n<p>two</p>\n</div>\n<div>\n${paragraphs('Alpha', 300)}\n</div>`,
  );
  await openDocument(page, 'alpha.xml', a);
  await openDocument(page, 'beta.xml', teiDoc(`<div>\n${paragraphs('Beta', 50)}\n</div>`));
  await tab(page, 'alpha.xml');

  // Edit alpha: type at line 10.
  await caret(page, 12, 15);
  await page.keyboard.type('EDIT');
  // Fold the short <div> that opens on line 5.
  await caret(page, 5, 1);
  await page.keyboard.press(FOLD);
  await expect(page.locator('.cm-foldPlaceholder')).toHaveCount(1);
  // Leave the caret at a known place outside the fold.
  await caret(page, 3, 6);
  const before = await view(page, (v) => ({
    head: v.state.selection.main.head,
    folds: v.dom.querySelectorAll('.cm-foldPlaceholder').length,
  }));
  await expect(statusBar(page)).toContainText('Ln 3, Col 6');

  await tab(page, 'beta.xml');
  await caret(page, 8, 15);
  await page.keyboard.type('BETA');
  await tab(page, 'alpha.xml');

  // Caret and Ln/Col agree with what was left.
  const after = await view(page, (v) => ({
    head: v.state.selection.main.head,
    folds: v.dom.querySelectorAll('.cm-foldPlaceholder').length,
  }));
  expect(after).toEqual(before);
  await expect(statusBar(page)).toContainText('Ln 3, Col 6');

  // Undo (in the editor) removes alpha's last edit — and only alpha's.
  await view(page, (v) => v.focus());
  await page.keyboard.press(`${MOD}+z`);
  const text = (await view(page, (v) => v.state.doc.toString())) as string;
  expect(text).not.toContain('EDIT');
  expect(text).not.toContain('BETA');
  // Nothing more to undo in alpha: a second undo changes nothing.
  await page.keyboard.press(`${MOD}+z`);
  expect(await view(page, (v) => v.state.doc.toString())).toBe(text);

  // Beta still has its own edit, and its own undo.
  await tab(page, 'beta.xml');
  expect(await view(page, (v) => v.state.doc.toString())).toContain('BETA');
  await view(page, (v) => v.focus());
  await page.keyboard.press(`${MOD}+z`);
  expect(await view(page, (v) => v.state.doc.toString())).not.toContain('BETA');
});

test('scroll position survives a tab round trip', async ({ page }) => {
  await openDocument(page, 'long.xml', teiDoc(`<div>\n${paragraphs('Long', 600)}\n</div>`));
  await openDocument(page, 'other.xml', teiDoc('<p>x</p>'));
  await tab(page, 'long.xml');
  await caret(page, 400, 3);
  await page.waitForTimeout(200);
  const top = (await view(page, (v) => v.lineBlockAtHeight(v.scrollDOM.scrollTop).from)) as number;
  expect(top).toBeGreaterThan(1000);
  await tab(page, 'other.xml');
  await tab(page, 'long.xml');
  await expect
    .poll(async () => view(page, (v) => v.lineBlockAtHeight(v.scrollDOM.scrollTop).from))
    .toBe(top);
  await expect(statusBar(page)).toContainText('Ln 400, Col 3');
});

test('the caret is placed where Ln/Col says after a switch (no cached state)', async ({ page }) => {
  await openDocument(page, 'gamma.xml', teiDoc(`<div>\n${paragraphs('C', 40)}\n</div>`));
  await caret(page, 20, 5);
  await expect(statusBar(page)).toContainText('Ln 20, Col 5');
  await openDocument(page, 'delta.xml', teiDoc('<p>d</p>'));
  await tab(page, 'gamma.xml');
  expect(
    await view(page, (v) => {
      const head = v.state.selection.main.head;
      const line = v.state.doc.lineAt(head);
      return [line.number, head - line.from + 1];
    }),
  ).toEqual([20, 5]);
  await expect(statusBar(page)).toContainText('Ln 20, Col 5');
});

test('closing a tab drops its state; reopening the same text starts fresh', async ({ page }) => {
  const text = teiDoc('<p>fresh</p>');
  await openDocument(page, 'epsilon.xml', text);
  await caret(page, 5, 1);
  await page.keyboard.type('Z');
  await page.getByRole('tab', { name: /epsilon\.xml/ }).focus();
  await page.keyboard.press('Delete');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Close', exact: true }).click(); // unsaved changes
  await openDocument(page, 'epsilon.xml', text);
  await view(page, (v) => v.focus());
  await page.keyboard.press(`${MOD}+z`);
  expect(await view(page, (v) => v.state.doc.toString())).toBe(text);
});
