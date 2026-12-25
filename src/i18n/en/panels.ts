/**
 * English messages: panels (v0.10.1). See ../messages.ts. Status bar, right
 * panel (outline, preview, problems), diagnostics lists, Schematron rules,
 * problem report dialog, editor chrome (tab bar, breadcrumb, quick tag menu,
 * empty state, completion details, scrollbar markers).
 */
const s = (n: number) => (n === 1 ? '' : 's');

export const panelsEn = {
  // ─── shared ───
  'panels.close': 'Close',
  'panels.cancel': 'Cancel',
  'panels.outline': 'Outline',
  'panels.preview': 'Preview',
  'panels.problems': 'Problems',
  'panels.line': (line: number) => `Line ${line}`,
  'panels.lineShort': (line: number) => `Ln ${line}`,
  'panels.lineMessage': (line: number, message: string) => `Line ${line}: ${message}`,
  'panels.lineColumn': (line: number, column: number) => `Ln ${line}, Col ${column}`,
  'panels.goToLine': (line: number) => `Go to line ${line}`,
  'panels.errors': (n: number) => `${n} error${s(n)}`,
  'panels.warnings': (n: number) => `${n} warning${s(n)}`,
  'panels.referenceWarnings': (n: number) => `${n} reference warning${s(n)}`,
  'panels.level.full': 'fully checked',
  'panels.level.limited': 'limited checking',
  'panels.level.basic': 'basic checking',
  'panels.level.none': 'not checked against a schema',

  // ─── app shell, right panel ───
  'panels.shell.toolbar': 'Main toolbar',
  'panels.shell.workspace': 'Editor workspace',
  'panels.right.loading': 'Loading...',
  'panels.right.outlineTitle': 'XML structure tree',
  'panels.right.previewTitle': 'Rendered HTML preview',
  'panels.right.problemsTitle': 'Validate every file in the workspace',
  'panels.right.aiTitle': 'Demo of an AI assistant — canned sample answers, not an AI model',
  'panels.right.aiLabel': 'AI demo (sample answers, not an AI model)',
  'panels.right.ai': 'AI (demo)',

  // ─── status bar ───
  'panels.status.label': 'Editor status',
  'panels.status.errorsTitle': 'Click to go to first error • Double-click to see all errors',
  'panels.status.errorsAria': (n: number, more: boolean) =>
    `${more ? 'More than ' : ''}${n} validation error${s(n)}. Press Enter to go to first error.`,
  'panels.status.errorsSummary': (countLabel: string, n: number, message: string) =>
    `${countLabel} error${s(n)}: ${message}`,
  'panels.status.showAllTitle': 'Show all problems, grouped by kind',
  'panels.status.showAllAria': (countLabel: string, n: number, kinds: number) =>
    `Show all ${countLabel} problem${s(n)}${kinds < n ? ` (${kinds} kind${s(kinds)})` : ''}`,
  'panels.status.showAll': (n: number, kinds: number) =>
    kinds < n ? `All (${kinds} kind${s(kinds)})…` : 'All…',
  'panels.status.restoring': 'Restoring stored schemas…',
  'panels.status.loadingSchema': 'Loading schema…',
  'panels.status.checking': 'Checking…',
  'panels.status.wellFormedLimitedAria': 'Document is well-formed; not checked against the schema',
  'panels.status.wellFormedNoSchemaAria': 'Document is well-formed; schema not loaded',
  'panels.status.wellFormedLimited': 'Well-formed (not checked against the schema)',
  'panels.status.wellFormedNoSchema': 'Well-formed (not checked against a schema)',
  'panels.status.validAria': 'Document is valid',
  'panels.status.valid': 'Valid',
  'panels.status.noErrorsAria': (limited: boolean) =>
    `No errors found; ${limited ? 'limited' : 'basic'} checking only`,
  'panels.status.noErrors': (limited: boolean) =>
    `No errors found (${limited ? 'limited' : 'basic'} checking)`,
  'panels.status.limitedTitle':
    'The full grammar is not available, so simpler rules were used — some errors can be missed.',
  'panels.status.basicTitle':
    'This schema has no usable grammar, so simpler rules were used — some errors can be missed.',
  'panels.status.currentFile': 'Current file',
  'panels.status.untitled': 'Untitled',
  'panels.status.cursorAria': (line: number, column: number) =>
    `Cursor at line ${line}, column ${column}`,
  'panels.status.missingTitle': (name: string) =>
    `This document declares ${name}.rng, which is not loaded. Click to choose the file.`,
  'panels.status.missing': (name: string) => `⚠ ${name}.rng not loaded — click to load`,
  'panels.status.loadFailedTitle': (name: string, error: string) =>
    `The ${name} schema could not be loaded (${error}). The document is only checked for well-formedness. Click to try again.`,
  'panels.status.loadingNamed': (name: string) => `Loading ${name}…`,
  'panels.status.notInBuild': (name: string) => `${name} is not in this build`,
  'panels.status.notInBuildTitle': (name: string) =>
    `This copy of the editor has no built-in schemas (slim build), so ${name} cannot be used: the document is only checked for well-formedness. The page that embeds the editor supplies the schema.`,
  'panels.status.loadFailed': (name: string) => `⚠ ${name} could not be loaded — click to retry`,
  'panels.status.grammarFailedTitle': (name: string, error: string) =>
    `The full ${name} grammar could not be loaded (${error}). The document is checked with simpler rules that can miss some errors. Click to try again.`,
  'panels.status.loadingGrammar': 'Loading the full grammar…',
  'panels.status.grammarFailed': 'Limited checking — full grammar could not be loaded (retry)',
  'panels.status.entitiesLimited': 'Limited checking — entities not expanded',
  'panels.status.referencesTitle':
    'Pointers (#id) that name no xml:id in this document, or malformed URIs. These are warnings, not validity errors. Turn the check off in View › Check References.',
  'panels.status.schemaAria': (name: string, elements: number, assumed: boolean) =>
    `Schema: ${name} with ${elements} elements${assumed ? ' (assumed: the document declares no schema)' : ''}`,
  'panels.status.assumedTitle': (name: string) =>
    `The document declares no schema (no <?xml-model?>), so ${name} is assumed. Choose a schema in the toolbar and use "Write to document" to declare it.`,
  'panels.status.assumed': ' — assumed, none declared',
  'panels.status.hostSchema': ' — from the embedding page',
  'panels.status.hostSchemaTitle': (name: string) =>
    `The page that embeds the editor supplied ${name}. It is used whatever schema the document itself declares.`,
  'panels.status.basicChecking': 'basic checking',
  'panels.status.basicCheckingTitle':
    'This schema could not be compiled into a full grammar (it uses a RELAX NG construct the editor does not support), so documents are checked with simpler rules.',
  'panels.status.problemsHeading': (countLabel: string, n: number, kinds: number, refs: number) =>
    `Problems (${countLabel}${kinds < n ? ` in ${kinds} kind${s(kinds)}` : ''})` +
    (refs > 0 ? ` · ${refs} reference warning${s(refs)}` : ''),
  'panels.status.closeProblems': 'Close problems list',
  'panels.status.notChecked': 'Not checked yet.',
  'panels.status.noProblems': 'No problems in this document.',
  'panels.status.problemsList': 'Problems in this document',

  // ─── grouped diagnostics ───
  'panels.diag.hide': 'Hide the locations',
  'panels.diag.show': 'Show every location',
  'panels.diag.occurrences': (n: number) => `${n} occurrence${s(n)}`,
  'panels.diag.locationsOf': (label: string) => `Locations of: ${label}`,

  // ─── Problems panel (workspace validation) ───
  'panels.problems.gone': (path: string) =>
    `${path} is no longer in the open folder — refresh the file tree or validate again.`,
  'panels.problems.openFailed': (path: string, error: string) => `Could not open ${path}: ${error}`,
  'panels.problems.runTitle': 'Validate every XML file in the workspace',
  'panels.problems.needsFolder': 'Open a project folder first',
  'panels.problems.validating': (done: number, total: number) => `Validating… ${done}/${total}`,
  'panels.problems.validate': 'Validate workspace',
  'panels.problems.cancelAria': 'Cancel workspace validation',
  'panels.problems.noFolder': 'Open a project folder to validate the whole corpus.',
  'panels.problems.intro':
    'Run “Validate workspace” to check every XML file against its schema and the active Schematron rules.',
  'panels.problems.cancelled': (checked: number, total: number) =>
    `Cancelled — partial results: only ${checked} of ${total} file${s(total)} were checked.`,
  'panels.problems.filesChecked': (n: number) => `${n} file${s(n)} checked`,
  'panels.problems.schemaFilesSkipped': (n: number) => ` (${n} schema file${s(n)} skipped)`,
  'panels.problems.schematronSkipped': (checks: number, files: number) =>
    `${checks} Schematron check${s(checks)} could not be evaluated in ${files} file${s(files)} (not counted as problems).`,
  'panels.problems.levels': (breakdown: string) =>
    `Checking: ${breakdown}. Files checked without the full grammar can still contain errors.`,
  'panels.problems.levelCount': (n: number, label: string) => `${n} ${label}`,
  'panels.problems.cleanSoFar': 'No problems in the files checked so far',
  'panels.problems.allValid': '✓ All files valid',
  'panels.problems.cleanPartial': (full: number, total: number) =>
    `No problems found — but only ${full} of ${total} file${total === 1 ? ' was' : 's were'} fully checked`,
  'panels.problems.refsBelow': ' (reference warnings below)',
  'panels.problems.levelTitle': 'How thoroughly this file was checked',
  'panels.problems.refTitle': 'Reference warnings (pointers to no xml:id, malformed URIs)',
  'panels.problems.refCount': (n: number) => `${n} ref`,
  'panels.problems.skippedTitle': 'Schematron checks that could not be evaluated on this file',
  'panels.problems.notEvaluated': (n: number) => `${n} not evaluated`,
  'panels.problems.listLabel': (file: string) => `Problems in ${file}`,

  // ─── Schematron rules ───
  'panels.rules.counts': (active: number, skipped: number) =>
    `${active} active · ${skipped} skipped`,
  'panels.rules.schemaRules': (name: string) => `Schema rules (${name})`,
  'panels.rules.projectRules': (name: string) => `Project rules: ${name}`,
  'panels.rules.xpath1': (binding: string | null) =>
    `XPath 1.0 rules (${binding ? `queryBinding "${binding}"` : 'no queryBinding'})`,
  'panels.rules.xpath2': (binding: string | null) =>
    `XPath 2.0 rules (${binding ? `queryBinding "${binding}"` : 'no queryBinding'})`,
  'panels.rules.off': 'Schematron: off',
  'panels.rules.button': (counts: string, here: number) =>
    `Schematron: ${counts}${here > 0 ? ` · ${here} not evaluated here` : ''}`,
  'panels.rules.buttonTitle': 'Which Schematron rules run, which are skipped and why',
  'panels.rules.loadingXPath2': ' (loading XPath 2.0…)',
  'panels.rules.title': 'Schematron rules',
  'panels.rules.none': 'No Schematron rules apply to this document.',
  'panels.rules.turnedOff': ' — turned off',
  'panels.rules.phase': (phase: string) => ` · phase "${phase}"`,
  'panels.rules.engineLoaded': 'XPath 2.0 engine loaded.',
  'panels.rules.engineLoading': (n: number) =>
    `Loading the XPath 2.0 engine… (${n} check${s(n)} wait for it)`,
  'panels.rules.engineFailed': (error: string) =>
    `The XPath 2.0 engine could not be loaded (${error}).`,
  'panels.rules.retrying': 'Retrying…',
  'panels.rules.retry': 'Retry',
  'panels.rules.skipsOf': (label: string) => `Skipped checks of ${label}`,
  'panels.rules.checks': (n: number) => `${n} check${s(n)}: `,
  'panels.rules.onDocument': 'On this document',
  'panels.rules.note':
    'Skipped checks are never reported as errors: a document can still break a rule that was skipped.',

  // ─── problem report dialog (the report text itself stays English) ───
  'panels.report.copied': 'Report copied to the clipboard',
  'panels.report.copyFailed': 'Could not copy — select the text and copy it manually',
  'panels.report.title': 'Report a Problem',
  'panels.report.question': 'What happened, and what did you expect?',
  'panels.report.placeholder': 'e.g. I loaded my .rng file and a valid document shows errors…',
  'panels.report.details': 'Details that will be included',
  'panels.report.note':
    "Your document's text and file name are not included. Nothing is sent until you copy the report or open the issue form yourself.",
  'panels.report.copy': 'Copy report',
  'panels.report.openIssue': 'Open GitHub issue…',

  // ─── preview (its own messages; the rendered document is not translated) ───
  'panels.preview.parseError': (detail: string) => `XML Parse Error: ${detail}`,
  'panels.preview.unparsable': 'Unable to parse XML',

  // ─── editor chrome ───
  'panels.breadcrumb.empty': 'No document path',
  'panels.tabs.close': 'Close',
  'panels.tabs.closeOthers': 'Close Others',
  'panels.tabs.closeAll': 'Close All',
  'panels.tabs.copyPath': 'Copy Path',
  'panels.tabs.list': 'Open documents',
  'panels.tabs.unsaved': (name: string) => `${name} (unsaved changes)`,
  'panels.tabs.closeTab': 'Close tab',
  'panels.tabs.closeNamed': (name: string) => `Close ${name}`,
  'panels.tabs.fontSmaller': 'Decrease editor font size',
  'panels.tabs.fontLarger': 'Increase editor font size',
  'panels.tabs.unsavedTitle': 'Unsaved Changes',
  'panels.tabs.unsavedMessage': (name: string) => `"${name}" has unsaved changes. Close anyway?`,
  'panels.quickTag.title': 'Wrap with tag',
  'panels.quickTag.filter': 'Filter tags... (↑↓ to navigate)',
  'panels.quickTag.count': (n: number) => `${n} tags`,
  'panels.quickTag.required': (attrs: string) => `Required: ${attrs}`,
  'panels.quickTag.custom': (name: string) => `Press Enter to wrap with <${name}>`,
  'panels.quickTag.more': (n: number) => `+${n} more tags...`,
  'panels.editor.empty': 'No document open',
  'panels.editor.hintNew': 'Press Ctrl+N to create a new document',
  'panels.editor.hintOpen': 'or Ctrl+O to open a file',
  'panels.editor.hintDrag': 'or drag XML files here',
  'panels.editor.drop': 'Drop an XML file to open it — or a .rng schema to use it',
  'panels.completion.closeTag': 'Close tag',
  'panels.completion.required': (doc: string) => `(required) ${doc}`,

  // ─── outline ───
  'panels.outline.fontSmaller': 'Decrease outline font size',
  'panels.outline.fontLarger': 'Increase outline font size',
  'panels.outline.tree': 'Document outline',
  'panels.outline.parseIssues': (n: number) => `⚠ Parse Issues (${n})`,
  'panels.outline.moreIssues': (n: number) => `+${n} more issues...`,
  'panels.outline.unparsable': 'Unable to parse XML structure.',
  'panels.outline.fixFirst': 'Fix any syntax errors first.',
};
