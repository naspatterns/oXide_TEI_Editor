import { expect, test } from '@playwright/test';
import { gotoApp, openDocument, teiDoc } from './helpers';

test.beforeEach(async ({ page }) => {
  await gotoApp(page);
});

test('the menu bar is operable from the keyboard and moves real focus', async ({ page }) => {
  const help = page.getByRole('menuitem', { name: 'Help' });
  await help.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menu', { name: 'Help' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Keyboard Shortcuts' })).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Report a Problem…' })).toBeFocused();
  await page.keyboard.press('Enter');

  // The dialog takes focus, traps it, and gives it back on Escape.
  const dialog = page.getByRole('dialog', { name: 'Report a Problem' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('What happened, and what did you expect?')).toBeFocused();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
});

test('the problem report describes the session without the document text', async ({ page }) => {
  await openDocument(page, 'private.xml', teiDoc('<p>TOP-SECRET-CONTENT</p>stray'));
  await expect(page.getByRole('status', { name: 'Editor status' })).toContainText(
    'Text is not allowed',
  );
  await page.getByRole('menuitem', { name: 'Help' }).click();
  await page.getByRole('menuitem', { name: 'Report a Problem…' }).click();

  const details = await page.getByLabel('Details that will be included').inputValue();
  expect(details).toMatch(/oXide TEI Editor v\d+\.\d+\.\d+/);
  expect(details).toContain('TEI All (tei_all), 588 elements');
  expect(details).toContain('RELAX NG grammar');
  expect(details).toContain('error: Text is not allowed in <body>');
  expect(details).not.toContain('TOP-SECRET-CONTENT');
  expect(details).not.toContain('private.xml');

  await page.getByLabel('What happened, and what did you expect?').fill('Something broke');
  const href = await page.getByRole('link', { name: 'Open GitHub issue…' }).getAttribute('href');
  expect(href).toContain('/issues/new?');
  expect(decodeURIComponent(href!.replace(/\+/g, ' '))).toContain('Something broke');
});

test('document tabs are a keyboard-operable tablist', async ({ page }) => {
  await openDocument(page, 'a.xml', teiDoc('<p>a</p>'));
  await openDocument(page, 'b.xml', teiDoc('<p>b</p>'));
  const tabs = page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab');
  await expect(tabs).toHaveCount(3);

  await tabs.nth(2).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page.locator('.cm-content')).toContainText('a');

  await page.keyboard.press('Delete');
  await expect(tabs).toHaveCount(2);
});
