import { expect, test, type Frame, type Page } from '@playwright/test';

/**
 * Embedding (v0.10.0): the example host page (examples/embed/), served from
 * ANOTHER origin (127.0.0.1:4174 — another host name and port, so another
 * site) than the app (localhost:4173), embeds the built app and drives it
 * through real cross-origin postMessage.
 */
const APP = 'http://localhost:4173/';
const HOST = 'http://127.0.0.1:4174/';
const HOST_ORIGIN = 'http://127.0.0.1:4174';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

type DemoEvent = { event: string; data: Record<string, unknown> };

async function openHost(page: Page, query = ''): Promise<Frame> {
  await page.goto(`${HOST}basic.html?app=${encodeURIComponent(APP)}${query}`);
  await expect(page.locator('#status')).toContainText('connected to http://localhost:4173');
  const frame = page.frame({ url: /localhost:4173\/\?embed=1/ });
  if (!frame) throw new Error('editor frame not found');
  return frame;
}

const events = (page: Page, name: string) =>
  page.evaluate(
    (n) =>
      (window as unknown as { demo: { events: DemoEvent[] } }).demo.events.filter(
        (e) => e.event === n,
      ),
    name,
  );

async function lastValidation(page: Page) {
  const list = await events(page, 'validation');
  return list.at(-1)?.data as
    | {
        revision: string;
        valid: boolean;
        checkingLevel: string;
        errorCount: number;
        diagnostics: {
          source: string;
          line: number;
          message: string;
          severity: string;
          code?: string;
          element?: string;
          expectedElements?: string[];
        }[];
      }
    | undefined;
}

const editorText = (frame: Frame) =>
  frame.evaluate(() => {
    const el = document.querySelector('.cm-content') as unknown as {
      cmTile: { view: { state: { doc: { toString(): string } } } };
    };
    return el.cmTile.view.state.doc.toString();
  });

