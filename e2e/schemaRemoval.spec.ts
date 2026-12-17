import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { gotoApp, openDocument, statusBar, storedSchemaIds, teiDoc } from './helpers';

// v0.5.2: an uploaded schema can be removed, and stays removed after a reload.
test('removing an uploaded schema: document falls to "not loaded", gone after reload', async ({
  page,
}) => {
  await gotoApp(page);
  const source = readFileSync('src/schema/official/tei_lite.rng', 'utf8');
  const doc = teiDoc('<p>x</p>').replace(/href="[^"]*"/, 'href="schema/myproject.rng"');
  await openDocument(page, 'mine.xml', doc);
  await page.getByTestId('schema-file-input').setInputFiles({
    name: 'myproject.rng',
    mimeType: 'application/xml',
    buffer: Buffer.from(source),
  });
  const bar = statusBar(page);
  await expect(bar).toContainText('myproject (140)');

  // Keyboard path: focus the manager button, open it with Enter.
  const manage = page.getByRole('button', { name: 'Manage uploaded schemas (1)' });
  await manage.focus();
  await page.keyboard.press('Enter');
  const list = page.getByRole('dialog', { name: 'Uploaded schemas' });
  await expect(list).toContainText('used by 1 open document');
  await list.getByRole('button', { name: 'Remove schema myproject' }).click();

  const confirm = page.getByRole('alertdialog', { name: 'Remove schema?' });
  await expect(confirm).toContainText('Remove "myproject" (myproject.rng)');
  // The confirm button has focus: Enter removes.
  await expect(confirm.getByRole('button', { name: 'Remove' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(confirm).toBeHidden();
  await expect(bar).toContainText('myproject.rng not loaded');
  await expect(bar).toContainText('Well-formed (not checked against a schema)');
  await expect(bar).not.toContainText('TEI Lite (140)');
  await expect(manage).toHaveCount(0);

  // The stored copy is gone too: nothing comes back after a reload. (Wait for
  // the delete to commit first — a reload aborts an unfinished transaction.)
  await expect.poll(() => storedSchemaIds(page)).toEqual([]);
  await page.reload();
  await expect(bar).toContainText('TEI Lite (140)');
  // Give the restore of stored schemas time to run.
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: /Manage uploaded schemas/ })).toHaveCount(0);
  await expect(
    page
      .getByRole('combobox', { name: 'Schema for the current document' })
      .locator('option', { hasText: 'myproject' }),
  ).toHaveCount(0);
});

test('an uploaded schema that was NOT removed survives a reload', async ({ page }) => {
  // Control for the test above: without the removal the schema is restored.
  await gotoApp(page);
  await page.getByTestId('schema-file-input').setInputFiles({
    name: 'keepme.rng',
    mimeType: 'application/xml',
    buffer: Buffer.from(readFileSync('src/schema/official/tei_lite.rng', 'utf8')),
  });
  await expect(statusBar(page)).toContainText('keepme (140)');
  await expect.poll(() => storedSchemaIds(page)).toEqual(['custom_keepme']);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Manage uploaded schemas (1)' })).toBeVisible();
});
