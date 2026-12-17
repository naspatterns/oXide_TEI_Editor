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

// The official TEI All grammar (tei_all.rng, its own lazy chunk) cannot be
// fetched, while the element tables can: the schema loads with the heuristic
// checks only. v0.5.2: the status bar says so, and a retry brings the grammar.
const TEI_ALL_GRAMMAR_CHUNK = /\/assets\/tei_all-[^/]*\.js$/;

test('limited checking is announced when the TEI All grammar cannot be loaded, and a retry fixes it', async ({
  page,
}) => {
  let blocked = true;
  let blockedRequests = 0;
  await page.route(TEI_ALL_GRAMMAR_CHUNK, async (route) => {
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
  const notice = bar.getByRole('button', {
    name: 'Limited checking — full grammar could not be loaded (retry)',
  });
  await expect(notice).toBeVisible();
  // The schema itself is loaded (not the "could not be loaded" failure).
  await expect(bar).toContainText('TEI All (588)');
  await expect(
    bar.getByRole('button', { name: /could not be loaded — click to retry/ }),
  ).toHaveCount(0);
  // Heuristic checks cannot see stray text — exactly what the notice warns about.
  await expect(bar).not.toContainText('Text is not allowed in <body>');
  expect(blockedRequests).toBeGreaterThan(0);

  blocked = false;
  await notice.click();
  await expect(notice).toHaveCount(0);
  // Re-validated against the real grammar.
  await expect(bar).toContainText('Text is not allowed in <body>');
});
