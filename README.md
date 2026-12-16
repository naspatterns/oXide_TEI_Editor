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

- **Validation against the real grammar** — documents are checked with a RELAX NG engine against the official TEI Lite / TEI All grammars or your own schema, with results that agree with `xmllint --relaxng`; errors are underlined, listed, and grouped by kind. The status bar says how thoroughly a document was checked: *Valid* only after a full grammar check; *limited* or *basic checking* otherwise; *well-formed only* when the schema is missing.
- **The schema follows the document** — read from its `<?xml-model?>` declaration, also while you edit it. Choose another schema in the toolbar for one document, and **Write to document** to declare it in the file. When nothing is declared, TEI Lite is assumed and shown as an assumption.
- **Schematron** — rules embedded in the schema (ODD constraints, XPath 1.0) and a separate project rule file (**Rules…**).
- **Project folders** (Chrome/Edge) — file tree, schemas found next to the documents, and **Validate workspace** for the whole corpus (Problems panel).
- Schema-aware autocompletion, opening/closing tag sync, quick wrap-in-tag menu
- Multi-tab editing with crash recovery (autosave in the browser), save-conflict detection
- Outline tree, breadcrumb, XPath search, TEI → HTML preview
- Command palette, keyboard shortcuts (Help → Keyboard Shortcuts), light/dark themes
- Works offline and installs as an app (PWA); nothing is uploaded — files stay on your computer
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

| Layer | Technology |
|-------|------------|
| UI | React 18, TypeScript |
| Editor | CodeMirror 6 |
| Build | Vite 6 |
| Test | Vitest |

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run test:run` | Run tests once |
| `npm run test` | Run tests in watch mode |
| `npm run test:coverage` | Run tests with v8 coverage report |
| `npm run lint` | ESLint check |
| `npm run lint:fix` | ESLint auto-fix |
| `npm run format` | Prettier write |
| `npm run format:check` | Prettier check |

## Browser Support

| Browser | Directory Picker |
|---------|------------------|
| Chrome/Edge | Supported |
| Firefox/Safari | Single files only |

## Schema Support

| Schema | Elements | Description |
|--------|----------|-------------|
| TEI Lite | 140 | Official TEI Lite grammar |
| TEI All | 588 | Official TEI All grammar (TEI P5) |
| Your own RELAX NG | any | **Load…** button, drag & drop, or found automatically in an open project folder |

Any RELAX NG schema in XML syntax works, TEI-based or not. A document that declares `<?xml-model href="…/project.rng"?>` uses the loaded file of that name; uploaded schemas are remembered in the browser (up to 8 — the app tells you when one is dropped, and lists any it could not restore under **Uploaded…**). When the project folder holds a newer version of a remembered schema, the folder's file is used. A schema split over several files (`<include>` / `<externalRef>`) works when you select or drop all its files together, or when it sits in the opened folder; a missing file is named, never skipped. Files are never downloaded from the web. RNC, XSD and DTD are not supported. Datatype details the engine cannot decide with certainty (for example `anyURI` syntax) are accepted rather than guessed.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full version history and rebuild
notes.

## Contact

For questions or bug reports, email hyoungseok.ham@gmail.com.

## License

GPL-3.0. See [LICENSE](LICENSE).
