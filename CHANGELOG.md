# Changelog

All notable changes to this project will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.12.1] - 2026-12-26 — Storage of its own

A browser gives storage to an origin, not to a path, and other apps are
published next to oXide on `naspatterns.github.io`. The editor kept its
autosaves, uploaded schemas and snippets in the default database of a common
library, which another app could open, or clear, without knowing. They now have
a database of their own. Existing data is carried over; nothing else changes
for a user. Register of every name, and the details:
[docs/storage.md](docs/storage.md).

### Changed

- **Own IndexedDB database `oxide-tei:data`** instead of idb-keyval's shared
  `keyval-store`. At every start the app's records are carried over: copied,
  read back and compared, and only then removed from the old database. The app
  asks for its own keys only; other keys, and the old database itself, are left
  alone, and none is created where there was none. It is safe to interrupt, and
  safe with several tabs.
- **A tab of v0.12.0 that is still open** goes on using the old database. Its
  unsaved documents stay there while it is alive and are found by the next
  start after it is gone. A schema or snippet it adds appears at the next start
  of the new version; one it deletes after the move has to be deleted again.
- **Settings are written under one prefix**, `oxide-tei:` (theme, language,
  pointer checks, tag usage). The former keys are read once and left in place.
- The service worker treats a cache as its own only when a digit follows
  `oxide-tei-v`, so that `oxide-tei-viewer`, say, would be another app's.

### Unchanged on purpose

- `oxide-storage-journal`, the liveness channel and the autosave locks keep
  their names: tabs of the old and the new version find each other through them.
- Embed mode uses no storage and carries nothing over.

### Tests

- `storageNames.test.ts` reads the syntax tree of every source file: a storage
  API outside `src/storage/`, a library call without our store, `clear()`, a
  walk over storage, or a name missing from the register fails.
- `legacyStore.test.ts` runs the move against a real IndexedDB implementation
  (new dev dependency `fake-indexeddb`); `storageMove.spec.ts` and a new case in
  `offline.spec.ts` do so in the browser, next to other apps' data.

## [0.12.0] - 2026-12-26 — Diagnostics as data

For programs that use the validator: each diagnostic now says as data what its
message says as text. And a fix for the service worker, which deleted the
offline caches of other apps on the same origin. The editor itself looks and
behaves as before; all messages, their order and their positions are unchanged
(the 155-case snapshot, references off and on, and 81 CLI outputs are
identical apart from the new fields and the version). The embedding protocol
stays at **version 1**, the JSON report at `"version": 1`.

### Fixed

- **An update deleted other apps' caches.** Cache Storage is shared by every
  page of an origin (`naspatterns.github.io` serves more than oXide), and on
  activation the service worker removed every cache it did not want to keep.
  It now deletes only caches whose name starts with `oxide-tei-v`, which
  covers every name oXide has ever used. Looking up a file had the same
  fault: `caches.match()` could answer from another app's cache; only oXide's
  own caches are searched now. The fix works from this update on, since the
  clean-up runs in the new worker.

### Added

- **Data fields on every diagnostic**, all optional: `code` (30 stable kinds),
  `element`, `parent`, `otherElement`, `attribute`, `value`, and the lists
  `expectedElements`, `missingElements`, `expectedAttributes`,
  `missingAttributes`, `allowedValues` (with `allowedValuesOpen`). The lists
  are complete where the message stops after a few names. Names are written as
  in the document, with its prefixes. Reference:
  [docs/diagnostics.md](docs/diagnostics.md).
  - In the Node library, the browser validator, the protocol's `validation`
    data and the CLI's JSON report (schema updated).
  - SARIF results carry `code`, `element`, `parent` and `attribute` in
    `properties`; `ruleId` is as before.
- **`diagnosticText(diagnostic, 'ko' | 'en')`** in `oxide-tei-editor/browser`:
  the editor's Korean or English wording of a diagnostic.

### Sizes

- `browser.js` 330 → 352 KB (gzip 89 → 95): the Korean and English diagnostic
  texts with their rules, and the reader of the complete lists.
- Main chunk of the normal app 456.4 → 459.4 KB (gzip 141.1 → 142.2): the
  codes and names, which are made where the engine finds a problem. The reader
  of the lists is not in it. `EmbedController` chunk 30.9 → 34.4 KB.
- A validation result with many misplaced elements is much longer as JSON:
  1,000 misplaced elements in TEI paragraphs 0.2 → 2.2 MB. In memory the
  diagnostics share their lists.

## [0.11.1] - 2026-12-25 — Embed polish

Four leftovers of the embed work. The normal app (`npm run build` → `dist/`)
behaves as before: every change is limited to embed mode, the embed build
configs, the build checks and the documentation. The embedding protocol stays
at **version 1** (one event added), and the validator is unchanged (the
diagnostics of the 155-case snapshot are identical).

### Added

- **`escape` event** — Escape pressed in the embedded editor reaches the host
  when nothing in the editor used it: no dialog, menu, completion list, search
  field or tag menu open, no input method composing, no modifier. Host helper:
  `editor.on('escape', …)`. The example dialog (`examples/embed/index.html`)
  now closes on Escape from inside the editor. The search field and the wrap
  dialog now mark the Escape they use as used.
