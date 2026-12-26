import { deflateRawSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { gotoApp, statusBar, teiDoc } from './helpers';

/**
 * Launch by URL (v0.10.0): parameters, a document in the fragment, and files
 * from the OS through a (fake) launch queue.
 */
const APP_ORIGIN = 'http://localhost:4173';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

/** `#doc=1.…&name=…` as "Copy link" makes it (raw DEFLATE, base64url). */
function fragmentFor(text: string, name: string): string {
  const data = deflateRawSync(Buffer.from(text, 'utf8')).toString('base64url');
  return `doc=1.${data}&name=${encodeURIComponent(name)}`;
}

const tab = (page: Page, name: string | RegExp) => page.getByRole('tab', { name });

/** The web fonts index.html itself loads (not caused by any document). */
const APP_FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

/** Every request that leaves the app's own origin (and its fonts). */
function foreignRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith(APP_ORIGIN) && !url.startsWith('data:') && !APP_FONTS.test(url))
      seen.push(url);
  });
  return seen;
}

test.describe('launch by URL', () => {
  test('a document in the fragment opens as a new unsaved tab; the URL is cleaned', async ({
    page,
  }) => {
    const doc = teiDoc('<p>linked</p>', 'tei_lite');
    await page.goto(`./?schema=tei_all&line=3&col=2#${fragmentFor(doc, 'poem.xml')}`);
    await expect(tab(page, /poem\.xml/)).toHaveAttribute('aria-selected', 'true');
    // The start-up document is still there; the linked one is dirty.
    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect(tab(page, /poem\.xml/)).toContainText('●');
    await expect(statusBar(page)).toContainText('TEI All');
    await expect(statusBar(page)).toContainText('Ln 3');
    await expect(page.getByText(/Opened poem\.xml from the link/)).toBeVisible();
    // Reloading must not open it again: the fragment and parameters are gone.
    expect(new URL(page.url()).hash).toBe('');
    expect(new URL(page.url()).search).toBe('');
  });

  test('fragment content cannot inject markup or make requests', async ({ page }) => {
    const requests = foreignRequests(page);
    page.on('dialog', (d) => {
      throw new Error(`unexpected dialog: ${d.message()}`);
    });
    const hostile =
      '<?xml version="1.0"?>\n<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>' +
      '<p><graphic url="http://127.0.0.1:4174/tracker.png"/></p>' +
      '<p>&lt;script&gt;window.__pwned=1&lt;/script&gt;</p>' +
      '<p><ref target="javascript:window.__pwned=2">x</ref></p>' +
      '</body></text></TEI><script>window.__pwned=3</script><img src=x onerror="window.__pwned=4">';
    const name = '<img src=x onerror="window.__pwned=5">.xml';
    // view=preview would load the <graphic>: a link that carries a document
    // cannot open the preview by itself.
    await page.goto(`./?view=preview#${fragmentFor(hostile, name)}`);
    await expect(page.getByRole('tab', { selected: true })).toContainText('.xml');
    await page.waitForTimeout(1500); // a lint pass, the outline, any lazy load
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
      undefined,
    );
    expect(await page.locator('img[src="x"]').count()).toBe(0);
    // The name is shown as text (its path-like parts and markup made inert).
    await expect(page.getByRole('tab', { selected: true })).toContainText('onerror');
    await expect(page.locator('.preview-panel, [data-testid="preview"]')).toHaveCount(0);
    expect(requests).toEqual([]);
  });

  test('a link never replaces or closes an open dirty document', async ({ page }) => {
    await gotoApp(page);
    await page.locator('.cm-content').click();
    await page.locator('.cm-content').press(`${MOD}+End`);
    await page.locator('.cm-content').pressSequentially('<!-- my unsaved work -->');
    await expect(page.getByRole('tab', { selected: true })).toContainText('●');
    // Pasting a link into the address bar of the open app changes the hash only.
    await page.evaluate(
      (fragment) => {
        location.hash = fragment;
      },
      fragmentFor(teiDoc('<p>other</p>', 'tei_lite'), 'other.xml'),
    );
    await expect(tab(page, /other\.xml/)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab')).toHaveCount(2);
    await tab(page, /Untitled\.xml/).click();
    await expect(page.locator('.cm-content')).toContainText('my unsaved work');
    await expect(tab(page, /Untitled\.xml/)).toContainText('●');
  });

  test('a damaged or oversized link opens nothing and says so', async ({ page }) => {
    await page.goto('./#doc=1.%%%not-base64&name=x.xml');
    await expect(page.getByText(/could not be read/)).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(1);
    // A decompression bomb: 3 MB of spaces in a few KB of link.
    const bomb = fragmentFor(' '.repeat(3 * 1024 * 1024), 'bomb.xml');
    expect(bomb.length).toBeLessThan(64 * 1024);
    // Same document, new fragment: handled like a link pasted into the address bar.
    await page.goto(`./#${bomb}`);
    await expect(page.getByText(/larger than 2048 KB/)).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(1);
  });

  test('parameters: language (not remembered), view, place; junk ignored', async ({ page }) => {
    await page.goto('./?lang=ko&view=code&line=5&col=3&foo=%3Cscript%3E&schema=bogus');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(statusBar(page)).toContainText('5행, 3열');
    await expect(page.locator('.right-panel, [aria-label="Outline"]')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('oxide-tei:locale'))).toBe(null);
    // The schema of the start-up document is unchanged by an unknown value.
    await expect(statusBar(page)).toContainText('TEI Lite');
    // Applied parameters are removed from the address; unknown ones stay.
    expect(new URL(page.url()).search).toBe('?foo=%3Cscript%3E');
  });

  test('Copy link carries the document; opening it reproduces the text', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await gotoApp(page);
    await page.locator('.cm-content').click();
    await page.locator('.cm-content').press(`${MOD}+End`);
    await page.locator('.cm-content').pressSequentially('<!-- ✓ ünïcode -->');
    const text = await page.evaluate(() => {
      const el = document.querySelector('.cm-content') as unknown as {
        cmTile: { view: { state: { doc: { toString(): string } } } };
      };
      return el.cmTile.view.state.doc.toString();
    });
    await page.locator('.cm-content').press(`${MOD}+k`);
    await page.getByPlaceholder('Type a command or search...').fill('Copy Link');
    await page.getByPlaceholder('Type a command or search...').press('Enter');
    await expect(page.getByText(/it is inside the link/)).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(link).hash).toMatch(/^#doc=1\./);

    const second = await context.newPage();
    await second.goto(link);
    await expect(second.getByRole('tab', { selected: true })).toContainText('Untitled.xml');
    const reopened = await second.evaluate(() => {
      const el = document.querySelector('.cm-content') as unknown as {
        cmTile: { view: { state: { doc: { toString(): string } } } };
      };
      return el.cmTile.view.state.doc.toString();
    });
    expect(reopened).toBe(text);
  });
});

