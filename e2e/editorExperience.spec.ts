/**
 * v0.7.1 editor experience (plan R5) in a real browser: shortcuts (item 2),
 * Problems navigation (item 3), Outline places (item 4), "Checking…" (item 5).
 * Every test here failed on v0.7.0 first (see CHANGELOG [0.7.1]).
 */
import { expect, test, type Page } from '@playwright/test';
import { gotoApp, openDocument, statusBar, teiDoc } from './helpers';

const MAC = process.platform === 'darwin';
/** The platform modifier, and the one that must NOT trigger app commands. */
const MOD = MAC ? 'Meta' : 'Control';
const OTHER = MAC ? 'Control' : 'Meta';

type View = import('@codemirror/view').EditorView;
const docText = (page: Page) =>
  page.evaluate(() =>
    (
      document.querySelector('.cm-content') as unknown as { cmTile: { view: View } }
    ).cmTile.view.state.doc.toString(),
  );

async function caret(page: Page, line: number, column: number) {
  await page.evaluate(
    ([l, c]) => {
      const v = (document.querySelector('.cm-content') as unknown as { cmTile: { view: View } })
        .cmTile.view;
      v.dispatch({ selection: { anchor: v.state.doc.line(l).from + c - 1 } });
      v.focus();
    },
    [line, column],
  );
}

const palette = (page: Page) =>
  page.getByRole('combobox', { name: 'Command search' }).or(page.getByLabel('Command search'));
const explorer = (page: Page) => page.locator('.main-layout-left');

test.describe('shortcuts', () => {
  test.beforeEach(async ({ page }) => {
    await gotoApp(page);
    await openDocument(page, 'keys.xml', teiDoc('<p>one</p>\n<p>two</p>\n<p>three</p>'));
    await caret(page, 5, 4);
  });

  test('the platform modifier runs app commands; the other modifier does not', async ({ page }) => {
    // Command palette
    await page.keyboard.press(`${OTHER}+k`);
    await expect(palette(page)).toHaveCount(0);
    await page.keyboard.press(`${MOD}+k`);
    await expect(palette(page)).toBeVisible();
    // The palette focuses its search field after a short delay.
    await expect(palette(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);

    // Explorer
    await caret(page, 5, 4);
    await expect(explorer(page)).toHaveCount(1);
    await page.keyboard.press(`${OTHER}+b`);
    await expect(explorer(page)).toHaveCount(1);
    await page.keyboard.press(`${MOD}+b`);
    await expect(explorer(page)).toHaveCount(0);

    // New document dialog
    await caret(page, 5, 4);
    await page.keyboard.press(`${OTHER}+n`);
    await expect(page.getByRole('dialog', { name: 'New TEI Document' })).toHaveCount(0);
    await page.keyboard.press(`${MOD}+n`);
    await expect(page.getByRole('dialog', { name: 'New TEI Document' })).toBeVisible();
  });

  test('Mod+Shift+K deletes the line and does NOT open the command palette', async ({ page }) => {
    const before = await docText(page);
    await page.keyboard.press(`${MOD}+Shift+k`);
    await expect
      .poll(async () => (await docText(page)).split('\n').length)
      .toBe(before.split('\n').length - 1);
    await page.waitForTimeout(200);
    await expect(palette(page)).toHaveCount(0);
  });

  test("Mod+Shift+M opens the grouped problems list, not CodeMirror's panel", async ({ page }) => {
    await openDocument(
      page,
      'bad.xml',
      teiDoc(Array.from({ length: 6 }, () => '<p><foo/></p>').join('\n')),
    );
    await expect(statusBar(page)).toContainText('6 errors');
    await caret(page, 5, 4);
    await page.keyboard.press(`${MOD}+Shift+m`);
    const dialog = page.getByRole('dialog', { name: /Problems \(6/ });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: /Unknown element <foo>.*6 occurrences/ }),
    ).toBeVisible();
    await expect(page.locator('.cm-panel-lint')).toHaveCount(0);
    // F8 still goes to the next problem.
    await page.keyboard.press('Escape');
    await caret(page, 1, 1);
    await page.keyboard.press('F8');
    await expect(statusBar(page)).toContainText(/Ln 5,/);
  });

  // CodeMirror binds Ctrl-m off macOS and would take a lower-case "m" (Caps
  // Lock, or this driver) before the app sees it. Runs on every OS: the page
  // is told it is on Linux before the app loads.
  for (const key of ['m', 'M']) {
    test(`off macOS, Ctrl+Shift+${key} opens the grouped problems list`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'platform', { get: () => 'Linux x86_64' });
      });
      await gotoApp(page);
      await openDocument(
        page,
        'bad.xml',
        teiDoc(Array.from({ length: 6 }, () => '<p><foo/></p>').join('\n')),
      );
      await expect(statusBar(page)).toContainText('6 errors');
      await caret(page, 5, 4);
      await page.keyboard.press(`Control+Shift+${key}`);
      await expect(page.getByRole('dialog', { name: /Problems \(6/ })).toBeVisible();
      await expect(page.locator('.cm-panel-lint')).toHaveCount(0);
    });
  }

  test('shortcuts work with focus outside the editor, and not while a dialog is open', async ({
    page,
  }) => {
    await page.getByRole('status', { name: 'Editor status' }).click();
    await page.keyboard.press(`${MOD}+b`);
    await expect(explorer(page)).toHaveCount(0);
    // A modal dialog owns the keyboard.
    await page.getByRole('menuitem', { name: 'Help' }).click();
    await page.getByRole('menuitem', { name: 'Keyboard Shortcuts' }).click();
    const help = page.getByRole('dialog', { name: /Keyboard Shortcuts/ });
    await expect(help).toBeVisible();
    await page.keyboard.press(`${MOD}+b`);
    await expect(explorer(page)).toHaveCount(0);
    await page.keyboard.press(`${MOD}+k`);
    await expect(palette(page)).toHaveCount(0);
    // Help lists the app's table: Mod+Shift+M is there.
    await expect(help).toContainText('List all problems, grouped by kind');
  });
});

