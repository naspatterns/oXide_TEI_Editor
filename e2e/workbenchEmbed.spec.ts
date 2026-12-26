import { expect, test, type Frame, type Page } from '@playwright/test';
import {
  HOST,
  OTHER,
  SUB_PATH,
  call,
  editorState,
  lastEvent,
  openViewer,
  type Demo,
} from './embedHost';
import { BASE, DECISIONS, withDecisions } from '../examples/embed/sample.js';

/**
 * v0.11.0: the vendored embed build (dist-embed/) under a sub-path, driven by
 * the example viewer (examples/embed/) — from the viewer's own origin, and
 * from a second one.
 */
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
type W = { demo: Demo };

/** Every decision's line is marked (only lines near the viewport are in the page). */
async function expectMarks(page: Page, frame: Frame) {
  for (const d of DECISIONS) {
    await call(page, 'reveal', { line: d.line });
    await expect(
      frame.locator('.cm-line.oxide-hl-changed', { hasText: /xml:id="p-\d-\d"/ }).filter({
        hasText: /xml:id="[^"]+"/.exec(d.text)![0],
      }),
    ).toHaveCount(1);
  }
}

for (const [where, origin] of [
  ['same origin', HOST],
  ['second origin', OTHER],
] as const)
  test.describe(`vendored build, ${where}`, () => {
    test('loads from the sub-path without a request elsewhere, and checks', async ({ page }) => {
      const outside: string[] = [];
      const errors: string[] = [];
      page.on('request', (r) => {
        const url = new URL(r.url());
        if (/^(data|blob):/.test(url.protocol)) return;
        const viaEditor = r.frame() !== page.mainFrame();
        const home = viaEditor ? `${origin}${SUB_PATH}` : HOST;
        if (!r.url().startsWith(home)) outside.push(r.url());
      });
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));
      const frame = await openViewer(page, origin);
      await expect(page.locator('#validation')).toHaveAttribute('data-valid', 'true');
      const v = await lastEvent(page, 'validation');
      // The files declare TEI Lite; the host's own schema is what counts.
      expect(v).toMatchObject({
        checkingLevel: 'full',
        schemaId: 'custom_letters',
        schemaSource: 'host',
        skippedChecks: 0,
      });
      expect(outside).toEqual([]);
      expect(errors).toEqual([]);
      expect(
        await frame.evaluate(() =>
          navigator.serviceWorker.getRegistrations().then((r) => r.length),
        ),
      ).toBe(0);
    });

    test('viewer: marked lines, click → host, reveal, places', async ({ page }) => {
      const frame = await openViewer(page, origin);
      const marked = frame.locator('.oxide-hl-changed');
      await expectMarks(page, frame);
      await call(page, 'reveal', { line: DECISIONS[0]!.line });
      await expect(marked.first()).toContainText('Marta');

      // The line's own colour comes from the host's --mark-bg.
      expect(await marked.first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(
        'rgb(217, 240, 230)',
      );
      await marked.first().getByText('Marta').click();
      await expect(page.locator('#place')).toContainText('› div#letter-2 › p#p-2-1 › name');
      await expect(page.locator('#place')).toContainText(DECISIONS[0]!.note);
      const click = (await lastEvent(page, 'click')) as { offset: number; line: number };
      expect(click.line).toBe(DECISIONS[0]!.line);
      const text = withDecisions();
      const name = text.indexOf('Marta');
      expect(click.offset).toBeGreaterThanOrEqual(name);
      expect(click.offset).toBeLessThanOrEqual(name + 5);
      await expect.poll(async () => (await lastEvent(page, 'cursor'))?.offset).toBe(click.offset);

      // Reveal by xml:id, by character range, by line — far down the text.
      const inView = (needle: string) =>
        frame.locator('.cm-line', { hasText: needle }).first().boundingBox();
      expect(await call(page, 'reveal', { xmlId: 'letter-12' })).toMatchObject({
        offset: text.indexOf('<div xml:id="letter-12"'),
      });
      await expect(frame.locator('.cm-line', { hasText: 'letter-12' }).first()).toBeInViewport();
      const from = text.indexOf('Letter 5');
      await call(page, 'reveal', { range: { from, to: from + 8 }, select: true });
      expect(await editorState(frame)).toMatchObject({ from, to: from + 8 });
      expect(await inView('Letter 5')).not.toBeNull();
      await expect
        .poll(async () => (await lastEvent(page, 'cursor'))?.selection)
        .toEqual({ from, to: from + 8 });
      expect(await call(page, 'reveal', { xmlId: 'nope' })).toEqual({ code: 'not-found' });

      // The "changes" list: the host's own view, then back to the line.
      await page.getByRole('tab', { name: 'Changes' }).click();
      await page.getByRole('button', { name: /Place name tagged/ }).click();
      await expect.poll(async () => (await editorState(frame)).line).toBe(DECISIONS[1]!.line);

      // Another text: its marks, not the old ones.
      await page.getByRole('tab', { name: 'Version 3' }).click();
      await expect(marked).toHaveCount(0);
      expect((await editorState(frame)).text).toBe(BASE);
    });

    test('view ↔ edit: edited text goes to the host; discard restores text and marks', async ({
      page,
    }) => {
      const frame = await openViewer(page, origin);
      const text = withDecisions();
      const content = frame.locator('.cm-content');
      const type = async (s: string) => {
        await content.press(`${MOD}+Home`);
        await content.pressSequentially(s);
      };
      await content.click();
      await type('x');
      expect((await editorState(frame)).text).toBe(text);

      await page.click('#mode');
      await expect(page.locator('#mode')).toHaveText('Done');
      await call(page, 'reveal', { line: DECISIONS[0]!.line, column: 1 });
      await content.pressSequentially('<!-- e -->');
      await expect(page.locator('#take')).toBeVisible();
      await expectMarks(page, frame);
      const doc = await call(page, 'getDocument');
      expect(doc).toMatchObject({ changed: true, dirty: true, mode: 'edit' });
      expect(doc.text).toContain('<!-- e -->');
      expect(doc.originalRevision).not.toBe(doc.revision);

      // The host asks what to do with the edits.
      await page.click('#mode');
      await page.click('#keep');
      await expect(page.locator('#mode')).toHaveText('Edit');
      expect((await editorState(frame)).text).toBe(doc.text);
      expect(await call(page, 'getDocument')).toMatchObject({ mode: 'view', dirty: true });

      await page.click('#mode');
      await page.click('#mode');
      await page.click('#discard');
      await expect.poll(async () => (await editorState(frame)).text).toBe(text);
      await expectMarks(page, frame);
      expect(await call(page, 'getDocument')).toMatchObject({
        mode: 'view',
        dirty: false,
        changed: false,
        revision: doc.originalRevision,
      });
      await expect(page.locator('#take')).toBeHidden();

      // Taking the text: the host stores it and says so.
      await page.click('#mode');
      await expect(page.locator('#mode')).toHaveText('Done');
      await call(page, 'reveal', { line: 1, column: 1 });
      await content.press(`${MOD}+End`);
      await content.pressSequentially('<!-- kept -->');
      await page.click('#take');
      await page.waitForFunction(() => (window as unknown as W).demo.taken.length > 0);
      const taken = await page.evaluate(() => (window as unknown as W).demo.taken);
      expect(taken.at(-1)).toMatchObject({ changed: true, dirty: true });
      expect(taken.at(-1)!.text).toContain('<!-- kept -->');
      // …and the editor is clean: there is nothing left to take.
      await expect(page.locator('#take')).toBeHidden();
      await expect(page.locator('#status')).toContainText('Took');
      expect(await call(page, 'getDocument')).toMatchObject({ dirty: false, changed: true });
    });

    test('theme: host colours in light and dark, readable; fonts', async ({ page }) => {
      const frame = await openViewer(page, origin);
      const look = () =>
        frame.evaluate(() => {
          const css = (s: string) => getComputedStyle(document.querySelector(s)!);
          return {
            editor: css('.cm-editor').backgroundColor,
            text: css('.cm-content').color,
            font: css('.cm-scroller').fontFamily,
            dark: document.documentElement.getAttribute('data-theme'),
          };
        });
      expect(await look()).toMatchObject({
        editor: 'rgb(255, 255, 255)',
        text: 'rgb(20, 24, 26)',
        font: 'ui-monospace, Menlo, monospace',
        dark: null,
      });
      await page.click('#theme');
      await expect.poll(async () => (await look()).dark).toBe('dark');
      expect(await look()).toMatchObject({
        editor: 'rgb(22, 29, 26)',
        text: 'rgb(228, 235, 231)',
      });
      const theme = await page.evaluate(() => (window as unknown as W).demo.theme);
      expect(theme.ignored).toEqual([]);
      expect(theme.lowContrast).toEqual([]);
      // Switching back leaves nothing of the dark theme behind.
      await page.click('#theme');
      await expect.poll(async () => (await look()).text).toBe('rgb(20, 24, 26)');
    });

    test('chrome: each part by itself; no schema controls in any of them', async ({ page }) => {
      const frame = await openViewer(page, origin);
      const parts = {
        statusBar: frame.locator('footer.statusbar'),
        breadcrumb: frame.locator('.breadcrumb-bar, .breadcrumb').first(),
        menuBar: frame.getByRole('menubar'),
        banner: frame.getByTestId('embed-banner'),
      };
      const sameOrigin = origin === HOST;
      for (const [name, part] of Object.entries(parts)) {
        await call(page, 'setChrome', { preset: 'viewer' });
        // Another origin cannot hide who controls the editor.
        if (name === 'banner' && !sameOrigin) await expect(part).toBeVisible();
        else await expect(part, name).toBeHidden();
        expect(await call(page, 'setChrome', { [name]: true })).toMatchObject({ [name]: true });
        await expect(part, name).toBeVisible();
      }
      await call(page, 'setChrome', { preset: 'full' });
      await expect(frame.getByTestId('host-schema')).toHaveText('letters');
      await expect(frame.getByTestId('statusbar-schema')).toHaveAttribute('data-source', 'host');
      await expect(frame.getByTestId('statusbar-schema')).not.toContainText(/assumed|not loaded/);
      await expect(frame.getByRole('button', { name: /Load…|Write to document/ })).toHaveCount(0);
      const sizes = await frame.evaluate(
        () => document.querySelector('.cm-editor')!.getBoundingClientRect().width / innerWidth,
      );
      await call(page, 'setChrome', { preset: 'viewer' });
      await expect
        .poll(() =>
          frame.evaluate(
            () => document.querySelector('.cm-editor')!.getBoundingClientRect().width / innerWidth,
          ),
        )
        .toBeGreaterThan(Math.max(0.95, sizes));
    });
  });

