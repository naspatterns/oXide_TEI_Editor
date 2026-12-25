import { expect, test, type Page } from '@playwright/test';
import { HOST, SLIM_PATH, SUB_PATH, call, lastEvent, openViewer } from './embedHost';

/**
 * v0.11.1 "embed polish": what the embedded editor downloads, and Escape.
 */

/** File names (below the editor's folder) the iframe asked for. */
function recordEditorRequests(page: Page, sub = SUB_PATH): string[] {
  const names: string[] = [];
  page.on('request', (r) => {
    if (r.frame() === page.mainFrame()) return;
    const path = new URL(r.url()).pathname;
    const at = path.indexOf(`/${sub}`);
    if (at !== -1) names.push(path.slice(at + sub.length + 1));
  });
  return names;
}

/** Valid TEI Lite; declares nothing, so TEI Lite applies. */
const LITE_DOC = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>A note</title></titleStmt>
      <publicationStmt><p>Unpublished.</p></publicationStmt>
      <sourceDesc><p>Born digital.</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text><body><p>Hello.</p></body></text>
</TEI>
`;

test.describe('no built-in grammar unless a document needs it', () => {
  test('host-supplied schema: the TEI Lite grammar is never fetched', async ({ page }) => {
    const requests = recordEditorRequests(page);
    await openViewer(page);
    await expect(page.locator('#validation')).toHaveAttribute('data-valid', 'true');
    // Anything started at start-up would have been asked for by now.
    await page.waitForLoadState('networkidle');
    expect(requests.filter((n) => /tei_lite|tei_all|tei-p5|teiAllOfficial/.test(n))).toEqual([]);
    expect(requests.length).toBeGreaterThan(5);
  });

  test('no schema: TEI Lite is fetched when the document needs it, and checks', async ({
    page,
  }) => {
    const requests = recordEditorRequests(page);
    await openViewer(page);
    await expect(page.locator('#validation')).toHaveAttribute('data-valid', 'true');
    expect(requests.some((n) => n.includes('tei_lite'))).toBe(false);

    const loaded = await call(page, 'load', { text: LITE_DOC, name: 'note.xml' });
    expect(loaded.schemaId).toBeNull();
    await expect
      .poll(async () => (await lastEvent(page, 'validation'))?.revision)
      .toBe(loaded.revision);
    expect(await lastEvent(page, 'validation')).toMatchObject({
      valid: true,
      checkingLevel: 'full',
      schemaId: 'tei_lite',
      errorCount: 0,
    });
    expect(requests.some((n) => /^assets\/tei_lite-.*\.js$/.test(n))).toBe(true);

    // And an error is found against it (the grammar is really in use).
    const broken = LITE_DOC.replace('<p>Hello.</p>', '<p>Hello.<bogus/></p>');
    const second = await call(page, 'load', { text: broken, name: 'note.xml' });
    await expect
      .poll(async () => (await lastEvent(page, 'validation'))?.revision)
      .toBe(second.revision);
    expect(await lastEvent(page, 'validation')).toMatchObject({
      valid: false,
      schemaId: 'tei_lite',
    });
  });
});

test.describe('Escape reaches the host', () => {
  const closed = (page: Page) =>
    page.evaluate(() => (window as unknown as { demo: { closed: number } }).demo.closed);

  test('completion open: the first Escape closes it, the second the host dialog', async ({
    page,
  }) => {
    const frame = await openViewer(page);
    await call(page, 'setMode', { mode: 'edit' });
    await call(page, 'reveal', { line: 3 });
    await frame.locator('.cm-content').press('End');
    await frame.locator('.cm-content').press('Enter');
    await page.keyboard.type('<');
    const list = frame.locator('.cm-tooltip-autocomplete');
    await expect(list).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await page.waitForTimeout(200);
    expect(await closed(page)).toBe(0);
    await expect(page.locator('#viewer')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer')).toBeHidden();
    expect(await closed(page)).toBe(1);
    expect(await lastEvent(page, 'escape')).toEqual({});
    // The host's own button brings it back; the editor is still there.
    await page.locator('#reopen').click();
    await expect(page.locator('#viewer')).toBeVisible();
  });

  test('a selection is collapsed first; an open oXide dialog takes Escape itself', async ({
    page,
  }) => {
    const frame = await openViewer(page);
    await call(page, 'reveal', { line: 5, select: true });
    const selected = () =>
      frame.evaluate(() => {
        const el = document.querySelector('.cm-content') as unknown as {
          cmTile: { view: { state: { selection: { main: { empty: boolean } } } } };
        };
        return !el.cmTile.view.state.selection.main.empty;
      });
    expect(await selected()).toBe(true);
    await page.keyboard.press('Escape');
    await expect.poll(selected).toBe(false);
    await page.waitForTimeout(200);
    expect(await closed(page)).toBe(0);

    // The editor's own Problems dialog (status bar): its Escape is its own.
    await call(page, 'setMode', { mode: 'edit' });
    await call(page, 'setChrome', { preset: 'viewer', statusBar: true });
    await call(page, 'reveal', { line: 5 });
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Shift+M`);
    const dialog = frame.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.waitForTimeout(200);
    expect(await closed(page)).toBe(0);

    await frame.locator('.cm-content').focus();
    await page.keyboard.press('Escape');
    await expect.poll(() => closed(page)).toBe(1);
  });
});

