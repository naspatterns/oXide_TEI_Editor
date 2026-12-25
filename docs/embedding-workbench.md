# Putting oXide into the TSP workbench

A step-by-step guide for the workbench's read-only XML dialog
(`src/canon/CanonViewer.tsx`): oXide becomes its text view, with marked lines,
schema validation, and an edit mode that hands the edited text back. It uses
the embedding protocol ([embedding-protocol.md](embedding-protocol.md)) of
oXide 0.11.0. A working page of the same shape, with made-up letters, is in
[examples/embed/](../examples/embed/) (`viewer.js` is the code to read).

What each side does:

- **The workbench** owns the dialog, the tabs, the buttons, the texts, the
  schema, the theme and every decision about edited text.
- **oXide** shows one text, marks lines, checks it, reports clicks, and lets
  the user edit when told to. It never saves, stores or fetches anything.

## 1. Build and copy

In the oXide repository:

```bash
npm ci
npm run build:embed:slim   # → dist-embed-slim/  the editor (23 files, 1.6 MB)
npm run build:lib          # → dist-lib/         the host helper and the validator
```

The workbench always supplies its schema (step 3), so it can take the **slim**
build (0.11.1): the same editor without the built-in TEI schemas, the AI demo
and the Problems panel. The full build is `npm run build:embed` →
`dist-embed/` (33 files, 3.7 MB); it is the one to take if a text may ever be
loaded without a schema. On first load the slim editor downloads 12 files,
1.50 MB (the full one 13 files, 1.51 MB: neither fetches a TEI grammar when
the page supplies the schema).

Copy into the workbench:

| from                                                                          | to              |
| ----------------------------------------------------------------------------- | --------------- |
| everything in `dist-embed-slim/` (or `dist-embed/`)                           | `public/oxide/` |
| `dist-lib/embed-host.js` + `embed-host.d.ts`                                  | `src/oxide/`    |
| `dist-lib/browser.js`, `browser.d.ts` and `browser-chunks/` (only for step 8) | `src/oxide/`    |

Vite copies `public/oxide/` to `dist/oxide/` unchanged. To update, delete
`public/oxide/` and copy again: the file names contain hashes, so old files
would otherwise stay. Note the oXide version in the commit message.

Exclude `public/oxide/` and `src/oxide/*.js` from the workbench's linter and
formatter. The files are generated.

### The deploy check

`scripts/check_public.mjs` reads every file in `dist/`. The embed build is
made to pass it, and `tests/embedBuild.test.ts` in oXide checks this:

- no `.xml` or `.tsv` file, and no image at all;
- no folder named `canon` or `scans`, and no name containing `restricted`;
- no text that looks like an evidence id (`#cite-…`, `#span-…`, …).

The project schema is **not** part of the build. Load it the way the XML is
loaded (from Supabase), or, if it may be public, import it as text
(`import rng from './tsp.rng?raw'`). Do not put it in `public/` under an
`.xml` name.

## 2. The iframe

```tsx
import { useEffect, useRef, useState } from 'react';
import { OxideEmbed, oxideEmbedUrl } from '../oxide/embed-host.js';

function OxideView({ lang, onReady }: { lang: 'ko' | 'en'; onReady(e: OxideEmbed): void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [src] = useState(() =>
    // index.html spelled out: Vite's dev server does not serve a folder in public/.
    oxideEmbedUrl('./oxide/index.html', { lang, mode: 'view', chrome: 'viewer' }),
  );
  useEffect(() => {
    let closed = false;
    let editor: OxideEmbed | null = null;
    OxideEmbed.connect(frame.current!).then(
      (e) => {
        if (closed) return e.dispose();
        editor = e;
        onReady(e);
      },
      (err) => console.error('oXide did not start', err),
    );
    return () => {
      closed = true;
      editor?.dispose();
    };
  }, []);
  return (
    <iframe
      ref={frame}
      src={src}
      title="XML"
      style={{ width: '100%', height: '100%', border: 0 }}
    />
  );
}
```

- `chrome: 'viewer'` leaves the text and the line numbers. Because the editor
  has the workbench's own origin, the strip naming the controlling page is
  hidden too.
- Keep **one** iframe for the whole dialog and hide it with
  `visibility: hidden`, not `display: none`, while a list tab is shown or
  before the first text is loaded. The editor needs its size.
- Every call returns a promise. Calls may follow `load` without waiting for
  it: they are answered for the new text.
