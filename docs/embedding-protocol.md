# oXide embedding protocol — version 1

oXide TEI Editor can run inside an `<iframe>` on another web page (the
**host**). The host gives it a document and, optionally, a schema and
Schematron rules. It then gets the text, change and validation events, and the
user's saves. The two pages talk with `window.postMessage`.

- Protocol name: `oxide-embed`
- Protocol version: **1** (first shipped in oXide 0.10.0; methods, events and
  fields marked _0.11.0_ were added in that release; the `escape` event in
  0.11.1; the data fields of diagnostics in 0.12.0)
- Host helper: `src/embed/host.ts`, built as `dist-lib/embed-host.js` with
  its types in `dist-lib/embed-host.d.ts`. Each is one file without imports
  that can be copied; the package exports them as
  `oxide-tei-editor/embed-host`.
- Example host pages: `examples/embed/` (used by the end-to-end tests)
- Guide for embedding in a host app's own site:
  [embedding-workbench.md](embedding-workbench.md)

## Quick start

```html
<iframe id="editor" src="https://editor.example/?embed=1"></iframe>
<script type="module">
  import { OxideEmbed } from './oxide-embed-host.js';

  const editor = await OxideEmbed.connect(document.getElementById('editor'), {
    appOrigin: 'https://editor.example',
  });
  await editor.load({ text: myXml, name: 'letter.xml', schema: { builtin: 'tei_all' } });
  editor.on('validation', (v) => console.log(v.valid, v.errorCount, v.diagnostics));
  editor.on('save', async ({ revision, text }) => {
    await storeSomewhere(text);
    await editor.markSaved(revision);
  });
</script>
```

`oxideEmbedUrl(appUrl, { lang, view, mode, chrome })` builds the iframe URL.

### A copy on your own site (0.11.0)

`npm run build:embed` writes `dist-embed/`: the editor as static files for a
host to copy into any sub-folder of its own site. Unlike the public site it

- is always in embed mode, with or without `?embed=1`;
- has no service worker, web-app manifest or icons;
- makes no request to another origin: no Google Fonts (fonts come from the
  host with `setTheme`, or from the system), and a stricter
  Content-Security-Policy that also blocks web images in the preview;
- consists of `.html`, `.js`, `.css` and `.txt` files with relative URLs.

It is 33 files, 3.7 MB in all; `tests/embedBuild.test.ts` checks these rules.
`THIRD-PARTY-NOTICES.txt` in it lists the packages bundled into it (0.11.1).

### The slim build (0.11.1)

`npm run build:embed:slim` writes `dist-embed-slim/`: the same build without
the built-in TEI schemas (TEI Lite and TEI All grammars and tables), the AI
demo and the Problems panel, for a host that **always** supplies the schema as
RELAX NG text (23 files, 1.6 MB). With a supplied schema it checks exactly
like the full build. Without one, it checks well-formedness only and says so:
the validation data has `checkingLevel: 'none'`, `schemaId: null` and
`valid: false`, and the status bar says the schema is not in this build. A
`load` with `schema: { builtin }` is answered with `schema-error`. Nothing is
fetched for the parts that were left out.
Same-origin embedding does not weaken storage isolation: the editor neither
reads nor writes the host's `localStorage`, `sessionStorage` or IndexedDB.

## Embed mode

The editor is in embed mode when its URL has `embed=1`. This is decided once,
when the page loads. In embed mode:

- The editor answers only to its **parent window**, and only after the
  handshake (below). Outside embed mode the editor ignores every message.
- **No persistent storage is read or written.** This covers autosave and
  recovery, stored schemas, snippets, preferences (UI language, theme,
  reference checks) and tag-usage statistics. On top of the checks in each
  of those modules, `localStorage`, `sessionStorage` and `indexedDB` are
  replaced by getters that throw. This happens before any other module
  runs (`src/embed/embedBoot.ts`).
- The service worker is not registered, the update notice is not shown and
  the leave-page prompt is off. Unsaved work is the host's concern: it gets
  `dirty` and `change` events.