test.describe('slim embed build (dist-embed-slim/)', () => {
  test('host schema: checks fully; downloads no built-in schema, AI or Problems code', async ({
    page,
  }) => {
    const requests = recordEditorRequests(page, SLIM_PATH);
    const failed: string[] = [];
    page.on('requestfailed', (r) => failed.push(r.url()));
    page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
    const frame = await openViewer(page, HOST, '', SLIM_PATH);
    await expect(page.locator('#validation')).toHaveAttribute('data-valid', 'true');
    expect(await lastEvent(page, 'validation')).toMatchObject({
      checkingLevel: 'full',
      schemaId: 'custom_letters',
      schemaSource: 'host',
    });
    // The whole frame, panels included.
    await call(page, 'setChrome', { preset: 'full' });
    await expect(frame.locator('.right-panel-tab')).toHaveText(['Outline', 'Preview']);
    await page.waitForLoadState('networkidle');
    expect(
      requests.filter((n) => /tei_|tei-p5|teiAllOfficial|AIPanel|mockResponses|Problems/.test(n)),
    ).toEqual([]);
    expect(failed).toEqual([]);
  });

  test('no host schema: well-formedness only, said so; a built-in schema is refused', async ({
    page,
  }) => {
    const errors: string[] = [];
    const failed: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('requestfailed', (r) => failed.push(r.url()));
    page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
    const frame = await openViewer(page, HOST, '', SLIM_PATH);
    await expect(page.locator('#validation')).toHaveAttribute('data-valid', 'true');

    const loaded = await call(page, 'load', { text: LITE_DOC, name: 'note.xml' });
    expect(loaded.schemaId).toBeNull();
    await expect
      .poll(async () => (await lastEvent(page, 'validation'))?.revision)
      .toBe(loaded.revision);
    expect(await lastEvent(page, 'validation')).toMatchObject({
      valid: false,
      wellFormed: true,
      checkingLevel: 'none',
      schemaId: null,
      errorCount: 0,
    });
    expect(await call(page, 'getValidation')).toMatchObject({
      checkingLevel: 'none',
      valid: false,
    });
    await call(page, 'setChrome', { preset: 'viewer', statusBar: true });
    await expect(frame.getByTestId('statusbar-not-in-build')).toHaveText(
      'TEI Lite is not in this build',
    );
    await expect(frame.getByTestId('statusbar-verdict')).toHaveAttribute('data-level', 'none');

    // A broken document is still reported (well-formedness).
    const broken = await call(page, 'load', { text: '<TEI><p></TEI>', name: 'b.xml' });
    await expect
      .poll(async () => (await lastEvent(page, 'validation'))?.revision)
      .toBe(broken.revision);
    expect(await lastEvent(page, 'validation')).toMatchObject({ wellFormed: false, valid: false });

    expect(
      await call(page, 'load', { text: LITE_DOC, name: 'n.xml', schema: { builtin: 'tei_lite' } }),
    ).toEqual({ code: 'schema-error' });
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
  });
});
