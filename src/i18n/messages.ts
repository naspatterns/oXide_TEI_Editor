/**
 * THE message table (v0.8.0; complete UI since v0.10.1): every user-facing
 * string, keyed. English (`en`, this file) is the default and the source of
 * the key set; every other language is typed against it (`Messages`), so a
 * key missing in a translation is a compile error.
 *
 * Only English is in the main bundle. Korean lives in ./ko.ts and is loaded
 * on demand (translate.ts `loadLocaleTable`) — before the first render when
 * it is the chosen language (main.tsx), so there is no flash of English.
 *
 * The table is split by area: the entries below (schema files, intake, AI
 * demo, embedding — the v0.8.0–v0.10.0 strings) and one module per UI area
 * under ./en/ (with its translation under ./ko/).
 *
 * Messages are plain strings or functions of their parameters (no markup:
 * they are rendered as text). Messages with numbers take the number and
 * choose their own wording (English singular/plural; Korean has none), so
 * no caller builds a plural. Read them through `t()` / `useT()` (i18n.ts).
 *
 * The problem report (utils/problemReport.ts), the CLI and the embedding
 * protocol stay English on purpose: they are read by the maintainer or by
 * programs.
 */
import { uiEn } from './en';

const ROMA_EN =
  'Use a .rng file downloaded from TEI Roma (https://roma.tei-c.org/) as "RELAX NG schema (XML syntax)".';