- Turned off: the file pickers (open, save as, schema and Schematron files),
  the project explorer, new documents, tabs, closing documents, and opening
  dropped files. Dropping a file still cannot make the page navigate away.
- **Save** (menu, Ctrl/Cmd+S) sends a `save` event to the host. Without a
  connected host, Save says so.
- A strip at the top names the origin that controls the editor and says that
  nothing is stored in the browser.

The URL parameters `lang=en|ko` and `view=code|split|preview` apply in embed
mode too. Two more (0.11.0) decide what is shown before the first call:
`mode=view` starts read-only, and `chrome=viewer` starts with the text alone. A document in the URL fragment (`#doc=…`) is ignored there, because
the host supplies documents.

## Messages

Every message is a plain object with this envelope:

```ts
{ protocol: 'oxide-embed', version: 1, type: … }
```

### Handshake

1. The host sends `{ type: 'hello' }` to the iframe, addressed to the editor's
   origin. It repeats this until it gets an answer, because the iframe may
   still be loading. `OxideEmbed.connect` does this.
2. The editor checks that the message comes from its parent and that the
   parent has an addressable origin (`http:` or `https:`). It then **pins**
   that origin and answers with:

   ```ts
   { type: 'ready', appVersion: '0.11.0', methods: [...], events: [...], limits: {...} }
   ```

3. If the `hello` names a version the editor does not support, the editor
   answers `{ type: 'error', code: 'unsupported-version', supported: [1] }`,
   to that origin only, and pins nothing.

After the handshake, the editor ignores messages from any other origin, and
it sends every message to the pinned origin only. It never uses `'*'`. A
second `hello` from the pinned origin gets another `ready`.

### Requests and responses

Host → editor:

```ts
{ type: 'request', id: number, method: string, params?: object }
```

`id` is a whole number from 0 to `Number.MAX_SAFE_INTEGER`, chosen by the
host. It is echoed in the answer.

Editor → host:

```ts
{ type: 'response', id, ok: true, result }
{ type: 'response', id, ok: false, error: { code, message } }
```