test('the host schema stays in force after edits to the declaration', async ({ page }) => {
  const frame = await openViewer(page);
  await page.click('#mode');
  await expect(page.locator('#mode')).toHaveText('Done');
  const doc = await call(page, 'getDocument');
  const at = String(doc.text).indexOf('tei_lite.rng');
  await call(page, 'reveal', { range: { from: at, to: at + 'tei_lite'.length }, select: true });
  await frame.locator('.cm-content').press('x');
  await expect
    .poll(async () => String((await call(page, 'getDocument')).text))
    .toContain('/x.rng"');
  const { revision } = await call(page, 'getDocument');
  await expect.poll(async () => (await lastEvent(page, 'validation'))?.revision).toBe(revision);
  expect(await lastEvent(page, 'validation')).toMatchObject({
    valid: true,
    schemaId: 'custom_letters',
    schemaSource: 'host',
  });
  await expect(frame.getByTestId('statusbar-verdict')).toHaveAttribute('data-level', 'full');
});

test('the project schema and its XPath 2.0 rule find mistakes TEI Lite would not', async ({
  page,
}) => {
  await openViewer(page);
  const text = BASE.replace('xml:id="letter-3"', 'xml:id="third"').replace(
    'type="person">Keeper 5',
    'type="ship">Keeper 5',
  );
  await call(page, 'load', {
    text,
    schema: {
      relaxng: { text: (await import('../examples/embed/sample.js')).SCHEMA, fileName: 'l.rng' },
    },
  });
  await expect.poll(async () => (await lastEvent(page, 'validation'))?.errorCount).toBe(2);
  const { diagnostics } = (await lastEvent(page, 'validation')) as {
    diagnostics: { source: string }[];
  };
  expect(diagnostics.map((d) => d.source).sort()).toEqual(['relaxng', 'schematron']);
});