test('a new tab says "Checking…", never "Valid", before its first check', async ({ page }) => {
  await gotoApp(page);
  // Record every verdict the status bar shows from the moment of the drop.
  await page.evaluate(() => {
    const w = window as unknown as { verdicts: string[] };
    w.verdicts = [];
    const bar = document.querySelector('[aria-label="Editor status"]')!;
    new MutationObserver(() => {
      const v = bar.querySelector('[data-testid="statusbar-verdict"]');
      const errs = bar.querySelector('.statusbar-errors');
      w.verdicts.push(errs ? 'errors' : (v?.textContent ?? ''));
    }).observe(bar, { subtree: true, childList: true, characterData: true });
  });
  await openDocument(page, 'invalid.xml', teiDoc('<p><foo/></p>'));
  await expect(statusBar(page)).toContainText('1 error');
  const verdicts = (await page.evaluate(
    () => (window as unknown as { verdicts: string[] }).verdicts,
  )) as string[];
  expect(verdicts).not.toContain('Valid');
  expect(verdicts).toContain('Checking…');
});

test('Outline: inline siblings are placed on their own line and column', async ({ page }) => {
  await gotoApp(page);
  await openDocument(
    page,
    'inline.xml',
    teiDoc(
      '\n<p>One <hi>a</hi> and <hi>b</hi> and <persName>X</persName>.</p>\n<p>Two <hi>c</hi></p>',
    ),
  );
  // Line 6 holds the inline siblings (lines 1-4 are prolog + header).
  const rows = page.getByRole('treeitem');
  await rows.filter({ hasText: '<p>' }).first().locator('.tree-toggle').click(); // expand the first <p>
  const his = rows.filter({ hasText: /^<hi>/ });
  await expect(his).toHaveCount(2);
  await his.nth(1).click();
  await expect(statusBar(page)).toContainText('Ln 6, Col 23');
  await rows.filter({ hasText: '<persName>' }).click();
  await expect(statusBar(page)).toContainText('Ln 6, Col 38');
});