- **Slim embed build** — `npm run build:embed:slim` → `dist-embed-slim/`
  (23 files, 1.6 MB; the full embed build is 33 files, 3.7 MB), for hosts
  that always supply the schema: no built-in TEI schemas (grammars and
  tables), no AI demo, no Problems panel. Without a supplied schema it checks
  well-formedness only and says so (`checkingLevel: 'none'`, status bar "TEI
  Lite is not in this build"); `load` with a built-in schema answers
  `schema-error`. It never tries to fetch what was left out.
- **Third-party notices for everything bundled** —
  `THIRD-PARTY-NOTICES.txt` now lists every npm package bundled into
  `dist/`, `dist-embed/` and `dist-lib/browser.js` (28 + 4: React,
  CodeMirror, idb-keyval, fontoxpath and their dependencies) with version,
  licence, copyright lines and the licence texts, grouped, plus the TEI
  schema files. Written by `npm run generate-notices` from the modules Rollup
  actually bundles; every build stops when a bundled package is missing from
  the file.

### Changed

- **The embedded editor no longer loads TEI Lite at start-up.** A built-in
  schema is loaded only when a document needs one; a host that supplies its
  schema never downloads it (first load of the example: 14 files,
  1,791,547 bytes → 13 files, 1,505,512 bytes). `load` without a schema now
  answers once the built-in schema it needs is ready, so the first
  `validation` event already uses it. The status bar shows no "not loaded"
  state in between.

## [0.11.0] - 2026-12-22 — A text view for other apps

A host app can now serve the editor from its own site and use it as a viewer
for its XML: mark lines, follow clicks, jump to an element, switch to editing
and back, and apply its own colours. The validator is also available to web
pages without the editor. The first host is the TSP workbench
([docs/embedding-workbench.md](docs/embedding-workbench.md)).

The embedding protocol stays at **version 1**: everything is added, and the
v0.10.0 embedding tests pass unchanged. The normal app behaves as before, and
the validator is unchanged (the diagnostics of the 155-case snapshot are
identical, references off and on).

### Added

- **An embed build to copy** — `npm run build:embed` → `dist-embed/` (33 files,
  3.7 MB): relative URLs, always in embed mode, no service worker, manifest or
  icons, no request to another origin (no Google Fonts, stricter CSP), only
  `.html`, `.js`, `.css` and `.txt` files. The same source gives the same files.
- **Protocol: viewing** — `reveal` also takes an `xml:id` or a character range,
  can select the target, and answers with the place. `setHighlights` marks
  lines and ranges in six fixed styles. `setChrome` hides the toolbar, menu
  bar, status bar, breadcrumb, right panel and controller strip one by one
  (preset `viewer`: text and line numbers); only a host of the same origin can
  hide the strip that names it. New events `cursor` and `click` carry line,
  column, offset, the enclosing element, its `xml:id` and its ancestors.
- **Protocol: view ↔ edit** — `setMode` switches at any time and keeps or
  discards unsaved edits. `getDocument` returns the text, whether it differs
  from the loaded one, and the fingerprint of the loaded text. `markSaved`
  also confirms a text taken with `getDocument`.
- **Protocol: theme** — `setTheme` sets light/dark, 31 colour tokens and font
  names. Values are parsed and written out again; nothing else gets into a
  style sheet. The answer lists unknown tokens and text/background pairs under
  4.5:1.
- **`oxide-tei-editor/browser`** (`dist-lib/browser.js`) — `validate(xml,
  { schema, schematron, references })` for web pages, with the results of the
  Node library and without React, CodeMirror, jsdom, storage or network
  (330 KB, gzip 89). Compiled schemas are kept; the XPath 2.0 engine and the
  built-in grammars are lazy files.
- `dist-lib/embed-host.d.ts` and `dist-lib/browser.d.ts`: one self-contained
  type file next to each script, for hosts that copy the files. The helper has
  a typed method for every call, and `linkFontStylesheet`.
- `examples/embed/`: a host app's XML dialog, and a page with the validator
  alone. The v0.10.0 example is `basic.html`.

### Changed

- **A schema supplied by the host is shown as such.** It already won over the
  document's `xml-model`; now the status bar says that the page supplied it,
  no schema controls are offered, tests pin that edits to the declaration do
  not change it, and `validation` data has a `schemaSource`.
- Loads run one after the other, and requests sent after a `load` are answered
  for the new document.
- An embedded read-only editor no longer opens the wrap-tag menu or the
  character palette.
- Colours that were written into single style rules are now variables, so that
  a theme reaches them. The look is unchanged.
- Main chunk 452.88 → 455.92 KB (gzip 140.62 → 141.60). `embed-host.js`
  13 → 25 KB.

## [0.10.1] - 2026-12-18 — The whole interface in Korean, and four leftovers

The interface is now fully translated (English and Korean), and four defects
left from v0.8.0–v0.10.0 are fixed. The validator, the library, the
`oxide-validate` CLI and the embedding protocol are unchanged: their messages
stay English, and the CLI output on the committed fixtures is byte-identical
in all three formats (only the tool version in JSON/SARIF changed). The
diagnostics of the 155-case snapshot are identical (references off and on).

### Changed

- **Every user-visible string goes through the message table** — menus,
  toolbar, dialogs, panels, status bar, Problems panel, outline, preview
  labels, command palette, tab bar, toasts, file explorer, snippets and
  character palette, AI demo panel, CodeMirror's search/lint/fold panels.
  557 new keys (643 in all), each with parameters instead of string
  concatenation. The Korean table has a glossary at the top.
- **Validator messages are shown in the UI language.** The engine keeps
  English; the UI recognises each message shape and re-renders it, but only
  when the English rendering gives back the original exactly — anything
  else (Schematron rule text, the browser's XML parser errors) is shown
  unchanged. Grouping keys and the problem report are not affected.
- **Switching the language needs no reload**: open dialogs, the status bar,
  CodeMirror's panels and the lint tooltips, and `<html lang>` follow at once.
- **The Korean table is a lazy chunk** (48.58 KB, gzip 14.15), precached by
  the service worker and loaded before the first render when Korean is
  chosen, so a reload never shows English first. Main chunk 416.85 →
  452.88 KB (gzip 133.28 → 140.62): the English text of the whole UI moved
  into one table.

### Fixed

- **First keystrokes lost when a lazy dialog opened** (character palette,
  snippets, command palette). Typing right after the shortcut went into the
  document (reproduced: Cmd+K then "save" ended up in the text). The dialog
  chunks are now preloaded when the browser is idle, and while one is still
  loading a placeholder dialog holds focus and passes what was typed to the
  real dialog's search field; Escape closes it.
- **A schema removed right before a reload came back** (reproduced: the
  IndexedDB transaction is aborted by the reload). Removals, and snippet
  creation, editing and deletion, are first written to a small journal in
  `localStorage` and replayed on the next start. Storing a newly added
  schema (it can be megabytes) is not journalled: the status bar shows
  "Saving to this browser…" until it has committed, and the page asks
  before it is closed or reloaded meanwhile.
- **Schematron in Node** (library and CLI) was slow on large documents. The
  `xpath` package sorted node-sets through jsdom's `compareDocumentPosition`;
  the Node platform now gives it document order from one numbering walk (it
  falls back to the package's own code for anything unusual). Embedded TEI
  rules on a 20,000-paragraph document: 7.1 → 3.5 s wall time for the CLI
  (grammar only: 1.1 s, unchanged). A Schematron rule that fires on such a
  document took minutes, because locating each finding iterated jsdom's
  live element list (quadratic): now a tree walk — 8,000 paragraphs with
  83 findings 9.3 → 0.9 s, 20,000 with 207 findings over 4.5 min → 1.4 s.
  The browser uses the same code; results are identical.
- `scripts/serveEmbedExample.mjs` imported `esbuild`, which is only a
  transitive dependency: it now bundles the host helper with Vite.
- The embed example (`examples/embed/`) defaults to the local build
  (`http://localhost:4173/`) when it is itself served from localhost.

## [0.10.0] - 2026-12-18 — Embedding, links and opening files from the system

Three new ways in: other web pages can embed the editor, a link can carry a
document, and the installed app can open files from the operating system.
Each treats what arrives as hostile; the threat model and the test for each
claim are in [docs/embedding-protocol.md](docs/embedding-protocol.md). The
normal app behaves as before (the existing 98 browser tests pass unchanged and
the diagnostics of the 155-case snapshot are identical). Main chunk 407.99 →
416.85 KB (gzip 130.05 → 133.27); the embed and launch code that is not needed
at start-up is in lazy chunks (EmbedController 10.95 KB, launchRuntime
3.74 KB, hostDocument 1.01 KB), all precached by the service worker.

### Added

- **Embedding protocol, version 1** (`?embed=1`, `window.postMessage`):
  handshake (`hello` → `ready` with the app version, methods, events and
  limits; an unsupported version gets an `error` naming the supported ones),
  methods `load` (text, name, built-in schema or RELAX NG text with its
  included files, Schematron with its included files, read-only), `getText`,
  `getValidation`, `reveal`, `setReadOnly`, `setLanguage`, `markSaved`;
  events `change` and `validation` (debounced 300 ms), `dirty`, `save`.
  Validation data has the shape of a document in the v0.9.0 JSON report,
  checking level included, plus the revision it is for. Documented limits
  (5,000,000-character document, 12,000,000 for a schema with its files,
  256 files, …) and a compatibility rule (additions within a version; any
  breaking change bumps it).
- **Embed mode**: answers only its parent window, only after the handshake;
  pins the parent's origin and addresses every message to it (never `'*'`);
  opaque (`null`) origins are not supported. No persistent storage is read
  or written — autosave/recovery, stored schemas, snippets, preferences,
  tag statistics are off, and `localStorage` / `sessionStorage` /
  `indexedDB` are locked before any other module runs. File pickers, the
  project explorer, tabs, new/close document commands, the update notice,
  the service worker registration and the leave-page prompt are off; Save
  hands the text to the host. A strip names the controlling origin.
- **Host helper** `src/embed/host.ts` → `dist-lib/embed-host.js` (+
  `dist-lib/types/embed/host.d.ts`, export `./embed-host`): typed,
  dependency-free; `OxideEmbed.connect` (repeats `hello` until the frame
  answers, checks source and origin of every message), promise-returning
  methods with timeouts, `on(event)`; `oxideEmbedUrl`.
- **Example host page** `examples/embed/` (served from a second origin by
  `scripts/serveEmbedExample.mjs` in the end-to-end tests).
- **Launch by URL**: `schema`, `lang` (this visit only), `view`, `line` /
  `col`, `embed`; unknown parameters ignored; applied parameters removed
  from the address afterwards. A document in the fragment
  (`#doc=1.<raw DEFLATE, base64url>&name=…`, at most 64 KiB of fragment and
  2 MiB of text — decompression stops at the limit) opens as a **new
  unsaved tab** through the normal open path; it never replaces or closes
  an open document, and a link that carries a document cannot open the
  preview (which would load the document's images). Links pasted into the
  running app's address bar work too. **File › Copy Link to This Document**
  (also in the command palette) when the document fits, with a notice that
  the link contains the text.
- **Opening files from the system** (installed app, Chromium):
  `file_handlers` for `.xml`, `.tei`, `.rng`, `.sch` and
  `launch_handler: focus-existing` in the manifest; `launchQueue` files go
  through the normal open path (an open file is switched to, a `.rng` gets
  the "use as schema?" question, Save writes back), several per launch (at
  most 50), directories skipped; browsers without `launchQueue` do nothing.
- Read-only editor mode (used by the host's `setReadOnly`): edits are
  dropped and the editor is marked `aria-readonly`.

### Changed

- `src/core/result.ts`: the diagnostic / result shaping of the v0.9.0 API
  moved out of `api.ts` so the editor can use it without the Node code.
- Names that come from outside (links, the host) are shown without path
  parts, control, bidirectional or zero-width characters (`safeName.ts`).
- Schematron includes are looked up by own entries only.
- `setPreference(key, value, { persist: false })` and
  `setLocale(locale, { persist: false })` for values that apply to one visit.

### Tests

New unit tests: embedProtocol (fuzz of 3,000 random messages and parameter
sets, prototype pollution, every limit), embedChannel, embedHost,
embedController, embedStorage, embedRuntime, launch, launchHandling,
readOnlyEditor. New end-to-end tests: `embedding.spec.ts` (7: the example host
on a second origin — handshake, load, validation and change events, Save
through the host, reveal, read-only, language, oversized and malformed
requests, a message from a non-parent frame, storage isolation on the same
origin and across sites), `launch.spec.ts` (7: fragment documents, hostile
content and names with every request recorded, dirty documents never
replaced, damaged and oversized links, parameters, Copy link round trip, a
fake `launchQueue` with real file handles), and an offline test for URLs
with parameters and `embed=1`.

Not testable without installing the app: the operating system's "Open with"
and the real `launchQueue` delivery with `focus-existing`.

## [0.9.0] - 2026-12-18 — The validator outside the editor

The editor's checks — RELAX NG grammar, embedded and extra Schematron,
reference warnings — now run in Node.js as a library and as a command-line
tool, `oxide-validate`, with the same diagnostics. The web application
behaves as before; its main chunk grows by 0.19 KB (407.80 → 407.99 KB,
gzip 129.70 → 130.05) and it contains none of the Node-only code.

### Added

- **`oxide-validate`** (`npm run build:lib` → `dist-lib/cli.js`): files,
  folders (every `.xml` / `.tei` below them) and glob patterns (`*`, `**`,
  `?`, `[…]`, `{a,b}`, expanded by the tool so they work in every shell).
  `--schema tei_all|tei_lite|file.rng` (default: each document's own
  `<?xml-model?>`, read from disk relative to the document; the official TEI
  URLs mean the built-ins; other absolute URLs are never fetched; nothing
  declared → TEI Lite, reported as assumed), `--schematron` (repeatable;
  includes read relative to the rule set), `--no-embedded-rules`,
  `--references` / `--no-references`, `--format text|json|sarif`,
  `--output`, `--quiet`, `--max-warnings`, `--min-level`, `--help`,
  `--version`. Exit status: 0 valid; 1 problems; 2 usage or I/O error; 3 no
  problem but a file checked below `--min-level` (default `full`); 2 wins
  over 1, 1 over 3.
- **Report formats**: text (`path:line:column: severity: message [source]`),
  JSON (versioned: `schemas/oxide-validate-report-1.schema.json`,
  `"version": 1`) and SARIF 2.1.0 (rules = diagnostic sources; validated
  against the official OASIS schema in the tests).
- **Library** (`dist-lib/index.js` + `dist-lib/types/`; `exports`, `types`
  and `bin` in package.json, still `"private": true`): `loadBuiltinSchema`,
  `loadRelaxNgSchema` (included files through a caller's resolver),
  `loadSchematron` (with includes), `validateDocument`, `validateFiles`
  (per-file schema selection as in the Problems panel), `validatePaths`,
  `diskFileResolver`, `decodeXml`. Each diagnostic carries severity,
  message, line, column (UTF-16 code units), end, `source`
  (`well-formedness` / `relaxng` / `schematron` / `reference` / `checker`)
  and, for notes about the check, a `notice`; each result its checking
  level (`full` / `limited` / `basic` / `none`) and skipped-check count.
- Files are read as the editor reads them: a byte-order mark selects UTF-8
  / UTF-16, a declared encoding is honoured, CRLF and CR become LF — so
  line and column numbers match the editor's on Windows files too.
- CI: a job builds the library and runs the built CLI on the committed
  fixtures in the three formats, checking every exit status, on Node
  22.12.0 and 24 (Linux) and Node 24 on Windows (marked experimental until
  it has passed once). The other jobs move from Node 20 (end of life) to 22.

### Changed (internal; no behaviour change in the web app)

- `src/schema/platform.ts`: one seam for everything the validation core
  took from the browser — XML parsing and serialising, XPath 1.0, the
  "does this compile natively" check and fontoxpath's DOM access. The
  default is the browser's globals, exactly as before;
  `setXmlPlatform()` installs another. `xmlValidator`, `rngParser`, the
  RELAX NG compiler and include flattener, and Schematron go through it.
- `src/core/corpus.ts`: the corpus core moved out of
  `src/file/batchValidation.ts` (which now adapts the workspace tree to it)
  and gained `checkDocumentText` (one parse shared by grammar and rules) and
  per-diagnostic sources. `src/core/api.ts`: the public API.
- `src/i18n/translate.ts`: `t()` without React (the core's messages);
  `i18n.ts` keeps the hooks and installs the preference as the locale.
- `xpath2Engine.ts` accepts fontoxpath's CommonJS shape (Node).

### Node platform

- DOM: **jsdom** (MIT, already the test environment) — its parser gives
  the same well-formedness verdicts and messages the unit suite has always
  pinned; namespace-correct; fontoxpath works on it. slimdom (+ saxes) and
  @xmldom/xmldom were measured too: faster to parse (20k paragraphs: ~90 /
  ~132 ms vs ~210 ms), but the XPath 1.0 library cannot run on slimdom and
  is two orders of magnitude slower on xmldom.
- XPath 1.0: **xpath** 0.1.0 (MIT), through its parse/evaluate API (its DOM-3
  shim switches to case-insensitive HTML matching under jsdom). Unlike
  jsdom's own `evaluate` it runs prefixed and `local-name()` rules, so every
  Schematron fixture gives the browser's (Chromium's) verdict in Node,
  including the `browserOnly` ones.
- XPath 2.0: fontoxpath with a DOM facade that caches child lists for one
  run (uncached, `//x` over 20,000 elements took minutes on jsdom).
- The core no longer finds parse errors with `querySelector('parsererror')`
  but with `getElementsByTagNameNS('*', 'parsererror')` (same element):
  jsdom's selector engine keeps every document it has queried alive
  (~135 MB per 20,000-paragraph file, so a corpus run grew without bound).
- Minimum Node: 22.12 (`engines`: `^22.12.0 || >=24.0.0`, as jsdom 28).

### Tests

- `nodePlatformParity` (identical diagnostics — message, severity,
  position, notice, order — from the Node platform and the default path on
  every repo fixture, accuracy case, mutation and engine-fix case, each
  side compiling its own grammars; 0 Schematron diagnostics from the TEI
  built-ins' embedded rules on the valid accuracy documents),
  `nodeSchematronFixtures` (all 23 fixtures vs the browser verdicts),
  `xmlPlatform` (the seam), `coreImports` (the core and Node entries never
  reach React, CodeMirror, idb-keyval or the UI folders), `libApi`, `cli`
  (options, discovery incl. Windows-style patterns, formats against their
  schemas, exit statuses) and `cliBuilt` (the built bin as a child process).
- `groupedDiagnosticList`: the 1,000-row test gets a 20 s timeout; it timed
  out under coverage on a loaded machine on v0.8.1 too.

## [0.8.1] - 2026-12-17 — Maintenance

No change in behaviour: validator diagnostics, the interface and the shipped
JavaScript/CSS are the same (see "Formatting" for three JSX spaces).
First part of plan R7; the major upgrades (React 19, Vite 8, TypeScript 7,
Vitest 5) are still to come, one per release.

### Security

- `sharp` 0.34.5 → 0.35.6 (dev only, used by `npm run generate-icons`):
  clears the high-severity libvips/libheif/librsvg advisories. The PWA icons
  it generates are byte-identical to the committed ones (checked with both
  versions). `semver` 7.7.4 → 7.8.6 / 6.3.1 → 6.3.2 in the lock file (ReDoS
  advisory). `npm audit`: 2 (1 high, 1 moderate) → 0.

### Removed (dead code — no importer anywhere in src/, tests/, e2e/, scripts/
or the configs; found with a TypeScript find-all-references scan over every
export)

- Files: `src/ai/prompts/system.ts`, `src/utils/debounce.ts`,
  `src/components/Layout/SplitPane.tsx` + `.css`,
  `src/components/Toolbar/ThemeToggle.tsx`,
  `src/components/Toolbar/FontSizeControl.tsx` + `.css`.
- Exports: `getQuickAction`, `buildQuickActionPrompt` (ai/prompts/templates),
  `getAvailableProviders`, `isProviderAvailable` and the `IAIProvider` /
  `ChatOptions` re-export (ai/providers/index), `AIProviderInterface`
  (ai/types), `getSurroundingContext` (ai/utils/contextBuilder), `hasActions`,
  `stripActions` (ai/utils/responseParser), `TooltipPortal`,
  `saveToHandle`, `createFileInDirectory` (file/fileSystemAccess),
  `hasIndexedDB`, `hasServiceWorker` (utils/browserCompat), the `EditorState`
  interface (types/editor) and `AllowedChild` (types/schema).
- The unreachable AI reducer cases `SET_AUTH_STATUS`, `SET_PROVIDER`,
  `SET_USER` (nothing dispatched them since v0.6.3).

### Tests

- Fixed the flaky e2e test "a stored schema that cannot be restored is
  listed and can be removed" (failed 11 of 20 runs locally): the test
  reloaded the page while the removal's IndexedDB transaction was still in
  flight, and a navigation aborts an unfinished transaction. It now waits
  until the stored copy is gone (`storedSchemaIds` in e2e/helpers.ts), as do
  the two other tests that reload right after storing or removing a schema.
  0 failures in 50 runs afterwards. The app was right: the removal commits
  within milliseconds when the page stays open.
- The two engine stress tests that hit vitest's 5 s default on a loaded
  machine ("listRngReferences stops on a runaway include graph", "does not
  overflow the stack on a deep linear ref chain"; ~0.6 s each alone) get an
  explicit 30 s timeout. Their inputs stay as they were: the include walk is
  bounded by the cap it tests, and the chain must stay deep enough to
  overflow the stack without the depth guard (checked: removing the guard
  fails the test with a RangeError).
- New unit tests: `fileSystemAccess` (FSA and file-input paths, directory
  picker), the AI response parser and context builder, `schematronLabels`.

### Build / CI

- Coverage now counts every file in `src/` (Vitest 4 otherwise counts only
  the files a test loads, which hid 36 files) and has thresholds just below
  the measured numbers: statements 75, branches 69, functions 70, lines 77
  (measured 75.9 / 69.5 / 71.3 / 77.4). CI runs `npm run test:coverage`
  instead of `npm run test:run`.
- **Formatting**: the repo is formatted with the existing Prettier config and
  CI runs `npm run format:check`. `.prettierignore` now also keeps generated
  tables (`xsdCategories.ts`), the vendored TEI grammars, `tests/fixtures/`,
  `CHANGELOG.md` and `imgs/` byte-exact. The pass touched 190 files; a
  token-level comparison shows only commas, semicolons, parentheses, quote
  style, a leading `|` in unions and unquoted object keys changed, plus four
  JSX texts where a space next to an element became `{' '}`. Built with the
  build time pinned, every emitted chunk is identical before and after the
  pass apart from the hashed names of the chunks it imports, except the
  CharacterPalette and ProblemsPanel chunks: three of those spaces are now a
  separate text node (`" ","·"` instead of `" ·"`) — the same rendered text.

## [0.8.0] - 2026-12-17 — Encoder features

Help for encoders: warnings for pointers that point nowhere, an interface in
English or Korean, a verse template, a special-character palette and snippets.
Validity results do not change: with the new reference checks turned off, every
document gets exactly the diagnostics v0.7.2 gave (repo fixtures, accuracy
suite and the xmllint differential fuzz all identical).

### Added

- **Reference warnings** (View › Check References, on by default, remembered).
  A same-document pointer `#frag` that names no `xml:id`/ID, and a URI with a
  `%` not followed by two hex digits or with a second `#`, get a *warning*
  marked as a reference warning (`ValidationError.advisory: 'reference'`).
  Which attributes are pointers is read from the grammar: an attribute whose
  every matching declaration is `xsd:anyURI` (any facets; a choice of those;
  or a `<list>` of them, checked per token) — `RngGrammar.validate(xml,
  {references: true})`, `Derivatives.attributeUriKind` next to
  `attributeIdKind`. Targets are the IDs the grammar knows, maybe-IDs, and the
  value of any attribute named `id` in any namespace (SVG, MathML, `xml:id`
  in schemas that type it as text). Never checked: anything but `#frag`
  (paths, schemes, prefixes such as `ed:x`), pointer schemes with `(`
  (`#xpointer(…)`, `#range(…)`), fragments that cannot be percent-decoded,
  attributes under an `xml:base`, a single URI containing white space, and
  documents checked without a grammar (heuristic fallback, entity-limited).
  The status bar keeps its verdict (**Valid** stays Valid) and shows
  "N reference warnings" apart; the problems list includes them; the
  Problems panel counts them apart and still says "All files valid
  (reference warnings below)"; workspace validation counts
  `referenceWarningCount` separately from validity warnings. Never part of
  the xmllint gate: the accuracy harness and the fuzz run without it.
- **Interface language**: one message table (`src/i18n/messages.ts`,
  English and Korean, the Korean type-checked against the English keys),
  `t()` / `useT()` / `translate()`; View › Language: English / 한국어,
  remembered; the first start follows `navigator.languages`. Every
  user-facing Korean string moved into the table (schema file errors,
  schema intake prompts, declared-schema warnings, Rules notices, error
  boundary, AI demo actions and answers). English is the default. The problem
  report stays English. `src/settings/preferences.ts` holds the persisted
  preferences (an external store, `usePreference`).
- **Verse template** in New Document (`div type="poem"`, `lg type="stanza"`,
  numbered `l`) — valid against built-in TEI Lite and TEI All.
- **Insert › Special Character…** (Cmd/Ctrl+Shift+X): a searchable palette
  of transliteration letters (Indic, Semitic), combining marks, punctuation,
  editorial signs, spaces and joiners, Indic and East Asian punctuation and
  Greek; search by Unicode name words, alias or code point (best matches
  first; one-letter words match whole words); arrows / Page Up / Down /
  Ctrl+Home / End; Enter or click inserts at the selection (replacing it,
  like typing) and returns to the editor; optional `&#x…;` form; an Enter
  that ends an IME composition is ignored; clicks do not take focus from the
  search field. A modal dialog using `useDialogFocus`.
- **Insert › Snippet…**: built-in TEI snippets (division, stanza, note,
  sic/corr, abbr/expan, person name, gap, page break — each valid in TEI Lite
  and TEI All once filled in) and your own: create, edit, delete (asks first),
  copy a built-in. `${selection}` is replaced by the selected text and
  `${cursor}` places the caret. Stored in IndexedDB with one atomic
  read-modify-write per change (`idb-keyval` `update`, serialised in the
  page); storage failures, limits (200 snippets, 100,000 characters) and
  edits of a snippet deleted elsewhere are shown in the dialog. Snippets are
  text only: shown as text, inserted as text, nothing is evaluated.
- Menu items can be checkboxes and radio items (`menuitemcheckbox` /
  `menuitemradio`); new **Insert** menu; command palette entries for both
  dialogs; the shortcut is in the shortcut table and Help.

### Changed

- The AI demo's canned answers load with the first question (own chunk)
  instead of with the app.

### Bundle

- Main 394.35 KB → 407.95 KB (gzip 127.20 → 129.75): the message table in
  two languages, preferences, reference checks, menus. Lazy chunks,
  precached by the service worker: `CharacterPalette` 12.40 KB (with the
  character table), `SnippetsDialog` 8.73 KB (with the snippet store),
  `mockResponses` 12.46 KB.

### Tests

- New: `tests/referenceChecks.test.ts` (21), `tests/referenceChecksUi.test.tsx`
  (5), `tests/i18n.test.tsx` (14), `tests/encoderFeatures.test.tsx` (26),
  +1 `tests/problemsPanel.test.tsx`, +1 `tests/helpShortcuts.test.ts` (no
  CodeMirror binding for any case of Mod/Ctrl/Meta/Cmd(+Shift)+x on either
  platform). Tests asserting Korean messages now select Korean
  (`setLocale('ko')`, e2e `koreanUi` / `switchUiLanguage`).
- New e2e `e2e/encoderFeatures.spec.ts` (12): reference chip and toggle
  persistence, language switch and Korean-browser first start, verse
  template Valid, palette by shortcut and menu (incl. Ctrl+Shift+x / X with
  the platform reported as Linux), snippets across a reload, HTML-looking
  snippet stays text, lazy chunks precached and absent from the main chunk.
- Bug injection: 30 reverted guards, 30 caught.

## [0.7.2] - 2026-12-17 — Ctrl+Shift+M with Caps Lock

### Fixed

- **Windows / Linux: Ctrl+Shift+M did nothing when the key arrived as a
  lower-case "m"** (Caps Lock on; also how the browser test driver sends it).
  CodeMirror's default keymap binds Ctrl-m (tab focus mode) and looks a letter
  up without Shift first, so it took the key: the grouped problems list did not
  open and tab focus mode was toggled instead. The editor now claims that one
  event and opens the list (`extensions.ts`). macOS was not affected (the
  binding there is Shift-Alt-m). Found by the CI end-to-end job on the v0.7.1
  commit, which runs on Linux; local runs were on macOS only.

### Tests

- `e2e/editorExperience.spec.ts`: Ctrl+Shift+m and Ctrl+Shift+M with the
  platform reported as Linux (runs on every OS).

## [0.7.1] - 2026-12-17 — Editor experience

A patch release about how the editor feels: switching tabs no longer throws
away your undo history, shortcuts do one thing on each platform, clicking a
problem or an outline entry lands exactly on it, and large documents stay
responsive while you type. Validation results are unchanged — the same
document gives the same diagnostics as in 0.7.0.

### Changed

- **Each open tab keeps its editing state.** Undo/redo history, the cursor
  and selection, folded regions and the scroll position now survive switching
  to another tab and back (they were lost on every switch: undo after a round
  trip did nothing, the cursor was put back at the start while the status bar
  still showed the old Ln/Col). Each tab's history stays its own. The state is
  dropped when the tab is closed, and it is never reused for text that changed
  outside the editor (the kept state must match the tab's current text and
  version exactly) — then the editor starts fresh on the new text. The kept
  state holds no copy of the text; with six 20,000-line tabs open the heap was
  52.1 MB with it and 52.0 MB without it.
- **Keyboard shortcuts follow the platform.** App shortcuts (New, Open, Save,
  Save As, Close Tab, tab 1–8, Command Palette, Toggle Explorer, Problems)
  use **Cmd on macOS and Ctrl elsewhere** — not either. So on a Mac, Ctrl+K,
  Ctrl+O, Ctrl+N and Ctrl+B are the editor's own line commands again instead
  of also opening the palette, a file, a dialog or hiding the explorer. A
  shortcut needs exactly its modifiers: Cmd/Ctrl+Shift+K deletes the line and
  no longer opens the command palette too. A key the editor, a dialog or the
  quick-tag menu already handled is left alone, shortcuts do nothing while a
  dialog is open or during IME composition, and they work with focus outside
  the editor (Korean layouts included). One table now drives the handler, the
  menus, the command palette and **Help → Keyboard Shortcuts**, so they can no
  longer disagree; on macOS the menus and palette now say Cmd (they said Ctrl).
- **Cmd/Ctrl+Shift+M opens the grouped problems list** (the status-bar list,
  grouped by kind) instead of CodeMirror's ungrouped lint panel. **F8** moves
  to the next problem. The duplicate autocompletion setup (two Ctrl+Space
  bindings) is gone.
- **"Checking…" instead of an early "Valid".** A newly opened or created tab
  shows a neutral **Checking…** in the status bar until its first check has
  run; it used to say "Valid" for about half a second.
- **Code view shows only the editor.** The right panel (Outline/Preview) is
  hidden in Code view; it used to stay on screen and keep working.

### Fixed

- **Problems panel, status-bar list, Outline and XPath results go to the
  exact place.** A click now moves to the line **and column** of the
  diagnostic or element (it always landed on column 1). Navigation into
  another file is a request that the editor serves once that file's editor is
  ready, instead of two blind timers (50 ms and 400 ms) that could fire before
  it existed. Problems panel locations show the column (`:12:3`).
- **Outline lines for elements on the same line.** Elements that share a line
  with a sibling (`<p>a <hi>b</hi> and <hi>c</hi></p>`) were placed on later
  lines; the Outline now uses the same element locator as Schematron and XPath
  search, so every entry has its real line and column.
- **Outline on large documents.** Only the visible rows are rendered
  (20,000 elements: about 210 DOM nodes instead of ~120,000), and the outline is
  keyboard-navigable (↑/↓, Page Up/Down, Home/End, ←/→ to collapse and expand,
  Enter to go to the element).
- **Typing in large documents.** Outline and Preview re-parse a large
  document (≥ 50,000 characters) only after typing pauses, the Preview does no
  work while the page is hidden and does not re-transform unchanged text, and a
  lint pass parses the document once instead of up to three times. Measured
  in Chrome on a 20,000-line TEI document in split view: key-to-paint latency
  median 195 → 33 ms (p95 229 → 36 ms), long tasks while typing 30 → 0; on a
  2,500-line document 33 → 22 ms. Small documents are unchanged (~21 ms).
- A Schematron result that finished after you switched tabs could be shown on
  the tab you switched to; results now go to the tab they were computed for.

## [0.7.0] - 2026-12-16 — Schematron

A minor release that makes Schematron rules trustworthy: rules that use
XPath 2.0 now run (through a lazily loaded engine) instead of being
skipped, the parts of ISO Schematron that real rule sets use are
implemented, and every rule that cannot be evaluated is listed with its
reason — never reported as an error, never silently dropped.

### Added

- **XPath 2.0 rules run.** Rule sets declared `queryBinding="xslt2"` (or
  xslt3, xpath2, …) — which includes the rules embedded in the TEI schemas
  and in ODD-generated project schemas — are now evaluated with XPath 2.0+
  semantics by [fontoxpath](https://github.com/FontoXML/fontoxpath) (MIT).
  It is a separate script (326 KB, 94 KB gzipped) loaded only when a rule
  set needs it, precached for offline use, and it runs under the existing
  Content Security Policy (no `eval`). Expressions whose result is the same in
  XPath 1.0 and 2.0 still run in the browser's own (faster) engine; anything
  else — including 1.0-looking tests such as `@from < @to`, which compare
  strings in 2.0 — goes to fontoxpath, so one rule set has one meaning. Rule
  sets with no `queryBinding` (or `xslt`) keep XPath 1.0 semantics; a test
  that uses 2.0 syntax there is skipped with the reason. If the engine cannot
  be downloaded, its rules are listed as skipped ("the XPath 2.0 engine could
  not be loaded") with a **Retry** button; nothing is reported for them.
- **Which rules run, and why not.** A **Schematron rules** dialog lists, per
  rule set (the schema's own rules and the project rules), how many checks
  are active and skipped, the XPath version, the engine status, and every
  skipped rule with its reason (undefined variable, unknown function,
  missing include file, phase not selected, …). It opens from the status bar
  chip ("Schematron: 22 active · 0 skipped"), from the counts next to the
  **Rules: …** button, and from the Problems panel. The same counts appear
  everywhere, including the problem report. Checks that fail with a runtime
  error on a particular document ("could not be evaluated on this document")
  are counted separately ("· 2 not evaluated here") and listed in the dialog
  — not as problems.
- **ISO Schematron features:** `sch:let` (schema, phase, pattern and rule
  level), abstract rules with `extends`, abstract patterns with `is-a` and
  `param` (also in messages), `sch:include` (choose the included files
  together with the rule set; nothing is fetched), phases (`defaultPhase`;
  patterns outside it are listed as skipped), `value-of`, `name` and
  `name path="…"` in messages, and `@role` inherited from the rule and the
  pattern.
- **Attribute and text contexts** (`tei:rt/@target`, `p/text()`) are
  evaluated; the diagnostic is placed on the attribute name. Parenthesised
  contexts such as `(front|back)/note` work.

### Fixed

- **False errors and false passes in project rules.** An unbound `$variable`
  was evaluated as an empty string in Chrome (false errors); it is now a
  skipped check. A rule with no assertions (an exemption rule) was dropped,
  so the next rule in its pattern wrongly checked the exempted nodes. A
  context that failed let later rules of the same pattern claim its nodes;
  now the rest of that pattern is skipped and listed. A rule set declaring an
  unrelated namespace (`<ns prefix="xs" …/>`) stopped unprefixed names from
  matching a namespaced document (every rule silently passed); element names
  with non-ASCII letters never matched a namespaced document either.
- **Messages:** `<name/>` gave the name wrapped in a second pair of angle
  brackets (`<<div>>`), `value-of` and `name path` printed nothing.
- **Severity:** a rule's `@role` now applies to its assertions; `report`
  without a role is a warning, `assert` an error, as before.
- **Diagnostics are anchored** on the element's tag name (or the attribute's
  name) instead of column 1.

### Notes

- Active/skipped checks before → after: embedded TEI Lite rules 19/3 →
  22/0; TEI All 57/46 → 103/0. Every check of an ODD-generated project schema
  with 50 checks now runs (was 25/25), and its valid 2,500-line document still
  gives 0 diagnostics.
- A lint pass on a 2,000-paragraph TEI All document runs the embedded rules
  in about 45 ms (about 70 ms in all); the editor validates 500 ms after
  typing stops, so nothing runs while typing. Rules whose leading element
  does not occur in the document are not evaluated at all.
- Not implemented: `extends href` and `let` with element content (listed
  as skipped); XSLT functions such as `key()` and `document()` (skipped
  with that reason; `current()` works in XPath 2.0 rule sets); a phase picker (the default
  phase is used); `@subject` (the diagnostic stays on the rule's node) and
  `diagnostics` / `properties` (not added to messages). A context such as
  `p/text()` does select text nodes (the XSLT 1.0 skeleton does not visit
  them by default).
- fontoxpath deviations seen: `xs:integer div 0` gives INF instead of an
  error.
- Committed fixture set `tests/fixtures/schematron/` (23 cases with
  expected verdicts), cross-checked with lxml's ISO Schematron where it can
  judge (see its README); `scripts/schematronReference.py` reruns that.
- Main bundle 347.6 → 386.6 KB (111.1 → 124.3 KB gzipped): the Schematron
  interpreter and XPath analysis. The library itself is only in its own
  chunk. Licence notices: `THIRD-PARTY-NOTICES.txt` (served with the app).
- The RELAX NG engine (`src/schema/relaxng/`) is unchanged.

## [0.6.3] - 2026-12-16 — Honest state

A patch release about saying what was actually checked, and with which
schema: checking levels, uploaded schemas that could not be kept or
restored, the schema following the document's own declaration, and an AI
panel that no longer pretends to be an assistant.

### Fixed

- **"Valid" only when the full grammar ran.** Every check now has a level:
  fully checked (the schema's RELAX NG grammar), limited (the grammar could
  not be loaded, or the document uses entities that cannot be expanded),
  basic (an uploaded schema whose grammar could not be compiled — element and
  attribute tables only) or not checked against a schema. The status bar
  says "Valid" only for a fully checked document and "No errors found
  (limited checking)" / "(basic checking)" otherwise. While a schema is
  loading it says "Loading schema…".
- **Workspace validation says how much was checked.** The Problems panel
  counts files per level ("Checking: 3 fully checked, 1 basic checking …")
  and shows each file's level. "✓ All files valid" appears only when every
  file was fully checked; otherwise "No problems found — but only N of M
  files were fully checked".
- **Problem reports** include the checking level, the grammar load error
  (masked like the other text) and whether the schema was declared, assumed
  or chosen by hand.
- **Uploaded schemas that cannot be restored are listed.** A stored schema
  that fails to load after a reload (for example a partial multi-file schema
  saved by v0.5.x) appears in "Uploaded (N)…" marked "could not be
  restored", with the reason, and can be removed. Before, it was invisible
  but kept one of the 8 storage slots.
- **Storage limits are announced.** Uploading a ninth schema says which
  schema was removed from the browser's storage (it stays loaded until the
  page is reloaded); a schema that is too large or could not be written says
  it will have to be loaded again after a reload. Writes to the stored list
  are one IndexedDB transaction, so two tabs uploading at the same time no
  longer drop each other's schema.
- **A changed project schema wins over the stored copy.** When a document
  declares a schema file in the open folder, the folder's file is used if
  its content differs from the stored upload of the same name (compared by
  content fingerprint) — when opening a document and in workspace
  validation.
- **No "X.rng not loaded" flash** while stored schemas are still being
  restored after a reload; the status bar says "Restoring stored schemas…".
- **The schema follows the document.** Editing, adding or removing the
  `<?xml-model?>` declaration in an open document switches its schema (only
  the prolog is read, so typing in the body costs nothing). A schema chosen
  in the selector is kept until the document is reopened, also across crash
  recovery. When the document declares no schema, the status bar says "TEI
  Lite — assumed, none declared". A new **Write to document** button next to
  the selector adds or updates the `<?xml-model?>` declaration for the chosen
  schema (one undoable edit).
- **Schema declarations are read correctly:** `href` in any position,
  declarations inside comments ignored, a declaration identified by
  `schematypens` when the file name has no `.rng` extension, and a relative
  path resolved exactly against the document's folder (no longer matched by
  file name alone when the document's path is known).
- **The AI panel is labelled as a demo.** Its tab reads "AI (demo)" and the
  panel says that answers are canned samples, nothing is sent anywhere and
  nothing changes the document. The Apply/Insert buttons and the unused
  login screen (which used a native alert) are removed.
- **Help → Keyboard Shortcuts lists the keys that work,** per platform
  (generated from one table that a test checks against the editor's
  keymaps): no more Ctrl+H for replace or Ctrl+[ / ] for folding. The Edit
  menu shows the real Redo key (Ctrl+Y; Shift+Z with the command key on
  macOS) and no longer claims a Replace shortcut.
- **README** describes the current feature set and says that any RELAX NG
  schema works, TEI or not.

### Notes

- The RELAX NG engine (`src/schema/relaxng/`) is unchanged.
- Uploaded schemas are still identified by file name: two different
  project schemas with the same file name share one registry entry (the
  fingerprint check picks the folder's file, but switching between two such
  documents reloads it).

## [0.6.2] - 2026-12-16 — Data integrity

A patch release about not losing or silently overwriting text: saving,
opening the same file twice, crash recovery, workspace validation, the
offline/update service worker, stacked dialogs and file drops.

### Fixed

- **Saving no longer forgets where the file lives.** Every save cleared the
  tab's workspace path, so opening the same file again from the file tree or
  the Problems panel made a second tab on the same file. Save keeps the path;
  Save As records the new path when the file is inside the open folder and
  none when it is outside.
- **The same file opened twice switches to its tab.** Opening a file that is
  already open — from the picker, the file tree, the Problems panel or a
  drop from the file tree — now activates the existing tab (matched by path,
  then by `isSameEntry`) instead of opening a duplicate or replacing its
  text. A toast says so.
- **Changed-on-disk check before saving.** If the file was changed by
  another program or another tab since this tab opened or last saved it,
  saving asks first ("File Changed on Disk": Overwrite or Cancel; Cancel
  writes nothing). Unreadable files are not treated as changed.
- **A save is applied to the tab that was saved.** The result used to be
  applied to whichever tab was active when the write finished; it is now
  applied by document id, and the tab is marked clean only if its text still
  equals what was written ("Saved X — edits made while saving are not saved
  yet" otherwise). The download fallback (no File System Access) still
  leaves the tab unsaved.
- **Crash recovery never drops the only copy.** Recover first writes the
  recovered documents into this window's own autosave record and only then
  deletes the crashed window's record; if that write fails, the old record
  stays. A document that cannot be opened keeps its record and is offered
  again ("Could not recover … — the autosaved copy is kept"). Records are no
  longer deleted after 24 hours without being offered: every record of a
  window that is no longer running is offered (newest first, all in one
  prompt); a record is deleted only by Recover (after the copy is safe) or
  Discard.
- **Workspace validation.** A run started earlier can no longer write its
  results after the folder was closed or switched, or over a newer run. A
  running check can be cancelled (Cancel button); a cancelled run says
  "Cancelled — partial results: only N of M files were checked." Progress is
  updated about ten times a second instead of once per file. Schema files
  that were skipped are counted separately.
- **Errors that used to be silent are reported:** a folder that cannot be
  opened (cancelling the picker stays silent), sub-folders that cannot be
  read or are nested too deeply ("The file tree is incomplete: …"), a
  Problems-panel file that is no longer in the folder or cannot be read.
- **Service worker.** Old cache generations are kept while an open tab still
  runs them (each page reports its generation), and a generation whose
  precache failed is deleted instead of looking complete. Offline page loads
  and unhashed files come from the newest complete cache first. "Reload"
  works with two tabs and after two deploys (it looks for the waiting worker
  when clicked); when another tab activated the update, this tab offers a
  reload instead of reloading on its own. First installs never show the
  notice, and repeated update checks show at most one.
- **Stacked dialogs.** Only the topmost dialog reacts to Escape and
  Tab, and Escape is ignored while an input method is composing. Schema
  prompts are shown one at a time.
- **Dropping a file anywhere** (preview, outline, status bar) opens it the
  same way as dropping it on the editor, instead of the browser navigating
  away from the app.

## [0.6.1] - 2026-12-15 — Validator correctness and robustness

A patch release for the RELAX NG validator: documents that `xmllint
--relaxng` accepts no longer get errors in the cases below, large documents
no longer exhaust memory, and a multi-file schema can no longer hang the tab.

### Fixed

- **Memory and time on documents with many attribute values.** The validator
  remembered its work per distinct attribute VALUE, so every `xml:id`, `@n`
  or `@target` value added memory for as long as the schema stayed loaded:
  with TEI All, 5,000 paragraphs took 2 s and over 500 MB, 20,000 took 9 s
  and 2 GB, 50,000 crashed the tab. It now remembers only which declarations
  accept a value, which the schema bounds: 20,000 paragraphs validate in
  about 0.1 s with no measurable memory growth; 50,000 in about 0.2 s.
- **Many comments or CDATA sections in one element** made validation
  quadratic (200,000 comments in one paragraph: 1.4–10 s). Now linear
  (milliseconds).
- **A layered schema uploaded as a flat set no longer hangs the tab.** When
  `common.rng` includes `base/common.rng` (or `../common.rng`), the
  file-name fallback used to answer the reference with `common.rng` itself,
  forever. A file is never taken to be the file that refers to it; the
  usual message names the missing file. The include walk also has a hard cap.
- **Schemas from an open folder resolve their includes by exact path.**
  `b/common.rng` is no longer silently replaced by `a/common.rng` (xmllint
  refuses such a schema too); the name fallback remains only for files
  picked or dropped together, which have no folder layout. A path that
  differs only in letter case (`Modules/Core.rng` for `modules/core.rng`) is
  still found when there is exactly one such file, as on macOS and Windows.
- **`xsd:duration` seconds** may be written `.5` or `1.` (`PT.5S`, `PT1.S`).
- **References to IDs declared with a facet or inside a choice** (`<data
  type="ID">` with a `pattern`, `<choice><data type="ID"/><value>none</value>
  </choice>`) are no longer reported as "does not refer to any ID". Such
  values count as possible IDs (their duplicates are not checked).
- **`xml:id` follows libxml2 exactly** (established by experiment): every
  `xml:id` is an ID as written, so `"c"` and `"c "` are different IDs (was:
  "Duplicate xml:id"), and two `xml:id`s that the schema types as plain text
  are not an error. A repeated value is reported where xmllint reports it
  (an attribute typed `xsd:ID` whose value is already an ID).
- **Unicode categories in schema patterns** (`\p{…}`, and `\w`, `\W`, `\d`
  built on them) now use the tables of libxml2 itself, measured on every XML
  character, instead of the browser's. TEI All's `[^\p{C}\p{Z}]+` (171
  attributes) rejected characters unassigned in libxml2's Unicode or added
  since (e.g. U+0378, U+FDD0, U+061C, U+2E5D in `\w`), and the result
  depended on the browser. Results are now the same in every browser.
- **Entities declared in the DOCTYPE** (`<!DOCTYPE TEI [<!ENTITY sp " ">]>`)
  are expanded in text and attribute values before validation, as xmllint
  does. An entity that cannot be expanded with certainty (declared outside
  the document, containing markup or other references, parameter entities)
  is not guessed at: the document is then checked for well-formedness only,
  and the status bar says "Limited checking — entities not expanded".
- **Typed `<value>`s are compared by value**, as xmllint does: hexBinary
  `ab` = `AB`, decimals `1.0` = `01.00`, date-times in different time zones,
  fractional-second zeros. Where value comparison is not implemented
  (time-zoned dates, durations, QNames) a lexically valid value is accepted.
  Integer and decimal bounds and values are compared exactly (were rounded
  beyond 2^53).
- **One mistake, one diagnostic.** An invalid value of a required attribute
  no longer also says the attribute is missing; an invalid value or a wrong
  element where a required one belongs no longer also says the parent "is
  incomplete". A second thing that is really missing is still reported. An
  allowed empty value is listed as "(empty)" instead of a blank.
- **The 1,000-problem cap is no longer silent.** A final note says that only
  the first 1,000 problems are listed, the status bar shows "1000+ errors",
  and ID problems (found at the end) never displace earlier ones.

### Notes

- New: `src/schema/relaxng/xsdCategories.ts` (generated by
  `npm run generate-xsd-categories`, needs xmllint; about 15 KB of tables),
  `src/schema/xmlEntities.ts`.
- Checked against xmllint: 8,174 generated documents over 11 schema/document
  sets (including new ID and DOCTYPE-entity sets) and 33,915 datatype checks,
  with no error where xmllint reports none. The 59 cases of
  `tests/fixtures/engineFixCases.ts` carry xmllint's verdict.
- Main bundle +24 KB (+11 KB gzipped), mostly the category tables.

## [0.6.0] - 2026-12-15 — Multi-file schemas, ID references, exact datatypes

### Added

- **Schemas split over several files.** A RELAX NG schema that pulls in other
  files with `<include>` or `<externalRef>` (modular TEI customizations,
  project schemas with a shared module) used to be refused at upload. It now
  loads when its files are supplied together: select them all in the schema
  file dialog (it allows several files now), drop them together, or open the
  project folder that holds them (the files are then read next to the schema,
  also for corpus validation). The main schema is the one file the others do
  not refer to. The files are merged per the RELAX NG specification (§4.5
  href resolution incl. `xml:base`, §4.6 externalRef with `ns` inheritance,
  §4.7 include with `start`/`define` overrides, nested includes, `div`
  inside include) into one grammar, so completion, validation and embedded
  Schematron rules (also from included files) all see the same schema. If a
  referenced file is missing, the message names every missing file and how
  to supply it, and nothing is registered — never a partial schema. Cycles,
  overrides that name nothing and included files that are not grammars are
  refused with the reason. A multi-file schema is stored (and removed) as one
  unit, so it survives a reload. Nothing is ever downloaded: a reference to
  an `http://…` URL is matched to a supplied file of the same name.
- **ID / IDREF / IDREFS.** Values of attributes typed `xsd:ID` (not only
  `xml:id`) must be unique, and IDREF/IDREFS attribute values must name an ID
  in the document — what `xmllint --relaxng` reports. An attribute is checked
  only when every declaration that can match it gives the same ID-type;
  otherwise (and for ID-typed element content, which libxml2 ignores too) it
  is accepted. TEI pointers (`@ref`, `@target`, …) are URIs, not IDREFs, and
  are not affected.
- **Datatypes checked exactly where it is certain:** dates must exist
  (`2026-02-30`, `2019-02-29`, `--04-31` are rejected; year `0000` too), and
  `NaN`/`INF` fail numeric bounds (TEI `@cert`, `@confidence` 0–1).

### Fixed

- **False errors from XSD patterns.** `\s`, `\S`, `\d`, `\w` and `.` in
  schema patterns were evaluated with JavaScript meanings: a no-break space
  inside a TEI `teidata.word` value (`\S+`) or a non-ASCII digit was
  reported as invalid although the document is valid. They now follow XSD
  (`\s` is only space/tab/CR/LF, `\d` any Unicode digit, …). Constructs that
  cannot be translated faithfully (`\i`, `\c`, Unicode blocks, class
  subtraction) are accepted, as before.
- Values `xmllint` accepts although XSD would not (`1e` as a double, an empty
  IDREFS, any `base64Binary`) no longer get a diagnostic.

### Verified

- Differential fuzz against `xmllint --relaxng`, extended with multi-file
  versions of the official TEI schemas (split into included modules with
  overrides and an externalRef), the new multi-file and ID fixtures, and an
  attribute-copying mutation that creates duplicate IDs and dangling
  references: 6,306 mutants across 8 grammars, 0 false positives and 0 false
  negatives. A datatype-by-datatype comparison (80
  datatype/facet combinations incl. every pattern used by the TEI schemas ×
  204 values = 16,320 checks) found the pattern false errors above; after the fix it has 0
  false positives.

Suite 715 → 829 unit tests + 20 → 22 browser tests.

## [0.5.2] - 2026-12-15 — Remove a schema, readable problem lists, honest grammar status

### Added

- **Remove an uploaded schema.** Uploaded `.rng` schemas are remembered in the
  browser (up to 8) and restored on start, but there was no way to get rid of
  a wrong or outdated one. The toolbar now shows "Uploaded (N)…" next to the
  schema selector; it lists each uploaded schema (file, element count, how
  many open documents use it) with a "Remove…" button, confirmed in a danger
  dialog that names the schema. Removal drops it from the registry (with its
  compiled grammar and embedded Schematron rules), from the engine's parse
  cache and from IndexedDB, so it stays gone after a reload. Documents that
  used it show "⚠ X.rng not loaded — click to load" and are checked for
  well-formedness only — never against another schema. Built-in schemas
  cannot be removed. Fixed on the way: a stored-schema restore still running
  at start could bring a just-removed schema back, and the store's
  read-modify-write saves/removals could overwrite each other (now
  serialized).
- **Problems grouped by kind.** One mistake can produce hundreds of identical
  diagnostics. The problem list of the active document (status bar → "All…",
  or double-click the error count) and the per-file lists of the Problems
  panel now show each kind once with a count ("Unknown element <foo> ×300"),
  expandable to every location; each location still navigates. Different
  names stay separate (`<foo>` and `<bar>` are two groups); only the
  position-dependent "; expected …" hint is ignored when grouping, and each
  location still shows its full message. Nothing is dropped or capped, and
  inline underlines and scrollbar markers are unchanged. The status bar
  summary says how many kinds there are. The grouping is a pure function
  (`src/utils/diagnosticGroups.ts`); the list (`components/Diagnostics/`)
  is shared by both places.

### Fixed

- **A built-in schema silently lost its grammar for the whole session.** When
  the official TEI grammar (`tei_all.rng` / `tei_lite.rng`, a lazily loaded
  part) could not be downloaded, the failure was cached and the schema
  validated with the weaker heuristic checks until the page was reloaded,
  without saying so. The failure is no longer cached, the status bar shows
  "Limited checking — full grammar could not be loaded (retry)", and a
  successful retry attaches the grammar and re-validates the document. An
  uploaded schema whose grammar cannot be compiled by design (for example
  one that includes other files) shows a neutral "basic checking" hint
  instead.
- The problems dialog is now a proper modal dialog (focus moves in, Tab stays
  inside, Escape closes, focus returns) and can be opened from the keyboard.

Suite 688 → 715 unit tests + 16 → 20 browser tests.

## [0.5.1] - 2026-12-15 — No silent wrong schema, no lost autosave

### Fixed

- **A document whose schema could not be loaded was checked against another
  one.** When the TEI All schema failed to load (for example offline, when
  its lazily loaded part was not in the cache), a TEI All document went on
  being validated and completed as TEI Lite, and the status bar said "Valid —
  TEI Lite". The editor now remembers that the load failed: the document is
  checked for well-formedness only, the status bar says "Well-formed (not
  checked against a schema)" with "⚠ TEI All could not be loaded — click to
  retry", and one notice explains it. Retrying loads the schema once the
  connection is back (a failed download used to be remembered until the page
  was reloaded). Other tabs keep their own schema. Corpus validation reports
  such files as "Schema "TEI All" could not be loaded — only well-formedness
  was checked" instead of passing them, and tries a failing schema once per
  run rather than once per file.
- **Closing the recovery prompt deleted the autosaved documents.** Escape or
  a click beside the "Recover Document" dialog did the same as "Discard".
  Dismissing it now only closes it; the autosave is kept and offered again on
  the next start (until it is 24 hours old, as before). Only the "Discard"
  button deletes it. Confirmation dialogs take an optional `onDismiss` for
  this; every other dialog behaves as before.

### Changed

- **Development dependencies** updated within their current major versions
  (vite 6.4.6, vitest 4.1.12, eslint 10.17, typescript-eslint 8.76, tsx 4.23
  and transitive packages): `npm audit` 24 → 1. The remaining advisory is
  `sharp` (used only by the icon generator script); its fix is a breaking
  version and was left for a separate update. Nothing in the shipped app
  changes.

Suite 676 → 688 unit tests + 16 browser tests.

## [0.5.0] - 2026-12-15 — Updates, keyboard access, problem reports, browser tests

### Added

- **"A new version is ready — Reload"** (audit H-3). A new build's service
  worker used to take over running pages immediately and delete the previous
  cache, which broke lazily loaded parts (TEI All, Preview) in sessions that
  were open during a deploy. It now waits: the page shows a notice that stays
  until answered, and only "Reload" switches versions (`src/pwa/`). A tab that
  did not ask is never reloaded. The previous cache generation is kept until
  the next update so still-open tabs keep working. Long-lived tabs check for a
  new build hourly and when they become visible again.
- **Help → Report a Problem…** (also in the command palette). Gathers what is
  needed to reproduce a report — app version, browser, active schema and how
  it validates, document size, a summary of diagnostics by kind — shows it,
  and offers "Copy report" or a pre-filled GitHub issue. The document's text
  and file name are never included (quoted values in messages are masked);
  nothing is sent automatically.
- **Browser end-to-end tests** (Playwright, `e2e/`, `npm run test:e2e`, new CI
  job) against the production build: grammar validation, schema upload,
  namespaced Schematron and XPath (which jsdom cannot evaluate), keyboard
  operation, offline start, and the update hand-over.

### Fixed — keyboard and screen-reader access (audit M-3, M-4, M-5)

- **Dialogs** (New Document, alerts, confirmations, Keyboard Shortcuts) are
  real modal dialogs: named and described, focus moves in and stays in, Escape
  closes, and focus returns to whatever opened them (`useDialogFocus`).
  Templates in New Document form a radio group driven by the arrow keys.
- **A confirmation could be confirmed from the Cancel button**: a global Enter
  handler fired "confirm" whichever button had focus. Enter and Space now
  activate the focused button.
- **Menu bar**: arrowing through a menu only changed a CSS class, so screen
  readers announced nothing. The selected item now has real focus; Down/Up on
  a menu button open the menu, Left/Right move between menus, Home/End jump,
  Escape returns focus to the menu button.
- **Document tabs** are a `tablist` with one tab stop: arrow keys / Home / End
  switch tabs, Delete closes (through the unsaved-changes guard); close
  buttons are named.
- **File tree** rows are focusable tree items: Enter opens, Right/Left expand
  and collapse, Up/Down move.
- **Offline**: cached files are matched by URL regardless of `Vary`. On a host
  answering `Vary: Origin`, precached chunks never matched the page's module
  requests and lazily loaded schemas failed offline (found by the new browser
  tests; GitHub Pages was not affected).

Suite 654 → 676 unit tests + 15 browser tests.

## [0.4.0] - 2026-12-15 — Grammar-based RELAX NG validation

Until now "schema validation" was a set of heuristics over element tables:
is this element known, may it appear in this parent, is this attribute
known. It could not see order, repetition, required content across groups or
stray text, and it could not check values against datatypes. Documents are
now validated against the schema's actual grammar.

### Added

- **A RELAX NG validation engine** (`src/schema/relaxng/`), implementing James
  Clark's derivative algorithm: `pattern.ts` (hash-consed pattern algebra),
  `compile.ts` (RNG XML → lazily resolved pattern graph: define/combine,
  div, nested grammars and parentRef, name classes, namespaces),
  `datatypes.ts` (the commonly used XSD datatypes and facets, including
  `pattern`), `derivative.ts`, `validate.ts` (single-pass, namespace-aware
  document walk). No dependencies; ~26 KB in the main bundle.
- **Newly detected**: elements in the wrong order; a required element
  missing anywhere in a content model; an element repeated beyond its
  maximum; mutually exclusive alternatives used together; text where only
  elements are allowed; attribute and element values that violate their
  datatype (`when="tomorrow"`), a closed list or a `pattern`; missing
  required attributes including "one of" groups; elements in the wrong
  namespace; duplicate `xml:id` values.
- **Messages say what was expected**: `<text> is not allowed here yet;
  expected <teiHeader>`, `<fileDesc> is incomplete: missing <sourceDesc>`,
  `Invalid value "c" for attribute "kind" on <e>. Allowed: a, b`. Each is
  anchored on the offending tag, attribute name or text.
- **Error recovery**: after an error the validator carries on (skipping the
  missing part, or checking a misplaced element against its own declaration)
  so one mistake yields one message instead of a cascade, and later mistakes
  are still found. Reports are capped at 1,000 per document.
- Uploaded `.rng` schemas compile to a grammar on load. The built-in **TEI
  All** and **TEI Lite** now validate against the official TEI Consortium
  grammars (`src/schema/official/`, loaded as separate lazy chunks) and run
  the Schematron rules embedded in them.

### Changed

- **Built-in TEI Lite is now exactly official TEI Lite (140 elements).** The
  25 "common extras" the editor used to accept and suggest under TEI Lite
  (`persName`, `placeName`, `orgName`, `ab`, `app`/`lem`/`rdg`, `subst`,
  `supplied`, `cb`, …) and a few attributes (`@notBefore`/`@notAfter` on
  `date`, `@type` on `p`) are not in the official schema; they are now
  reported and no longer offered by completion. Documents that use them
  should select **TEI All** (or declare it in `<?xml-model?>`).
- Schema problems are reported as errors (the heuristics reported some as
  warnings).
- The heuristic validator remains as the fallback for a schema the engine
  cannot compile, and is still held to the zero-false-positive gate.
- The official `.rng` files moved from `tests/fixtures/rng/` to
  `src/schema/official/`.

### Verified

- Differential test against `xmllint --relaxng`: 2,589 randomly mutated
  documents (delete / duplicate / swap / move / rename elements, add / remove
  / rename / corrupt attributes, insert text) across tei_all.rng, tei_lite.rng
  and a 157-element ODD-generated project schema — **0 disagreements** on
  valid/invalid.
- Accuracy harness: precision gate unchanged (valid documents → 0
  diagnostics); recall 8/11 → **16/16** (5 new cases added).
- Speed: a 2,539-line document validates in ~5 ms once warm (~35 ms the
  first time); compiling tei_all.rng takes ~150 ms. No long task while typing.
- Suite 610 → 654.

### Known limits

- Multi-file schemas (`<include>`, `<externalRef>`) are still refused at
  upload; flatten them first.
- IDREF targets are not checked. XSD facets the engine cannot evaluate
  (Unicode block escapes, class subtraction, date comparisons) are accepted
  rather than guessed at.

## [0.3.2] - 2026-12-15 — Schema upload

A user reported that ".rng files don't upload well". Six ways a schema load
could go wrong ended in silence or in a wall of false errors; each now ends
in a message that names the cause, or simply works.

### Fixed

- **A wrong or unsupported file was registered as an EMPTY schema, without a
  word** — every element of the document then showed as "Unknown element".
  A multi-file schema (`<include href>`), RELAX NG 0.9, XSD, RNC, DTD, an ODD,
  a TEI document picked by mistake, a truncated download, and a grammar
  without elements are now each refused with an explanation and a remedy
  (`schemaFile.ts`, `SchemaLoadError`). The file is identified by its content,
  not its extension.
- **A document declaring its own schema was validated against TEI Lite.**
  `<?xml-model href="../schema/project.rng"?>` used to fall back to the
  default schema and bury the document in false errors. Such a document is
  now tied to that schema file by name: until the file is loaded it is checked
  for well-formedness only, and the status bar says so ("project.rng not
  loaded — click to load") instead of "Valid".
- **An uploaded schema applied to the active tab only.** Loading a schema once
  now attaches it to every open document that declares it — and to documents
  opened later.
- **Uploaded schemas were lost on reload.** They are kept in IndexedDB and
  restored on start (the 8 most recently used).
- **A `.rng` chosen through File › Open, drag & drop or the file tree opened
  as a document tab.** The editor now asks whether to use it as the schema
  (editing the schema file itself is still one click away).
- **Corpus validation treated schema files in the project as documents** and
  reported them as hundreds of errors; they are skipped now. A file whose
  declared schema cannot be found gets an explicit "only well-formedness was
  checked" warning rather than a silent pass.
- Official TEI customizations that are subsets of TEI All (`tei_ms`,
  `tei_drama`, `tei_corpus`, `tei_speech`, …) are checked against TEI All
  instead of TEI Lite.
- No more native `alert()` in the schema and rules controls.

### Added

- **"Load…" button** next to the schema list (was the last entry of the
  drop-down, opened from a change event). The file dialog no longer filters
  by extension — `.rng` has no registered type on several platforms and could
  be greyed out. Also available from the command palette and by dropping the
  file on the editor.
- **Project folder: the declared schema is loaded automatically.** With a
  workspace open, the relative `xml-model` path is resolved inside the folder
  (falling back to a unique file name), in the editor and in corpus
  validation.
- **Schematron rules embedded in the schema are applied.** ODD-generated
  schemas carry their constraints as `<sch:pattern>`; these used to be
  ignored. They now run on top of the grammar ("Schema rules: on/off" in the
  toolbar). Rules that need XPath 2.0 or variables cannot be evaluated by the
  browser's XPath 1.0 engine: they are skipped, and the count is shown when
  the schema loads.
- Feedback on success: "Schema loaded: NAME — 157 elements, 22 embedded
  rules (28 more need XPath 2.0 and are skipped)".

### Tests

- `tests/schemaFile.test.ts` — every failure path above, embedded-rule
  extraction (including the first-matching-rule guard), document ↔ schema
  matching, workspace lookup.
- `tests/schemaIntake.test.tsx` — the real provider stack driven through the
  same calls as the button, drag & drop, File › Open and the file tree.
- Suite 561 → 610.

### Known limits

- Multi-file (`<include>`) schemas must be flattened before upload.
- Embedded rules written for XPath 2.0 are skipped (counted, not evaluated).

## [0.3.1] - 2026-12-15 — Validation accuracy

Schema validation was reporting mostly false errors on real documents.
Measured against `xmllint --relaxng` with the official TEI schemas:

| Schema × document | Real validator | 0.3.0 | 0.3.1 |
|---|---|---|---|
| ODD-generated project schema × its valid 2,500-line edition | valid | 11,631 | **0** |
| official `tei_all.rng` × the app's 23-line template | valid | 218 | **0** |
| official `tei_lite.rng` × the app's 23-line template | valid | 133 | **0** |
| built-in "TEI All" × the same edition | 33 errors | 161 | **33** (identical) |

### Fixed

- **Uploaded `.rng`: one false "should be empty but contains children" per
  attribute, per element.** Attribute patterns (`<optional><attribute>`,
  attribute-class `<ref>`s — how every Roma/ODD-generated schema is written)
  leaked into the content model as nested "empty" groups. Attribute-only
  patterns now contribute nothing to the content model; only an element with
  no element and no text pattern is treated as empty (`rngParser.ts`).
- **Suggested values treated as a closed list.** `choice(value…, data)` — TEI
  `valList type="semi"` — and whitespace-separated `<list>` values were
  compared as closed enumerations (`@ana`, `@source`, `<q type>`). Value lists
  are now closed only when the grammar offers no other alternative
  (`AttrSpec.valuesOpen` / `valuesTokenized`); suggestions still feed
  completion. Value patterns are resolved through `<ref>`, so closed lists
  defined in a datatype macro (e.g. `@cert`) are now checked. The P5 generator
  had the same bug for the built-in schema (`valList type` was ignored).
- **Repeatable choice reported as a choice violation.** `(a|b)*` is not
  exclusive. The content-model checks were rewritten around one rule: report
  only what is certain from the set of child names — no minimum inside an
  optional group, no maximum or exclusivity inside a repeatable one, no
  cardinality for a name declared in several places (`xmlValidator.ts`).
- **Built-in schemas flagged valid nesting** (`<lg>` in `<q>`, `<q>` in
  `<div>`, `<affiliation>` in `<person>`, `<biblScope>` in `<bibl>`, `<span>`
  in `<body>`). `p5subset.json` ships no macro content and the hand-curated
  lists were incomplete. Child lists (and, for TEI Lite, attribute lists,
  required attributes and closed value lists) now come from the official
  `tei_all.rng` / `tei_lite.rng` via `scripts/generateFromOfficialRng.ts`.
  Built-in TEI Lite now covers all 140 official elements (59 were missing)
  and keeps the 25 curated non-Lite extras (persName, app/lem/rdg, …).
- **Diagnostics underlined leading whitespace.** Content-model diagnostics
  were anchored at column 1, so the squiggle sat on the line's indentation
  (which read as "whitespace is being treated as content"). Diagnostics now
  cover the offending tag or attribute name.

### Added

- **Accuracy harness** (`tests/accuracy/`): precision (valid document → zero
  diagnostics) is a hard gate; recall (11 injected errors, 8 detected) is a
  ratchet. Fixtures are verified with `xmllint`; a gitignored
  `tests/accuracy/local/` holds private schema + document corpora.
- RNG parser: `<element><name>…</name>` and name-class choices; `<mixed>`;
  wildcard / unresolved content is marked `openContent` instead of guessed.
- `npm run generate-official-rng`.

### Known limits (unchanged, now measured)

The validator is still a heuristic over child-name sets: element order, stray
character data and repetition beyond a maximum are not detected. Closing that
needs a grammar-based RELAX NG engine (planned).

Tests: 536 → 561.

## [0.3.0] - 2026-07-17 — 2026-07 audit roadmap complete

The 2026-07-16 comprehensive audit (hands-on encoding sessions + code
audit + an oXygen TEI-workflow gap analysis) rated the project
"partially achieved" and identified three defect clusters blocking
real-project adoption: silent data loss, a broken coordinate system
(line numbers / XPath navigation), and headline features degrading on
real-sized documents. This release completes the entire remediation
roadmap (P0 → P1 → P2), then closes the team-workflow gaps on top:

- **Fixed**: all data-loss paths (unconfirmed tab close, New Document
  overwrite, an autosave that never fired while typing), logical line
  numbers, XPath match navigation, completion context at any document
  size, quote-aware attribute validation, custom-RNG re-upload, the
  QuickTagMenu IME/selection hole, editor hot-path performance
  (Preview defer + tagSync windowing), and autosave multi-instance
  isolation.
- **Added**: per-document schema association (M3), a Schematron
  project-rules validation layer, and corpus-wide batch validation with
  a Problems panel.

Every fix was reproduced live in the browser before implementation and
re-verified after. Tests: 331 → 428.

### Added — batch (corpus) validation + Problems panel (P2)

- **"Validate workspace" checks every XML file in the project tree** —
  the last item on the audit's team-workflow list. The core
  (`src/file/batchValidation.ts`) reuses the exact validators the editor
  runs live: each file is validated against its OWN detected schema
  (M3's `detectSchemaIdFromContent`; TEI-All files load the lazy P5
  chunk once per run) plus the active Schematron ruleset, so the corpus
  report always agrees with what the editor shows per-file. Unreadable
  files yield a synthetic error instead of aborting the run; the loop
  yields to the UI between files so progress stays visible on large
  corpora.
- **Problems panel** (new RightPanel tab, lazy-loaded): run button with
  live progress (n/total), summary (files / errors / warnings), results
  grouped by file with a per-file schema badge, and click-to-navigate —
  clicking a diagnostic opens the file (deduped by workspace path via
  the existing OPEN_TAB logic, so an already-open dirty tab is activated
  rather than overwritten) and jumps to the offending line, with a
  deferred retry to cover the editor remount when the tab is new.
- State plumbing: batch state lives in `WorkspaceContext`
  (`batch`/`startBatch`/`reportBatchProgress`/`finishBatch`/`clearBatch`);
  the run logic is the join hook `useBatchValidation` (Workspace tree +
  SchemaContext registry + Schematron), keeping the providers decoupled.
- Verified end-to-end in the browser against an OPFS-backed workspace
  (picker monkey-patched to a real `FileSystemDirectoryHandle`): 4-file
  corpus with a nested directory → "4 files checked · 1 error · 1
  warning", schema violations and `[Schematron]` diagnostics on the
  right lines, click-through opened `broken.xml` at :4 and :5 with no
  duplicate tab on the second click. 7 new unit tests drive the core
  with fake handles + the real TEI Lite schema.

### Added — Schematron project-rules layer (P2)

- **Second validation layer for team "house rules"** — the capability the
  audit's oXygen comparison flagged as the biggest team-workflow gap. A
  new lightweight engine (`src/schema/schematron.ts`) interprets ISO
  Schematron directly with the browser-native DOMParser +
  `document.evaluate` (XPath 1.0): zero dependencies, no XSLT skeleton
  bundle, nothing the production CSP objects to.
  - Supported: `<ns>`, `<pattern>`, `<rule context>`, `<assert>`,
    `<report>`, `@role` severity mapping, `<name/>` substitution in
    messages, first-matching-rule-wins per pattern (ISO semantics),
    legacy-namespace and no-namespace .sch files. Unsupported
    (documented): phases, abstract patterns, `<let>`, `<value-of>`.
  - Namespace handling: expressions run against a resolver built from
    the schema's own `<ns>` declarations; if a .sch declares no
    namespaces but the document uses one, unprefixed name steps are
    rewritten to `local-name()` comparisons so quick prefix-less rules
    still work on TEI documents.
  - Diagnostics reuse the ValidationError pipeline (status bar,
    underlines, lint gutter, scrollbar markers, outline badges) with a
    `[Schematron]` prefix; node→line attribution shares
    `findNthTagLine` (moved to `xmlTokenizer.ts`; re-exported from
    `xpathEvaluator.ts` for compatibility). Unevaluable XPath in a rule
    degrades to a single warning instead of breaking validation.
  - UI: a "Rules…" control next to the schema selector loads a `.sch`
    (shows name + check count, ✕ clears). App-level by design — one
    project, one ruleset, all documents, on top of each document's own
    schema (M3).
  - Verified live: a `tei:div`-requires-`@type` house rule fired on the
    default template at the correct line, cleared in real time when the
    attribute was typed, returned on undo, and disappeared on rules
    removal. jsdom cannot evaluate prefixed/`local-name()` XPath, so
    unit tests (12) cover parsing + no-namespace evaluation and the
    TEI-namespaced path is browser-verified.

### Added — per-document schema association (P2 / audit M3)

- **Each document now validates, completes, and wraps against its OWN
  schema.** Previously one app-global schema governed every tab: tab A
  (TEI Lite) and tab B (TEI All or a custom RNG) were both checked
  against whichever was selected last — spurious "Unknown element"
  errors or silent under-validation.
  - `OpenDocument.schemaId` (`src/types/workspace.ts`) carries the
    association; every open/create path stamps it by running the pure
    `detectSchemaIdFromContent` (`src/utils/schemaDetector.ts`) over the
    document's `<?xml-model?>` declaration (tei_all/tei_lite hrefs map
    to the built-ins; anything else falls back to tei_lite). Crash
    recovery re-detects from content — schemaId is deliberately not
    persisted in autosave records.
  - `SchemaContext` became an id-keyed **registry** (`schemasById`,
    `ensureSchema`, `resolveSchema`, `registerCustomSchema`); TEI All
    keeps its lazy ~528KB dynamic import and loads only when a tab
    actually needs it. The legacy single-`schema` field remains for
    backward compatibility.
  - New `useActiveSchema()` join hook (`src/hooks/useActiveSchema.ts`)
    resolves the active tab's schema; XmlEditor, StatusBar, AIPanel,
    WrapTagDialog, QuickTagMenu, and useWrapSelection now consume it —
    the status bar, tag lists, and completion all follow the active tab.
  - `SchemaSelector` reads/writes the ACTIVE document's schema
    (`SET_TAB_SCHEMA` / `setDocumentSchemaId`); uploading a custom .rng
    registers it app-wide but assigns it only to the current document.
  - Verified live: tab A on tinyPoem (2 elements) while tab B stays on
    TEI All (588); switching tabs flips the status bar, selector, and
    QuickTagMenu tag count (106 vs 588) with no cross-contamination.
    The merged `editorExtensions` regression suite stays green — the
    extension set is still swapped by replace-style reconfigure.

### Fixed — autosave multi-instance isolation (P2)

- **Two browser tabs of the app no longer clobber each other's recovery
  copy** (`src/file/autoSave.ts`). The autosave was a single IndexedDB
  key (`tei-editor-autosave`); a second tab's 30s tick overwrote the
  first's, and a freshly-opened tab could offer to "recover" a document
  another tab was actively editing. Each app instance now owns a
  per-page-load record, `tei-editor-autosave:<instanceId>`. Recovery
  offers only records whose owning instance is **not currently alive** —
  liveness is detected with a `BroadcastChannel` ping/pong
  (`initAutosaveLiveness` + `getLiveInstanceIds`), NOT a timestamp
  heuristic: a just-crashed instance's record is recent yet must still
  be offered (verified live — reload after a dirty edit still recovers),
  while a live sibling's record is recent and must not be (verified live
  — a second tab does not prompt for the first tab's open doc). Records
  older than 24h are GC'd; the pre-P2 single-key and pre-v0.2.4
  single-doc formats are migrated on read. `pickRecoverable` /
  `collectSnapshots` are pure and unit-tested; Discard/Recover clear the
  specific source record (`clearSnapshotByKey`).

### Fixed — editor hot-path performance (P2)

- **Preview no longer re-transforms synchronously on every keystroke**
  (`src/components/Preview/PreviewPanel.tsx`). `teiToHtml(state.content)`
  now runs off `useDeferredValue(state.content)`, mirroring OutlinePanel
  — the full DOMParser + recursive transform is de-prioritized behind
  the urgent keystroke render. Verified: edits still reach the preview
  (deferred), with typing latency removed on large docs in split mode.
- **tagSync stops materializing the whole document per keystroke**
  (`src/components/Editor/tagSync.ts`). `findTagAtPosition` used
  `doc.toString()` (a full-rope allocation) on every doc change, up to
  ~3–5× per keystroke via the sync listeners. It now scans outward from
  the cursor in 4,096-char slices (`findTagStartBefore` /
  `findTagEndAfter`), bounding allocation to O(tag length). Behavior is
  identical — all 32 existing tagSync tests pass unchanged, plus 4 new
  chunk-boundary tests (a tag whose `<`/`>` lies beyond one chunk).

### Fixed — QuickTagMenu IME hole + focus model (P2)

- **Typing while the wrap menu is open can no longer destroy the
  selection — including under an IME** (`src/components/Editor/
  QuickTagMenu.tsx`). The P1 fix routed document-level keydowns into the
  filter, but IME composition (keyCode 229 / `isComposing`) delivers
  composed text through `beforeinput`/`textInput` to the focused
  editor, which keydown interception cannot stop. The menu now
  **auto-focuses its filter input** on open, so the editor never holds
  focus while the menu is up: no keystroke — regular or composed —
  reaches the document. The wrap still targets the correct range
  (CodeMirror preserves `state.selection` across blur), Escape closes
  the menu while **preserving** the editor selection, and the menu owns
  Ctrl/Cmd+C to copy the wrap target (since the input, not the editor,
  is focused). This removes the "IME composition input still bypasses
  this" limitation noted under P1.
- Along the way, fixed a **double-wrap bubble race**: the apply path
  calls `view.focus()`, moving focus to the editor mid-event; a
  document-level backstop that re-checked `activeElement` then processed
  the same Enter a second time. The document handler now owns only
  Escape; navigation/apply/copy belong to the focused input. Pinned by a
  regression test.

### Fixed — completion & validation accuracy (P1)

- **Schema-aware completion now works at any document size.** The
  completion context (parent element + its existing children) was
  computed from a 2,000-character window before the cursor, so in
  virtually every real TEI document the parent had opened outside the
  window and completions silently degraded to the unfiltered element
  list. The open-element stack is now computed from the document start
  with `getOpenElementStackWithChildren` (one tokenizer pass that also
  yields the current parent instance's children for required-child ★
  detection — previously children of *other* same-named elements
  leaked in). Verified: at the end of a 4,514-line document, typing
  `<t` between `</text>` and `</TEI>` now offers exactly teiHeader/text
  instead of 8 unfiltered matches. The scan is computed lazily, so
  keystrokes that trigger no completion never pay for it.
- **Quote-aware attribute scanning** (new `scanAttributeNames` in
  `xmlTokenizer.ts`, shared by validator and completion). The validator
  scanned raw `name=` patterns, so any attribute value containing `=` —
  URLs with query strings, routine in TEI `@target` linking — produced
  false `Unknown attribute` warnings (`target="…?title=X&amp;oldid=5"`
  reported bogus `title`/`oldid`). Completion's used-attribute filter
  had the same flaw. Both now skip quoted values.
- **Re-uploading an edited custom RNG takes effect immediately**
  (`SchemaEngine.loadCustomRng` cache is now keyed by content hash, not
  file name, and bounded). Previously the stale first parse was served
  until a full page reload — breaking the edit-schema/re-validate loop.
- **QuickTagMenu no longer destroys the selection when you type.**
  With the menu open (editor still focused), the first typed character
  was inserted into the DOCUMENT, replacing the selected text the user
  was about to wrap. Printable keys are now intercepted at the document
  level (preventDefault) and routed into the filter; ↑↓/Enter/Tab drive
  menu navigation instead of moving the editor cursor; Escape closes
  the menu but PRESERVES the editor selection (it used to deselect).
  Ctrl/Cmd+C still copies the editor selection (input is not
  auto-focused). The IME-composition bypass noted here was subsequently
  closed by the P2 auto-focus redesign above.

### Fixed — data loss

- **Dirty documents can no longer be discarded without confirmation.**
  File → Close Tab, Ctrl+W, and the command palette previously called
  `closeTab` directly (`src/App.tsx`); only the tab-bar × was guarded.
  All close entry points now route through a shared
  `useConfirmedTabClose` hook (`src/hooks/useConfirmedTabClose.ts`)
  that opens a ConfirmDialog when the document is dirty. EditorTabBar
  was refactored onto the same hook.
- **New Document now always opens a new tab** instead of overwriting
  the active tab's content in place
  (`src/components/FileDialog/NewDocumentDialog.tsx` now calls
  `createNewTab`). This also fixes the zero-tab case, where
  `LOAD_DOCUMENT`'s `if (!activeDocumentId) return state` guard made
  New Document a silent no-op — the empty-state screen's "Press Ctrl+N"
  hint did nothing.
- **Autosave redesigned** (`src/file/autoSave.ts`):
  - Snapshots **all dirty tabs** each tick, not just the active one
    (multi-tab crash recovery; single-slot design was v0.1 era).
  - The App-side interval is created **once** with a ref-based snapshot
    reader (`src/App.tsx`). Previously the effect depended on
    `getActiveDocument`, whose identity changed on every keystroke /
    cursor move / lint pass — each change restarted the 30s timer, so
    autosave effectively never fired while the user was working.
  - Recovery opens autosaved documents in **new dirty tabs** instead of
    overwriting the active tab; the multi-document dialog lists file
    names; the `content.length > 100` recovery gate is gone.
  - Discarding recovery now actually calls `clearAutoSave()` (was
    exported but never called), so the prompt doesn't reappear forever.
  - Legacy single-document autosave records are migrated on read.
  - An empty snapshot (nothing dirty) clears the stored record.
  - `navigator.storage.persist()` is requested on startup so the
    recovery copy is less likely to be evicted.
- **Real save/open failures are no longer swallowed as "cancelled"**
  (`src/App.tsx`). User cancellation is now detected via
  `isUserCancelledError` (AbortError; the legacy `<input>` fallback was
  normalized to reject with AbortError too,
  `src/file/fileSystemAccess.ts`) — anything else (revoked permission,
  locked file, disk full) surfaces as an error toast while the document
  stays dirty.

### Fixed — coordinates

- **Line-number gutter now shows logical line numbers**
  (`lineNumbers()` from @codemirror/view). The custom
  `visualLineNumbers` gutter (deleted) numbered wrapped visual rows and
  only counted `viewportLineBlocks`, so numbers drifted +1 per wrapped
  line and reset to ~1 when scrolled — at the end of a 4,514-line
  document the gutter read 24–49 while the status bar read Ln 4514.
  Gutter, status bar, goToLine, and validation-error positions now
  agree.
- **XPath search navigates to the right match.** After locating the nth
  occurrence, the line scan kept going and later occurrences overwrote
  the result, so every match was labeled with — and clicking navigated
  to — the LAST occurrence's line (all 2,400 `//l` matches showed
  "Ln 4509"). The scan now returns immediately; the logic lives in
  `findNthTagLine` in the new `src/components/Toolbar/xpathEvaluator.ts`
  (pure evaluation code split out of `XPathSearch.tsx` for Fast Refresh
  and testability).

### Fixed — dev environment

- **Service worker no longer registers in dev** (`src/main.tsx`,
  `import.meta.env.PROD` guard). The unstamped dev SW cached Vite
  module responses cache-first and kept serving stale code across
  edits — discovered when verification kept loading pre-fix modules.

### Tests

- 331 → **428 passing**. Merged from the extension investigation:
  `tests/editorExtensions.test.ts` (pins single-instance CM extensions
  across schema switches — `reconfigure` replaces, never appends).
  New suites: `tests/autoSave.test.ts`
  (interval semantics, multi-doc snapshot, empty-snapshot clear, legacy
  migration, error paths), `tests/xpathSearch.test.ts` (nth-occurrence
  line attribution, prefix collisions l/lg, same-line siblings),
  `tests/confirmedTabClose.test.tsx` (dirty guard, confirm/cancel,
  unknown ids), `tests/schemaEngine.test.ts` (content-keyed RNG cache),
  `tests/quickTagMenu.test.tsx` (keyboard routing, copy passthrough),
  plus new describes in `xmlTokenizer` (scanAttributeNames,
  stack-with-children), `completionSource` (large-document context,
  URL-value attribute filter), `xmlValidator` (quote-aware attribute
  regression), `tagSync` (chunk-boundary), and rewritten
  `quickTagMenu` (auto-focus model, IME-guard, bubble-race).

### Known limitations (tracked for P2+)

- Schematron subset: no phases/abstract patterns/<let>/<value-of>;
  rules are app-level (not per-document); jsdom cannot test the
  namespaced evaluation path (browser-verified instead).
- A per-document schema is auto-detected only at open/create/recovery;
  editing the xml-model PI in an open document does not re-associate
  (use the schema selector). A manual selector override is not written
  back into the document's xml-model PI.
- (Resolved) The suspected duplicated CodeMirror domEventHandlers after
  repeated schema switches was investigated and found NOT to be a bug —
  `reconfigure` replaces the config; the 9× count was a measurement
  artifact.

## [0.2.3] - 2026-04-25 — Security patch

Fixes the issues discovered in the v0.2.3 security review of the TEI
preview rendering, service-worker caching, and HTML headers. **All
users should upgrade.** No data migration needed.

### Security fixes

#### Critical

- **[CRIT-1] Stored XSS via `<ref target>` link-text fallback in
  preview** (`src/components/Preview/teiTransform.ts:240`).
  When a `<ref>` element had no child content, its `target` attribute
  was used verbatim as the link's text and inserted into the preview
  via `dangerouslySetInnerHTML`. A document containing
  `<ref target="<img src=x onerror=alert(1)>"/>` triggered alert
  execution as soon as the preview rendered.
  Fix: the link-text fallback now passes `target` through `escapeHtml`.

- **[CRIT-2] `javascript:` href execution via `<ref>` / `<ptr>`**
  (`src/components/Preview/teiTransform.ts:241`). The previous
  `escapeAttr` only escaped `& " < >`, so `<ref target="javascript:…">`
  produced a clickable link that executed JavaScript.
  Fix: a new `safeHref` whitelist allows only `http(s):`, `mailto:`,
  same-page anchors, and relative paths; everything else (including
  `javascript:`, `data:`, `vbscript:`, `file:`, `ftp:`) is rewritten
  to `#`.

- **[CRIT-3] No Content Security Policy.** Without CSP, any XSS in the
  preview path could execute arbitrary scripts.
  Fix: a new `injectCsp` Vite plugin emits a strict
  `Content-Security-Policy` `<meta>` tag into the production
  `index.html`. Key directives:
  - `script-src 'self'` (no inline / external scripts)
  - `style-src 'self' 'unsafe-inline' fonts.googleapis.com`
    (`'unsafe-inline'` is required by CodeMirror)
  - `font-src 'self' fonts.gstatic.com`
  - `img-src * data: blob:` (TEI `<graphic>` URLs are already
    scheme-filtered upstream)
  - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`
  Build-only — dev still runs without CSP so Vite HMR is unaffected.

#### Medium

- **[MED-1] Privacy via `<graphic url>` arbitrary external URL**
  (`teiTransform.ts:209`). A malicious TEI document could embed a
  tracking pixel: viewing the preview leaked the user's IP and User
  Agent to the document author.
  Fix: a new `safeImgSrc` whitelist permits `http(s):`, `data:image/*`,
  and relative paths; unsafe schemes render a `[blocked image]`
  placeholder. Allowed images additionally carry
  `referrerpolicy="no-referrer"` and `loading="lazy"` to minimize
  passive tracking.

- **[MED-2] Service-worker cross-origin cache poisoning**
  (`public/sw.js`). The `fetch` handler used a cache-first strategy
  for **all** requests. A `<graphic url="https://attacker.com/...">`
  in a previewed document caused the SW to permanently cache an
  attacker-controlled response, persisting beyond the session.
  Fix: cache-first is now restricted to same-origin assets (the app
  bundle) plus the well-known Google Fonts hosts. Other cross-origin
  requests fall through to the browser's default network handling and
  are not retained.

- **[MED-3] Dev-server vulnerabilities (`undici`, `vite ≤ 6.4.1`).**
  `npm audit` flagged 4 high + 1 moderate dev-only advisories
  (WebSocket overflow, request smuggling, path traversal in dev
  server). Production bundle was unaffected, but the dev server was
  exploitable from a hostile local network.
  Fix: `npm audit fix` upgraded the affected packages. `npm audit`
  now reports **0 vulnerabilities**.

#### Low

- **[LOW-1] `target="_blank"` without `rel="noopener noreferrer"`**.
  Modern browsers default to `noopener` for `target="_blank"` since
  Chrome 88 / Firefox 79, but explicit is safer for older browsers
  and removes referrer leakage.
  Fix: `<ref>` and `<ptr>` link tags now emit
  `rel="noopener noreferrer"`.

### Tests

- New `tests/teiTransform.test.ts` (26 cases) covering:
  - `safeHref` and `safeImgSrc` scheme whitelists
  - XSS regressions for `<ref>` (CRIT-1, CRIT-2, LOW-1)
  - `<graphic>` URL hardening (MED-1)
  - Plain-text content escaping
  - Parser-error rendering

Suite: 305 → **331 passing**. Lint clean, build clean, 0 npm
vulnerabilities.

### Notes for users / contributors

- The CSP applies only to the **production** build. If you load a
  page served by `npm run dev`, no CSP is enforced — that's
  intentional (Vite HMR uses dynamic module patterns that some CSPs
  block). To verify CSP behavior locally, run `npm run build &&
  npm run preview`.
- The new `safeHref` / `safeImgSrc` helpers in
  `src/components/Preview/teiTransform.ts` are exported for unit
  testing but are also reusable if any other preview-style renderer
  is added later. Keep them as the single source of truth for
  link/image scheme validation.

### Rebuild instructions (after `git clone` of v0.2.3)

```bash
npm install            # picks up the npm audit fix bumps
npm run build          # clean
npm run test:run       # 331 passing
npm run lint           # 0 errors / 0 warnings
npm audit              # 0 vulnerabilities
npm run dev            # http://localhost:5173 (no CSP, HMR works)
npm run preview        # production build with CSP enforced
```

## [0.2.2] - 2026-04-25

Bug-fix release. Fixes the two latent `createTagSyncExtension` defects
that were discovered (and pinned with characterization tests) during the
v0.2.1 coverage sprint. **User-visible improvement**: opening and closing
XML tag names now stay in sync as you type or paste a rename, both
character-by-character and via whole-name replacement.

### Fixed

- **tagSync rename listener never actually synced sibling tags**
  (`src/components/Editor/tagSync.ts`). The listener queried
  `findMatchingTag` against the *new* (mid-rename) tag name, which by
  construction had no match in the document, so the sync silently
  no-oped on every interactive edit. Real-time UX appeared to work only
  because CodeMirror's `autoCloseTags` extension creates the matching
  closing tag at `>` time.

  The listener now resolves the matching tag in `update.startState.doc`
  (where both sides still share the OLD name) and translates its
  position into the post-change document via `update.changes.mapPos`.
  Single-character typing, backspacing, and whole-name paste-rename all
  propagate correctly to the sibling tag.

- **Progressive-deletion listener interfered with renames**. When a
  multi-character `replace` (a paste, programmatic dispatch, or
  select-and-type) changed a tag's name, the progressive-deletion
  listener interpreted the name change as "the original tag was
  destroyed" and dispatched a sibling deletion that conflicted with
  the rename listener's sibling rename. The result was that the matching
  tag got wiped instead of renamed (the v0.2.1 characterization tests
  pinned the resulting `<bar>x` / `x</bar>` outputs).

  The listener's destruction predicate no longer fires when the tag at
  the same position is the same kind (opening / closing / self-closing)
  but has a different name — that is a rename and is handled by the
  rename listener.

### Test changes

- `tests/tagSyncExtension.test.ts` — the two characterization tests that
  pinned the buggy outputs are now behavioral assertions of the correct
  outputs. Added five new tests for previously-broken scenarios:
  single-character grow / shrink in opening and closing tags, and a
  nested same-name rename (`<div><div>x</div></div>` → rename outer to
  `box` keeps the inner pair untouched).

### Project metrics

| Metric | 0.2.1 | 0.2.2 |
|---|---|---|
| Tests | 286 → 300 (coverage sprint) | **305** |
| Line coverage | ~89% | ~89% |
| `tagSync.ts` line coverage | 88% | 88% |
| Known tagSync bugs | 2 (documented) | **0** |

### Rebuild instructions (after `git clone` of v0.2.2)

No new dev dependencies versus v0.2.1.

```bash
npm install
npm run build
npm run test:run       # 305 passing
npm run lint           # 0 errors / 0 warnings
npm run dev            # http://localhost:5173
```

## [0.2.1] - 2026-04-24

Second-wave architectural refactor following the v0.2.0 sprints. All seven
remaining items from the architectural review have landed. No user-facing
feature changes; the user-visible improvements are (1) a toast warning when
autosave is unavailable (Private Mode etc.), (2) the TEI P5 chunk no longer
downloads on initial page load for Lite users, and (3) cursor moves no
longer trigger full editor-tree re-renders.

### Added

#### Architecture / hooks

- `src/hooks/useWrapSelection.ts` — extracted "wrap selection in
  `<tagName>...</tagName>`" out of `EditorContext`. The hook joins
  `useEditor` + `useSchema` so neither provider has to import the other.
- `src/hooks/useEditorActions.ts` — `EditorActions` interface bundling the
  imperative editor mutations that need a live `EditorView`:
  `wrapSelection`, `insertAtCursor`, `replaceSelection`, `goToLine`.
  Replaces ~30 lines of inline `view.dispatch({...})` calls in `AIPanel`.
- `src/store/CursorContext.tsx` + `src/store/useCursor.ts` — separate
  Provider that owns the *live* cursor position. Only `StatusBar` and
  `BreadcrumbBar` subscribe, so cursor moves no longer re-render every
  editor consumer.

#### File I/O reliability

- `autoSave.ts` `startAutoSave` / `saveToIDB` / `loadFromIDB` now accept an
  optional `onError` handler. The App layer registers a handler that toasts
  the user *once per session* if IndexedDB is unavailable (typical in
  Private/Incognito mode), so users no longer wonder why their autosave
  silently disappears.

#### PWA cache invalidation

- New `injectPwaCacheVersion` Vite plugin in `vite.config.ts` rewrites the
  `__BUILD_HASH__` placeholder in `dist/sw.js` to
  `<package version>-<base36 timestamp>` at build time. Old caches are
  evicted on the next service-worker `activate`, so users always pick up
  fresh code on the visit after a deploy. The plugin runs only during
  `vite build`; in dev the literal placeholder is served, which is fine
  because `public/` files aren't transformed in dev.

### Changed

#### Performance

- **TEI P5 schema is now truly lazy-loaded** (deferred from v0.2.0, where
  only the chunk split landed). `getTeiAllElements()` is `async` and
  triggers a one-time dynamic `import('./teiP5Generated')`. The 528 KB
  chunk is no longer in the entry-HTML `modulepreload` list, so Lite-only
  users never download it. SchemaEngine.loadBuiltin already returned a
  Promise, so no consumer-side breakage.
- **Trade-off**: TEI Lite no longer enriches its element specs with
  P5 class-resolved attributes (e.g., `att.canonical`'s `@key`,
  `att.global.linking`'s `@corresp`). Lite still carries every attribute
  in `globalAttrs` plus the element-specific attrs declared in
  `teiStaticSchema.ts`. Users who need full P5 attribute completion
  should switch to **TEI All**.
- **Cursor state separated from content state** (P2-10). On every cursor
  change `XmlEditor` writes only to `CursorContext` (cheap, only
  re-renders `StatusBar` and `BreadcrumbBar`); the active document's
  persisted cursor (used by tab-switch restoration) is written on a
  500 ms debounce. Arrow-key / mouse-click cursor moves now skip the
  reducer entirely.
- `AIContext` message list **windowed render** (P2-11). Only the most
  recent 50 messages are placed in the DOM by default; older messages are
  revealed via a "Load older" button. `content-visibility: auto` on
  `.chat-message` lets the browser skip layout/paint of off-screen
  messages. No virtualization library added — the AI feature is mock-
  default-gated, and this is enough for realistic chat sizes.

#### Decoupling

- `EditorProvider` no longer calls `useSchema()`. Its `wrapSelection`
  callback was the only schema consumer; the logic now lives in
  `useWrapSelection`. The two providers are independently testable.
- `EditorContext.wrapSelection` removed from the value object; callers
  (`Toolbar`, `XmlEditor`, `AIPanel`) get the function from
  `useWrapSelection()` (or via `useEditorActions().wrapSelection`).

### Test changes

- `tests/xmlValidator.test.ts` was retargeted to the async P5 loader:
  every `getTeiAllElements()` call inside `describe()` blocks moved into
  `beforeAll(async () => { ... })`; in-`it` calls became `await`
  expressions.
- The "TEI Lite P5 Attribute Class Integration" describe was rewritten as
  "TEI Lite Static Attribute Coverage" — it now pins the static
  attribute set and explicitly asserts the *absence* of P5-class
  attributes (so a future regression that re-introduces P5 enrichment
  via a different path would be caught).
- The "@key on `<term>`" test in TEI Lite was deleted (duplicated by an
  equivalent assertion in the TEI All schema suite at line 1204).

### Project metrics (cumulative since 0.1.0)

| Metric | 0.1.0 | 0.2.0 | 0.2.1 |
|---|---|---|---|
| Initial JS load (Lite users) | ~700 KB | ~700 KB (P5 preloaded as sibling chunk) | **~170 KB main + ~143 KB react + ~435 KB codemirror** (P5 not preloaded) |
| Cursor-move re-renders | full editor tree | full editor tree | **StatusBar + BreadcrumbBar only** |
| Autosave-failure UX | silent | silent | one-shot toast |
| PWA cache invalidation | manual `CACHE_VERSION` bump | manual | **auto-stamped per build** |
| Tests | 236 | 286 | 286 (test count steady; coverage broader) |
| Lint errors / warnings | n/a (no lint) | 0 / 0 | 0 / 0 |

### Rebuild instructions (after `git clone` of v0.2.1)

```bash
npm install            # @testing-library/* and dev tools may have grown vs 0.2.0
npm run build          # tsc -b && vite build — clean
npm run test:run       # 286 passing (TEI All schema tests now async)
npm run lint           # 0 errors / 0 warnings
npm run dev            # http://localhost:5173
```

### Notes for contributors (additions)

- New cursor data flow:
  - **Live display** (StatusBar, BreadcrumbBar, AIPanel prompt context) →
    `useCursor()`.
  - **Persisted per-tab cursor** (so tab switches restore the position) →
    still in `OpenDocument.cursorLine` / `cursorColumn`, written on a
    500 ms debounce by `XmlEditor`.
  - Reducer's `setCursor` and `updateContentAndCursor` actions are still
    available; do not call them from a hot path. The XmlEditor stops
    using `updateContentAndCursor` entirely (uses `setContent` plus
    debounced `setCursor`).
- New imperative editor operations should go on
  `useEditorActions().{wrapSelection,insertAtCursor,replaceSelection,goToLine}`
  rather than reaching into `editorViewRef.current.dispatch(...)` from
  consumer components.
- TEI Lite users **do not** get P5 class-resolved attribute completion
  any more. If you add a new TEI Lite element that needs an attribute
  beyond `globalAttrs`, declare it explicitly in `TEI_LITE_ELEMENTS`
  (`teiStaticSchema.ts`).
- The PWA cache version is generated at build time. Do not hand-edit
  `__BUILD_HASH__` in `public/sw.js` — leave the placeholder.

## [0.2.0] - 2026-04-24

A foundational refactor focused on code quality, performance, and testability.
No user-facing feature changes — the editor behaves identically — but the
internal architecture is substantially improved and a real test/lint
infrastructure is now in place.

### Added

#### Tooling

- **ESLint 10** with `typescript-eslint`, `eslint-plugin-react-hooks` (v7,
  including the new `set-state-in-effect`, `refs`, `purity`, and
  `immutability` rules), and `eslint-plugin-react-refresh`. Configured via
  the new flat-config file `eslint.config.js`.
- **Prettier 3** with `.prettierrc.json` and `.prettierignore` for
  consistent formatting.
- **Vitest v8 coverage** reporter (`@vitest/coverage-v8`) wired into
  `vitest.config.ts`. Generates `text`, `html`, and `lcov` reports under
  `./coverage/`.
- **React Testing Library** (`@testing-library/react`,
  `@testing-library/jest-dom`, `@testing-library/user-event`) plus
  `tests/setup.ts` registering jest-dom matchers globally.
- New npm scripts: `lint`, `lint:fix`, `format`, `format:check`,
  `test:coverage`.

#### Architecture

- `src/schema/xmlTokenizer.ts` — a single, well-tested tag-level XML
  tokenizer used by the outline panel and the autocompletion engine.
  Exports:
  - `tokenizeXmlTags(xml)` — generator yielding `XmlTagToken`s with
    `kind`, `name`, `attributesText`, `offset`, `length`, `line`, `column`.
  - `getOpenElementStack(xml, offset?)` — open-element stack at a position,
    tolerant of mismatched closes.
  - `parseAttributes(text)` — `attr="v"` / `attr='v'` parser.
- `src/schema/schemaQuery.ts` — schema query helpers
  (`getElement`, `hasElement`, `getAttributes`, `getRequiredAttributes`,
  `getAttribute`, `getChildNames`). Replaces direct `schema.elementMap.get`
  reaches from outside the schema package.

#### Hook files (Provider/Hook split for Fast Refresh)

Each Context now lives in two files: a `XxxContext.tsx` that exports only
the Provider component, and a `useXxx.ts` that exports the Context object,
the value-type interface, and the hook. This satisfies React Refresh and
keeps non-component exports out of `.tsx` files.

- `src/store/useEditor.ts` (with `EditorContext`, `EditorContextValue`,
  `LegacyEditorState`)
- `src/store/useSchema.ts`
- `src/store/useWorkspace.ts`
- `src/ai/useAI.ts`
- `src/components/Toast/useToast.ts`
- `src/components/ContextMenu/useContextMenu.ts`

#### Tests

- `tests/xmlTokenizer.test.ts` — 19 cases covering CDATA, namespaces,
  multi-line tags, `>` inside attribute quotes, malformed-tag recovery,
  open-stack tolerance, etc.
- `tests/schemaQuery.test.ts` — 7 cases for the new query API.
- `tests/integration/editorContext.test.tsx` — 8 multi-tab provider tests
  (open/close/switch tabs, content preservation, dirty/saved, value
  memoization assertion).
- `tests/integration/schemaLoading.test.ts` — 8 tests against the *real*
  generated TEI Lite and TEI All schemas (catches generator/runtime drift).
- `tests/integration/realSchemaPipeline.test.ts` — 8 end-to-end validator
  + completion tests using the loaded TEI Lite schema.
- `tests/setup.ts` — jest-dom matcher registration.

Test count: **236 → 286** (+50).

### Changed

#### Performance

- **Vite chunk splitting**. `vite.config.ts` switched to a function-form
  `manualChunks` that puts `teiP5Generated.ts` (~528 KB) and
  `teiAutoGenerated.ts` into their own chunks. Main app bundle dropped
  from ~700 KB to **~170 KB**, with the heavy schema data fetched in
  parallel and independently cacheable across releases.
- **All four store contexts now memoize their value objects** via
  `useMemo`, with stable `useCallback`-wrapped dispatchers. Without this,
  every Provider rerender forced every consumer to rerender even when no
  state had changed:
  - `EditorContext` (28-field value)
  - `SchemaContext` (5)
  - `WorkspaceContext` (7)
  - `AIContext` (7)
  - `Toast` provider value (7) was also memoized for consistency.

#### React idioms

- Six `useEffect`-based "reset state when prop X changes" patterns were
  rewritten to the React docs' "Adjusting state when a prop changes" form
  (`if (prev !== curr) { setPrev(curr); ... }` at render time). These
  removed an extra render per reset and cleared the
  `react-hooks/set-state-in-effect` lint violations:
  - `CommandPalette` × 2 (query change, open transition)
  - `QuickTagMenu` × 2 (filter change, position close)
  - `XPathSearch` × 1 (expression/match-count change)
  - `SchemaContext` is the one remaining intentional case (a one-time
    async data fetch on mount); kept with a documented
    `eslint-disable-next-line` comment.
- `XmlEditor` content-ref effect dependency normalized to `[activeDoc]`.

#### Migration to shared modules

- `OutlinePanel.parseXmlWithRegex` now uses `tokenizeXmlTags` /
  `parseAttributes` from `xmlTokenizer.ts`. ~40 lines of duplicated
  regex-based parsing removed.
- `completionSource.getElementStack` and `getExistingChildren` now use
  `getOpenElementStack` / `tokenizeXmlTags`. The local `TAG_PARSE_REGEX`
  constant was removed.
- `completionSource.completeAttributeName`,
  `completeAttributeValue`, and the parent-spec lookup all go through
  `schemaQuery.ts` instead of touching `schema.elementMap` directly.
- `EditorContext.wrapSelection` uses `getRequiredAttributes` instead of
  filtering `attributes?.filter(a => a.required)` inline.

### Fixed

- **`AIContext.applyActionHandler` was a plain `let` inside the Provider
  body**, so it reset to `null` on every render. The setter looked
  correct but its writes were wiped by the next rerender. Replaced with
  `useRef` so the handler survives re-renders without triggering a
  re-render cascade across all AI consumers.
- **`AIPanel.hasSelection` was stored in a `useRef`** but read during
  render to drive the `AIActions` `hasSelection` prop. Refs do not
  trigger re-renders, so the UI never updated when selection appeared
  or disappeared. Converted to `useState` with a guarded setter
  (`setHasSelection(prev => prev === next ? prev : next)`) to avoid any
  re-render churn when the value is unchanged.
- **`AlertDialog` regex `/^[⚠️💡📁]/` was buggy** — the U+FE0F variation
  selector inside the warning emoji and the surrogate pairs in 💡/📁
  cause a character class to match unintended codepoints. Rewritten as
  `/^(⚠️|💡|📁)/u` (alternation + `u` flag).
- **`Toast.useRef(Date.now())` is impure during render**. Initialized to
  `0` instead; `startTimer()` overwrites with `Date.now()` before any
  reader needs it.
- **`Tooltip` ref-forwarding** — the `cloneElement(children, childProps)`
  ref-forwarding pattern triggers strict React 19 ref/immutability rules
  but is a legitimate use. Refactored the ref cast to a structural type
  (`{ current: HTMLElement | null }`) to avoid the deprecated
  `MutableRefObject` API and added documented `eslint-disable` comments
  explaining the design tradeoff (alternative: wrap children in a `<span>`,
  which would break CSS in many call sites).
- **Several `no-useless-assignment` and regex-noise issues**:
  `responseParser.ts`, `ChatMessage.tsx` (key++ in terminal positions),
  `tagSync.ts`, `XPathSearch.tsx` (unnecessary `\[` escapes inside
  character classes).
- **Unused imports/vars** in `tests/*.test.ts`,
  `scripts/generateTeiSchema.ts`, and an unused `eslint-disable`
  directive in `App.tsx`.

### Removed

- `src/utils/xmlUtils.ts` — both exports were dead code:
  - `checkWellFormed` had zero callers (the architectural review flagged
    it).
  - `getElementStack` was shadowed by an identically-named local
    function inside `completionSource.ts` that was the actual code path
    in use; no consumer ever imported the `xmlUtils` version.
- ~120 lines of duplicated regex-based tag parsing across
  `completionSource.ts` and `OutlinePanel.tsx` — replaced by
  `xmlTokenizer.ts` consumers.

### Project metrics

| Metric | Before (0.1.0) | After (0.2.0) |
|---|---|---|
| Initial JS bundle | ~700 KB | ~170 KB (TEI P5 split into a 528 KB sibling chunk) |
| ESLint setup | None | Flat config, 0 errors / 0 warnings |
| Prettier setup | None | Configured |
| Tests | 236 | 286 |
| Coverage reporter | None | v8 (`npm run test:coverage`) |
| Line coverage | (unmeasured) | ~81% |
| `react-hooks` set-state-in-effect violations | 6 | 0 |
| Direct `schema.elementMap.get` outside `src/schema/` | 4 sites | 0 |
| Distinct XML tag-parsers in the codebase | 3 | 1 (+ specialized validator) |
| Context value objects recreated every render | 4 | 0 (all `useMemo`-wrapped) |

### Rebuild instructions (after `git clone` of v0.2.0)

```bash
npm install            # installs ESLint, Prettier, Testing Library, coverage-v8 (additions vs 0.1.0)
npm run build          # tsc -b && vite build — should complete clean
npm run test:run       # 286 tests, all green
npm run lint           # 0 errors / 0 warnings expected
npm run dev            # http://localhost:5173
```

Optional:

```bash
npm run test:coverage  # generates ./coverage/ HTML report
npm run format:check   # verify Prettier formatting
npm run lint:fix       # auto-fix the auto-fixable subset
```

The deploy workflow (`.github/workflows/deploy.yml`) only runs
`npm ci && npm run build` and is unchanged — lint and tests are not
gated in CI yet.

### Notes for contributors

- The Provider/Hook file split is load-bearing for React Fast Refresh:
  `XxxContext.tsx` files must export *only* their Provider component.
  Put the `useXxx` hook, the `XxxContext` object, and any types in the
  paired `useXxx.ts` file.
- New code touching XML structure should prefer `xmlTokenizer.ts` over
  rolling fresh regexes. The exception is `xmlValidator.ts`, which
  intentionally keeps its own well-formedness path for accurate column
  recovery in the presence of multi-byte characters.
- New code outside `src/schema/` should access schemas through
  `schemaQuery.ts` rather than reading `schema.elementMap` directly.
- The lint setup uses the new `react-hooks` v7 rules (`set-state-in-effect`,
  `purity`, `refs`, `immutability`). When one of these fires, prefer a
  proper refactor; reach for `eslint-disable-next-line` only with a
  comment explaining why the pattern is legitimate (e.g. the SchemaContext
  initial-load case).

## [0.1.0] - 2026-04-23

Initial public release.

- Browser-based TEI XML editor (React 18 + CodeMirror 6 + Vite 6).
- Built-in TEI Lite (106 elements) and TEI All / P5 (588 elements) schemas.
- Custom RelaxNG (.rng) schema upload (TEI-conformant only).
- Multi-tab editing, outline tree, TEI→HTML preview, dark/light themes.
- PWA support with IndexedDB-backed autosave.
- Desktop-style File / Edit / View / Help menu bar.
- oXygen-style branding (logo, favicon, web fonts).
- Multi-line tag recognition fix in `xmlValidator` with comprehensive
  test coverage.
- GitHub Pages deployment workflow.
