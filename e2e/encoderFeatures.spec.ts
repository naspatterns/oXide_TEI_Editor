/**
 * v0.8.0 encoder features (plan R6) in a real browser: reference warnings
 * (items 1–2), UI language (item 3), verse template, special-character
 * palette and snippets (item 4). Every behaviour here was missing in v0.7.2.
 */
import { expect, test, type Page } from '@playwright/test';
import { gotoApp, openDocument, statusBar, switchUiLanguage, teiDoc } from './helpers';

const MAC = process.platform === 'darwin';
const MOD = MAC ? 'Meta' : 'Control';

type View = import('@codemirror/view').EditorView;
const cmView = `(document.querySelector('.cm-content')).cmTile.view`;
const docText = (page: Page) => page.evaluate(`${cmView}.state.doc.toString()`) as Promise<string>;

/** Select [from, to) of the text `needle` (or put the caret before it). */
async function selectText(page: Page, needle: string, collapse = false) {
  await page.evaluate(
    ([n, c]) => {
      const v = (document.querySelector('.cm-content') as unknown as { cmTile: { view: View } })
        .cmTile.view;
      const from = v.state.doc.toString().indexOf(n as string);
      v.dispatch({ selection: { anchor: from, head: c ? from : from + (n as string).length } });
      v.focus();
    },
    [needle, collapse] as const,
  );
}

const verdict = (page: Page) => page.getByTestId('statusbar-verdict');
const menu = (page: Page, name: string) =>
  page.getByRole('menubar').getByRole('menuitem', { name, exact: true });

test.describe('reference warnings', () => {
  test('a dangling #pointer is a warning, the document is still Valid; the check can be turned off and stays off', async ({
    page,
  }) => {
    await gotoApp(page);
    await openDocument(
      page,
      'refs.xml',
      teiDoc(
        '<p xml:id="p1"><ref target="#p1">ok</ref> <ref target="#nope">x</ref> <ref target="a%zz">y</ref></p>',
        'tei_lite',
      ),
    );
    await expect(verdict(page)).toHaveText('Valid');
    await expect(verdict(page)).toHaveAttribute('data-level', 'full');
    const chip = page.getByTestId('statusbar-references');
    await expect(chip).toHaveText('2 reference warnings');
    await chip.click();
    const dialog = page.getByRole('dialog', { name: /Problems \(0\) · 2 reference warnings/ });
    await expect(dialog).toContainText(
      '"#nope" in attribute "target" on <ref> points to no xml:id in this document',
    );
    await expect(dialog).toContainText('has a "%" that is not followed by two hexadecimal digits');
    await page.keyboard.press('Escape');

    // View › Check References off → no chip, same verdict; persisted.
    await menu(page, 'View').click();
    const toggle = page.getByRole('menuitemcheckbox', { name: /Check References/ });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(chip).toHaveCount(0);
    await expect(verdict(page)).toHaveText('Valid');
    await page.reload();
    await openDocument(page, 'refs.xml', teiDoc('<p><ref target="#nope">x</ref></p>', 'tei_lite'));
    await expect(verdict(page)).toHaveText('Valid');
    await expect(chip).toHaveCount(0);
    await menu(page, 'View').click();
    await expect(page.getByRole('menuitemcheckbox', { name: /Check References/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await page.getByRole('menuitemcheckbox', { name: /Check References/ }).click();
    await expect(chip).toHaveText('1 reference warning');
  });

  test('real errors still count; reference warnings are listed apart', async ({ page }) => {
    await gotoApp(page);
    await openDocument(
      page,
      'mixed.xml',
      teiDoc('<p><foo/><ref target="#nope">x</ref></p>', 'tei_lite'),
    );
    await expect(statusBar(page)).toContainText('1 error');
    await expect(page.getByTestId('statusbar-references')).toHaveText('1 reference warning');
  });
});

test.describe('UI language', () => {
  const XSD =
    '<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="a"/></xs:schema>';
  async function uploadXsd(page: Page) {
    await page
      .getByTestId('schema-file-input')
      .setInputFiles({ name: 'my.xsd', mimeType: 'application/xml', buffer: Buffer.from(XSD) });
    return page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'my.xsd' });
  }

  test('English by default; Korean on request, remembered across reloads', async ({ page }) => {
    await gotoApp(page);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
    let dialog = await uploadXsd(page);
    await expect(dialog).toContainText('W3C XML Schema (.xsd) is not supported');
    await page.keyboard.press('Escape');
    await switchUiLanguage(page, '한국어');
    // v0.10.1: the first switch loads the Korean table (a lazy chunk) first.
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await page.reload();
    await expect(statusBar(page)).toContainText('TEI Lite (140)');
    dialog = await uploadXsd(page);
    await expect(dialog).toContainText('W3C XML Schema(.xsd)는 지원하지 않습니다');
    await page.keyboard.press('Escape');
    // menus name the other language in its own language
    await menu(page, '보기').click();
    await expect(page.getByRole('menuitemradio', { name: '언어: English' })).toBeVisible();
    await page.getByRole('menuitemradio', { name: '언어: English' }).click();
    dialog = await uploadXsd(page);
    await expect(dialog).toContainText('is not supported');
  });

  test('a Korean browser starts in Korean', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'languages', { get: () => ['ko-KR', 'ko'] });
      Object.defineProperty(navigator, 'language', { get: () => 'ko-KR' });
    });
    await gotoApp(page);
    const dialog = await uploadXsd(page);
    await expect(dialog).toContainText('지원하지 않습니다');
  });
});

