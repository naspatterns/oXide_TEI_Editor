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

- Schema-aware autocompletion based on cursor context
- Real-time XML validation with inline error markers
- Multi-tab document editing
- XML outline tree with click-to-navigate
- TEI to HTML preview
- Opening/closing tag synchronization
- Dark and light themes
- PWA support for offline use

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
| TEI Lite | 140 | Official TEI Lite |
| TEI All | 588 | Full TEI P5 |
| Custom RNG | User-defined | **Load…** button, drag & drop, or automatic from an open project folder |

> **Custom schemas:** a document that declares `<?xml-model href=".../project.rng"?>` is matched to the loaded file of that name; loaded schemas are remembered across reloads, and Schematron rules embedded in the schema (ODD constraints) are applied when they are XPath 1.0. The schema must be RELAX NG in XML syntax; a schema split over several files (`<include>` / `<externalRef>`) works when you select (or drop) all of its files together, or when the schema sits in the project folder you opened — a missing file is named, never silently skipped. Files are never downloaded from the web, so a schema that refers to `http://…` URLs needs those files supplied locally too. RNC, XSD and DTD are not supported. Validation follows `xmllint --relaxng`: ID/IDREF/IDREFS attributes are checked (unique IDs, references that point to an ID), as are XSD date and number facets; datatype features it cannot evaluate with certainty (for example `anyURI` syntax, `\i`/`\c` in patterns) are accepted.
>
> **Note:** Custom RNG schemas must be TEI conformant. Non-TEI schemas (e.g., DocBook, DITA) are not supported by the validator.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full version history and rebuild
notes.

## Contact

For questions or bug reports, email hyoungseok.ham@gmail.com.

## License

GPL-3.0. See [LICENSE](LICENSE).