test('CRLF text: places and marks count in the host’s text', async ({ page }) => {
  const frame = await openViewer(page);
  const text = '<a>\r\n<b xml:id="b1">one</b>\r\n<c>two</c>\r\n</a>';
  await call(page, 'load', { text });
  const from = text.indexOf('two');
  await call(page, 'setHighlights', {
    highlights: [{ style: 'info', ranges: [{ from, to: from + 3 }] }],
  });
  await expect(frame.locator('.oxide-hl-info')).toHaveText('two');
  expect(await call(page, 'reveal', { range: { from, to: from } })).toEqual({
    line: 3,
    column: 4,
    offset: from,
  });
  await expect.poll(async () => (await lastEvent(page, 'cursor'))?.offset).toBe(from);
});

test('a same-origin editor neither reads nor writes the host page’s storage', async ({ page }) => {
  // Every storage call made from the editor's frame, whatever object it uses.
  await page.addInitScript((sub) => {
    if (!location.pathname.startsWith(`/${sub}`)) return;
    const calls: string[] = [];
    (window as unknown as { __calls: string[] }).__calls = calls;
    for (const [proto, names] of [
      [Storage.prototype, ['getItem', 'setItem', 'removeItem', 'clear', 'key']],
      [IDBFactory.prototype, ['open', 'deleteDatabase', 'databases']],
    ] as const)
      for (const name of names) {
        const original = (proto as never)[name] as (...a: unknown[]) => unknown;
        (proto as unknown as Record<string, unknown>)[name] = function (...args: unknown[]) {
          calls.push(`${name} ${String(args[0])}`);
          return original.apply(this, args);
        };
      }
  }, SUB_PATH);
  await page.goto(`${HOST}validate.html`);
  const seeded = {
    'workbench-session': 'secret',
    'oxide-locale': 'ko',
    'tei-editor-theme': 'dark',
    'oxide-tei:locale': 'ko',
    'oxide-tei:theme': 'dark',
    'oxide-storage-journal': '[{"op":"schema-remove","id":"x"}]',
  };
  await page.evaluate((s) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    sessionStorage.setItem('tab', '1');
  }, seeded);

  const frame = await openViewer(page);
  await page.click('#mode');
  await expect(page.locator('#mode')).toHaveText('Done');
  await call(page, 'setChrome', { preset: 'full' });
  await frame.locator('.cm-content').click();
  await frame.locator('.cm-content').pressSequentially('abc');
  await call(page, 'setLanguage', { locale: 'ko' });
  await call(page, 'setTheme', { mode: 'dark' });
  await expect(page.locator('#take')).toBeVisible();
  await page.click('#mode');
  await page.click('#discard');
  await call(page, 'setMode', { mode: 'view' });

  expect(await frame.evaluate(() => (window as unknown as { __calls: string[] }).__calls)).toEqual(
    [],
  );
  expect(
    await frame.evaluate(() => {
      try {
        return typeof window.localStorage;
      } catch (e) {
        return (e as Error).name;
      }
    }),
  ).toBe('SecurityError');
  const after = await page.evaluate(() => ({
    local: Object.fromEntries(Object.entries(localStorage)),
    session: Object.fromEntries(Object.entries(sessionStorage)),
  }));
  expect(after).toEqual({ local: seeded, session: { tab: '1' } });
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
});

test('embedded without ?embed=1, and opened at index.html, it is still the embed build', async ({
  page,
}) => {
  await page.goto(`${HOST}${SUB_PATH}index.html`);
  await expect(page.getByTestId('embed-banner')).toBeVisible();
  await expect(page.getByRole('tablist', { name: /documents|tabs/i })).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      try {
        return typeof window.indexedDB;
      } catch (e) {
        return (e as Error).name;
      }
    }),
  ).toBe('SecurityError');
});