test('Outline: a 20,000-element document renders only the visible rows', async ({ page }) => {
  await gotoApp(page);
  const body = Array.from({ length: 20000 }, (_, i) => `<p n="${i}">x</p>`).join('\n');
  await openDocument(page, 'big.xml', teiDoc(`\n${body}`));
  const tree = page.getByRole('tree', { name: 'Document outline' });
  await expect(tree).toBeVisible({ timeout: 30000 });
  await expect(tree.getByRole('treeitem').first()).toBeVisible();
  const rendered = await tree.getByRole('treeitem').count();
  expect(rendered).toBeLessThan(200);
  // Keyboard: End goes to the last row (rendered on demand), Enter reveals it.
  await tree.focus();
  await page.keyboard.press('End');
  await expect(tree.getByRole('treeitem', { selected: true })).toContainText('<p>');
  await page.keyboard.press('Enter');
  await expect(statusBar(page)).toContainText('Ln 20005, Col 1');
  // Enter hands focus to the editor; collapse / expand from the keyboard.
  await tree.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await expect(tree.getByRole('treeitem')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(tree.getByRole('treeitem').first()).toHaveAttribute('aria-expanded', 'true');
});

test.describe('Problems panel navigation', () => {
  const A = teiDoc('<p>ok</p>\n<p>fine <foo/></p>', 'tei_all');
  const B = teiDoc('<p>x</p>\n<p>x</p>\n<p>x</p>\n<p>here:  <bar/></p>', 'tei_all');

  test.beforeEach(async ({ page }) => {
    await gotoApp(page);
    await page.evaluate(
      async ([a, b]) => {
        const root = await navigator.storage.getDirectory();
        for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
          await root.removeEntry(name, { recursive: true });
        }
        const project = await root.getDirectoryHandle('nav', { create: true });
        for (const [name, text] of [
          ['a.xml', a],
          ['b.xml', b],
        ] as const) {
          const w = await (await project.getFileHandle(name, { create: true })).createWritable();
          await w.write(text);
          await w.close();
        }
        (window as unknown as Record<string, unknown>).showDirectoryPicker = async () => project;
      },
      [A, B],
    );
    await page.getByRole('button', { name: /Open Project/ }).click();
    await expect(page.getByRole('treeitem', { name: 'b.xml' })).toBeVisible();
    await page.locator('.right-panel-tab', { hasText: 'Problems' }).click();
    await page.getByRole('button', { name: 'Validate workspace' }).click();
  });

  test('a click opens the right file at the right line and column, twice in a row', async ({
    page,
  }) => {
    const panel = page.locator('.problems-panel');
    const bar = panel.getByRole('button', { name: /bar/ }).first();
    await expect(bar).toBeVisible({ timeout: 20000 });
    // The place the diagnostic names (":line:column").
    const where = async (button: ReturnType<typeof panel.getByRole>) => {
      const m = /:(\d+):(\d+)/.exec((await button.textContent()) ?? '');
      expect(m, 'diagnostic shows its place').not.toBeNull();
      return `Ln ${m![1]}, Col ${m![2]}`;
    };
    const barPlace = await where(bar);
    expect(barPlace).toMatch(/^Ln 8, Col (1[0-9])$/);
    await bar.click();
    await expect(page.getByRole('tab', { name: /^b\.xml/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(statusBar(page)).toContainText(barPlace);
    // Move away in the same document, then click the same diagnostic again.
    await caret(page, 1, 1);
    await expect(statusBar(page)).toContainText('Ln 1, Col 1');
    await bar.click();
    await expect(statusBar(page)).toContainText(barPlace);
    // A diagnostic of the other file switches tab and place.
    const foo = panel.getByRole('button', { name: /foo/ }).first();
    const fooPlace = await where(foo);
    await foo.click();
    await expect(page.getByRole('tab', { name: /^a\.xml/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(statusBar(page)).toContainText(fooPlace);
  });
});
