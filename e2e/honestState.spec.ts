import { expect, test, type Page } from '@playwright/test';
import { gotoApp, openDocument, statusBar, storedSchemaIds, teiDoc } from './helpers';

/**
 * v0.6.3 "honest state" in a real browser: every verdict says what was
 * checked and with what; stored schemas that cannot be restored are visible;
 * the schema follows the document's declaration; the AI panel is a labelled
 * demo that cannot change the document.
 */

const RNG_NS = 'http://relaxng.org/ns/structure/1.0';
// Parses into completion tables but has no <start>: no grammar → basic checking.
const GRAMMARLESS_RNG = `<grammar xmlns="${RNG_NS}"><define name="note"><element name="note"><text/></element></define></grammar>`;
// A multi-file schema stored WITHOUT its included file (as v0.5.x did).
const MODULAR_RNG = `<grammar xmlns="${RNG_NS}"><include href="parts.rng"/><start><ref name="x"/></start></grammar>`;

const verdict = (page: Page) => page.getByTestId('statusbar-verdict');

/** Replace the active document's text through CodeMirror (as typing would). */
const editText = (page: Page, from: string, to: string) =>
  page.evaluate(
    ([a, b]) => {
      const view = (
        document.querySelector('.cm-content') as unknown as {
          cmTile: {
            view: { state: { doc: { toString(): string } }; dispatch: (tr: unknown) => void };
          };
        }
      ).cmTile.view;
      const text = view.state.doc.toString();
      const at = text.indexOf(a);
      if (at < 0) throw new Error(`not found: ${a}`);
      view.dispatch({ changes: { from: at, to: at + a.length, insert: b } });
    },
    [from, to],
  );

test.describe('status bar verdict', () => {
  // Route the lazy grammar chunk through page.route (not a service worker).
  test.use({ serviceWorkers: 'block' });

  test('limited checking is never "Valid"', async ({ page }) => {
    await page.route(/\/assets\/tei_all-[^/]*\.js$/, (route) =>
      route.abort('internetdisconnected'),
    );
    await gotoApp(page);
    await openDocument(page, 'all.xml', teiDoc('<p>x</p>'));
    await expect(statusBar(page)).toContainText('TEI All (588)');
    await expect(verdict(page)).toHaveText('No errors found (limited checking)');
    await expect(verdict(page)).toHaveAttribute('data-level', 'limited');
  });

  test('basic checking is never "Valid"', async ({ page }) => {
    await gotoApp(page);
    await openDocument(
      page,
      'note.xml',
      `<?xml-model href="basic.rng" schematypens="${RNG_NS}"?>\n<note>x</note>`,
    );
    await page.getByTestId('schema-file-input').setInputFiles({
      name: 'basic.rng',
      mimeType: 'application/xml',
      buffer: Buffer.from(GRAMMARLESS_RNG),
    });
    await expect(statusBar(page)).toContainText('basic (1)');
    await expect(verdict(page)).toHaveText('No errors found (basic checking)');
  });

  test('a full check still says "Valid"', async ({ page }) => {
    await gotoApp(page);
    await openDocument(page, 'all.xml', teiDoc('<p>x</p>'));
    await expect(statusBar(page)).toContainText('TEI All (588)');
    await expect(verdict(page)).toHaveText('Valid');
  });
});

test('batch summary under mixed checking levels', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(
    async ([full, basicDoc, rng]) => {
      const root = await navigator.storage.getDirectory();
      for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
        await root.removeEntry(name, { recursive: true });
      }
      const project = await root.getDirectoryHandle('project', { create: true });
      for (const [name, text] of [
        ['a.xml', full],
        ['b.xml', basicDoc],
        ['basic.rng', rng],
      ]) {
        const writable = await (
          await project.getFileHandle(name, { create: true })
        ).createWritable();
        await writable.write(text);
        await writable.close();
      }
      (window as unknown as Record<string, unknown>).showDirectoryPicker = async () => project;
    },
    [
      teiDoc('<p>x</p>', 'tei_lite'),
      `<?xml-model href="basic.rng" schematypens="${RNG_NS}"?>\n<note>x</note>`,
      GRAMMARLESS_RNG,
    ],
  );
  await page.getByRole('button', { name: /Open Project/ }).click();
  await expect(page.getByRole('treeitem', { name: 'b.xml' })).toBeVisible();
  await page.getByRole('button', { name: 'Problems' }).click();
  await page.getByRole('button', { name: 'Validate workspace' }).click();
  await expect(
    page.getByText(/No problems found — but only 1 of 2 files were fully checked/),
  ).toBeVisible();
  await expect(page.getByTestId('problems-levels')).toContainText(
    '1 fully checked, 1 basic checking',
  );
  await expect(page.getByText('✓ All files valid')).toHaveCount(0);
});

