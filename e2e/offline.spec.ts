import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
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

test('XPath 2.0 Schematron rules work offline (the lazy chunk is precached)', async ({
  page,
  context,
}) => {
  await gotoApp(page);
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
  const dir = 'tests/fixtures/schematron/xpath2';
  await page.getByTestId('schematron-file-input').setInputFiles(`${dir}/rules.sch`);
  await expect(page.getByTestId('schematron-rules-details')).toHaveText('3 active · 0 skipped');
  await openDocument(page, 'x2-offline.xml', readFileSync(`${dir}/invalid.xml`, 'utf8'));
  await expect(statusBar(page)).not.toContainText('loading XPath 2.0');
  await page.getByRole('button', { name: /^Show all/ }).click();
  const problems = page.getByRole('dialog', { name: /Problems/ });
  await expect(problems).toContainText('[Schematron] Every @ana pointer must start with #.');
  await expect(problems).toContainText('[Schematron] Duplicate chapter number 1.');
});

test('offline, a URL with launch parameters or a linked document still opens the app', async ({
  page,
  context,
}) => {
  await gotoApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  // Every navigation gets the precached index.html, whatever the query.
  const text = teiDoc('<p>offline link</p>', 'tei_lite');
  const data = deflateRawSync(Buffer.from(text, 'utf8')).toString('base64url');
  await page.goto(`./?lang=ko&view=code&unknown=1#doc=1.${data}&name=offline-link.xml`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await expect(page.getByRole('tab', { name: /offline-link\.xml/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(statusBar(page)).toContainText('TEI Lite (140)');
  // Embed mode is not registered as a service-worker client of its own, but
  // a framed copy on this origin still gets the cached page.
  await page.goto('./?embed=1');
  await expect(page.getByTestId('embed-banner')).toBeVisible();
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

// ─── v0.6.2: several deploys, several tabs ──────────────────────────────────

/**
 * "Deploy" build N: a new cache stamp in sw.js and a marker in index.html, so
 * the build a page runs can be told apart. Returns a restore function.
 */
function deployer() {
  const swPath = 'dist/sw.js';
  const htmlPath = 'dist/index.html';
  const sw = readFileSync(swPath, 'utf8');
  const html = readFileSync(htmlPath, 'utf8');
  const stamp = /const CACHE_VERSION = '([^']+)'/.exec(sw)![1];
  return {
    original: `oxide-tei-v${stamp}`,
    cacheOf: (n: number) => `oxide-tei-v${stamp}z${n}`,
    deploy(n: number) {
      writeFileSync(swPath, sw.replace(`'${stamp}'`, `'${stamp}z${n}'`));
      writeFileSync(htmlPath, html.replace('<head>', `<head><!-- e2e-build-${n} -->`));
    },
    restore() {
      writeFileSync(swPath, sw);
      writeFileSync(htmlPath, html);
    },
  };
}

async function controlled(page: import('@playwright/test').Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
}

const checkForUpdate = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update();
  });

const notices = (page: import('@playwright/test').Page) =>
  page
    .getByRole('alert')
    .filter({ hasText: /new version of oXide is ready|oXide was updated in another tab/ });

test('two deploys, two tabs: Reload works in both, the other tab’s build stays cached, offline serves the new build', async ({
  page,
  context,
}) => {
  const build = deployer();
  await gotoApp(page);
  await controlled(page);
  await page.reload();
  await controlled(page);
  const other = await context.newPage();
  await gotoApp(other);
  await controlled(other);

  try {
    build.deploy(2);
    await checkForUpdate(page);
    await expect(notices(page)).toHaveCount(1);
    build.deploy(3); // a second deploy before anyone clicks
    await checkForUpdate(page);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return registration?.waiting ? 'waiting' : 'none';
        }),
      )
      .toBe('waiting');
    await page.waitForTimeout(500);
    await expect(notices(page)).toHaveCount(1); // never stacked

    // Reload in the first tab activates the NEWEST version (build 3).
    const reloaded = page.waitForEvent('load');
    await notices(page).getByRole('button', { name: 'Reload' }).click();
    await reloaded;
    await expect(page.locator('html')).toBeAttached();
    expect(await page.content()).toContain('e2e-build-3');

    // The other tab still runs build 1: its cache is kept, the never-activated
    // build 2 is gone.
    await expect
      .poll(() => other.evaluate(async () => (await caches.keys()).sort()))
      .toEqual(expect.arrayContaining([build.original, build.cacheOf(3)]));
    const keys = await other.evaluate(async () => caches.keys());
    expect(keys).not.toContain(build.cacheOf(2));
    // …and still works: TEI All (a lazily loaded chunk) loads there.
    await openDocument(other, 'all.xml', teiDoc('<p>x</p>'));
    await expect(statusBar(other)).toContainText('TEI All (588)');

    // The other tab is told, and its Reload is not a no-op.
    await expect(notices(other)).toHaveCount(1);
    const otherReloaded = other.waitForEvent('load');
    await notices(other).getByRole('button', { name: 'Reload' }).click();
    await otherReloaded;
    expect(await other.content()).toContain('e2e-build-3');

    // Offline start after the update: the NEW build's shell, not the old one.
    await context.setOffline(true);
    await other.reload();
    await expect(statusBar(other)).toContainText('TEI Lite (140)');
    expect(await other.content()).toContain('e2e-build-3');
  } finally {
    await context.setOffline(false);
    build.restore();
    await other.close();
  }
});