| method          | params                                             | result                                    |
| --------------- | -------------------------------------------------- | ----------------------------------------- |
| `load`          | `{ text, name?, schema?, schematron?, readOnly? }` | `{ revision, schemaId }`                  |
| `getText`       | —                                                  | `{ text, revision, dirty }`               |
| `getValidation` | —                                                  | validation data, or `null` while checking |
| `reveal`        | a place, see [below](#reveal)                      | `{ line, column, offset }` (0.11.0)       |
| `setReadOnly`   | `{ readOnly: boolean }`                            | `{}`                                      |
| `setLanguage`   | `{ locale: 'en' \| 'ko' }`                         | `{}`                                      |
| `markSaved`     | `{ revision }` (from `save` or `getDocument`)      | `{ dirty }`                               |
| `getDocument`   | —                                                  | see [below](#viewing-and-editing-0110)    |
| `setMode`       | `{ mode: 'view' \| 'edit', unsaved? }`             | `{ mode, dirty, revision, discarded }`    |
| `setHighlights` | `{ highlights: [...], append? }`                   | `{ applied, ignored }`                    |
| `setChrome`     | `{ preset?, toolbar?, menuBar?, … }`               | the state of every part                   |
| `setTheme`      | `{ mode?, tokens?, fonts? }`                       | `{ mode, applied, ignored, lowContrast }` |

The last five are new in 0.11.0. A host that must also work with 0.10 looks
for them in `ready.methods`.

The `load` parameters:

- `text`: the document.
- `name`: the name to show (default `document.xml`). Path parts and control
  and bidirectional characters are removed.
- `schema`: one of
  - `{ builtin: 'tei_all' | 'tei_lite' }`;
  - `{ relaxng: { text, fileName?, companions?: [{ path, text }] } }`, where
    the companions are the other files of a schema that uses `include` or
    `externalRef`.

  A supplied schema is used **whatever the document's `<?xml-model?>`
  declares**, also after edits that change the declaration. The editor shows
  it as supplied by the page and offers no schema controls (0.11.0).

  Without `schema`, the document's own `<?xml-model?>` declaration decides,
  and TEI Lite is used if there is none. Since 0.11.1 the embedded editor
  loads a built-in schema only when a document needs it, and `load` answers
  once that schema is ready, so the first `validation` event already uses
  it. A host that supplies its schema never downloads TEI Lite. In the slim
  build (above) there are no built-in schemas.

- `schematron`: `{ text, name?, files?: [{ path, text }] }`. These rules run
  on top of the schema. Without it, no extra rules run (the grammar's
  embedded rules still apply).
- `readOnly`.

`load` replaces the editor's document. It does not ask about unsaved
changes, because the host already knows about them from the `dirty` events.
If the schema or the rules cannot be used, nothing changes and the answer is
`schema-error` or `schematron-error`. Schemas and rules are kept in memory
only.

Loads run in the order they were sent. Requests about the document that are
sent after a `load` are answered for the new document, so a host need not wait
for the answer to `load` (0.11.0).

`revision` identifies a text. It is a short hash of the content: equal texts
have equal revisions.

Error codes:

- `bad-request`: a field is missing or has the wrong type.
- `too-large`: over a limit.
- `unknown-method`
- `unsupported-version`
- `schema-error`
- `schematron-error`
- `unknown-revision`: `markSaved` for a text that was not handed over, was
  already confirmed, or is older than the last 16.
- `no-document`
- `not-found`: `reveal` for an `xml:id` no element has (0.11.0).
- `failed`: anything else.

### Reveal

`reveal` takes exactly one target:

- `{ line, column? }`: 1-based. A line past the end means the last one.
- `{ xmlId }` (0.11.0): the start tag of the element with this `xml:id`.
- `{ range: { from, to } }` (0.11.0): a character range.

Options (0.11.0): `select` selects the target (the rest of the line, the start
tag, or the range) instead of only putting the caret there. `focus: false`
leaves the keyboard focus where it is. The answer is the place the caret went
to.

**Offsets** count UTF-16 code units (JavaScript string indexes) from 0 in the
text that `getText` and `getDocument` return, and the end of a range is
exclusive. A text loaded with CRLF line ends keeps them until the first edit;
from then on every line end is LF.

### Viewing and editing (0.11.0)

`setMode({ mode, unsaved })` switches between `view` (read-only) and `edit` at
any time. `unsaved` says what happens to edits: `keep` (the default) leaves
the text as it is, and `discard` puts the original back, meaning the text of
the last `load`, or of the last save the host confirmed with `markSaved`.
`setReadOnly` still works and is the same switch. The strip at the top shows
the mode and whether there are edits.

`getDocument` answers with

```ts
{
  (text,
    revision,
    originalRevision, // fingerprint of the text the host loaded
    changed, // the text differs from it (CRLF or LF does not matter)
    dirty, // edits the host has not confirmed with markSaved
    mode,
    name);
}
```

oXide never saves. A host with a button of its own takes the text with
`getDocument`, stores it, and confirms it with `markSaved(revision)`, just as
it does after a `save` event.

### Highlights (0.11.0)

```ts
setHighlights({
  highlights: [
    { style: 'changed', lines: [12, 40] },
    { style: 'info', lineRanges: [{ from: 50, to: 60 }] },
    { style: 'warning', ranges: [{ from: 1200, to: 1210 }] },
  ],
});
```

- Styles: `changed`, `added`, `removed`, `info`, `warning`, `current`. Their
  colours are theme tokens.
- `lines` and `lineRanges` (1-based, both ends included) mark whole lines;
  `ranges` mark characters.
- Each call replaces all marks. `append: true` adds to them, and an empty list
  clears them.
- `applied` and `ignored` count the entries; those outside the text and empty
  ranges are ignored.
- `load` clears the marks. While the user types, they move with the text. When
  edits are discarded, the marks of the original text come back.

### Chrome (0.11.0)

The parts are `toolbar`, `menuBar`, `statusBar`, `breadcrumb`, `rightPanel` and
`banner`, each `true` or `false`; parts not named stay as they are. `preset` is
applied first: `full` shows everything, `viewer` only the text and the line
numbers. Example: `{ preset: 'viewer', statusBar: true }`.

`banner` is the strip naming the page that controls the editor. Only a page of
the **same origin** can hide it. For any other host it stays, and the answer
says so.

### Theme (0.11.0)

```ts
setTheme({
  mode: 'dark',
  tokens: { background: '#151d1a', text: '#e6ece8', primary: '#8fe0c2' },
  fonts: { ui: ['Pretendard', 'system-ui'], code: ['ui-monospace', 'Menlo'] },
});
```

- Each call describes the **whole** theme: a token that is not named goes back
  to oXide's own colour for the mode. Without `mode`, the mode stays.
- A colour is `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` or
  `hsl()`/`hsla()` with plain numbers. Anything else is a `bad-request`: colour
  names, `var()`, `calc()`, `url()`. The value is parsed to numbers and
  written out again, so none of the host's text reaches a style sheet.
- A font is a family name made of letters, digits, spaces, `-` and `_`. A web
  font has to be loaded inside the iframe; a same-origin host can do that with
  the helper's `linkFontStylesheet(iframe, href)`.
- Unknown tokens are ignored and listed in `ignored`.
- `lowContrast` lists the text/background pairs that this theme touches and
  that fall below 4.5:1 (WCAG AA), as `{ foreground, background, ratio }`.
  The theme is applied all the same.
- After `setTheme`, the user's own light/dark switch is off.

| token                                                                                                                   | colours                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background`                                                                                                            | the text area, dialogs                                                                                                                                    |
| `surface`                                                                                                               | toolbar, panels, status bar, line-number column                                                                                                           |
| `text`, `textSecondary`                                                                                                 | text and secondary text; hover shades and the active line are derived from `text`                                                                         |
| `border`                                                                                                                | lines between areas                                                                                                                                       |
| `primary`, `primaryHover`, `onPrimary`                                                                                  | buttons and accents, and the text on them; without `onPrimary`, black or white is chosen by contrast; focus ring and selection are derived from `primary` |
| `error`, `warning`, `success`                                                                                           | messages and marks                                                                                                                                        |
| `cursor`, `selection`, `activeLine`, `lineNumber`                                                                       | the text area                                                                                                                                             |
| `syntaxTag`, `syntaxAttribute`, `syntaxValue`, `syntaxComment`, `syntaxBracket`                                         | the XML colours                                                                                                                                           |
| `changed`, `added`, `removed`, `info`, `current`                                                                        | the edge of a highlight (for the style `warning`: the token `warning`)                                                                                    |
| `changedBackground`, `addedBackground`, `removedBackground`, `infoBackground`, `warningBackground`, `currentBackground` | the background of a highlight                                                                                                                             |

### Events

Editor → host:

```ts
{ type: 'event', event: string, data: object }
```

| event        | data                                | when                                                       |
| ------------ | ----------------------------------- | ---------------------------------------------------------- |
| `change`     | `{ revision, text, length, dirty }` | the text changed (debounced, 300 ms)                       |
| `dirty`      | `{ dirty, revision }`               | the unsaved-changes flag flipped                           |
| `validation` | validation data                     | a check of the current text finished (debounced, 300 ms)   |
| `save`       | `{ revision, text, name }`          | the user pressed Save; store `text`, then call `markSaved` |
| `cursor`     | a place, see below (0.11.0)         | the caret or the selection moved (debounced, 150 ms)       |
| `click`      | a place + `highlights` (0.11.0)     | a plain click in the text, not a drag that selected        |
| `escape`     | `{}` (0.11.1)                       | Escape that nothing in the editor used, see below          |

The data of `cursor` and `click`:

```ts
{
  revision,                   // the text the numbers are for
  line, column, offset,       // 1-based, 1-based, 0-based
  selection: { from, to },    // offsets; from === to: nothing selected
  element: { name, xmlId },   // the innermost element, or null outside the root
  path: [{ name, xmlId }, …], // from the root down to `element`
  highlights: ['changed', …], // click only: the marks at this place
}
```

`xmlId` is `null` for an element without `xml:id`.

`escape` (0.11.1): the user pressed Escape in the editor and nothing in the
editor used it — no dialog, menu, completion list, search field or tag menu
was open, no input method was composing, and no modifier was held. A host
that shows the editor in a dialog or an overlay can close it on this event,
as it would on its own Escape. An Escape that closes a completion list is not
sent; the next one is. With the host helper: `editor.on('escape', …)`. A
0.11.0 editor never sends it; look for it in `ready.events`.

`markSaved(revision)` marks the document clean only if its text is still the
one that was saved. If the user typed on in the meantime, it stays dirty, and
the answer says so.

### Validation data

This has the same shape as a document in the `oxide-validate` JSON report
(v0.9.0):

```ts
{
  revision, schemaId,
  schemaSource,     // 0.11.0: 'host' | 'declared' | 'default' | 'user'
  valid,            // no problem AND checked at the full level
  wellFormed,
  checkingLevel,    // 'full' | 'limited' | 'basic' | 'none'
  errorCount, warningCount, referenceWarningCount, skippedChecks,
  diagnostics: [{ severity, source, message, line, column,
                  endLine?, endColumn?, notice?, checks?,
                  // 0.12.0:
                  code?, element?, parent?, otherElement?, attribute?, value?,
                  expectedElements?, missingElements?, expectedAttributes?,
                  missingAttributes?, allowedValues?, allowedValuesOpen? }]
}
```

The fields added in 0.12.0 say as data what `message` says as text: a stable
`code`, the names involved, and the complete lists of what the schema allows
at that place. [diagnostics.md](diagnostics.md) describes them. An older
editor does not send them, and codes can be added, so fall back to `message`.
The lists make the event larger: about 2 KB for each misplaced element in a
TEI paragraph.

`source` is one of `well-formedness`, `relaxng`, `schematron`, `reference`
or `checker`.

## Limits

Requests over a limit are answered with `too-large`; nothing is loaded. The
`ready` message lists the limits.

| limit                   | value                                             |
| ----------------------- | ------------------------------------------------- |
| `maxDocumentChars`      | 5,000,000 characters (UTF-16 code units)          |
| `maxNameChars`          | 255                                               |
| `maxSchemaChars`        | 12,000,000, the main file and companions together |
| `maxSchematronChars`    | 5,000,000, the rules and included files together  |
| `maxFiles`              | 256 companion or included files                   |
| `maxPathChars`          | 1,024                                             |
| `maxLine` / `maxColumn` | 10,000,000 / 1,000,000                            |
| `maxIdChars`            | 1,024 (`reveal` by `xml:id`)                      |
| `maxHighlightSets`      | 64 entries in one `setHighlights`                 |
| `maxHighlightItems`     | 20,000 lines and ranges, appended ones included   |
| `maxThemeTokens`        | 64                                                |
| `maxTokenNameChars`     | 64                                                |
| `maxFontFamilies`       | 8 in each list                                    |
| `maxFontNameChars`      | 64                                                |

A `markSaved` revision is at most 64 characters.

## Compatibility rule

- Within a protocol version, new **optional** fields, new methods and new
  events can be added. Each side must ignore fields, events and message types
  it does not know. A method the editor does not know gets
  `unknown-method`, so a host can probe for one.
- Anything else is a **breaking** change and gets a new version number:
  removing or renaming something, changing a type or meaning, making a field
  required, or lowering a limit. The `hello` says which version the host
  speaks. The editor answers `ready` only for a version it supports, and
  otherwise lists the versions it does support.

## Threat model

Everything that arrives through the new entry points is treated as hostile:
another web page (embedding), a link someone was sent (launch URLs), or a
file from the operating system (file handlers). The table lists each claim
and the test that covers it.

| #   | Claim                                                                                                                                                                                                                             | Tests                                                                                                                                                                                                                                                                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A message from anything but the parent window is ignored, and so is a message from another origin once one is pinned.                                                                                                             | `tests/embedChannel.test.ts`: "ignores messages whose source is not the parent", "after pinning, …"; `tests/embedController.test.tsx`: "ignores a host on another origin…"; e2e `embedding.spec.ts`: "a message from a frame that is not the parent is ignored" (a real sibling frame, with a positive control) |
| 2   | Nothing is answered before the handshake. Opaque (`null`) and non-http origins are never pinned.                                                                                                                                  | `embedChannel.test.ts`: "answers no request…", "never pins an opaque…"                                                                                                                                                                                                                                          |
| 3   | No message is ever sent with target origin `'*'`.                                                                                                                                                                                 | `embedChannel.test.ts`: "every message it ever sends targets the pinned origin", "a postMessage that throws… is not retried with '\*'"; `embedController.test.tsx` (all events); `embedHost.test.ts` (the helper's hello and requests)                                                                          |
| 4   | Malformed input is ignored or refused with an error code, and never throws. Oversized input is refused with `too-large`.                                                                                                          | `embedProtocol.test.ts` (3,000-value fuzz of the classifier and of every method's parameters, hostile proxies and getters, every limit); e2e "oversized and malformed requests are refused; junk is ignored"                                                                                                    |
| 5   | In embed mode, nothing stored by any session can be read, and nothing is written.                                                                                                                                                 | `embedStorage.test.ts` (each storage module with `idb-keyval` and `localStorage` spied; the lock); e2e "same origin, lock defeated: the app itself touches no storage API" (counts every call to the storage APIs) and "across sites: the storage APIs are locked and never called"                             |
| 6   | The host gets back only what it supplied or what the user typed: one document, no other tabs, no recovery.                                                                                                                        | `embedController.test.tsx`: "load: opens the host document, closes the others"; the app-level switches are described under "Embed mode"                                                                                                                                                                         |
| 7   | A document in a link cannot inject markup or run script, and opening it makes no network request.                                                                                                                                 | e2e `launch.spec.ts`: "fragment content cannot inject markup or make requests" (hostile text and name; every request is recorded and none goes beyond the app's own assets). A link never opens the preview by itself: `launchHandling.test.tsx` "a link never opens the preview by itself"                     |
| 8   | A link never replaces, closes or saves over an open document. It opens a new, unsaved tab that autosave, recovery and the leave-page prompt cover.                                                                                | e2e "a link never replaces or closes an open dirty document" (also a link pasted into the running app); `launchHandling.test.tsx` "a linked document opens in a new dirty tab beside an unsaved one"                                                                                                            |
| 9   | A damaged or oversized link opens nothing and says so. Decompression stops at 2 MiB (bomb guard).                                                                                                                                 | `launch.test.ts` "a decompression bomb stops at the limit", "damaged, unknown-version and oversized fragments are refused"; e2e "a damaged or oversized link opens nothing and says so"                                                                                                                         |
| 10  | URL parameters are read from fixed lists and number ranges. Unknown parameters are ignored. No parameter is used as a URL, as HTML or as code.                                                                                    | `launch.test.ts` "parseLaunchParams…"; e2e "parameters: language (not remembered), view, place; junk ignored"                                                                                                                                                                                                   |
| 11  | Files from the OS go through the normal open path: deduplication, the "use as schema?" question, saving in place. Directories are skipped, at most 50 files are opened per launch, and browsers without `launchQueue` do nothing. | `launch.test.ts` "files from the OS…"; e2e "launched files open through the normal open path…" (a fake `launchQueue` with real OPFS handles)                                                                                                                                                                    |
| 12  | Names that come from outside are shown as text, with no path parts and no control, bidirectional or zero-width characters.                                                                                                        | `launch.test.ts` "safeDocumentName…", "the name is sanitised…"                                                                                                                                                                                                                                                  |
| 13  | A theme cannot carry CSS: colours and font names pass a strict whitelist and are written out again from parsed values (0.11.0).                                                                                                   | `tests/embedTheme.test.ts`; `embedProtocol.test.ts` (the 0.11.0 cases)                                                                                                                                                                                                                                          |
| 14  | A host on another origin cannot hide the strip that names it (0.11.0).                                                                                                                                                            | `embedController.test.tsx` "setChrome…", "bannerMayBeHidden…"; e2e `workbenchEmbed.spec.ts` "chrome: each part by itself…", from a second origin                                                                                                                                                                |
| 15  | An editor of the host's own origin leaves the host's storage alone (0.11.0).                                                                                                                                                      | e2e `workbenchEmbed.spec.ts` "a same-origin editor neither reads nor writes the host page’s storage" (counts every storage call in the frame)                                                                                                                                                                   |

Not defended:

- A host that is malicious towards **its own** user. It controls the page
  around the editor anyway.
- Clickjacking of the embedded editor. It has no privileged action: storage,
  files and the workspace are off.
- A link's text is visible to anyone who has the link. "Copy link" says so.
  The fragment is never sent to a server by the browser, but it does stay in
  the browser history of the person who opens the link until the editor
  removes it from the address bar.
- Framing of the **normal** app (without `embed=1`). This is unchanged from
  earlier versions. GitHub Pages cannot send `frame-ancestors` or
  `X-Frame-Options`, and a `<meta>` CSP cannot set them. A framed normal
  copy ignores every message. Browsers that partition third-party storage
  (current Chrome, Edge, Firefox and Safari) give a copy framed by another
  site its own empty storage, not the user's. A deployment that can set
  response headers should send `frame-ancestors` for pages other than
  `?embed=1`.

The Content Security Policy is unchanged (`script-src 'self'`; `connect-src`
not widened). No schema or document is ever fetched at run time.

## Launch by URL

| parameter                   | effect                                                                           |
| --------------------------- | -------------------------------------------------------------------------------- |
| `schema=tei_all\|tei_lite`  | the schema of the linked document, or of the untouched start-up document         |
| `lang=en\|ko`               | the UI language for this page (not remembered)                                   |
| `view=code\|split\|preview` | the view (`preview` is ignored when the link carries a document)                 |
| `line=N&col=M`              | the place to show                                                                |
| `embed=1`                   | embed mode                                                                       |
| `#doc=1.<data>&name=<name>` | a document: raw DEFLATE, base64url; at most 64 KiB of fragment and 2 MiB of text |

The applied parameters and the fragment are removed from the address bar
afterwards, so that a reload does not open the document a second time.
"Copy link to this document" (File menu or command palette) is offered when
the document fits.

Offline, the service worker answers every navigation with the cached app,
whatever the query string or fragment, so links work offline too
(`e2e/offline.spec.ts`). A linked document is an ordinary unsaved tab:
autosave, recovery and the leave-page prompt cover it.

## Opening files from the operating system

The web app manifest declares `file_handlers` for `.xml`, `.tei`, `.rng` and
`.sch`. Once the app is installed (Chromium browsers), "Open with" and
double-click hand the files to the editor through `window.launchQueue`.

`launch_handler` is `{"client_mode": ["focus-existing", "auto"]}`. A file
opened while the app is running goes to the existing window, so its tabs and
unsaved work stay where they are. The new files open as extra tabs.

Not covered by automated tests: the installed app itself, meaning the
operating system's "Open with" entry, double-click, and the real
`launchQueue` delivery with `focus-existing`. The tests use a fake
`launchQueue` with the same interface, filled with real file-system handles.
