import { expect, test } from '@playwright/test';
import { gotoApp, openDocument, statusBar, teiDoc } from './helpers';

// v0.5.2: many diagnostics of one kind are listed once with a count,
// expandable to every location, each of which still navigates.
test('the problems list groups repeats and each location navigates', async ({ page }) => {
  await gotoApp(page);
  // Line 6: <p>ok</p>; lines 7–46: one unknown <foo/> each; line 47: one <bar/>.
  const foos = Array.from({ length: 40 }, () => '<p><foo/></p>').join('\n');
  await openDocument(page, 'many.xml', teiDoc(`\n<p>ok</p>\n${foos}\n<p><bar/></p>\n`));
  const bar = statusBar(page);
  await expect(bar).toContainText('41 errors');

  await bar.getByRole('button', { name: 'Show all 41 problems (2 kinds)' }).click();
  const dialog = page.getByRole('dialog', { name: /Problems \(41 in 2 kinds\)/ });
  await expect(dialog).toBeVisible();

  const fooGroup = dialog.getByRole('button', { name: /Unknown element <foo>.*40 occurrences/ });
  await expect(fooGroup).toHaveAttribute('aria-expanded', 'false');
  // The single <bar> is a plain row; the 40 <foo> locations are not rendered yet.
  await expect(
    dialog.getByRole('button', { name: /Ln 47, Col \d+.*Unknown element <bar>/ }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: /^Ln \d+, Col \d+: Unknown element <foo>$/ }),
  ).toHaveCount(0);

  // Keyboard: Enter expands the group.
  await fooGroup.focus();
  await page.keyboard.press('Enter');
  await expect(fooGroup).toHaveAttribute('aria-expanded', 'true');
  const locations = dialog.getByRole('button', {
    name: /^Ln \d+, Col \d+: Unknown element <foo>$/,
  });
  await expect(locations).toHaveCount(40);

  await locations.nth(2).click();
  await expect(dialog).toBeHidden();
  await expect(bar).toContainText('Ln 9,');
});
