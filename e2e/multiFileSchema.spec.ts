import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, test } from '@playwright/test';
import { gotoApp, koreanUi, openDocument, statusBar, storedSchemaIds } from './helpers';

// v0.6.0: a RELAX NG schema split over several files (<include>/<externalRef>).
const DIR = 'tests/fixtures/rng-multi';
const ALL = [
  'poem.rng',
  'modules/core.rng',
  'modules/header.rng',
  'common/datatypes.rng',
  'common/author.rng',
  'parts/note.rng',
];
const upload = (paths: string[]) =>
  paths.map((p) => ({
    name: basename(p),
    mimeType: 'application/xml',
    buffer: Buffer.from(readFileSync(`${DIR}/${p}`, 'utf8')),
  }));
const doc = (file: string) =>
  `<?xml-model href="schema/poem.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>\n` +
  readFileSync(`${DIR}/docs/${file}`, 'utf8');

test('uploading a multi-file schema: files picked together, validated, kept after reload', async ({
  page,
}) => {
  await gotoApp(page);
  await openDocument(page, 'valid.xml', doc('valid.xml'));
  const bar = statusBar(page);
  await expect(bar).toContainText('poem.rng not loaded');

  // Picked together (main file not first).
  await page.getByTestId('schema-file-input').setInputFiles(upload([...ALL].reverse()));
  await expect(bar).toContainText('poem (7)');
  await expect(page.getByText(/Schema loaded: poem — 7 elements from 6 files/)).toBeVisible();
  await expect(bar).toContainText('Valid');

  // An error that only the included files define (nested include: positiveInteger).
  await openDocument(page, 'bad-count.xml', doc('bad-count.xml'));
  await expect(bar).not.toContainText('Valid');
  await expect(bar).toContainText('Invalid value "0" for attribute "n" on <line>');

  // Reload: the whole set is restored from storage.
  await expect.poll(() => storedSchemaIds(page)).toEqual(['custom_poem']);
  await page.reload();
  await expect(statusBar(page)).toContainText('TEI Lite (140)');
  await expect(page.getByRole('button', { name: 'Manage uploaded schemas (1)' })).toBeVisible();
  await openDocument(page, 'again.xml', doc('valid.xml'));
  await expect(statusBar(page)).toContainText('poem (7)');
  await expect(statusBar(page)).toContainText('Valid');
  await openDocument(page, 'again-bad.xml', doc('missing-n.xml'));
  await expect(statusBar(page)).toContainText('<line> is missing required attribute: n');
});

test('a multi-file schema with files missing: names them, registers nothing', async ({ page }) => {
  await koreanUi(page); // the dialog text below is the Korean message
  await gotoApp(page);
  await page
    .getByTestId('schema-file-input')
    .setInputFiles(upload(['poem.rng', 'modules/core.rng', 'common/datatypes.rng']));
  const dialog = page.getByRole('alertdialog', { name: '스키마 알림' });
  await expect(dialog).toContainText('불러오는 파일 2개가 없습니다');
  await expect(dialog).toContainText('header.rng');
  await expect(dialog).toContainText('note.rng');
  await expect(dialog).toContainText('함께 고르세요');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: /Manage uploaded schemas/ })).toHaveCount(0);
});
