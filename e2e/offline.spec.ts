import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { gotoApp, openDocument, statusBar, teiDoc } from './helpers';

// These tests touch the shared service worker file: run them one at a time.
test.describe.configure({ mode: 'serial' });

test('works offline after the first visit, including lazily loaded schemas', async ({
  page,
  context,
}) => {
  await gotoApp(page);
  // First visit: the service worker installs and precaches every chunk.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(statusBar(page)).toContainText('TEI Lite (140)');

  // TEI All (element data + the 1 MB official grammar) was never requested
  // online in this session — it must come from the precache.
  await openDocument(page, 'offline.xml', teiDoc('<p>x</p>stray'));
  await expect(statusBar(page)).toContainText('TEI All (588)');
  await expect(statusBar(page)).toContainText('Text is not allowed in <body>');
});

test('a first install does not announce an "update"', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForTimeout(500);
  await expect(page.getByText('A new version of oXide is ready')).toHaveCount(0);
});

test('a new version waits, is announced, and takes over only on "Reload"', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  const scriptBefore = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);

  // "Deploy" a new build: the served sw.js changes by one byte.
  const swPath = 'dist/sw.js';
  const original = readFileSync(swPath, 'utf8');
  writeFileSync(swPath, `${original}\n// e2e: next build\n`);
  try {
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });
    const notice = page.getByRole('alert').filter({ hasText: 'A new version of oXide is ready' });
    await expect(notice).toBeVisible();

    // Not applied yet: the new worker is waiting, the page keeps running.
    const state = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return { waiting: Boolean(registration?.waiting), active: registration?.active?.state };
    });
    expect(state).toEqual({ waiting: true, active: 'activated' });
    await page.waitForTimeout(4000); // the notice does not time out
    await expect(notice).toBeVisible();

    // Accepting it reloads the page under the new worker.
    const reloaded = page.waitForEvent('load');
    await notice.getByRole('button', { name: 'Reload' }).click();
    await reloaded;
    await expect(statusBar(page)).toContainText('TEI Lite (140)');
    const after = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        waiting: Boolean(registration?.waiting),
        script: navigator.serviceWorker.controller?.scriptURL,
      };
    });
    expect(after).toEqual({ waiting: false, script: scriptBefore });
    await expect(page.getByText('A new version of oXide is ready')).toHaveCount(0);
  } finally {
    writeFileSync(swPath, original);
  }
});