test.describe('embedding: example host page on another origin', () => {
  test('handshake pins the host origin and the strip names it', async ({ page }) => {
    const frame = await openHost(page);
    await expect(frame.getByTestId('embed-banner')).toHaveAttribute('data-origin', HOST_ORIGIN);
    await expect(frame.getByTestId('embed-banner')).toContainText(`controlled by ${HOST_ORIGIN}`);
    // Embed mode: no file pickers, no workspace, no tabs.
    await expect(frame.getByRole('button', { name: 'Load…' })).toHaveCount(0);
    await expect(frame.getByRole('tablist')).toHaveCount(0);
    await expect(frame.getByText('Open Folder')).toHaveCount(0);
    const ready = await page.evaluate(
      () => (window as unknown as { demo: { editor: { ready: unknown } } }).demo.editor.ready,
    );
    expect(ready).toMatchObject({ type: 'ready', version: 1 });
  });

  test('load → validation results; typing → change/dirty; Save → host; reveal', async ({
    page,
  }) => {
    const frame = await openHost(page);

    await page.click('#load-invalid');
    await expect.poll(async () => (await lastValidation(page))?.errorCount ?? 0).toBeGreaterThan(0);
    const invalid = await lastValidation(page);
    expect(invalid?.checkingLevel).toBe('full');
    expect(invalid?.valid).toBe(false);
    const problem = invalid?.diagnostics.find((d) => d.source === 'relaxng' && d.line === 12);
    expect(problem).toBeDefined();
    // v0.12.0: the kind, the names and the complete lists, from the built editor.
    expect(problem).toMatchObject({ code: expect.any(String), element: expect.any(String) });
    expect(problem?.expectedElements?.length).toBeGreaterThan(12);

    await page.click('#load-valid');
    await expect.poll(async () => (await lastValidation(page))?.valid).toBe(true);
    expect((await lastValidation(page))?.checkingLevel).toBe('full');
    expect(await editorText(frame)).toContain('Hello from the host page.');

    // Typing: change events carry the text, the dirty flag flips.
    await frame.locator('.cm-content').click();
    await frame.locator('.cm-content').press(`${MOD}+End`);
    await frame.locator('.cm-content').pressSequentially('<!-- typed -->');
    await expect
      .poll(async () => {
        const list = await events(page, 'change');
        return String(list.at(-1)?.data.text ?? '');
      })
      .toContain('<!-- typed -->');
    await expect.poll(async () => (await events(page, 'dirty')).at(-1)?.data.dirty).toBe(true);
    // The validation result names the revision it is for: the typed text.
    const changed = (await events(page, 'change')).at(-1)!.data;
    await expect.poll(async () => (await lastValidation(page))?.revision).toBe(changed.revision);

    // Save goes to the host (no file picker), the host confirms → clean.
    await frame.locator('.cm-content').press(`${MOD}+s`);
    await expect(page.locator('#saved')).toContainText('<!-- typed -->');
    await expect.poll(async () => (await events(page, 'dirty')).at(-1)?.data.dirty).toBe(false);

    // Reveal a line/column chosen by the host.
    await page.click('#reveal');
    await expect
      .poll(() =>
        frame.evaluate(() => {
          const el = document.querySelector('.cm-content') as unknown as {
            cmTile: {
              view: {
                state: {
                  selection: { main: { head: number } };
                  doc: { lineAt(p: number): { number: number; from: number } };
                };
              };
            };
          };
          const { state } = el.cmTile.view;
          const line = state.doc.lineAt(state.selection.main.head);
          return [line.number, state.selection.main.head - line.from + 1];
        }),
      )
      .toEqual([9, 7]);
  });

  test('read-only and UI language are set by the host', async ({ page }) => {
    const frame = await openHost(page);
    await page.click('#load-valid');
    await expect.poll(async () => (await lastValidation(page))?.valid).toBe(true);
    await page.click('#read-only');
    await expect(frame.getByTestId('embed-read-only')).toBeVisible();
    const before = await editorText(frame);
    await frame.locator('.cm-content').click();
    await frame.locator('.cm-content').pressSequentially('xyz');
    expect(await editorText(frame)).toBe(before);

    await page.click('#lang-ko');
    await expect(frame.getByTestId('embed-banner')).toContainText('삽입된 편집기');
    await page.click('#lang-en');
    await expect(frame.getByTestId('embed-banner')).toContainText('Embedded editor');
  });

  test('oversized and malformed requests are refused; junk is ignored', async ({ page }) => {
    await openHost(page);
    const outcome = await page.evaluate(async () => {
      type Editor = {
        call(m: string, p: unknown): Promise<unknown>;
        ready: { limits: { maxDocumentChars: number } };
        appOrigin: string;
      };
      const editor = (window as unknown as { demo: { editor: Editor } }).demo.editor;
      const codeOf = (p: Promise<unknown>) =>
        p.then(
          () => 'ok',
          (e: { code?: string }) => e.code ?? 'error',
        );
      const frame = document.querySelector('iframe')!.contentWindow!;
      // Junk straight at the editor: must neither answer nor break it.
      for (const junk of [
        null,
        'hello',
        42,
        [1, 2],
        { protocol: 'oxide-embed' },
        { protocol: 'oxide-embed', version: 1, type: 'request', id: -1, method: 'getText' },
        { protocol: 'oxide-embed', version: 1, type: 'request', id: 1.5, method: 'getText' },
        { protocol: 'other', version: 1, type: 'hello' },
      ])
        frame.postMessage(junk, editor.appOrigin);
      return {
        tooLarge: await codeOf(
          editor.call('load', { text: 'x'.repeat(editor.ready.limits.maxDocumentChars + 1) }),
        ),
        badType: await codeOf(editor.call('load', { text: 42 })),
        badSchema: await codeOf(editor.call('load', { text: '<a/>', schema: { builtin: 'x' } })),
        badLine: await codeOf(editor.call('reveal', { line: 0 })),
        unknown: await codeOf(editor.call('deleteEverything', {})),
        brokenRng: await codeOf(
          editor.call('load', { text: '<a/>', schema: { relaxng: { text: '<oops' } } }),
        ),
        stillWorks: await codeOf(editor.call('getText', {})),
      };
    });
    expect(outcome).toEqual({
      tooLarge: 'too-large',
      badType: 'bad-request',
      badSchema: 'bad-request',
      badLine: 'bad-request',
      unknown: 'unknown-method',
      brokenRng: 'schema-error',
      stillWorks: 'ok',
    });
  });

  test('a message from a frame that is not the parent is ignored', async ({ page }) => {
    // A host page whose OTHER frame (same origin as the host) tries to talk
    // to the editor first: the editor must stay unconnected to it.
    await page.goto(`${HOST}host-demo.js`); // any page on the host origin (shown as text)
    await page.setContent(
      `<iframe id="ed" src="${APP}?embed=1"></iframe><iframe id="sib"></iframe>`,
    );
    const editorFrame = page.frameLocator('#ed');
    await expect(editorFrame.getByTestId('embed-banner')).toContainText('waiting');
    const answered = await page.evaluate(async (appOrigin) => {
      const sib = (document.getElementById('sib') as HTMLIFrameElement).contentWindow!;
      const editor = (document.getElementById('ed') as HTMLIFrameElement).contentWindow!;
      let got = 0;
      sib.addEventListener('message', () => got++);
      window.addEventListener('message', () => got++);
      // Posted from the sibling's realm → event.source is the sibling.
      const post = new (sib as unknown as { Function: FunctionConstructor }).Function(
        'w',
        'o',
        "w.postMessage({ protocol: 'oxide-embed', version: 1, type: 'hello' }, o)",
      );
      for (let i = 0; i < 5; i++) {
        post(editor, appOrigin);
        await new Promise((r) => setTimeout(r, 100));
      }
      return got;
    }, new URL(APP).origin);
    expect(answered).toBe(0);
    await expect(editorFrame.getByTestId('embed-banner')).toHaveAttribute('data-origin', '');
    // Control: the same hello from the PARENT connects.
    await page.evaluate((appOrigin) => {
      (document.getElementById('ed') as HTMLIFrameElement).contentWindow!.postMessage(
        { protocol: 'oxide-embed', version: 1, type: 'hello' },
        appOrigin,
      );
    }, new URL(APP).origin);
    await expect(editorFrame.getByTestId('embed-banner')).toHaveAttribute(
      'data-origin',
      HOST_ORIGIN,
    );
  });
});