- **Escape** pressed inside the iframe is sent to the page as an `escape`
  event when nothing in the editor used it (0.11.1). Close the dialog on it
  as on the dialog's own Escape:

  ```ts
  editor.on('escape', () => closeDialog());
  ```

  An Escape that closes the editor's completion list, search field or one of
  its dialogs is not sent; the next one is. Tab can still move from the
  dialog into the iframe; keep the visible close button.

If the workbench ever sends a Content-Security-Policy or `X-Frame-Options`,
it must allow framing its own pages (`frame-src 'self'`,
`frame-ancestors 'self'`). It sends neither today.

## 3. Text and schema

```ts
await editor.load({
  text: xml, // the string from Supabase
  name: downloadName(version),
  schema: { relaxng: { text: rng, fileName: 'tsp.rng' } },
});
```

- The host's schema is used **whatever the file's `xml-model` says**, also
  after edits to that line. Most of the files name TEI Lite; that is ignored.
  oXide shows the schema as supplied by the page and offers no schema menu.
- Schematron rules embedded in the schema run without anything else. Extra
  rules go in `schematron: { text }`.
- Pass the schema with every `load`. The same text is compiled only once.
- A schema that cannot be used rejects with code `schema-error`, and the
  previous text stays.
- In the slim build, a text loaded **without** `schema` is checked for
  well-formedness only: `v.checkingLevel === 'none'`, `v.valid === false`,
  and the status bar says the schema is not in this build. `schema: {
builtin: … }` rejects with `schema-error` there.

The result arrives as an event:

```ts
editor.on('validation', (v) => {
  // v.valid: no problem AND checked against the full grammar
  // v.errorCount, v.warningCount, v.diagnostics[…] { line, column, message, source }
});
```

Messages are English in the event. In the editor they follow `setLanguage`.

## 4. Marks for the changed lines

`changedLines()` counts from **0**, oXide counts lines from **1**:

```ts
await editor.setHighlights(
  diff.size ? [{ style: 'changed', lines: [...diff].map((i) => i + 1) }] : [],
);
if (diff.size) await editor.reveal(Math.min(...diff) + 1);
```

Every call replaces the marks, and an empty list clears them. `load` clears
them too, so mark after loading. Other styles: `added`, `removed`, `info`,
`warning`, `current`; besides `lines` there are `lineRanges` and character
`ranges`. `reveal` moves the keyboard focus into the editor; for a jump the
user did not ask for, use `reveal({ line, focus: false })`.

Going to a place from the lists: `reveal(line)`, or
`reveal({ xmlId: 'the-id', select: true })`. An unknown id rejects with code
`not-found`.

## 5. Clicks

```ts
editor.on('click', ({ line, path, highlights }) => {
  const nearest = [...path].reverse().find((e) => e.xmlId)?.xmlId; // the enclosing unit
  if (highlights.includes('changed')) showDecisionFor(line, nearest);
});
```

`path` runs from the root to the clicked element, each entry with `name` and
`xmlId`. `cursor` has the same data and follows the caret (150 ms after it
rests).

## 6. Theme and fonts

Send the whole theme at the start and whenever it changes. The workbench's
`auto` theme sets no `data-theme`, so ask the media query as well:

```ts
const TOKENS = {
  background: '--card',
  surface: '--paper',
  text: '--ink',
  textSecondary: '--mute',
  lineNumber: '--mute',
  border: '--line',
  primary: '--brand',
  primaryHover: '--brand-600',
  success: '--human',
  warning: '--warn',
  error: '--bad',
  changed: '--human',
  changedBackground: '--human-bg',
  syntaxComment: '--mute',
  syntaxBracket: '--mute',
} as const;

function sendTheme(editor: OxideEmbed) {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const chosen = root.dataset.theme;
  const dark = chosen ? chosen === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  return editor.setTheme({
    mode: dark ? 'dark' : 'light',
    tokens: Object.fromEntries(
      Object.entries(TOKENS).map(([token, name]) => [token, css.getPropertyValue(name).trim()]),
    ),
    fonts: {
      ui: ['Pretendard Variable', 'Pretendard', '-apple-system', 'Apple SD Gothic Neo'],
      code: ['ui-monospace', 'SF Mono', 'Menlo', 'Gentium Book', 'Gentium Plus'],
    },
  });
}
```

Call it again when the theme setting changes and on the media query's
`change` event. This mapping was checked with the workbench's colours of
December 2026: every text/background pair reaches 4.5:1 in both modes. After
a colour change, look at `lowContrast` in the answer; it lists the pairs that
do not.

Web fonts: an iframe does not inherit them. Link the workbench's own
font style sheet once after connecting (this works because the origin is the
same), then the names above resolve:

