/**
 * English messages: validator diagnostics as the UI shows them, and the
 * CodeMirror phrases (v0.10.1). See ../messages.ts.
 *
 * The validator produces English text itself (the engine, the library, the
 * CLI and the embedding protocol depend on it staying stable); these entries
 * re-state those texts as parameterised messages so ../diagnosticText.ts can
 * show them in the UI language. The English entries must give back EXACTLY
 * what the validator wrote — tests/diagnosticText.test.ts checks that every
 * diagnostic of the fixture corpus round-trips through them unchanged.
 */
export const diagnosticsEn = {
  // ─── parts used inside the messages ───
  'diag.anyElement': 'any element',
  'diag.more': (count: number) => `… (${count} more)`,

  // ─── RELAX NG engine (schema/relaxng/validate.ts) ───
  'diag.badTextValue': (value: string, element: string) =>
    `"${value}" is not a valid value for <${element}>`,
  'diag.textNotAllowed': (element: string) => `Text is not allowed in <${element}>`,
  'diag.incompleteMissing': (element: string, missing: string) =>
    `<${element}> is incomplete: missing ${missing}`,
  'diag.incomplete': (element: string) => `<${element}> is incomplete: required content is missing`,
  'diag.unknownElement': (element: string) => `Unknown element <${element}>`,
  'diag.notAllowedYet': (element: string) => `<${element}> is not allowed here yet`,
  'diag.notAllowedIn': (element: string, parent: string) =>
    `<${element}> is not allowed here in <${parent}>`,
  'diag.notAllowedAsRoot': (element: string) =>
    `<${element}> is not allowed here as the document element`,
  'diag.expected': (expected: string) => `; expected ${expected}`,
  'diag.wrongNamespace': (element: string) =>
    `<${element}> is in the wrong namespace for this schema`,
  'diag.attributeNotAllowed': (attribute: string, element: string) =>
    `Attribute "${attribute}" is not allowed on <${element}>`,
  'diag.badAttributeValue': (value: string, attribute: string, element: string) =>
    `Invalid value "${value}" for attribute "${attribute}" on <${element}>.`,
  'diag.allowedValues': (values: string) => ` Allowed: ${values}`,
  'diag.missingAttributes': (element: string, count: number, names: string) =>
    `<${element}> is missing required attribute${count === 1 ? '' : 's'}: ${names}`,
  'diag.duplicateId': (kind: string, id: string) =>
    `Duplicate ${kind} "${id}" — an ID must be unique in the document`,
  'diag.danglingIdref': (token: string, attribute: string, element: string) =>
    `"${token}" in attribute "${attribute}" on <${element}> does not refer to any ID in the document`,
  'diag.badPercent': (token: string, attribute: string, element: string) =>
    `"${token}" in attribute "${attribute}" on <${element}> has a "%" that is not followed by two hexadecimal digits`,
  'diag.twoHashes': (token: string, attribute: string, element: string) =>
    `"${token}" in attribute "${attribute}" on <${element}> has more than one "#"`,
  'diag.danglingPointer': (token: string, attribute: string, element: string) =>
    `"${token}" in attribute "${attribute}" on <${element}> points to no xml:id in this document`,
  'diag.truncated': (count: number) =>
    `Only the first ${count} problems are listed — the document has more from here on. Fix these and the rest will show.`,

  // ─── well-formedness and basic checks (schema/xmlValidator.ts; the outline's
  // tolerant parser, Outline/outlineModel.ts) ───
  'diag.badTagStart': 'Invalid character after "<"',
  'diag.orphanClosingTag': (element: string) =>
    `Orphan closing tag </${element}> without matching opening tag`,
  'diag.unclosedTag': (element: string) => `Unclosed tag <${element}>`,
  'diag.closingTagMismatch': (expected: string, found: string) =>
    `Expected </${expected}>, found </${found}>`,
  'diag.notWellFormed': 'XML is not well-formed',
  'diag.requiresChild': (element: string, child: string) =>
    `<${element}> requires <${child}> child element`,
  'diag.notAllowedInside': (element: string, parent: string) =>
    `<${element}> is not allowed inside <${parent}>`,
  'diag.unknownAttribute': (attribute: string, element: string) =>
    `Unknown attribute "${attribute}" on <${element}>`,
  'diag.badAttributeValueBasic': (value: string, attribute: string, allowed: string) =>
    `Invalid value "${value}" for @${attribute}. Allowed: ${allowed}`,
  'diag.missingAttribute': (attribute: string, element: string) =>
    `Missing required attribute "${attribute}" on <${element}>`,
  'diag.selfClosingNeedsChildren': (element: string, children: string) =>
    `<${element}/> is self-closing but requires children: ${children}`,
  'diag.shouldBeEmpty': (element: string) => `<${element}> should be empty but contains children`,
  'diag.choiceViolation': (element: string, other: string, parent: string) =>
    `<${element}> cannot be used together with <${other}> inside <${parent}> (choice violation)`,
  'diag.minOccurs': (element: string, count: string, parent: string) =>
    `<${element}> must appear at least ${count} time(s) in <${parent}>`,
  'diag.maxOccurs': (element: string, count: string, parent: string) =>
    `<${element}> can appear at most ${count} time(s) in <${parent}>`,
  'diag.entitiesNotExpandedHere': (entities: string) =>
    `Limited checking: the entities ${entities} cannot be expanded here (declared outside the document, or containing markup) — the document was checked for well-formedness only, not against the schema`,
  'diag.entityNotExpandedHere': (entities: string) =>
    `Limited checking: the entity ${entities} cannot be expanded here (declared outside the document, or containing markup) — the document was checked for well-formedness only, not against the schema`,
  'diag.entitiesNotExpandedBasic': (entities: string) =>
    `Limited checking: the entities ${entities} are not expanded by the basic checks of this schema — the document was checked for well-formedness only, not against the schema`,
  'diag.entityNotExpandedBasic': (entities: string) =>
    `Limited checking: the entity ${entities} are not expanded by the basic checks of this schema — the document was checked for well-formedness only, not against the schema`,

  // ─── corpus validation (core/corpus.ts) ───
  'diag.customSchemaNotLoaded': (name: string) =>
    `Schema "${name}.rng" is not loaded — only well-formedness was checked`,
  'diag.builtinSchemaNotLoaded': (name: string) =>
    `Schema "${name}" could not be loaded — only well-formedness was checked`,
  'diag.fileUnreadable': (detail: string) => `Could not read file: ${detail}`,

  // ─── Schematron (schema/schematron.ts); rule text itself is the rule author's ───
  'diag.schematronSkipped': (count: number, ruleSet: string, reason: string) =>
    `[Schematron] ${count} check${count === 1 ? '' : 's'} of “${ruleSet}” could not be evaluated on this document: ${reason}`,

  // ─── CodeMirror's own phrases (search panel, lint panel, folding…) ───
  'cm.find': 'Find',
  'cm.replace': 'Replace',
  'cm.next': 'next',
  'cm.previous': 'previous',
  'cm.all': 'all',
  'cm.matchCase': 'match case',
  'cm.regexp': 'regexp',
  'cm.byWord': 'by word',
  'cm.replaceOne': 'replace',
  'cm.replaceAll': 'replace all',
  'cm.close': 'close',
  'cm.currentMatch': 'current match',
  'cm.onLine': 'on line',
  'cm.replacedMatches': 'replaced $ matches',
  'cm.replacedMatchOnLine': 'replaced match on line $',
  'cm.goToLine': 'Go to line',
  'cm.go': 'go',
  'cm.selectionDeleted': 'Selection deleted',
  'cm.diagnostics': 'Diagnostics',
  'cm.noDiagnostics': 'No diagnostics',
  'cm.completions': 'Completions',
  'cm.controlCharacter': 'Control character',
  'cm.foldedCode': 'folded code',
  'cm.unfold': 'unfold',
  'cm.foldLine': 'Fold line',
  'cm.unfoldLine': 'Unfold line',
  'cm.foldedLines': 'Folded lines',
  'cm.unfoldedLines': 'Unfolded lines',
  'cm.to': 'to',
};
