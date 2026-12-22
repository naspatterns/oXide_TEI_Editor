/**
 * English messages: app (v0.10.1) — App.tsx (palette commands, toasts, About,
 * confirm dialogs), the toolbar (menus, schema/rules controls, search, XPath,
 * wrap), Help, the command palette, the context menu and SchemaIntake.
 * See ../messages.ts.
 */
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const appEn = {
  // ─── shared ───
  'app.common.close': 'Close',
  'app.common.cancel': 'Cancel',
  'app.loading': 'Loading...',

  // ─── menu bar (Toolbar.tsx); several are also palette commands ───
  'app.menu.file': 'File',
  'app.menu.edit': 'Edit',
  'app.menu.view': 'View',
  'app.menu.insert': 'Insert',
  'app.menu.help': 'Help',
  'app.menu.newDocument': 'New Document',
  'app.menu.newEmptyTab': 'New Empty Tab',
  'app.menu.openFile': 'Open File',
  'app.menu.save': 'Save',
  'app.menu.saveAs': 'Save As...',
  'app.menu.closeTab': 'Close Tab',
  'app.menu.undo': 'Undo',
  'app.menu.redo': 'Redo',
  'app.menu.find': 'Find',
  'app.menu.replace': 'Replace',
  'app.menu.toggleExplorer': 'Toggle File Explorer',
  'app.menu.codeView': 'Code View',
  'app.menu.splitView': 'Split View',
  'app.menu.preview': 'Preview',
  'app.menu.toggleTheme': 'Toggle Dark/Light Theme',
  'app.menu.referenceChecks': 'Check References (#id pointers, URIs)',
  'app.menu.commandPalette': 'Command Palette',
  'app.menu.specialCharacter': 'Special Character…',
  'app.menu.snippet': 'Snippet…',
  'app.menu.keyboardShortcuts': 'Keyboard Shortcuts',
  'app.menu.reportProblem': 'Report a Problem…',
  'app.menu.about': 'About oXide TEI Editor',

  // ─── toolbar buttons ───
  'app.toolbar.schema': 'Schema',
  'app.toolbar.wrapTip': 'Wrap selection with tag',
  'app.toolbar.wrapHint': 'Select text first',
  'app.toolbar.wrap': 'Wrap',
  'app.toolbar.searchTip': 'Search for tags',
  'app.toolbar.search': 'Search',
  'app.toolbar.editorViewTip': 'Editor view',
  'app.toolbar.splitViewTip': 'Split view',
  'app.toolbar.previewViewTip': 'Preview view',
  'app.toolbar.code': 'Code',
  'app.toolbar.split': 'Split',
  'app.toolbar.preview': 'Preview',

  // ─── command palette (App.tsx commands + CommandPalette.tsx) ───
  'app.cmd.loadSchema': 'Load Schema (.rng)...',
  'app.cmd.showProblems': 'Show All Problems',
  'app.cmd.insertCharacter': 'Insert Special Character…',
  'app.cmd.insertSnippet': 'Insert Snippet…',
  'app.category.file': 'File',
  'app.category.edit': 'Edit',
  'app.category.view': 'View',
  'app.category.search': 'Search',
  'app.category.schema': 'Schema',
  'app.category.insert': 'Insert',
  'app.category.help': 'Help',
  'app.category.other': 'Other',
  'app.palette.placeholder': 'Type a command or search...',
  'app.palette.searchLabel': 'Command search',
  'app.palette.listLabel': 'Commands',
  'app.palette.empty': 'No matching commands',
  'app.palette.navigate': '↑↓ Navigate',
  'app.palette.select': '↵ Select',
  'app.palette.close': 'esc Close',

  // ─── context menu ───
  'app.contextMenu.label': 'Context menu',

  // ─── App.tsx: files, insert, autosave, recovery ───
  'app.opened': (name: string) => `Opened ${name}`,
  'app.alreadyOpen': (name: string) => `${name} is already open — switched to its tab`,
  'app.openFailed': (detail: string) => `Could not open file: ${detail}`,
  'app.insertNeedsEditor': 'Open a document in the code editor first.',
  'app.autosave.saveUnavailable':
    'Autosave unavailable in this browser session (often Private/Incognito mode). Save manually before closing.',
  'app.autosave.loadUnavailable':
    'Could not check for recoverable autosaves (storage unavailable).',
  'app.recovery.recovered': (count: number) =>
    count === 1 ? 'Document recovered successfully' : `${count} documents recovered successfully`,
  'app.recovery.failed': (names: string) =>
    `Could not recover ${names} — the autosaved copy is kept and offered again next time.`,
  'app.recovery.untitled': 'Untitled',
  'app.about.message': (version: string) =>
    `v${version}\n\nA lightweight, browser-based TEI XML editor for Digital Humanities researchers.\n\n• Schema-aware autocomplete\n• Real-time validation\n• Multiple document tabs\n• Dark/Light themes`,
  'app.conflict.title': 'File Changed on Disk',
  'app.conflict.message': (name: string) =>
    `"${name}" was changed on disk after this tab opened or last saved it — by another program or another tab. Overwrite the file with this tab's text? (Cancel writes nothing; use Save As to keep both.)`,
  'app.conflict.overwrite': 'Overwrite',
  'app.unsaved.title': 'Unsaved Changes',
  'app.unsaved.message': (name: string) => `"${name}" has unsaved changes. Close anyway?`,

  // ─── Help (HelpDialog.tsx, helpShortcuts.ts, utils/appShortcuts.ts) ───
  'app.help.title': 'Keyboard Shortcuts',
  'app.help.listLabel': 'Shortcut list',
  'app.help.tip': '💡 Tip: In the Outline panel, click nodes to jump to that line in the editor.',
  'app.help.section.file': 'File and tabs',
  'app.help.section.view': 'View',
  'app.help.section.edit': 'Edit',
  'app.help.section.editor': 'Editor',
  'app.help.section.problems': 'Problems',
  'app.help.section.insert': 'Insert',
  'app.help.section.autocomplete': 'Autocomplete',
  'app.shortcut.newDocument': 'New document (from a template)',
  'app.shortcut.newEmptyTab': 'New empty tab',
  'app.shortcut.openFile': 'Open file',
  'app.shortcut.save': 'Save',
  'app.shortcut.saveAs': 'Save as…',
  'app.shortcut.closeTab': 'Close tab',
  'app.shortcut.goToTab': 'Go to tab 1 … 8',
  'app.shortcut.commandPalette': 'Command palette',
  'app.shortcut.toggleExplorer': 'Show/hide the file explorer',
  'app.shortcut.problems': 'List all problems, grouped by kind',
  'app.shortcut.specialCharacters': 'Insert a special character',
  'app.shortcut.undo': 'Undo',
  'app.shortcut.redo': 'Redo',
  'app.shortcut.find': 'Find and replace (search panel)',
  'app.shortcut.findNext': 'Find next',
  'app.shortcut.findPrevious': 'Find previous',
  'app.shortcut.goToLine': 'Go to line',
  'app.shortcut.selectNext': 'Select next occurrence',
  'app.shortcut.toggleComment': 'Toggle comment',
  'app.shortcut.indent': 'Indent',
  'app.shortcut.outdent': 'Outdent',
  'app.shortcut.indentLine': 'Indent line',
  'app.shortcut.outdentLine': 'Outdent line',
  'app.shortcut.moveLineUp': 'Move line up',
  'app.shortcut.moveLineDown': 'Move line down',
  'app.shortcut.fold': 'Fold block',
  'app.shortcut.unfold': 'Unfold block',
  'app.shortcut.nextProblem': 'Go to the next problem',
  'app.shortcut.showSuggestions': 'Show suggestions',
  'app.shortcut.acceptSuggestion': 'Accept suggestion',
  'app.shortcut.dismissSuggestions': 'Dismiss suggestions',

  // ─── schema selector (SchemaSelector.tsx) ───
  'app.schemaSelector.title': 'Select the schema for the current document',
  'app.schemaSelector.label': 'Schema for the current document',
  'app.schemaSelector.placeholder': 'Schema...',
  'app.schemaSelector.missing': (name: string, restoring: boolean) =>
    `${name} (${restoring ? 'restoring…' : 'not loaded'})`,
  'app.schemaSelector.loadTip':
    'Load a RELAX NG schema file (.rng) for this document — you can also drop the file onto the editor',
  'app.schemaSelector.load': 'Load…',
  'app.schemaSelector.writeTip': (href: string) =>
    `Declare this schema in the document: writes <?xml-model href="${href}"?> into its prolog (replacing an existing RELAX NG declaration)`,
  'app.schemaSelector.write': 'Write to document',
  'app.schemaSelector.hostTitle': 'This schema was supplied by the page that embeds the editor',
  'app.schemaSelector.manageTip':
    'Uploaded schemas remembered in this browser — remove ones you no longer need',
  'app.schemaSelector.manageLabel': (count: number) => `Manage uploaded schemas (${count})`,
  'app.schemaSelector.manage': (count: number) => `Uploaded (${count})…`,
  'app.schemaSelector.removeTitle': 'Remove schema?',
  'app.schemaSelector.removeMessage': (name: string, fileName: string, users: number) =>
    `Remove "${name}" (${fileName}) from this browser?` +
    (users > 0
      ? ` ${users} open ${plural(users, 'document uses', 'documents use')} it and will only be checked for well-formedness until you load the file again.`
      : ' You can load the file again at any time.'),
  'app.schemaSelector.remove': 'Remove',
  'app.schemaSelector.checks': (count: number) => `${count} ${plural(count, 'check', 'checks')}`,
  'app.schemaSelector.rulesTip': (counts: string, on: boolean) =>
    `This schema embeds Schematron rules: ${counts}` +
    ` (details: the Schematron counts in the status bar). Click to turn them ${on ? 'off' : 'on'}.`,
  'app.schemaSelector.rules': (on: boolean) => `Schema rules: ${on ? 'on' : 'off'}`,

  // ─── uploaded schemas dialog (CustomSchemasDialog.tsx) ───
  'app.customSchemas.title': 'Uploaded schemas',
  'app.customSchemas.intro':
    'Schemas you loaded are remembered in this browser. Remove one you no longer need.',
  'app.customSchemas.empty': 'No uploaded schemas.',
  'app.customSchemas.meta': (fileName: string, elements: number, inUse: number) =>
    `${fileName} · ${elements} ${plural(elements, 'element', 'elements')}` +
    (inUse > 0 ? ` · used by ${inUse} open ${plural(inUse, 'document', 'documents')}` : ''),
  'app.customSchemas.unrestored': 'could not be restored',
  'app.customSchemas.removeLabel': (name: string) => `Remove schema ${name}`,
  'app.customSchemas.remove': 'Remove…',

  // ─── Schematron rules control (SchematronSelector.tsx) ───
  'app.rulesSelector.activeTip': (counts: string, title: string) =>
    `Schematron rules: ${counts}${title ? ` — ${title}` : ''}. Click to remove.`,
  'app.rulesSelector.active': (name: string) => `Rules: ${name} ✕`,
  'app.rulesSelector.detailsTip': 'Which rules run, which are skipped and why',
  'app.rulesSelector.detailsLabel': (counts: string) => `Rule details: ${counts}`,
  'app.rulesSelector.details': 'Details',
  'app.rulesSelector.loadTip':
    'Load Schematron project rules (.sch) — validated on top of the schema. Choose included files together with it.',
  'app.rulesSelector.load': 'Rules...',

  // ─── tag search panel + XPath search ───
  'app.search.title': 'Search',
  'app.search.placeholder': 'Search...',
  'app.search.tagTip': 'Search by tag name',
  'app.search.tag': 'Tag',
  'app.search.attrTip': 'Search by attribute',
  'app.search.attr': 'Attr',
  'app.search.textTip': 'Search text content',
  'app.search.text': 'Text',
  'app.search.noMatches': 'No matches found',
  'app.search.line': (line: number) => `Ln ${line}`,
  'app.search.limited': 'Results limited to 100 matches',
  'app.search.count': (count: number) => `${count} ${plural(count, 'match', 'matches')}`,
  'app.xpath.previous': 'Previous (Shift+Enter)',
  'app.xpath.next': 'Next (Enter)',
  'app.xpath.clear': 'Clear',
  'app.xpath.more': (count: number) => `+${count} more results`,
  'app.xpath.invalidXml': 'Invalid XML document',
  'app.xpath.invalidSyntax': 'Invalid XPath syntax',
  'app.xpath.invalidExpression': 'Invalid XPath expression',

  // ─── wrap dialog (WrapTagDialog.tsx) ───
  'app.wrap.title': 'Wrap Selection with Tag',
  'app.wrap.selected': 'Selected:',
  'app.wrap.placeholder': 'Type tag name or filter...',
  'app.wrap.customHint': 'Press Enter to wrap with custom tag:',

  // ─── SchemaIntake.tsx ───
  'app.intake.fileInput': 'Schema file',
  'app.intake.rulesLoaded': (name: string, counts: string) => `Rules loaded: ${name} — ${counts}`,
  'app.intake.schemaLoaded': (
    name: string,
    elements: number,
    files: number,
    rules: string | null,
    appliedTo: number,
  ) =>
    `Schema loaded: ${name} — ${elements} ${plural(elements, 'element', 'elements')}` +
    (files ? ` from ${files} files` : '') +
    (rules !== null ? `, embedded Schematron: ${rules}` : '') +
    (appliedTo > 1 ? ` · applied to ${appliedTo} open documents` : ''),
  'app.intake.declaredNotLoaded': (fileName: string, schemaName: string) =>
    `${fileName} declares the schema "${schemaName}.rng", which is not loaded yet — only well-formedness is checked. Use "Load…" next to the schema list (or drop the .rng file here).`,
};
