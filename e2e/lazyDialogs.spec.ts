import { expect, test, type Page, type Route } from '@playwright/test';
import { gotoApp, openDocument, teiDoc } from './helpers';

/**
 * v0.10.1 item 2: keys typed right after opening a lazily loaded dialog,
 * before its code has arrived.
 *
 * Reproduced on v0.10.0 with the chunk held back: after Ctrl/⌘+Shift+X in
 * the editor the typed text went into the DOCUMENT; from the menu it went
 * nowhere. Now a placeholder dialog takes the keys and hands them to the
 * dialog's search field; nothing reaches the document.
 */
test.use({ serviceWorkers: 'block' });

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const cmView = `(document.querySelector('.cm-content')).cmTile.view`;
const docText = (page: Page) => page.evaluate(`${cmView}.state.doc.toString()`) as Promise<string>;

/** Hold back every chunk whose name matches until `release()`. */
async function holdChunk(page: Page, pattern: RegExp) {
  const held: Route[] = [];
  let released = false;
  await page.route(
    (url) => pattern.test(url.pathname),
    async (route) => {
      if (released) await route.continue();
      else held.push(route);
    },
  );
  return {
    waitHeld: () => expect.poll(() => held.length).toBeGreaterThan(0),
    release: async () => {
      released = true;
      for (const r of held.splice(0)) await r.continue();
    },
  };
}

const DOC = teiDoc('<p>one two</p>', 'tei_lite');

/** Hold the chunk BEFORE the app starts (the app preloads dialogs when idle). */
async function start(page: Page, pattern: RegExp) {
  const chunk = await holdChunk(page, pattern);
  await gotoApp(page);
  await openDocument(page, 'lazy.xml', DOC);
  await page.locator('.cm-content').click();
  return chunk;
}

test(`${MOD}+Shift+X from the editor: typing while the palette loads goes to its search, not the document`, async ({
  page,
}) => {
  const chunk = await start(page, /\/assets\/(CharacterPalette|characterTable)-[^/]*\.js$/);
  const before = await docText(page);
  await page.keyboard.press(`${MOD}+Shift+X`);
  await chunk.waitHeld();
  await expect(page.getByTestId('lazy-dialog-placeholder')).toBeVisible();
  await page.keyboard.type('macron');
  await page.keyboard.press('Enter'); // nothing to submit yet: dropped
  expect(await docText(page)).toBe(before);

  await chunk.release();
  const palette = page.getByRole('dialog', { name: 'Insert special character' });
  const search = palette.getByRole('combobox', { name: /Search characters/ });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('macron');
  await expect(page.getByTestId('lazy-dialog-placeholder')).toHaveCount(0);
  expect(await docText(page)).toBe(before);
});

test('Insert → Snippet… while the dialog loads: typing goes to the snippet search', async ({
  page,
}) => {
  const chunk = await start(page, /\/assets\/SnippetsDialog-[^/]*\.js$/);
  const before = await docText(page);
  await page.getByRole('menuitem', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: /^Snippet/ }).click();
  await chunk.waitHeld();
  await page.keyboard.type('note');
  await chunk.release();
  const search = page
    .getByTestId('snippets-dialog')
    .getByRole('combobox', { name: 'Search snippets' });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('note');
  expect(await docText(page)).toBe(before);
});

test(`${MOD}+K from the editor: typing while the command palette loads goes to its input`, async ({
  page,
}) => {
  const chunk = await start(page, /\/assets\/CommandPalette-[^/]*\.js$/);
  const before = await docText(page);
  await page.keyboard.press(`${MOD}+K`);
  await chunk.waitHeld();
  await page.keyboard.type('save');
  expect(await docText(page)).toBe(before);
  await chunk.release();
  const input = page.getByRole('textbox', { name: 'Command search' });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('save');
  expect(await docText(page)).toBe(before);
});

test('Escape while a dialog loads closes it; the typed text goes nowhere', async ({ page }) => {
  const chunk = await start(page, /\/assets\/(CharacterPalette|characterTable)-[^/]*\.js$/);
  const before = await docText(page);
  await page.keyboard.press(`${MOD}+Shift+X`);
  await chunk.waitHeld();
  await page.keyboard.type('abc');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('lazy-dialog-placeholder')).toHaveCount(0);
  await chunk.release();
  await page.waitForTimeout(300);
  await expect(page.getByRole('dialog', { name: 'Insert special character' })).toHaveCount(0);
  // Focus is back in the editor; later typing goes to the document as usual.
  await expect(page.locator('.cm-content')).toBeFocused();
  expect(await docText(page)).toBe(before);
  // Opened again: no stale text from before.
  await page.keyboard.press(`${MOD}+Shift+X`);
  const search = page
    .getByRole('dialog', { name: 'Insert special character' })
    .getByRole('combobox', { name: /Search characters/ });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
});

test('the dialogs are preloaded when the app is idle', async ({ page }) => {
  // A fresh page: once idle, the three chunks have been fetched without
  // anything being opened.
  const fetched = new Set<string>();
  page.on('request', (r) => {
    const m = /\/assets\/(CharacterPalette|SnippetsDialog|CommandPalette)-/.exec(r.url());
    if (m) fetched.add(m[1]);
  });
  await gotoApp(page);
  await expect
    .poll(() => [...fetched].sort(), { timeout: 10_000 })
    .toEqual(['CharacterPalette', 'CommandPalette', 'SnippetsDialog']);
});