test.describe('verse template', () => {
  test('New Document › Verse is valid TEI Lite', async ({ page }) => {
    await gotoApp(page);
    await menu(page, 'File').click();
    await page.getByRole('menuitem', { name: /^New Document/ }).click();
    await page.getByRole('radio', { name: /Verse/ }).click();
    await page.getByRole('button', { name: 'Create' }).click();
    await expect.poll(() => docText(page)).toContain('<lg type="stanza" n="1">');
    await expect(verdict(page)).toHaveText('Valid');
    await expect(verdict(page)).toHaveAttribute('data-level', 'full');
    await expect(statusBar(page)).toContainText('TEI Lite');
    await expect(page.getByTestId('statusbar-references')).toHaveCount(0);
  });
});

test.describe('special characters', () => {
  test.beforeEach(async ({ page }) => {
    await gotoApp(page);
    await openDocument(page, 'chars.xml', teiDoc('<p>one two</p>', 'tei_lite'));
  });

  test(`${MOD}+Shift+X opens the palette; search + Enter replaces the selection and returns to the editor`, async ({
    page,
  }) => {
    await selectText(page, 'two');
    await page.keyboard.press(`${MOD}+Shift+X`);
    const palette = page.getByRole('dialog', { name: 'Insert special character' });
    await expect(palette).toBeVisible();
    const search = palette.getByRole('combobox', { name: /Search characters/ });
    await expect(search).toBeFocused();
    await search.fill('a macron');
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect.poll(() => docText(page)).toContain('<p>one ā</p>');
    await expect(page.locator('.cm-content')).toBeFocused();
    // typing goes on after the inserted character
    await page.keyboard.type('x');
    await expect.poll(() => docText(page)).toContain('<p>one āx</p>');
  });

  test('Insert menu, arrows, the reference form, Escape restores focus', async ({ page }) => {
    await selectText(page, 'one', true);
    await menu(page, 'Insert').click();
    await page.getByRole('menuitem', { name: /^Special Character/ }).click();
    const palette = page.getByRole('dialog', { name: 'Insert special character' });
    await palette.getByRole('combobox', { name: /Search characters/ }).fill('zero width joiner');
    await palette.getByRole('checkbox', { name: /character reference/ }).check();
    await palette.getByRole('combobox', { name: /Search characters/ }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => docText(page)).toContain('<p>&#x200D;one two</p>');
    await expect(verdict(page)).toHaveText('Valid');
    await page.keyboard.press(`${MOD}+Shift+X`);
    await expect(palette).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    await expect(page.locator('.cm-content')).toBeFocused();
  });

  // CodeMirror binds Ctrl-x (cut) — a lower-case x with Shift must still reach
  // the app and must not cut. Runs on every OS: the page is told it is Linux.
  for (const key of ['x', 'X']) {
    test(`off macOS, Ctrl+Shift+${key} opens the palette and does not cut`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'platform', { get: () => 'Linux x86_64' });
      });
      await page.reload();
      await openDocument(page, 'chars.xml', teiDoc('<p>one two</p>', 'tei_lite'));
      await selectText(page, 'two');
      await page.keyboard.press(`Control+Shift+${key}`);
      await expect(page.getByRole('dialog', { name: 'Insert special character' })).toBeVisible();
      expect(await docText(page)).toContain('<p>one two</p>');
    });
  }
});

