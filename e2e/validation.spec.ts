import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { gotoApp, openDocument, statusBar, teiDoc } from './helpers';

test.beforeEach(async ({ page }) => {
  await gotoApp(page);
});

test('the default document is valid against built-in TEI Lite', async ({ page }) => {
  await expect(statusBar(page)).toContainText('Valid');
});

test('grammar validation: wrong element order is reported with what was expected', async ({
  page,
}) => {
  await openDocument(page, 'order.xml', teiDoc('<p>x</p>', 'tei_all', 'swapped'));
  await expect(statusBar(page)).toContainText('TEI All (588)');
  await expect(statusBar(page)).toContainText(
    '<text> is not allowed here yet; expected <teiHeader>',
  );
});

test('grammar validation: stray text and a bad date value', async ({ page }) => {
  await openDocument(page, 'stray.xml', teiDoc('<p>x</p>stray'));
  await expect(statusBar(page)).toContainText('Text is not allowed in <body>');

  await openDocument(page, 'date.xml', teiDoc('<p><date when="tomorrow">x</date></p>'));
  await expect(statusBar(page)).toContainText('Invalid value "tomorrow" for attribute "when"');
});

test('a valid TEI All document that TEI Lite would reject stays clean', async ({ page }) => {
  await openDocument(
    page,
    'all.xml',
    teiDoc('<p><persName ref="#a">A</persName> <date notBefore="1800">d</date></p>'),
  );
  await expect(statusBar(page)).toContainText('TEI All (588)');
  await expect(statusBar(page)).toContainText('Valid');
});

test('embedded Schematron rules fire on a TEI-namespaced document', async ({ page }) => {
  // jsdom cannot evaluate namespaced XPath, so this path is browser-only.
  await openDocument(page, 'rules.xml', teiDoc('<div subtype="x"><p>x</p></div>'));
  await expect(statusBar(page)).toContainText('[Schematron]');
  await page.getByRole('button', { name: /Schema rules: on/ }).click();
  await expect(statusBar(page)).toContainText('Valid');
});

test('XPath search finds namespaced elements at the right lines', async ({ page }) => {
  await openDocument(
    page,
    'xpath.xml',
    teiDoc('\n<p>one</p>\n<!-- <p>not me</p> -->\n<p\n  n="2">two</p>\n'),
  );
  const input = page.getByPlaceholder('//p, //div[@type], ...');
  await input.fill('//body/p');
  await input.press('Enter');
  const results = page.locator('.xpath-result-item');
  await expect(results).toHaveCount(2);
  await expect(results.nth(0)).toContainText('one');
  await expect(results.nth(1)).toContainText('two');
  const lines = await page.locator('.xpath-result-line').allTextContents();
  expect(lines).toEqual(['Ln 6', 'Ln 8']);
});

test.describe('schema upload', () => {
  test('an official .rng loads, compiles and validates', async ({ page }) => {
    await page.getByTestId('schema-file-input').setInputFiles('src/schema/official/tei_lite.rng');
    await expect(
      page.getByRole('alert').filter({ hasText: 'Schema loaded: tei_lite' }),
    ).toBeVisible();
    await expect(statusBar(page)).toContainText('tei_lite (140)');
    await expect(statusBar(page)).toContainText('Valid');
  });

  test('a document is tied to its own schema by name, before and after the upload', async ({
    page,
  }) => {
    const source = readFileSync('src/schema/official/tei_lite.rng', 'utf8');
    const doc = teiDoc('<p>x</p>').replace(/href="[^"]*"/, 'href="schema/myproject.rng"');
    await openDocument(page, 'mine.xml', doc);
    await expect(statusBar(page)).toContainText('not checked against a schema');
    await expect(statusBar(page)).toContainText('myproject.rng not loaded');

    await page
      .getByTestId('schema-file-input')
      .setInputFiles({
        name: 'myproject.rng',
        mimeType: 'application/xml',
        buffer: Buffer.from(source),
      });
    await expect(statusBar(page)).toContainText('myproject (140)');
    await expect(statusBar(page)).toContainText('Valid');
  });

  test('an unusable file is refused with an explanation, not registered empty', async ({
    page,
  }) => {
    await page.getByTestId('schema-file-input').setInputFiles({
      name: 'schema.xsd',
      mimeType: 'application/xml',
      buffer: Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>'),
    });
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('.xsd');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(statusBar(page)).toContainText('TEI Lite (140)');
  });
});
