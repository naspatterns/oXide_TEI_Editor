import { expect, test, type Page } from '@playwright/test';
import { gotoApp, statusBar, switchUiLanguage, teiDoc } from './helpers';

/**
 * v0.6.2 data integrity in a real browser. The origin-private file system
 * hands out REAL FileSystemFileHandles, so the pickers are replaced by
 * functions that return OPFS handles (a fresh handle object per call, like
 * the real pickers) and the app's real save/open code runs against them.
 */

const ORIGINAL = teiDoc('<p>original</p>', 'tei_lite');

async function setUpProject(page: Page): Promise<void> {
  await page.evaluate(async (text) => {
    const root = await navigator.storage.getDirectory();
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      await root.removeEntry(name, { recursive: true });
    }
    const project = await root.getDirectoryHandle('project', { create: true });
    const file = await project.getFileHandle('a.xml', { create: true });
    const writable = await file.createWritable();
    await writable.write(text);
    await writable.close();
    const w = window as unknown as Record<string, unknown>;
    w.showDirectoryPicker = async () => project;
    w.showOpenFilePicker = async () => [await project.getFileHandle('a.xml')];
  }, ORIGINAL);
}

const readOnDisk = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const project = await root.getDirectoryHandle('project');
    return (await (await project.getFileHandle('a.xml')).getFile()).text();
  });

const writeBehindTheAppsBack = (page: Page, text: string) =>
  page.evaluate(async (t) => {
    const root = await navigator.storage.getDirectory();
    const project = await root.getDirectoryHandle('project');
    const writable = await (await project.getFileHandle('a.xml')).createWritable();
    await writable.write(t);
    await writable.close();
  }, text);

/** Replace the active document's text (as typing would). */
const setText = (page: Page, text: string) =>
  page.evaluate((t) => {
    const view = (
      document.querySelector('.cm-content') as unknown as {
        cmTile: { view: { state: { doc: { length: number } }; dispatch: (tr: unknown) => void } };
      }
    ).cmTile.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } });
  }, text);

const tabsNamed = (page: Page, name: string) =>
  page.getByRole('tab', {
    name: new RegExp(`^${name.replace('.', '\\.')}( \\(unsaved changes\\))?$`),
  });

test.beforeEach(async ({ page }) => {
  await gotoApp(page);
  await setUpProject(page);
  await page.getByRole('button', { name: /Open Project/ }).click();
  await page.getByRole('treeitem', { name: 'a.xml' }).click();
  await expect(tabsNamed(page, 'a.xml')).toHaveAttribute('aria-selected', 'true');
});

test('after Save the same file is still one tab, from the tree and from the picker', async ({
  page,
}) => {
  const edited = teiDoc('<p>edited</p>', 'tei_lite');
  await setText(page, edited);
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Saved a.xml')).toBeVisible();
  expect(await readOnDisk(page)).toBe(edited);
  await expect(tabsNamed(page, 'a.xml')).toHaveCount(1);

  // Clicking the file in the tree again (the path used to be erased by Save).
  await page.getByRole('tab', { name: /Untitled/ }).click();
  await page.getByRole('treeitem', { name: 'a.xml' }).click();
  await expect(tabsNamed(page, 'a.xml')).toHaveCount(1);
  await expect(tabsNamed(page, 'a.xml')).toHaveAttribute('aria-selected', 'true');

  // The picker returns a different handle object for the same file.
  await setText(page, teiDoc('<p>unsaved</p>', 'tei_lite'));
  await page.keyboard.press('ControlOrMeta+o');
  await expect(page.getByText('a.xml is already open — switched to its tab')).toBeVisible();
  await expect(tabsNamed(page, 'a.xml')).toHaveCount(1);
  expect(await page.locator('.cm-content').innerText()).toContain('unsaved');
});

test('a file changed by another program is not overwritten without asking', async ({ page }) => {
  await setText(page, teiDoc('<p>mine</p>', 'tei_lite'));
  const theirs = teiDoc('<p>theirs</p>', 'tei_lite');
  await writeBehindTheAppsBack(page, theirs);

  await page.keyboard.press('ControlOrMeta+s');
  const question = page.getByRole('alertdialog', { name: 'File Changed on Disk' });
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toBeHidden();
  expect(await readOnDisk(page)).toBe(theirs);
  await expect(tabsNamed(page, 'a.xml')).toHaveAccessibleName('a.xml (unsaved changes)');

  await page.keyboard.press('ControlOrMeta+s');
  await question.getByRole('button', { name: 'Overwrite' }).click();
  await expect(page.getByText('Saved a.xml')).toBeVisible();
  expect(await readOnDisk(page)).toContain('<p>mine</p>');
  await expect(tabsNamed(page, 'a.xml')).toHaveAccessibleName('a.xml');
});