test('an update leaves the caches of other apps on the same origin alone (v0.12.0)', async ({
  page,
}) => {
  const build = deployer();
  await gotoApp(page);
  // Another app of this origin (another path) keeps its offline files here:
  // Cache Storage is shared by the whole origin.
  await page.evaluate(async () => {
    const cache = await caches.open('oxide-students-v1');
    await cache.put('/students/index.html', new Response('students shell'));
  });
  const foreign = () =>
    page.evaluate(async () => {
      if (!(await caches.has('oxide-students-v1'))) return null;
      const cache = await caches.open('oxide-students-v1');
      return (await cache.match('/students/index.html'))?.text() ?? null;
    });
  // First activation…
  await controlled(page);
  await page.reload();
  await controlled(page);
  expect(await foreign()).toBe('students shell');
  await page.evaluate(() => caches.open('oxide-tei-v1.0.0')); // a leftover of ours
  try {
    // …and two updates taken with "Reload".
    for (const n of [2, 3]) {
      build.deploy(n);
      await checkForUpdate(page);
      const reloaded = page.waitForEvent('load');
      await notices(page).getByRole('button', { name: 'Reload' }).click();
      await reloaded;
      expect(await page.content()).toContain(`e2e-build-${n}`);
      await expect.poll(() => page.evaluate(async () => caches.keys())).toContain(build.cacheOf(n));
    }
    // Our own obsolete cache is gone, so the clean-up has run.
    await expect
      .poll(() => page.evaluate(async () => caches.keys()))
      .not.toContain('oxide-tei-v1.0.0');
    expect(await foreign()).toBe('students shell');
  } finally {
    build.restore();
  }
});

test('a tab that never clicks Reload keeps working across deploys', async ({ page, context }) => {
  const build = deployer();
  await gotoApp(page);
  await controlled(page);
  await page.reload();
  await controlled(page);
  try {
    build.deploy(2);
    await checkForUpdate(page);
    build.deploy(3);
    await checkForUpdate(page);
    await expect(notices(page)).toHaveCount(1);
    // Never clicked: the page keeps running its own build, lazy chunks included,
    // also offline.
    await context.setOffline(true);
    await openDocument(page, 'all.xml', teiDoc('<p>x</p>'));
    await expect(statusBar(page)).toContainText('TEI All (588)');
  } finally {
    await context.setOffline(false);
    build.restore();
  }
});
