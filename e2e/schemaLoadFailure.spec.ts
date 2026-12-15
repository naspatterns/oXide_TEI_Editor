import { expect, test } from '@playwright/test';
import { gotoApp, openDocument, statusBar, teiDoc } from './helpers';

// Route the lazy chunks through page.route (a service worker would fetch them
// itself, out of the route's reach).
test.use({ serviceWorkers: 'block' });

// The TEI All element data lives in these lazy chunks (tei-p5-*.js,
// teiAllOfficial-*.js). Failing them is what an offline cache miss does.
const TEI_ALL_CHUNKS = /\/assets\/(tei-p5|teiAllOfficial)-[^/]*\.js$/;

test('a TEI All document is not validated as TEI Lite when TEI All cannot be loaded', async ({
  page,
}) => {
  let blocked = true;
  let blockedRequests = 0;
  await page.route(TEI_ALL_CHUNKS, async (route) => {
    if (blocked) {
      blockedRequests++;
      await route.abort('internetdisconnected');
    } else {
      await route.continue();
    }
  });

  await gotoApp(page);
  await openDocument(page, 'all.xml', teiDoc('<p>x</p>stray'));

  const bar = statusBar(page);
  const retry = bar.getByRole('button', { name: /TEI All could not be loaded — click to retry/ });
  await expect(retry).toBeVisible();
  await expect(bar).toContainText('Well-formed (not checked against a schema)');
  // Not silently checked against the previous schema.
  await expect(bar).not.toContainText('TEI Lite (140)');
  await expect(bar).not.toContainText('Valid');
  expect(blockedRequests).toBeGreaterThan(0);
  await expect(page.getByText(/The TEI All schema could not be loaded/)).toHaveCount(1);

  // Connection back: the retry loads TEI All and the document is validated.
  blocked = false;
  await retry.click();
  await expect(bar).toContainText('TEI All (588)');
  await expect(bar).toContainText('Text is not allowed in <body>');
  await expect(retry).toHaveCount(0);
});