test.describe('embedding: storage isolation', () => {
  const SECRET = 'SECRET-FROM-A-NORMAL-SESSION';

  /**
   * In embedded frames only: count every access to the storage APIs, and pin
   * the properties (not configurable) so the app's own lock CANNOT replace
   * them — what is left is the app-level isolation alone.
   */
  async function countAccessDefeatingTheLock(page: Page) {
    await page.addInitScript(() => {
      if (!location.search.includes('embed=1')) return;
      const w = window as unknown as { __storageAccess: string[] };
      w.__storageAccess = [];
      for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) {
        const desc =
          Object.getOwnPropertyDescriptor(window, name) ??
          Object.getOwnPropertyDescriptor(Window.prototype, name);
        Object.defineProperty(window, name, {
          configurable: false,
          get() {
            w.__storageAccess.push(name);
            return desc?.get?.call(window);
          },
        });
      }
    });
  }

  /** Counts IndexedDB opens and Storage reads/writes in every frame. */
  async function countStorageCalls(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as { __storageCalls: string[] };
      w.__storageCalls = [];
      const wrap = (proto: object, name: string, label: string) => {
        const original = (proto as Record<string, unknown>)[name] as (...a: unknown[]) => unknown;
        (proto as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
          w.__storageCalls.push(label);
          return original.apply(this, args);
        };
      };
      wrap(IDBFactory.prototype, 'open', 'indexedDB.open');
      wrap(Storage.prototype, 'getItem', 'Storage.getItem');
      wrap(Storage.prototype, 'setItem', 'Storage.setItem');
    });
  }

  /** What a normal session leaves behind: autosave, schema, snippet, prefs. */
  async function seedNormalSession(page: Page) {
    await page.goto(APP);
    await page.evaluate(async (secret) => {
      localStorage.setItem('oxide-locale', 'ko');
      localStorage.setItem('tei-editor-theme', 'dark');
      localStorage.setItem('oxide-tei:locale', 'ko');
      localStorage.setItem('oxide-tei:theme', 'dark');
      // Where v0.12.0 kept its records, and where they are since v0.12.1.
      const seed = (database: string, records: string) =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open(database);
          open.onupgradeneeded = () => open.result.createObjectStore(records);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction(records, 'readwrite');
            const store = tx.objectStore(records);
            store.put(
              {
                instanceId: 'dead-instance',
                documents: [{ content: `<TEI>${secret}</TEI>`, fileName: 'secret.xml' }],
                timestamp: Date.now(),
              },
              'tei-editor-autosave:dead-instance',
            );
            store.put(
              [{ id: 'user:1', name: secret, body: secret, savedAt: 1 }],
              'oxide-user-snippets',
            );
            tx.oncomplete = () => {
              open.result.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        });
      await seed('keyval-store', 'keyval');
      await seed('oxide-tei:data', 'records');
    }, SECRET);
  }

  test('same origin, lock defeated: the app itself touches no storage API', async ({ page }) => {
    await countAccessDefeatingTheLock(page);
    await seedNormalSession(page);
    // Same origin, same storage partition: only the app's own isolation
    // stands between the embedding page and the stored data.
    await page.evaluate((app) => {
      document.body.innerHTML = `<iframe id="ed" style="width:900px;height:600px" src="${app}?embed=1"></iframe>`;
    }, APP);
    const frame = page.frameLocator('#ed');
    await expect(frame.getByTestId('embed-banner')).toBeVisible();
    await expect(frame.locator('.cm-content')).toBeVisible();
    // Snippets dialog: built-ins only.
    await frame.locator('.cm-content').click();
    await frame.locator('.cm-content').press(`${MOD}+k`);
    await frame.getByPlaceholder('Type a command or search...').fill('Snippet');
    await frame.getByPlaceholder('Type a command or search...').press('Enter');
    await expect(frame.getByRole('dialog')).toContainText('Division with heading');
    await expect(frame.getByRole('dialog')).not.toContainText(SECRET);
    await frame.getByRole('dialog').press('Escape');
    const result = await page.evaluate(() => {
      const w = (document.getElementById('ed') as HTMLIFrameElement).contentWindow as Window & {
        __storageAccess: string[];
      };
      return {
        access: [...w.__storageAccess],
        lang: w.document.documentElement.lang,
        theme: w.document.documentElement.getAttribute('data-theme'),
        text: w.document.body.innerText,
      };
    });
    expect(result.access).toEqual([]);
    expect(result.lang).toBe('en'); // the stored 'ko' was not read
    expect(result.theme).not.toBe('dark');
    expect(result.text).not.toContain(SECRET);
    // No recovery prompt for the dead instance's document.
    await expect(frame.getByRole('dialog')).toHaveCount(0);
  });

  test('across sites: the storage APIs are locked and never called', async ({ page }) => {
    await countStorageCalls(page);
    await seedNormalSession(page);
    const frame = await openHost(page);
    await page.click('#load-valid');
    await expect.poll(async () => (await lastValidation(page))?.valid).toBe(true);
    const result = await frame.evaluate(() => {
      const throws = (f: () => unknown) => {
        try {
          f();
          return false;
        } catch {
          return true;
        }
      };
      return {
        calls: [...(window as unknown as { __storageCalls: string[] }).__storageCalls],
        localStorage: throws(() => window.localStorage),
        sessionStorage: throws(() => window.sessionStorage),
        indexedDB: throws(() => window.indexedDB),
      };
    });
    expect(result).toEqual({
      calls: [],
      localStorage: true,
      sessionStorage: true,
      indexedDB: true,
    });
  });
});
