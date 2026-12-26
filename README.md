<picture>
  <source media="(prefers-color-scheme: dark)" srcset="imgs/logo-oxygen-style-transparent.svg">
  <img src="imgs/logo-oxygen-style.svg" alt="oXide TEI Editor" height="60">
</picture>

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL%203.0-blue.svg)](LICENSE)
[![Build](https://github.com/naspatterns/oXide_TEI_Editor/actions/workflows/deploy.yml/badge.svg)](https://github.com/naspatterns/oXide_TEI_Editor/actions)

## About

oXide is a browser-based XML editor designed for encoding documents according to the [TEI (Text Encoding Initiative)](https://tei-c.org/) guidelines. It supports the full TEI P5 specification with 588 elements (TEI All) as well as TEI Lite (the 140 official elements). Users can also load custom RelaxNG schemas for specialized encoding projects.

The editor was developed to provide digital humanities researchers with a free, accessible alternative to commercial XML editors. It runs entirely in the browser with no server-side dependencies, supports offline use through PWA technology, and can be installed as a standalone application on desktop or mobile devices.

**[Live Demo](https://naspatterns.github.io/oXide_TEI_Editor/)**

## Features

- **Validation against the real grammar** — documents are checked with a RELAX NG engine against the official TEI Lite / TEI All grammars or your own schema, with results that agree with `xmllint --relaxng`; errors are underlined, listed, and grouped by kind. The status bar says how thoroughly a document was checked: _Valid_ only after a full grammar check; _limited_ or _basic checking_ otherwise; _well-formed only_ when the schema is missing.
- **The schema follows the document** — read from its `<?xml-model?>` declaration, also while you edit it. Choose another schema in the toolbar for one document, and **Write to document** to declare it in the file. When nothing is declared, TEI Lite is assumed and shown as an assumption.
- **Schematron** — rules embedded in the schema (ODD constraints) and a separate project rule file (**Rules…**), with XPath 2.0 support; see [Schematron](#schematron).
- **Reference warnings** — a `#id` pointer (in any attribute the schema types as a URI, e.g. `@target`, `@corresp`, `@wit`) that names no `xml:id` in the document, and URIs with a broken `%` escape or a second `#`, are shown as _reference warnings_: listed and counted apart, never errors, so a document with only these is still _Valid_. Turn them off in **View › Check References**.
- **Project folders** (Chrome/Edge) — file tree, schemas found next to the documents, and **Validate workspace** for the whole corpus (Problems panel).
- Schema-aware autocompletion, opening/closing tag sync, quick wrap-in-tag menu
- Multi-tab editing with crash recovery (autosave in the browser), save-conflict detection; each open tab keeps its own undo history, cursor, folds and scroll position
- Outline tree (keyboard navigable, fast on very large documents), breadcrumb, XPath search, TEI → HTML preview
- Command palette, keyboard shortcuts (Help → Keyboard Shortcuts; app shortcuts use Cmd on macOS and Ctrl elsewhere — Cmd/Ctrl+Shift+M lists every problem grouped by kind, F8 jumps to the next one), light/dark themes
- **Encoder helpers** — a _Verse_ template (`lg` / `l`) in New Document; **Insert › Special Character…** (Cmd/Ctrl+Shift+X: transliteration letters, combining marks, editorial signs, invisible spaces and joiners — search by Unicode name or code point, insert as the character or as `&#x…;`); **Insert › Snippet…** with built-in TEI snippets and your own (stored in the browser; `${cursor}` and `${selection}` markers)
- **English or Korean interface** — every menu, dialog, panel and validation message; View › Language switches at once, without a reload (the first start follows the browser's language). The validator itself, the command-line tool and the embedding protocol keep English messages
- Works offline and installs as an app (PWA); nothing is uploaded — files stay on your computer
- **Embeds in other web pages** (iframe + `postMessage`), **opens from links** that carry the document itself, and — once installed — **opens `.xml`/`.tei`/`.rng`/`.sch` files from your system**; see [Embedding, links and opening files](#embedding-links-and-opening-files)
- An **AI panel demo**: it shows canned sample answers, not an AI model, and never changes your document

## Quick Start

The easiest way to try oXide is the online demo — no installation required:

**https://naspatterns.github.io/oXide_TEI_Editor/**

To run locally:

```bash
git clone https://github.com/naspatterns/oXide_TEI_Editor.git
cd oXide_TEI_Editor
npm install
npm run dev
```

## Tech Stack

| Layer  | Technology           |
| ------ | -------------------- |
| UI     | React 18, TypeScript |
| Editor | CodeMirror 6         |
| Build  | Vite 6               |
| Test   | Vitest               |

## Scripts

| Command                 | Description                       |
| ----------------------- | --------------------------------- |
| `npm run dev`           | Development server                |
| `npm run build`         | Production build                  |
| `npm run build:lib`     | Node library + `oxide-validate`   |
| `npm run test:run`      | Run tests once                    |
| `npm run test`          | Run tests in watch mode           |
| `npm run test:coverage` | Run tests with v8 coverage report |
| `npm run lint`          | ESLint check                      |
| `npm run lint:fix`      | ESLint auto-fix                   |
| `npm run format`        | Prettier write                    |
| `npm run format:check`  | Prettier check                    |

## Browser Support

| Browser        | Directory Picker  |
| -------------- | ----------------- |
| Chrome/Edge    | Supported         |
| Firefox/Safari | Single files only |

## Schema Support

| Schema            | Elements | Description                                                                     |
| ----------------- | -------- | ------------------------------------------------------------------------------- |
| TEI Lite          | 140      | Official TEI Lite grammar                                                       |
| TEI All           | 588      | Official TEI All grammar (TEI P5)                                               |
| Your own RELAX NG | any      | **Load…** button, drag & drop, or found automatically in an open project folder |

Any RELAX NG schema in XML syntax works, TEI-based or not. A document that declares `<?xml-model href="…/project.rng"?>` uses the loaded file of that name; uploaded schemas are remembered in the browser (up to 8 — the app tells you when one is dropped, and lists any it could not restore under **Uploaded…**). When the project folder holds a newer version of a remembered schema, the folder's file is used. A schema split over several files (`<include>` / `<externalRef>`) works when you select or drop all its files together, or when it sits in the opened folder; a missing file is named, never skipped. Files are never downloaded from the web. RNC, XSD and DTD are not supported. Datatype details the engine cannot decide with certainty are accepted rather than guessed; for `anyURI` only the two certain mistakes above are reported, as reference warnings.

## Schematron

Schematron rules are checked on top of the schema, with the same underlines and problem lists:

- **Rules inside the schema** — the constraints TEI and ODD-generated schemas embed (`<sch:pattern>` in the `.rng`). They follow the document's schema and can be turned off with **Schema rules: on/off**.
- **Project rules** — a `.sch` file loaded with **Rules…** applies to every open document. If it uses `<sch:include>`, choose the included files together with it (nothing is downloaded).

Supported: `pattern` / `rule` / `assert` / `report`, `let` at every level, abstract rules (`extends`) and abstract patterns (`is-a`, `param`), `include`, phases (the `defaultPhase` runs), `value-of` and `name` in messages, `@role` (`error`/`fatal` → error, `warning`/`info` → warning; by default `assert` is an error, `report` a warning), and attribute and text contexts.

**XPath version.** A rule set's `queryBinding` decides: `xslt2` / `xslt3` / `xpath2` / … rules (TEI's own rules among them) are evaluated with XPath 2.0+ by [fontoxpath](https://github.com/FontoXML/fontoxpath), loaded only when such a rule set is in use and available offline afterwards; rule sets without a `queryBinding` (or with `xslt`) use XPath 1.0.

**Nothing is guessed.** A rule that cannot be evaluated with certainty — an undefined variable, a function the engine does not have, a missing include file, a pattern outside the active phase — is skipped and listed, never reported as an error. The status bar shows _Schematron: N active · M skipped_; click it for the list of skipped rules and their reasons. A check that fails with a runtime error on one document (for example `xs:integer(@n)` on a non-number) is counted as "not evaluated here" for that document.

Licences of bundled third-party code: [THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt).

## Using the validator outside the editor

The checks the editor runs — the RELAX NG grammar (the official TEI All / TEI Lite grammars or your own schema), the Schematron rules embedded in the schema, extra Schematron rule sets and the reference warnings — are also available as a Node.js library and as a command-line tool, `oxide-validate`, for scripts and continuous integration. They give the same diagnostics as the editor. Nothing is fetched from the network.

Requires Node.js 22 (22.12 or later) or 24+. The package is not on npm yet; build it from a checkout:

```bash
npm ci
npm run build:lib          # → dist-lib/ (ES modules + type declarations)
node dist-lib/cli.js --help
npm link                   # optional: puts oxide-validate on your PATH
```

### Command line

```bash
oxide-validate corpus/                                  # every .xml / .tei below the folder
oxide-validate 'texts/**/*.xml' --format json --output report.json
oxide-validate --schema tei_all --schematron house-rules.sch letters/*.xml
oxide-validate --schema project.rng --format sarif --output oxide.sarif corpus/
```

Each document is checked against its own `<?xml-model?>` declaration: a relative `href` is read from disk next to the document (with the files it includes), the official TEI URLs mean the built-in TEI All / TEI Lite, and any other absolute URL is reported as unavailable — never downloaded. A document that declares nothing is checked against TEI Lite and reported as _assumed_, as in the editor. `--schema` (`tei_all`, `tei_lite` or a `.rng` file) uses one schema for every document.

Output formats: `text` (default; `path:line:column: severity: message [source]`, one line per diagnostic), `json` (described by [schemas/oxide-validate-report-1.schema.json](schemas/oxide-validate-report-1.schema.json), `"version": 1`) and `sarif` (SARIF 2.1.0, for GitHub code scanning and other viewers). Columns count UTF-16 code units, as the editor does. Other options: `--schematron <file>` (repeatable), `--no-embedded-rules`, `--no-references`, `--quiet` (errors only), `--max-warnings <n>`, `--min-level <level>`; see `oxide-validate --help`.

| Exit status | Meaning                                                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0           | Every file is valid and was checked at the `--min-level` (default `full`: against a compiled grammar)                                                                                                        |
| 1           | Problems: an error, or warnings beyond what `--max-warnings` allows (by default any validity warning; reference warnings only count with `--max-warnings`)                                                   |
| 2           | Usage or I/O error: a bad option, no input, an unreadable file, schema or rule set                                                                                                                           |
| 3           | No problem found, but some file was checked below `--min-level`: _limited_ (its grammar or its entities could not be used), _basic_ (the schema has no usable grammar) or _none_ (no schema could be loaded) |

When several apply, the first in the order 2, 1, 3 wins.

### Library

```js
import {
  loadBuiltinSchema,
  loadRelaxNgSchema,
  loadSchematron,
  validateDocument,
  validatePaths,
  diskFileResolver,
} from 'oxide-tei-editor'; // or './dist-lib/index.js'
import { readFile } from 'node:fs/promises';

const teiAll = await loadBuiltinSchema('tei_all');
const result = await validateDocument(await readFile('letter.xml', 'utf8'), { schema: teiAll });
// { valid, wellFormed, checkingLevel: 'full' | 'limited' | 'basic' | 'none',
//   errorCount, warningCount, referenceWarningCount, skippedChecks,
//   diagnostics: [{ severity, source, message, line, column, … }] }

const project = await loadRelaxNgSchema(await readFile('schema/project.rng', 'utf8'), {
  path: 'project.rng',
  resolve: diskFileResolver('schema/project.rng'), // reads the files it <include>s
});
const rules = await loadSchematron(await readFile('house.sch', 'utf8'), {
  path: 'house.sch',
  resolve: diskFileResolver('house.sch'),
});
const { files } = await validatePaths(['a.xml', 'b.xml'], { schematron: rules });
```

`source` says what produced a diagnostic: `well-formedness`, `relaxng`, `schematron`, `reference` (advisory pointer warnings) or `checker` (a note about the check itself). Entries with a `notice` are notes, not problems in the document. `validateFiles()` takes any `{ path, read() }` inputs and a `resolveSchemaFile` callback, for files that are not on disk. Each diagnostic also carries a stable `code`, the element and attribute names involved and the complete lists of what the schema allows there: [docs/diagnostics.md](docs/diagnostics.md). The types are in `dist-lib/types/`.

## Embedding, links and opening files

### Embedding in another page

Open the editor with `?embed=1` in an `<iframe>` and drive it from the page around it (the _host_) with the typed host helper `dist-lib/embed-host.js` (`npm run build:lib`; dependency-free, also `import … from 'oxide-tei-editor/embed-host'`):

```js
import { OxideEmbed, oxideEmbedUrl } from './oxide-embed-host.js';

iframe.src = oxideEmbedUrl('https://editor.example/', { lang: 'en' });
const editor = await OxideEmbed.connect(iframe, { appOrigin: 'https://editor.example' });
await editor.load({ text, name: 'letter.xml', schema: { builtin: 'tei_all' } });
editor.on('validation', (v) => showProblems(v.diagnostics)); // same shape as the CLI's JSON report
editor.on('save', async ({ revision, text }) => {
  await store(text);
  await editor.markSaved(revision);
});
```

The host supplies the document (and, if it wants, a RELAX NG schema with its included files and Schematron rules); it receives change, unsaved-state and validation events and the user's saves, and can switch between viewing and editing at any time, go to a line, an `xml:id` or a character range, mark lines and passages, follow clicks and the caret, hide parts of the editor's frame, and set colours, fonts and the UI language. An embedded editor answers only its parent page, pins that page's origin at the handshake and addresses every message to it; it **reads and writes no browser storage** (no autosave, stored schemas, snippets or settings), and its file pickers, project explorer, tabs and new-document commands are off. A strip at the top names the page that controls it. Protocol reference, limits, compatibility rule and threat model: [docs/embedding-protocol.md](docs/embedding-protocol.md); working host pages: [examples/embed/](examples/embed/).

`npm run build:embed` makes a copy of the editor to serve from your own site (`dist-embed/`: relative URLs, always in embed mode, no service worker, no request to any other server). [docs/embedding-workbench.md](docs/embedding-workbench.md) goes through a complete integration.

What the editor keeps in the browser, under which names, and how data of versions before 0.12.1 is carried over: [docs/storage.md](docs/storage.md).

To check documents in a web page **without** the editor, import `dist-lib/browser.js` (`npm run build:lib`; also `oxide-tei-editor/browser`). It gives the same results as the Node.js library, with no React, no editor, no storage and no network:

```js
import { validate } from './oxide/browser.js';

const result = await validate(xmlText, { schema: rngText }); // or 'tei_all' / 'tei_lite'
```

### Links

- `?schema=tei_all|tei_lite`, `lang=en|ko` (this visit only), `view=code|split|preview`, `line=N&col=M` — unknown parameters are ignored.
- **File › Copy Link to This Document** puts the document itself, compressed, in the link's `#` fragment (up to 64 KB of link, 2 MB of text). Opening the link adds the document as a **new unsaved tab** — it never replaces or closes anything, and nothing is uploaded: browsers do not send the fragment to the server. Anyone with the link can read the text.

### Opening files from your system

Installed as an app (Chrome, Edge), the editor can be chosen to open `.xml`, `.tei`, `.rng` and `.sch` files ("Open with"). Files open as tabs in the running window (unsaved work stays), a `.rng` file gets the usual "use as schema?" question, and **Save** writes back to the file. Other browsers simply do not offer this.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full version history and rebuild
notes.

## Contact

For questions or bug reports, email hyoungseok.ham@gmail.com.

## License

GPL-3.0. See [LICENSE](LICENSE).