test.describe('snippets', () => {
  test('create, insert at the caret (wrapping the selection), survive a reload, delete', async ({
    page,
  }) => {
    await gotoApp(page);
    await openDocument(page, 'snip.xml', teiDoc('<p>one teh two</p>', 'tei_lite'));
    await selectText(page, 'teh');
    await menu(page, 'Insert').click();
    await page.getByRole('menuitem', { name: /^Snippet/ }).click();
    // (its name follows the mode: Snippets / New snippet / Edit snippet)
    const dialog = page.getByTestId('snippets-dialog');
    await expect(dialog.getByRole('combobox', { name: 'Search snippets' })).toBeFocused();
    await dialog.getByRole('button', { name: 'New…' }).click();
    await expect(page.getByRole('dialog', { name: 'New snippet' })).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Sic');
    await dialog
      .getByRole('textbox', { name: 'Text' })
      .fill('<choice><sic>${selection}</sic><corr>${cursor}</corr></choice>');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('snippets-message')).toHaveText('Saved “Sic”.');
    await dialog.getByRole('combobox', { name: 'Search snippets' }).fill('sic');
    await expect(dialog.getByRole('option').first()).toContainText('Sic');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await page.keyboard.type('the');
    await expect
      .poll(() => docText(page))
      .toContain('<p>one <choice><sic>teh</sic><corr>the</corr></choice> two</p>');
    await expect(verdict(page)).toHaveText('Valid');

    await page.reload();
    await openDocument(page, 'snip2.xml', teiDoc('<p>x</p>', 'tei_lite'));
    await menu(page, 'Insert').click();
    await page.getByRole('menuitem', { name: /^Snippet/ }).click();
    await expect(dialog.getByRole('option').first()).toContainText('Sic');
    await dialog.getByRole('option').first().click();
    await dialog.getByRole('button', { name: 'Delete…' }).click();
    await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByTestId('snippets-message')).toHaveText('Deleted “Sic”.');
    await expect(dialog.getByRole('option').first()).not.toContainText('Sic');
    // built-ins cannot be edited, only copied
    await expect(dialog.getByRole('button', { name: 'Edit…' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Copy…' })).toBeVisible();
  });

  test('a snippet that looks like HTML stays text', async ({ page }) => {
    await gotoApp(page);
    await openDocument(page, 'snip.xml', teiDoc('<p>x</p>', 'tei_lite'));
    await menu(page, 'Insert').click();
    await page.getByRole('menuitem', { name: /^Snippet/ }).click();
    // (its name follows the mode: Snippets / New snippet / Edit snippet)
    const dialog = page.getByTestId('snippets-dialog');
    await dialog.getByRole('button', { name: 'New…' }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Html');
    await dialog
      .getByRole('textbox', { name: 'Text' })
      .fill('<img src=x onerror="window.__pwned=1">');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByLabel('Text of Html')).toHaveText(
      '<img src=x onerror="window.__pwned=1">',
    );
    expect(
      await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
    ).toBeUndefined();
    await expect(dialog.locator('img')).toHaveCount(0);
  });
});

test.describe('bundle', () => {
  test('character table and snippet UI are lazy chunks, precached by the service worker', async ({
    page,
  }) => {
    await gotoApp(page);
    const sw = await (await page.request.get('./sw.js')).text();
    const palette = sw.match(/assets\/CharacterPalette-[\w-]+\.js/)?.[0];
    const snippets = sw.match(/assets\/SnippetsDialog-[\w-]+\.js/)?.[0];
    expect(palette).toBeTruthy();
    expect(snippets).toBeTruthy();
    const html = await (await page.request.get('./')).text();
    const main = html.match(/assets\/index-[\w-]+\.js/)![0];
    const mainJs = await (await page.request.get(`./${main}`)).text();
    expect(mainJs).not.toContain('latin small letter a with macron');
    // v0.10.1: the dialog's English TEXT is in the message table (main chunk);
    // its code is not. The Korean table is not in the main chunk either.
    expect(mainJs).not.toContain('snippets-message');
    expect(mainJs).not.toMatch(/[가-힣]{2}.*[가-힣]{2}.*[가-힣]{2}/);
    expect(await (await page.request.get(`./${palette}`)).text()).toContain(
      'latin small letter a with macron',
    );
  });
});
