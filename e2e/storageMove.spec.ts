import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { gotoApp, openDocument, statusBar, storedSchemaIds } from './helpers';
import {
  BLANK,
  foreignState,
  oldKeys,
  oldProfile,
  ownKeys,
  putOldRecords,
  seedForeign,
  seedOldProfile,
} from './sharedOrigin';

/**
 * v0.12.1: the app's records leave idb-keyval's shared default database for
 * one of its own (docs/storage.md). Nothing of the user's is lost, and
 * nothing of another app is touched.
 */
const prompt = (page: Page) => page.getByRole('alertdialog', { name: /^Recover Document/ });
const tab = (page: Page, name: string) =>
  page.getByRole('tab', { name: `${name} (unsaved changes)` });

test('a v0.12.0 profile comes up complete; the old database keeps only what is foreign', async ({
  page,
}) => {
  await page.goto(BLANK);
  await seedForeign(page);
  const foreignKeys = await oldKeys(page);
  const profile = oldProfile();
  await seedOldProfile(page, profile);

  await gotoApp(page);
  // Unsaved documents of both tabs that are gone.
  for (const name of ['first.xml', 'second.xml', 'third.xml'])
    await expect(prompt(page)).toContainText(name);
  // Moved before the user has answered.
  await expect.poll(() => oldKeys(page)).toEqual(foreignKeys);
  await prompt(page).getByRole('button', { name: 'Recover' }).click();
  for (const name of ['first.xml', 'second.xml', 'third.xml'])
    await expect(tab(page, name)).toBeVisible();
  await expect
    .poll(async () => (await ownKeys(page))!.filter((k) => /tab-(one|two)$/.test(k)))
    .toEqual([]);

  // Schemas: the one whose removal was pending is gone, the set of files works.
  await expect(page.getByRole('button', { name: 'Manage uploaded schemas (2)' })).toBeVisible();
  expect(await storedSchemaIds(page)).toEqual(['custom_poem', 'custom_memo']);
  await openDocument(
    page,
    'poem.xml',
    `<?xml-model href="poem.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>\n` +
      readFileSync('tests/fixtures/rng-multi/docs/bad-count.xml', 'utf8'),
  );
  await expect(statusBar(page)).toContainText('Invalid value "0" for attribute "n" on <line>');

  // Settings, and the snippets with the pending one.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('menuitem', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: /^Snippet/ }).click();
  for (const name of ['snippet-a', 'snippet-b', 'snippet-c'])
    await expect(page.getByTestId('snippets-dialog')).toContainText(name);
  expect(
    await page.evaluate(() => ({
      theme: localStorage.getItem('oxide-tei:theme'),
      references: localStorage.getItem('oxide-tei:reference-checks'),
      former: localStorage.getItem('tei-editor-theme'),
      journal: localStorage.getItem('oxide-storage-journal'),
    })),
  ).toEqual({ theme: 'dark', references: 'false', former: 'dark', journal: null });
});

test('an old tab that is still open keeps its snapshot; after a crash it is offered', async ({
  page,
  context,
}) => {
  // A v0.12.0 tab: holds its lock and writes to the old database.
  await page.goto(BLANK);
  await page.evaluate(
    () =>
      new Promise<void>((locked) => {
        void navigator.locks.request('oxide-autosave-lock:old-tab', () => {
          locked();
          return new Promise(() => undefined);
        });
      }),
  );
  const write = (text: string, timestamp: number) =>
    putOldRecords(page, {
      'tei-editor-autosave:old-tab': {
        instanceId: 'old-tab',
        documents: [{ fileName: 'open.xml', content: `<TEI>${text}</TEI>` }],
        timestamp,
      },
    });
  await write('early', 1);

  const next = await context.newPage();
  await gotoApp(next);
  await expect(next.getByRole('tab').first()).toBeVisible();
  await next.waitForTimeout(500);
  await expect(prompt(next)).toHaveCount(0);
  expect(await oldKeys(next)).toEqual(['tei-editor-autosave:old-tab']);

  await write('late', 2);
  await page.close(); // the crash
  await next.reload();
  await expect(prompt(next)).toContainText('open.xml');
  await prompt(next).getByRole('button', { name: 'Recover' }).click();
  await expect(next.locator('.cm-content')).toContainText('late');
  expect(await oldKeys(next)).toEqual([]);
});

test('without an old database none is created', async ({ page }) => {
  await gotoApp(page);
  await page.waitForTimeout(500);
  const databases = await page.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name),
  );
  expect(databases).toEqual(['oxide-tei:data']);
});

test('embed mode carries nothing over', async ({ page }) => {
  await page.goto(BLANK);
  await seedForeign(page);
  await seedOldProfile(page);
  const before = [await oldKeys(page), await foreignState(page)];
  await page.goto('./?embed=1');
  await expect(page.getByTestId('embed-banner')).toBeVisible();
  await page.waitForTimeout(500);
  await page.goto(BLANK);
  expect([await oldKeys(page), await foreignState(page)]).toEqual(before);
  expect(await ownKeys(page)).toBeNull();
});