```ts
linkFontStylesheet(iframe, './fonts/fonts.css');
```

The family in that file is called `Gentium Book`, not `Gentium Book Plus`.
Listed after the monospace fonts, it is used only for the letters they lack.
Pretendard has no web font in the workbench, so it appears only where it is
installed.

## 7. Edit mode

```ts
// start editing
await editor.setMode('edit');
await editor.setChrome({ preset: 'viewer', toolbar: true, statusBar: true });

editor.on('dirty', ({ dirty }) => setHasEdits(dirty));

// "Use edited text"
const doc = await editor.getDocument();
if (doc.changed) {
  await handOver(doc.text, doc.originalRevision); // yours
  await editor.markSaved(doc.revision); // clean again, unless the user typed on
}

// leaving edit mode: with edits, ask the user first
await editor.setMode('view', { unsaved: 'discard' }); // or 'keep'
```

**What to do with the edited text is the workbench's decision.** Its canonical
XML is a frozen base plus stored decisions, and no endpoint saves XML. The
edited text must therefore not replace the canonical file. Sensible uses:

- compare it with the loaded text (`changedLines`) and turn the differences
  into proposals or decisions;
- offer it as a download;
- keep it nowhere and use edit mode only to try something out.

Things to know:

- `originalRevision` is a fingerprint of the text you loaded. Store it with a
  proposal to see later which version it was made for.
- Line ends become LF with the first edit. `changed` ignores that.
- **Save** (Ctrl/Cmd+S) in the editor sends a `save` event with the text and
  revision; treat it like the button.
- `discard` goes back to the loaded text, or to the last text confirmed with
  `markSaved`. Marks set for that text come back.
- Loading another text replaces edits without asking. Check `dirty` before
  switching tabs or closing the dialog.

## 8. Validation without the editor

To check many files, or a preview before anyone opens it:

```ts
const { validate } = await import('../oxide/browser.js');
const result = await validate(xml, { schema: rng });
```

The result has the same shape as the Node API and the command-line tool. The
entry has no React and no editor in it (352 KB, gzip 95 KB; import it lazily).
The XPath 2.0 engine and the built-in TEI grammars are separate files, loaded
only when used. A bundler still emits the built-in grammars (about 2.2 MB,
never downloaded unless `'tei_all'` or `'tei_lite'` is asked for). The last
four schemas stay compiled; `clearCache()` frees them. It needs a page: it
does not run in a worker.

To explain a problem in the workbench's own words, use the data each
diagnostic carries (0.12.0) instead of parsing `message`: `code`, `element`,
`parent`, `attribute`, `value` and the complete lists `expectedElements`,
`missingElements`, `expectedAttributes`, `missingAttributes` and
`allowedValues`. The editor's `validation` event has the same fields.
[diagnostics.md](diagnostics.md) lists the codes. For the editor's own wording:

```ts
import { diagnosticText } from '../oxide/browser.js';
diagnosticText(result.diagnostics[0], 'ko'); // or 'en'
```

## Licence

oXide is public under GPL-3.0. Its copyright holder, Hyoung Seok Ham, permits
the workbench to bundle and serve oXide code (the embed build, the host helper
and the validator) without the workbench itself coming under the GPL. This
permission is for the workbench only; anyone else who copies these files has
the GPL. Keep `LICENSE.txt` and `THIRD-PARTY-NOTICES.txt` in `public/oxide/`:
third-party parts have their own licences, which the permission does not
change.

`THIRD-PARTY-NOTICES.txt` (0.11.1) names every package bundled into the
editor and into `browser.js`, with its version, licence, copyright lines and
licence text, and the TEI schema files. All are MIT, except idb-keyval
(Apache-2.0, whose full text is included) and the TEI files (CC BY 3.0 /
BSD-2-Clause, TEI Consortium). The build stops when a bundled package is
missing from it; `npm run generate-notices` writes it again after a
dependency change. `browser.js` bundles fontoxpath, prsc, whynot and
xspattern (MIT): if the workbench ships `browser.js` without `public/oxide/`,
carry the notices file with it.

## Checklist

- [ ] `npm run build` and `scripts/check_public.mjs` pass with `public/oxide/` in place
- [ ] both text tabs load, and the changed lines are marked (the first at line `min + 1`)
- [ ] the project schema is in force: `validation.schemaSource === 'host'`, `checkingLevel === 'full'`
- [ ] light, dark and auto themes; `lowContrast` is empty
- [ ] edit → use text; edit → discard; edit → switch tab asks first
- [ ] the browser's network panel shows no request to another origin from the iframe