test.describe('files from the OS (fake launch queue)', () => {
  test('launched files open through the normal open path, with dedupe and the schema prompt', async ({
    page,
  }) => {
    // Chromium's launchQueue only exists for installed apps with file
    // handlers; this stands in for it (same interface).
    await page.addInitScript(() => {
      const w = window as unknown as {
        launchQueue: unknown;
        __launch?: (p: { files: FileSystemHandle[] }) => void;
        __queued: { files: FileSystemHandle[] }[];
      };
      w.__queued = [];
      Object.defineProperty(window, 'launchQueue', {
        configurable: true,
        value: {
          setConsumer(consumer: (p: { files: FileSystemHandle[] }) => void) {
            w.__launch = consumer;
            for (const p of w.__queued.splice(0)) consumer(p);
          },
        },
      });
    });
    await gotoApp(page);
    const launch = (names: string[]) =>
      page.evaluate(async (files) => {
        const root = await navigator.storage.getDirectory();
        const handles: FileSystemHandle[] = [];
        for (const name of files) handles.push(await root.getFileHandle(name));
        handles.push(await root.getDirectoryHandle('a-folder', { create: true }));
        (window as unknown as { __launch: (p: { files: FileSystemHandle[] }) => void }).__launch({
          files: handles,
        });
      }, names);
    await page.evaluate(
      async ([doc, rng]) => {
        const root = await navigator.storage.getDirectory();
        const write = async (name: string, text: string) => {
          const h = await root.getFileHandle(name, { create: true });
          const w = await h.createWritable();
          await w.write(text);
          await w.close();
        };
        await write('letter.xml', doc);
        await write('schema.rng', rng);
      },
      [
        teiDoc('<p>from the OS</p>', 'tei_lite'),
        '<grammar xmlns="http://relaxng.org/ns/structure/1.0"><start><element name="a"><empty/></element></start></grammar>',
      ],
    );
    await launch(['letter.xml', 'schema.rng']);
    await expect(tab(page, /letter\.xml/)).toBeVisible();
    // The .rng gets the usual question instead of becoming a document tab.
    await expect(page.getByRole('alertdialog')).toContainText('schema.rng');
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: /Open as document/i })
      .click();
    await expect(page.getByRole('tab')).toHaveCount(3); // Untitled, letter, schema
    // A second launch of an open file switches to it — never a second tab.
    await tab(page, /Untitled\.xml/).click();
    await launch(['letter.xml']);
    await expect(tab(page, /letter\.xml/)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab')).toHaveCount(3);
    // Saved in place: the tab is attached to the file (no Save As prompt).
    await page.locator('.cm-content').click();
    await page.locator('.cm-content').press(`${MOD}+End`);
    await page.locator('.cm-content').pressSequentially('<!-- edited -->');
    await page.locator('.cm-content').press(`${MOD}+s`);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const root = await navigator.storage.getDirectory();
          return (await (await root.getFileHandle('letter.xml')).getFile()).text();
        }),
      )
      .toContain('<!-- edited -->');
  });
});