export const en = {
  // ─── schema files (schemaFile.ts, SchemaEngine.ts) ───
  'schema.selectedFile': 'the selected file',
  'schema.rngOld': (file: string) =>
    `⚠️ ${file}: this is the old RELAX NG 0.9 format.\n\n` +
    'This editor reads RELAX NG 1.0 (xmlns="http://relaxng.org/ns/structure/1.0") only.\n\n' +
    '💡 What to do:\n' +
    '• Convert it again with trang: java -jar trang.jar old.rng new.rng\n' +
    `• ${ROMA_EN}`,
  'schema.rnc': (file: string) =>
    `⚠️ ${file}: RELAX NG Compact syntax (.rnc) is not supported.\n\n` +
    '💡 What to do:\n' +
    '• Convert it to the XML syntax with trang: java -jar trang.jar schema.rnc schema.rng\n' +
    `• ${ROMA_EN}`,
  'schema.dtd': (file: string) =>
    `⚠️ ${file}: DTDs are not supported.\n\n` +
    '💡 What to do:\n' +
    '• Convert it with trang: java -jar trang.jar schema.dtd schema.rng\n' +
    `• ${ROMA_EN}`,
  'schema.xsd': (file: string) =>
    `⚠️ ${file}: W3C XML Schema (.xsd) is not supported.\n\n` + '💡 What to do:\n' + `• ${ROMA_EN}`,
  'schema.odd': (file: string) =>
    `⚠️ ${file}: this is a TEI ODD (schema specification). An ODD cannot be used as a schema itself.\n\n` +
    '💡 What to do:\n' +
    '• Upload the ODD to TEI Roma (https://roma.tei-c.org/), download "RELAX NG schema (XML syntax)" and load that .rng file.',
  'schema.teiDocument': (file: string) =>
    `⚠️ ${file}: this is a TEI document, not a schema.\n\n` +
    'Choose a schema (.rng) file. To edit this file, open it with File › Open.',
  'schema.otherXml': (file: string) =>
    `⚠️ ${file}: not a RELAX NG schema.\n\n` +
    'The root element must be RELAX NG\'s <grammar> (xmlns="http://relaxng.org/ns/structure/1.0").\n\n' +
    `💡 ${ROMA_EN}`,
  'schema.notXml': (file: string) =>
    `⚠️ ${file}: not an XML file.\n\n` +
    'Choose a RELAX NG schema file (XML syntax, .rng).\n\n' +
    `💡 ${ROMA_EN}`,
  'schema.noElements': (file: string) =>
    `⚠️ ${file}: no element definition (<element>) was found in the schema.\n\n` +
    'The file seems to be empty or not RELAX NG.\n\n' +
    `💡 ${ROMA_EN}`,
  'schema.moreFiles': (count: number) => `… and ${count} more`,
  'schema.needsIncludes': (file: string, count: number, list: string) =>
    `⚠️ ${file}: this schema is split into several files, and ${count} of the files it includes ${count === 1 ? 'is' : 'are'} missing:\n` +
    `${list}\n\n` +
    'The schema was not registered (it cannot check anything with parts missing).\n\n' +
    '💡 What to do:\n' +
    `• Load the schema again and choose ${file} together with the files above in the file dialog (Ctrl/⌘+click). When dragging, drop them together.\n` +
    '• Or open the folder that holds the schema files as a project (Open Project) and use the schema from there.\n' +
    '• Or load a single flattened schema: java -jar jing.jar -s schema.rng > flat.rng',
  'schema.includeError': (file: string, detail: string) =>
    `⚠️ ${file}: the files of this multi-file schema could not be combined.\n\n${detail}\n\n` +
    "The schema was not registered. Its files do not fit together as the RELAX NG specification requires (4.6 externalRef, 4.7 include) — tell the schema's author, or use a flattened schema.",
  'schema.ambiguousSet': (list: string) =>
    '⚠️ Several schema files were chosen together, and it is not clear which one is the main schema:\n' +
    list +
    '\n\nChoose one main schema and only the files it includes (include/externalRef).',
  'schema.notWellFormed': (file: string, detail: string) =>
    `⚠️ ${file}: the file has XML syntax errors and cannot be read.\n\n` +
    (detail ? `${detail}\n\n` : '') +
    'The file may be damaged, or its download was cut short. Download the schema file again.',
  'schema.schematronNotSchema': (file: string) =>
    `⚠️ ${file}: this is a Schematron rules file.\n\nIt holds rules, not a schema: load it with the "Rules…" button in the toolbar.`,

  // ─── schema intake (SchemaIntake.tsx) ───
  'intake.noticeTitle': 'Schema notice',
  'intake.rulesUnreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the Schematron rules could not be read.\n\n${detail}`,
  'intake.schemaUnreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the schema could not be read.\n\n${detail}`,
  'intake.unknownError': 'unknown error',
  'intake.schematronInSet': (path: string) =>
    `⚠️ ${path}: this is a Schematron rules file. Load it separately from the schema files, with the "Rules…" button in the toolbar.`,
  'intake.notASchema': (path: string) => `⚠️ ${path}: not a schema.`,
  'intake.setNotLoaded': (why: string) =>
    `${why}\n\n(The other files chosen with it were not loaded either.)`,
  'intake.fileUnreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the file could not be read.\n\n${detail}`,
  'intake.rngTitle': 'RELAX NG schema',
  'intake.rngQuestion': (file: string) =>
    `"${file}" is a RELAX NG schema file. Check documents against this schema? ("Open as document" edits the schema file itself.)`,
  'intake.rngQuestionSet': (file: string, count: number, names: string) =>
    `"${file}" is a RELAX NG schema file; the ${count} file${count === 1 ? '' : 's'} dropped with it (${names}) will be loaded too. Check documents against this schema? ("Open as document" edits the schema files themselves.)`,
  'intake.useAsSchema': 'Use as schema',
  'intake.openAsDocument': 'Open as document',

  // ─── declared schemas (schemaDetector.ts) ───
  'declared.dtd': (href: string) => `DTD schemas are not supported: ${href}`,
  'declared.dtdHint':
    'Convert the DTD to RELAX NG (.rng):\n' +
    '• with trang: java -jar trang.jar schema.dtd schema.rng\n' +
    '• online: https://relaxng.org/jclark/trang.html',
  'declared.xsd': (href: string) => `XSD schemas are not supported: ${href}`,
  'declared.xsdHint': 'Convert the XSD to RELAX NG (.rng).',
  'declared.rnc': (href: string) => `RNC (RELAX NG Compact) is not supported: ${href}`,
  'declared.rncHint':
    'Convert the RNC to RNG (RELAX NG XML syntax):\n• with trang: java -jar trang.jar schema.rnc schema.rng',
  'declared.warnings': '⚠️ Schema warnings:\n',
  'declared.recommended': '💡 Recommended:\n',
  'declared.roma': 'Download a .rng schema from https://roma.tei-c.org/.\n\n',
  'declared.or': 'Or: ',

  // ─── Schematron rules picker (SchematronSelector.tsx) ───
  'rules.noticeTitle': 'Rules notice',
  'rules.rngGiven': (file: string) =>
    `⚠️ ${file}: this is a RELAX NG schema file.\n\n` +
    'Load schemas with the "Load…" button next to the schema list. Schematron rules inside a schema are read at the same time.',
  'rules.unreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the Schematron rules could not be read.\n\n${detail}`,

  // ─── error boundary ───
  'errorBoundary.title': (label: string) => `Something went wrong while showing ${label}`,
  'errorBoundary.titleNoLabel': 'Something went wrong',
  'errorBoundary.detail': 'Your edits are still there. Try again, or switch to another tab.',
  'errorBoundary.retry': 'Try again',
  'errorBoundary.panel': 'the panel',

  // ─── AI panel (demo) ───
  'ai.error': (message: string) => `An error occurred: ${message}`,
  'ai.selectFirst': 'Select some text first',
  'ai.waiting': 'Waiting for the answer…',
  'ai.placeholder': 'Type a message… (Enter to send)',
  'ai.placeholderShort': 'Type a message…',
  'ai.copy': '📋 Copy',
  'ai.copied': '✓ Copied',
  'ai.selectedText': 'Selected text:',
  'ai.actionBlock': '_[Action block — apply with the buttons below]_',
  'ai.mockEmpty': 'How can I help? Ask about TEI XML encoding.',
  'ai.action.explain.label': 'Explain selection',
  'ai.action.explain.description': 'Explains the selected text or tags',
  'ai.action.explain.prompt':
    'Please explain the selected part. Which TEI tags are used, and what does each do?',
  'ai.action.fix.label': 'Fix errors',
  'ai.action.fix.description': 'Analyses the validation errors of this document and suggests fixes',
  'ai.action.fix.prompt':
    'This document has validation errors. Please analyse the cause of each and suggest how to fix it.',
  'ai.action.header.label': 'Generate header',
  'ai.action.header.description': 'Generates a teiHeader metadata template',
  'ai.action.header.prompt':
    'Please generate a suitable teiHeader for this document, with titleStmt, publicationStmt and sourceDesc.',
  'ai.action.structure.label': 'Analyse structure',
  'ai.action.structure.description': 'Analyses the document structure and suggests improvements',
  'ai.action.structure.prompt':
    'Please analyse the structure of this TEI document. Which elements are used, and what could be improved?',

  // ─── settings ───
  'settings.language': 'Language',

  // ─── embedding, links, OS launch (v0.10.0) ───
  'embed.waiting': 'Embedded editor — waiting for the page that embeds it to connect',
  'embed.notFramed':
    'Embed mode: this page is not inside another page, so nothing can control it. Nothing is stored in this mode.',
  'embed.controlledBy': (origin: string) => `Embedded editor — controlled by ${origin}`,
  'embed.storageNote': 'Nothing is stored in this browser; saving hands the text to that page.',
  'embed.readOnly': 'Read-only',
  'embed.editing': (unsaved: boolean) => `Editing${unsaved ? ' — unsaved changes' : ''}`,
  'embed.noHost': 'No page is connected to receive the text — nothing was saved.',
  'embed.savedToHost': 'Sent to the page for saving.',
  'link.opened': (name: string) => `Opened ${name} from the link — it is not saved anywhere yet.`,
  'link.tooLarge': (limit: string) =>
    `The document in this link is larger than ${limit} and was not opened.`,
  'link.unreadable': 'The document in this link could not be read (damaged or incomplete link).',
  'link.unsupported': 'This browser cannot open documents carried in links.',
  'link.copy': 'Copy Link to This Document',
  'link.copied': (name: string) =>
    `Link to ${name} copied. Anyone who opens it gets the full text of the document — it is inside the link.`,
  'link.copyTooLarge': (limit: string) =>
    `This document is too large for a link (the limit is ${limit} of link text). Save it as a file instead.`,
  'link.copyFailed': 'The link could not be copied to the clipboard.',
  'launch.notOpened': (name: string, reason: string) => `${name} could not be opened: ${reason}`,
  ...uiEn,
};

export type MessageKey = keyof typeof en;
export type Messages = {
  [K in MessageKey]: (typeof en)[K] extends (...args: infer A) => string
    ? (...args: A) => string
    : string;
};

/** A translation of a table: the same keys, the same parameters. */
export type Translation<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => string ? (...args: A) => string : string;
};
