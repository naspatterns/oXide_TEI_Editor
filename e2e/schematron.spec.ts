/**
 * Schematron in a real browser (v0.7.0, plan R4).
 *
 * jsdom cannot evaluate namespace-aware XPath, so everything that depends on
 * the document's namespace — TEI documents, the embedded TEI rules, the
 * unprefixed-name rewrite — is proven here, under the production build and
 * its CSP (`script-src 'self'`, no eval), with the lazily loaded XPath 2.0
 * chunk.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { gotoApp, openDocument, statusBar, TEI_NS } from './helpers';
import { MINIMAL_DOC, RICH_ALL_DOC, RICH_LITE_DOC } from '../tests/accuracy/fixtures';

const FIXTURES = 'tests/fixtures/schematron';

interface Expected {
  invalid: { message: string; severity: string }[];
  valid: unknown[];
  notValidated: { valid: number; invalid: number };
}

/** The Schematron problems of the active document, from the problems dialog. */
async function schematronProblems(page: Page): Promise<string[]> {
  const verdict = page.getByTestId('statusbar-verdict');
  const list = page.getByRole('button', { name: /^Show all/ });
  await expect(verdict.or(list)).toBeVisible();
  if (!(await list.isVisible())) return [];
  await list.click();
  const dialog = page.getByRole('dialog', { name: /Problems/ });
  // Expand every group so each occurrence is counted.
  const collapsed = dialog.locator('.diag-group-header[aria-expanded="false"]');
  while ((await collapsed.count()) > 0) await collapsed.first().click();
  const out: string[] = [];
  for (const row of await dialog.locator('.diag-row').all()) {
    const isGroup = (await row.getAttribute('class'))?.includes('diag-group-header');
    if (isGroup) continue;
    const label =
      (await row.getAttribute('aria-label')) ??
      (await row.locator('.diag-message').textContent()) ??
      '';
    const message = label.replace(/^[^:]*: (?=\[)/, '');
    if (message.startsWith('[Schematron]')) out.push(message);
  }
  await dialog.getByRole('button', { name: 'Close problems list' }).click();
  return out.sort();
}

async function loadRules(page: Page, dir: string): Promise<void> {
  const files = readdirSync(dir).filter((f) => f.endsWith('.sch'));
  await page.getByTestId('schematron-file-input').setInputFiles(files.map((f) => join(dir, f)));
  await expect(page.getByTestId('schematron-rules-remove')).toBeVisible();
}

/**
 * Settled: the lint pass after an open or edit has run (CodeMirror waits
 * 500 ms; until then a new tab shows its initial state) and no pass waits
 * for the XPath 2.0 chunk; the status bar then stays the same.
 */
async function settled(page: Page): Promise<void> {
  await page.waitForTimeout(700);
  await expect(statusBar(page)).not.toContainText('Validating');
  await expect(statusBar(page)).not.toContainText('loading XPath 2.0');
  let last = '';
  await expect
    .poll(
      async () => {
        const now = await statusBar(page).innerText();
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [300] },
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await gotoApp(page);
});

test.describe('fixture set in Chromium', () => {
  for (const name of readdirSync(FIXTURES)
    .filter((d) => existsSync(join(FIXTURES, d, 'expected.json')))
    .sort()) {
    const dir = join(FIXTURES, name);
    test(name, async ({ page }) => {
      const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8')) as Expected;
      await loadRules(page, dir);
      for (const which of ['valid', 'invalid'] as const) {
        await openDocument(
          page,
          `${name}-${which}.xml`,
          readFileSync(join(dir, `${which}.xml`), 'utf8'),
        );
        await settled(page);
        const want = which === 'valid' ? [] : expected.invalid.map((e) => e.message).sort();
        expect(await schematronProblems(page), which).toEqual(want);
        const here = expected.notValidated[which];
        const chip = page.getByTestId('statusbar-schematron');
        if (here > 0) await expect(chip).toContainText(`${here} not evaluated here`);
        else await expect(chip).not.toContainText('not evaluated here');
      }
    });
  }
});

const withSchema = (doc: string, schema: 'tei_lite' | 'tei_all') =>
  doc.replace(
    '<TEI ',
    `<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/${schema}.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>\n<TEI `,
  );

test.describe('the embedded TEI rules on valid TEI documents', () => {
  const cases: [string, string, 'tei_lite' | 'tei_all'][] = [
    ['minimal', MINIMAL_DOC, 'tei_lite'],
    ['minimal', MINIMAL_DOC, 'tei_all'],
    ['rich-lite', RICH_LITE_DOC, 'tei_lite'],
    ['rich-lite', RICH_LITE_DOC, 'tei_all'],
    ['rich-all', RICH_ALL_DOC, 'tei_all'],
  ];
  for (const [name, doc, schema] of cases) {
    test(`${name} against ${schema}: valid, 0 Schematron diagnostics`, async ({ page }) => {
      await openDocument(page, `${name}-${schema}.xml`, withSchema(doc, schema));
      await settled(page);
      await expect(page.getByTestId('statusbar-verdict')).toHaveAttribute('data-level', 'full');
      await expect(page.getByTestId('statusbar-verdict')).toContainText('Valid');
      const chip = page.getByTestId('statusbar-schematron');
      await expect(chip).toContainText(/Schematron: \d+ active · \d+ skipped/);
      await expect(chip).not.toContainText('not evaluated here');
    });
  }

  test('a TEI rule with an attribute context fires on the attribute', async ({ page }) => {
    // tei_all: <rt> @from/@to/@target constraints use attribute contexts.
    const doc = withSchema(
      RICH_ALL_DOC.replace(
        '<body>',
        '<body><p><ruby><rb>漢</rb><rt from="#nowhere">kan</rt></ruby></p>',
      ),
      'tei_all',
    );
    await openDocument(page, 'rt.xml', doc);
    await settled(page);
    const problems = await schematronProblems(page);
    expect(problems.length).toBeGreaterThan(0);
  });
});

test('the rules dialog lists counts, skipped rules and reasons', async ({ page }) => {
  await loadRules(page, join(FIXTURES, 'xpath1-binding'));
  const details = page.getByTestId('schematron-rules-details');
  await expect(details).toHaveText('1 active · 1 skipped');
  await details.click();
  const dialog = page.getByTestId('schematron-rules-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('schematron-skip')).toContainText(
    'uses function matches() (not in XPath 1.0)',
  );
  // The same counts in the status bar chip.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await openDocument(page, 'plain.xml', `<TEI xmlns="${TEI_NS}"/>`);
  // The status bar adds the schema's own rules: TEI Lite's 22 + this set.
  await expect(page.getByTestId('statusbar-schematron')).toContainText(
    'Schematron: 23 active · 1 skipped',
  );
});

test.describe('the lazy XPath 2.0 chunk', () => {
  // page.route does not see requests the service worker answers.
  test.use({ serviceWorkers: 'block' });

  test('when the XPath 2.0 chunk cannot load, its rules are listed as skipped; Retry recovers', async ({
    page,
  }) => {
    let blocked = true;
    await page.route(/fontoxpath[^/]*\.js$/, (route) =>
      blocked ? route.abort() : route.continue(),
    );
    await loadRules(page, join(FIXTURES, 'xpath2'));
    await openDocument(page, 'x2.xml', readFileSync(join(FIXTURES, 'xpath2/invalid.xml'), 'utf8'));
    await settled(page);
    // Nothing is reported for rules that could not run.
    expect(await schematronProblems(page)).toEqual([]);
    await expect(page.getByTestId('schematron-rules-details')).toHaveText('0 active · 3 skipped');
    await page.getByTestId('schematron-rules-details').click();
    const dialog = page.getByTestId('schematron-rules-dialog');
    const project = dialog.getByTestId('rule-set-project');
    await expect(project.getByTestId('xpath2-engine-status')).toContainText('could not be loaded');
    await expect(project.getByTestId('schematron-skip').first()).toContainText(
      'the XPath 2.0 engine could not be loaded',
    );

    blocked = false;
    await project.getByRole('button', { name: 'Retry' }).click();
    await expect(project.getByTestId('xpath2-engine-status')).toHaveText(
      'XPath 2.0 engine loaded.',
    );
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('schematron-rules-details')).toHaveText('3 active · 0 skipped');
    await settled(page);
    expect(await schematronProblems(page)).toHaveLength(4);
  });

  test('the XPath 2.0 engine is its own chunk, not part of the page start', async ({ page }) => {
    // The built-in TEI rule sets need it (tokenize, eq, current(), >>), so a
    // TEI document fetches it — after start-up, as a separate script.
    const html = await (await page.request.get('./')).text();
    expect(html).not.toMatch(/fontoxpath/);
    const scriptsNow = () =>
      page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .map((e) => e.name)
          .filter((n) => /\.js$/.test(n)),
      );
    await expect
      .poll(async () => (await scriptsNow()).filter((n) => /fontoxpath/.test(n)).length)
      .toBe(1);
    const scripts = await scriptsNow();
    const main = scripts.find((n) => /\/index-[^/]*\.js$/.test(n))!;
    const mainCode = await (await page.request.get(main)).text();
    // Strings only the library contains (its XQuery / update-facility parts).
    expect(mainCode).not.toMatch(/XQueryX|XUDY0027/);
    const chunkCode = await (
      await page.request.get(scripts.find((n) => /fontoxpath/.test(n))!)
    ).text();
    expect(chunkCode).toMatch(/XQueryX/);
  });
});
