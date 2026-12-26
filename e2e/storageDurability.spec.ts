import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { gotoApp, statusBar, storedSchemaIds } from './helpers';

/**
 * v0.10.1 item 3: a change the UI has already shown must not be lost when
 * the page is reloaded (or closed) right after it.
 *
 * Reproduced on v0.10.0: "Remove" took the schema out of the list at once,
 * but the IndexedDB delete was still waiting; the reload aborted it and the
 * schema was back. To make the race deterministic, a second tab holds a
 * readwrite transaction on the same store for a while, so the app's write
 * cannot commit before the reload.
 */
async function blockStorage(context: BrowserContext, ms: number): Promise<Page> {
  const blocker = await context.newPage();
  // Same origin as the app; a blank page of it (no app instance of its own).
  await blocker.goto(new URL('manifest.json', context.pages()[0].url()).href);
  await blocker.evaluate(
    (duration) =>
      new Promise<void>((started) => {
        const open = indexedDB.open('oxide-tei:data');
        open.onsuccess = () => {
          const db = open.result;
          const store = db.transaction('records', 'readwrite').objectStore('records');
          const end = Date.now() + duration;
          // Keep the transaction alive with back-to-back requests.
          const spin = () => {
            if (Date.now() < end) store.get('__oxide_blocker__').onsuccess = spin;
          };
          spin();
          started();
        };
      }),
    ms,
  );
  return blocker;
}

async function uploadSchema(page: Page, name: string) {
  await page.getByTestId('schema-file-input').setInputFiles({
    name: `${name}.rng`,
    mimeType: 'application/xml',
    buffer: Buffer.from(readFileSync('src/schema/official/tei_lite.rng', 'utf8')),
  });
  await expect(statusBar(page)).toContainText(`${name} (140)`);
}

test('a schema removed right before a reload stays removed', async ({ page, context }) => {
  await gotoApp(page);
  await uploadSchema(page, 'gone');
  await expect.poll(() => storedSchemaIds(page)).toEqual(['custom_gone']);

  const blocker = await blockStorage(context, 2500);
  await page.getByRole('button', { name: 'Manage uploaded schemas (1)' }).click();
  await page.getByRole('button', { name: 'Remove schema gone' }).click();
  await page
    .getByRole('alertdialog', { name: 'Remove schema?' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(page.getByRole('button', { name: /Manage uploaded schemas/ })).toHaveCount(0);
  // The delete cannot have committed yet (the blocker holds the store).
  await page.reload();
  await blocker.close();

  await expect(statusBar(page)).toContainText('TEI Lite (140)');
  await expect.poll(() => storedSchemaIds(page)).toEqual([]);
  await page.waitForTimeout(300);
  await expect(page.getByRole('button', { name: /Manage uploaded schemas/ })).toHaveCount(0);
});

test('a schema still being stored shows as pending, and the page asks before closing', async ({
  page,
  context,
}) => {
  await gotoApp(page);
  const blocker = await blockStorage(context, 2000);
  await uploadSchema(page, 'slow');
  // While the write waits: the page would ask before unloading.
  const asks = () =>
    page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
  await expect.poll(asks).toBe(true);
  await expect(page.getByTestId('storage-pending')).toBeVisible();
  await blocker.close();
  // Committed: no prompt, no pending marker, and it survives a reload.
  await expect.poll(asks, { timeout: 10_000 }).toBe(false);
  await expect(page.getByTestId('storage-pending')).toHaveCount(0);
  await expect.poll(() => storedSchemaIds(page)).toEqual(['custom_slow']);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Manage uploaded schemas (1)' })).toBeVisible();
});

async function snippetNames(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open('oxide-tei:data');
        open.onsuccess = () => {
          const get = open.result
            .transaction('records', 'readonly')
            .objectStore('records')
            .get('oxide-user-snippets');
          get.onsuccess = () =>
            resolve(((get.result as { name: string }[] | undefined) ?? []).map((s) => s.name));
          get.onerror = () => resolve([]);
        };
        open.onerror = () => resolve([]);
      }),
  );
}

test('snippets saved or deleted right before a reload are kept that way', async ({
  page,
  context,
}) => {
  await gotoApp(page);
  const dialog = page.getByTestId('snippets-dialog');
  const openSnippets = async () => {
    await page.getByRole('menuitem', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: /^Snippet/ }).click();
    await expect(dialog.getByRole('combobox', { name: 'Search snippets' })).toBeFocused();
  };
  const startCreate = async (name: string) => {
    await dialog.getByRole('button', { name: 'New…' }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
    await dialog.getByRole('textbox', { name: 'Text' }).fill(`<seg>${name}</seg>`);
    await dialog.getByRole('button', { name: 'Save' }).click();
  };
  await openSnippets();
  await startCreate('kept-one');
  await expect(page.getByTestId('snippets-message')).toHaveText('Saved “kept-one”.');
  await startCreate('to-delete');
  await expect(page.getByTestId('snippets-message')).toHaveText('Saved “to-delete”.');
  await expect.poll(() => snippetNames(page)).toEqual(['to-delete', 'kept-one']);

  // Delete one and create one while storage is blocked; reload at once.
  const blocker = await blockStorage(context, 2500);
  await dialog.getByRole('combobox', { name: 'Search snippets' }).fill('to-delete');
  await dialog.getByRole('option').first().click();
  await dialog.getByRole('button', { name: 'Delete…' }).click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await startCreate('fresh');
  await page.reload();
  await blocker.close();

  // Replayed on the next start.
  await gotoApp(page);
  await expect.poll(() => snippetNames(page), { timeout: 10_000 }).toEqual(['fresh', 'kept-one']);
  await openSnippets();
  await dialog.getByRole('combobox', { name: 'Search snippets' }).fill('-');
  await expect(dialog.getByRole('option', { name: /kept-one/ })).toHaveCount(1);
  await expect(dialog.getByRole('option', { name: /to-delete/ })).toHaveCount(0);
});
