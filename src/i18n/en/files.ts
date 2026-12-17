/**
 * English messages: files (v0.10.1). See ../messages.ts.
 *
 * File explorer, file dialogs (new document, alert/confirm defaults,
 * recovery), save / open / drop notices, the insert dialogs (special
 * characters, snippets), the AI demo panel, notifications, the update
 * notice, stored-schema notices and the file tree scan.
 */

/** "n folders" with the English plural (internal helper). */
const folders = (count: number) => `${count} folder${count === 1 ? '' : 's'}`;

export const filesEn = {
  // ─── shared dialog buttons ───
  'files.dialog.ok': 'OK',
  'files.dialog.cancel': 'Cancel',
  'files.dialog.appName': 'oXide TEI Editor',

  // ─── file explorer ───
  'files.explorer.title': 'EXPLORER',
  'files.explorer.openFailed': (name: string, reason: string) =>
    `Could not open ${name}: ${reason}`,
  'files.explorer.readFailed': (name: string, reason: string) =>
    `Could not read ${name}: ${reason}`,
  'files.explorer.openFileFailed': (reason: string) => `Could not open file: ${reason}`,
  'files.explorer.menuOpen': 'Open',
  'files.explorer.menuUseAsSchema': 'Use as Schema',
  'files.explorer.menuCopyPath': 'Copy Path',
  'files.explorer.menuCopyName': 'Copy Name',
  'files.explorer.getStarted': 'Open a file to get started',
  'files.explorer.foldersHint': 'Project folders are supported in Chrome and Edge browsers',
  'files.explorer.welcome': 'Open a project or file',
  'files.explorer.welcomeHint':
    'Choose a project folder to browse multiple files, or open a single document',
  'files.explorer.openProject': 'Open Project',
  'files.explorer.openFile': 'Open File',
  'files.explorer.loading': 'Loading...',
  'files.explorer.refreshLabel': 'Refresh file list',
  'files.explorer.refresh': 'Refresh',
  'files.explorer.closeLabel': 'Close project',
  'files.explorer.closeTitle': 'Close Project',
  'files.explorer.treeLabel': (name: string | null) => `Files in ${name ?? 'project'}`,
  'files.explorer.noFiles': 'No XML files found',

  // ─── new document ───
  'files.newDoc.title': 'New TEI Document',
  'files.newDoc.create': 'Create',
  'files.template.minimal.name': 'Minimal',
  'files.template.minimal.description': 'Bare-bones TEI document with just the required elements',
  'files.template.letter.name': 'Letter',
  'files.template.letter.description': 'Correspondence template with opener, body, and closer',
  'files.template.drama.name': 'Drama',
  'files.template.drama.description': 'Play or dramatic text with cast list, acts, and scenes',
  'files.template.prose.name': 'Prose',
  'files.template.prose.description': 'Prose text with chapters and paragraphs',
  'files.template.verse.name': 'Verse',
  'files.template.verse.description': 'Poem with stanzas (lg) and numbered lines (l)',

  // ─── autosave recovery ───
  'files.recovery.title': (count: number) => (count > 1 ? 'Recover Documents' : 'Recover Document'),
  'files.recovery.message': (count: number, list: string) => {
    const plural = count > 1;
    return `Found ${count} autosaved document${plural ? 's' : ''} that ${plural ? 'were' : 'was'} not saved: ${list}. Recover ${plural ? 'them' : 'it'} into new tab${plural ? 's' : ''}? Discard deletes ${plural ? 'these copies' : 'this copy'}; closing this prompt keeps ${plural ? 'them' : 'it'} for next time.`;
  },
  'files.recovery.untitled': 'Untitled',
  'files.recovery.recover': 'Recover',
  'files.recovery.discard': 'Discard',

  // ─── saving, opening, dropping ───
  'files.save.downloaded': (name: string) => `Downloaded ${name} — check your Downloads folder`,
  'files.save.saved': (name: string) => `Saved ${name}`,
  'files.save.savedAs': (name: string) => `Saved as ${name}`,
  'files.save.savedPending': (name: string) =>
    `Saved ${name} — edits made while saving are not saved yet`,
  'files.save.savedAsPending': (name: string) =>
    `Saved as ${name} — edits made while saving are not saved yet`,
  'files.save.failed': (reason: string) => `Save failed: ${reason}`,
  'files.drop.opened': (name: string) => `Opened ${name}`,
  'files.drop.openedCount': (count: number) => `Opened ${count} files`,
  'files.drop.openFailed': (name: string) => `Failed to open ${name}`,
  'files.drop.skipped': (count: number) => `Skipped ${count} non-XML file${count === 1 ? '' : 's'}`,
  'files.picker.xmlFiles': 'XML Files',
  'files.picker.noFolders':
    'Folder opening requires Chrome or Edge browser. ' +
    'In Firefox or Safari, you can still open individual XML files.',

  // ─── project folder ───
  'files.workspace.openFailed': (reason: string) => `Could not open the folder: ${reason}`,
  'files.workspace.readFailed': (name: string, reason: string) =>
    `Could not read the folder "${name}": ${reason}`,
  'files.workspace.refreshFailed': (reason: string) => `Could not refresh the file tree: ${reason}`,
  'files.tree.unreadable': (count: number, names: string) =>
    `${folders(count)} could not be read (${names})`,
  'files.tree.tooDeep': (count: number, names: string) =>
    `${folders(count)} ${count === 1 ? 'is' : 'are'} nested too deeply to scan (${names})`,
  'files.tree.incomplete': (parts: string) =>
    `The file tree is incomplete: ${parts}. Files there are not shown and not validated.`,

  // ─── stored schemas ───
  'files.storedSchema.tooLarge': (name: string) =>
    `${name} is too large to be remembered in this browser — it is loaded now, but after a reload you will have to load the file again.`,
  'files.storedSchema.storageFailed': (name: string) =>
    `${name} could not be saved in this browser's storage — it is loaded now, but after a reload you will have to load the file again.`,
  'files.storedSchema.evicted': (max: number, list: string, count: number) =>
    `Only ${max} uploaded schemas are remembered: ${list} ${count === 1 ? 'was' : 'were'} removed from this browser's storage. ${count === 1 ? 'It stays' : 'They stay'} loaded until you reload the page.`,
  'files.storedSchema.builtinFailed': (name: string) =>
    `The ${name} schema could not be loaded. Documents that use it are only checked for well-formedness until it loads — click the schema warning in the status bar to retry.`,
  'files.storedSchema.needsIncludes':
    'It includes other files that were not stored with it (saved by an older version) — load the files again together.',
  'files.storedSchema.includeError':
    'Its included files no longer fit together — load the files again.',
  'files.storedSchema.unreadable': 'The stored copy could not be read as a RELAX NG schema.',

  // ─── insert dialogs (shared) ───
  'files.insert.close': 'Close',
  'files.insert.insert': 'Insert',

  // ─── special-character palette ───
  'files.palette.title': 'Insert special character',
  'files.palette.searchPlaceholder': 'Search: macron, dot below, U+0101…',
  'files.palette.searchLabel': 'Search characters by name or code point',
  'files.palette.groupLabel': 'Character group',
  'files.palette.allGroups': 'All groups',
  'files.palette.asReference': 'Insert as a character reference (&#x…;)',
  'files.palette.listLabel': 'Characters',
  'files.palette.noMatch': (query: string) => `No character matches “${query}”.`,
  'files.palette.hint': (count: number) =>
    `${count} character${count === 1 ? '' : 's'} · ↑↓ to choose · Enter to insert · Esc to close`,
  'files.charGroup.indicTransliteration': 'Indic transliteration',
  'files.charGroup.semiticTransliteration': 'Semitic transliteration',
  'files.charGroup.latinLetters': 'Latin letters',
  'files.charGroup.combiningMarks': 'Combining marks',
  'files.charGroup.punctuation': 'Punctuation',
  'files.charGroup.editorialSigns': 'Editorial signs',
  'files.charGroup.spacesAndJoiners': 'Spaces and joiners',
  'files.charGroup.indicPunctuation': 'Indic punctuation',
  'files.charGroup.eastAsianPunctuation': 'East Asian punctuation',
  'files.charGroup.greek': 'Greek',

  // ─── snippets ───
  'files.snippets.title': 'Snippets',
  'files.snippets.editTitle': 'Edit snippet',
  'files.snippets.newTitle': 'New snippet',
  'files.snippets.readFailed':
    'Your snippets could not be read: the browser storage is not available. Built-in snippets still work.',
  'files.snippets.saved': (name: string) => `Saved “${name}”.`,
  'files.snippets.deleted': (name: string) => `Deleted “${name}”.`,
  'files.snippets.search': 'Search snippets',
  'files.snippets.new': 'New…',
  'files.snippets.builtIn': 'built-in',
  'files.snippets.noMatch': (query: string) => `No snippet matches “${query}”.`,
  'files.snippets.textOf': (name: string) => `Text of ${name}`,
  'files.snippets.hint':
    '${cursor} marks where the caret goes, ${selection} is replaced by the selected text.',
  'files.snippets.edit': 'Edit…',
  'files.snippets.delete': 'Delete…',
  'files.snippets.copy': 'Copy…',
  'files.snippets.copyName': (name: string) => `${name} (copy)`,
  'files.snippets.name': 'Name',
  'files.snippets.text': 'Text',
  'files.snippets.save': 'Save',
  'files.snippets.deleteLabel': 'Delete snippet',
  'files.snippets.deleteQuestion': (name: string) =>
    `Delete the snippet “${name}”? This cannot be undone.`,
  'files.snippets.keep': 'Keep',
  'files.snippets.deleteConfirm': 'Delete',
  'files.snippets.problem.emptyName': 'Give the snippet a name.',
  'files.snippets.problem.tooLarge': (maxName: number, maxBody: number) =>
    `The snippet is too large (name up to ${maxName} characters, text up to ${maxBody.toLocaleString('en')}).`,
  'files.snippets.problem.tooMany': (max: number) =>
    `You already have ${max} snippets — delete one first.`,
  'files.snippets.problem.notFound': 'That snippet no longer exists (deleted in another tab?).',
  'files.snippets.problem.storage':
    'The snippet could not be saved: the browser storage is not available (private mode, or full).',
  'files.snippet.div': 'Division with heading',
  'files.snippet.lg': 'Verse stanza (lg / l)',
  'files.snippet.note': 'Note',
  'files.snippet.choiceSic': 'Correction (choice / sic / corr)',
  'files.snippet.choiceAbbr': 'Abbreviation (choice / abbr / expan)',
  'files.snippet.namePerson': 'Person name with reference (name type="person")',
  'files.snippet.gap': 'Gap (illegible)',
  'files.snippet.pb': 'Page break',

  // ─── AI demo panel ───
  'files.ai.quickActions': 'Quick Actions:',
  'files.ai.title': 'TEI Assistant',
  'files.ai.demo': 'Demo',
  'files.ai.clear': 'Clear chat history',
  'files.ai.demoNotice':
    'Demo only — answers are canned samples, not from an AI model. Nothing you type is sent anywhere, and nothing here changes your document.',
  'files.ai.welcome': 'This panel shows what a TEI encoding assistant could look like.',
  'files.ai.welcomeHint': 'Type a question or use a Quick Action to see a sample answer.',
  'files.ai.loadOlder': (count: number) => `↑ Load ${count} older message${count === 1 ? '' : 's'}`,
  'files.ai.loadOlderLabel': (count: number) =>
    `Load ${count} older message${count === 1 ? '' : 's'}`,
  'files.ai.hidden': (count: number) => `(${count} hidden)`,
  'files.ai.send': 'Send message (Enter)',
  'files.ai.unknownError': 'Unknown error',

  // ─── notifications, updates ───
  'files.toast.region': 'Notifications',
  'files.toast.dismiss': 'Dismiss notification',
  'files.update.waiting': 'A new version of oXide is ready. Save your work, then reload to update.',
  'files.update.activatedElsewhere':
    'oXide was updated in another tab. Save your work, then reload this tab to use the new version.',
  'files.update.reload': 'Reload',
};