test.describe('drops and prompts', () => {
  test('a file dropped on the preview pane opens it (no navigation away)', async ({ page }) => {
    await page
      .getByRole('toolbar', { name: 'Main toolbar' })
      .getByRole('button', { name: 'Preview' })
      .click();
    await expect(page.locator('.preview-panel')).toBeVisible();
    const prevented = await page.evaluate(() => {
      const target = document.querySelector('.preview-panel')!;
      const dt = new DataTransfer();
      dt.items.add(
        new File(['<TEI xmlns="http://www.tei-c.org/ns/1.0"/>'], 'dropped.xml', {
          type: 'application/xml',
        }),
      );
      const over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true });
      target.dispatchEvent(over);
      const drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
      target.dispatchEvent(drop);
      return { over: over.defaultPrevented, drop: drop.defaultPrevented };
    });
    expect(prevented).toEqual({ over: true, drop: true });
    await expect(tabsNamed(page, 'dropped.xml')).toHaveAttribute('aria-selected', 'true');
    expect(new URL(page.url()).pathname).toMatch(/\/$/);
  });

  test('stacked prompts come one at a time; one Escape answers one prompt', async ({ page }) => {
    await switchUiLanguage(page, '한국어'); // the dialog titles below are Korean
    const rng = `<grammar xmlns="http://relaxng.org/ns/structure/1.0"><start><element name="poem"><text/></element></start></grammar>`;
    const xsdDoc = `<?xml-model href="doc.xsd" type="application/xml" schematypens="http://www.w3.org/2001/XMLSchema"?>\n<doc/>`;
    await page.evaluate(
      ([a, b]) => {
        const files = [new File([a], 'poem.rng'), new File([b], 'xsd-doc.xml')];
        document.dispatchEvent(
          new CustomEvent('oxide-file-drop', { detail: { files }, bubbles: true }),
        );
      },
      [rng, xsdDoc],
    );
    await expect(page.getByRole('alertdialog')).toHaveCount(1);
    await expect(page.getByRole('alertdialog')).toHaveAccessibleName('스키마 알림');
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'RELAX NG 스키마' });
    await expect(question).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(1);
    await expect(tabsNamed(page, 'poem.rng')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });
});

test('recovery: a crashed session is offered again, and recovered text survives a second crash', async ({
  page,
  context,
}) => {
  // Simulate a crashed instance: an autosave record whose owner is gone.
  await page.evaluate(async () => {
    const open = indexedDB.open('oxide-tei:data');
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      open.onupgradeneeded = () => open.result.createObjectStore('records');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      tx.objectStore('records').put(
        {
          instanceId: 'crashed-friday',
          documents: [
            {
              fileName: 'friday.xml',
              content: '<TEI xmlns="http://www.tei-c.org/ns/1.0">friday</TEI>',
            },
          ],
          timestamp: Date.now() - 3 * 24 * 3600 * 1000, // three days old
        },
        'tei-editor-autosave:crashed-friday',
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });

  const second = await context.newPage();
  await gotoApp(second);
  const prompt = second.getByRole('alertdialog', { name: 'Recover Document' });
  await expect(prompt).toContainText('friday.xml');
  await prompt.getByRole('button', { name: 'Recover' }).click();
  await expect(second.getByRole('tab', { name: 'friday.xml (unsaved changes)' })).toBeVisible();

  // Right after recovering, the text is already in this instance's own record
  // (not only after the next 30 s tick), and the crashed record is gone.
  await expect
    .poll(() =>
      second.evaluate(async () => {
        const db: IDBDatabase = await new Promise((resolve, reject) => {
          const open = indexedDB.open('oxide-tei:data');
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        const all: { key: IDBValidKey; value: { documents?: { fileName: string }[] } }[] =
          await new Promise((resolve) => {
            const out: { key: IDBValidKey; value: { documents?: { fileName: string }[] } }[] = [];
            const cursor = db.transaction('records').objectStore('records').openCursor();
            cursor.onsuccess = () => {
              const c = cursor.result;
              if (!c) return resolve(out);
              out.push({ key: c.key, value: c.value });
              c.continue();
            };
          });
        db.close();
        return all
          .filter((r) => String(r.key).startsWith('tei-editor-autosave'))
          .map(
            (r) =>
              `${String(r.key).includes('crashed-friday') ? 'old' : 'own'}:${(r.value.documents ?? []).map((d) => d.fileName).join(',')}`,
          )
          .sort();
      }),
    )
    .toEqual(['own:friday.xml']);
  await second.close();
  await expect(statusBar(page)).toBeVisible();
});