test('a stored schema that cannot be restored is listed and can be removed', async ({ page }) => {
  await gotoApp(page);
  // What an older version stored: the main file of a multi-file schema only.
  await page.evaluate(async (rng) => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('oxide-tei:data');
      open.onupgradeneeded = () => open.result.createObjectStore('records');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('records', 'readwrite');
        tx.objectStore('records').put(
          [
            {
              id: 'custom_modular',
              name: 'modular',
              fileName: 'modular.rng',
              rngXml: rng,
              savedAt: 1,
            },
          ],
          'tei-editor-custom-schemas',
        );
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, MODULAR_RNG);
  await page.reload();
  await expect(statusBar(page)).toContainText('TEI Lite (140)');

  const manage = page.getByRole('button', { name: 'Manage uploaded schemas (1)' });
  await manage.click();
  const list = page.getByRole('dialog', { name: 'Uploaded schemas' });
  await expect(list.getByTestId('unrestored-schema')).toContainText('could not be restored');
  await expect(list).toContainText('includes other files that were not stored');
  await list.getByRole('button', { name: 'Remove schema modular' }).click();
  await page
    .getByRole('alertdialog', { name: 'Remove schema?' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(manage).toHaveCount(0);

  // Gone for good. The list updates at once; the IndexedDB delete commits a
  // moment later, and a reload in between aborts it (the browser drops
  // unfinished transactions on navigation) — which made this test fail about
  // half the time. Wait for the stored copy to be gone, then reload.
  await expect.poll(() => storedSchemaIds(page)).toEqual([]);
  await page.reload();
  await expect(statusBar(page)).toContainText('TEI Lite (140)');
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: /Manage uploaded schemas/ })).toHaveCount(0);
});

test('editing the xml-model line switches the schema; a removed line means "assumed"', async ({
  page,
}) => {
  await gotoApp(page);
  await openDocument(page, 'doc.xml', teiDoc('<p>x</p>', 'tei_lite'));
  const bar = statusBar(page);
  await expect(bar).toContainText('TEI Lite (140)');

  await editText(page, 'relaxng/tei_lite.rng', 'relaxng/tei_all.rng');
  await expect(bar).toContainText('TEI All (588)');
  await expect(page.getByRole('combobox', { name: 'Schema for the current document' })).toHaveValue(
    'tei_all',
  );

  // No declaration at all: TEI Lite is assumed — and says so.
  await page.evaluate(() => {
    const view = (
      document.querySelector('.cm-content') as unknown as {
        cmTile: {
          view: { state: { doc: { toString(): string } }; dispatch: (tr: unknown) => void };
        };
      }
    ).cmTile.view;
    const text = view.state.doc.toString();
    const from = text.indexOf('<?xml-model');
    const to = text.indexOf('?>', from) + 2;
    view.dispatch({ changes: { from, to, insert: '' } });
  });
  await expect(page.getByTestId('statusbar-schema')).toHaveText(
    'TEI Lite (140) — assumed, none declared',
  );

  // "Write to document" declares it again.
  await page.getByTestId('write-schema-declaration').click();
  await expect(page.getByTestId('statusbar-schema')).toHaveText('TEI Lite (140)');
  await expect(page.getByTestId('write-schema-declaration')).toHaveCount(0);
});

test('the AI panel is a labelled demo without Apply buttons', async ({ page }) => {
  await gotoApp(page);
  await page.getByRole('button', { name: 'AI demo (sample answers, not an AI model)' }).click();
  await expect(page.getByTestId('ai-demo-notice')).toContainText('not from an AI model');
  await page.getByRole('textbox').last().fill('How do I encode a person name?');
  await page.keyboard.press('Enter');
  // A canned answer arrives (the mock waits ~1 s) …
  await expect(page.locator('.chat-message.assistant .message-text')).not.toBeEmpty({
    timeout: 10_000,
  });
  // … and nothing in the panel can change the document.
  await expect(page.getByRole('button', { name: /삽입|교체|래핑|Apply/ })).toHaveCount(0);
});
